import { q, tx } from './db.ts';
import { route, bad, conflict, notFound, forbidden, created, str, int, ts, need, audit, notify, guardiansOf, entitlementOf, HttpError, can } from './core.ts';
import { signToken, verifyToken, verifyPassword, verifyTotp, uid, randomToken, sha256 } from './security.ts';
import { addMonthLocal } from './time.ts';
import type { Ctx } from './core.ts';

// ===== Guardian-facing billing (stays reachable when membership expired)
route('GET', '/api/billing/status', 'member', (r) => {
  const h = r.household!, e = entitlementOf(h, r.ctx.now());
  const base: any = { priceAgorot: r.ctx.price, currency: 'ILS', period: 'month', status: h.status, entitlement: e.reason, paidThrough: h.paid_through };
  if (!can(r.mem!.role, 'billing.manage')) return { ...base, guardianOnlyRenewal: true };
  base.pendingRequest = q.get(r.ctx.db, `SELECT id,reference,created_at FROM payment_requests WHERE household_id=? AND status='pending'`, h.id) ?? null;
  base.payments = q.all(r.ctx.db, `SELECT kind, amount_agorot, received_at, period_end FROM payments WHERE household_id=? ORDER BY received_at DESC LIMIT 24`, h.id);
  return base;
});

route('POST', '/api/billing/request', 'member', (r) => {
  need(r, 'billing.manage');
  const reference = str(r.body.reference, 'reference', 4, 64);
  return tx(r.ctx.db, () => {
    if (q.get(r.ctx.db, `SELECT 1 FROM payment_requests WHERE household_id=? AND status='pending'`, r.household!.id)) throw conflict('request_pending');
    const id = uid();
    q.run(r.ctx.db, `INSERT INTO payment_requests(id,household_id,reference,requested_by,created_at) VALUES(?,?,?,?,?)`, id, r.household!.id, reference, r.user!.id, r.ctx.now());
    audit(r.ctx.db, r.ctx.now(), { actorType: 'user', actorId: r.user!.id, action: 'billing.request', targetId: id, householdId: r.household!.id });
    return created({ id, status: 'pending', access: 'none_until_verified' }); // never grants access by itself
  });
});

// ===== Operator (separate audience; password + TOTP MFA; short sessions)
const ADMIN_SESSION = 30 * 60_000;
route('POST', '/admin-api/login', 'public', (r) => {
  const { ctx } = r;
  const email = str(r.body.email, 'email', 3, 320).toLowerCase();
  const hits = (ctx.attempts.get('op:' + email) ?? []).filter((t) => ctx.now() - t < 900_000);
  if (hits.length >= 5) throw new HttpError(429, 'too_many_attempts');
  ctx.attempts.set('op:' + email, [...hits, ctx.now()]);
  const op = q.get(ctx.db, `SELECT * FROM operators WHERE email=?`, email);
  if (!op || !verifyPassword(String(r.body.password ?? ''), op.pw_hash)) throw new HttpError(401, 'invalid_credentials');
  // password alone yields only a 5-minute token usable solely for the MFA step
  return { mfaToken: signToken(ctx.secret, { sub: op.id, aud: 'admin-mfa', exp: ctx.now() + 300_000 }) };
});
route('POST', '/admin-api/mfa', 'public', (r) => {
  const { ctx } = r;

  const p = verifyToken(ctx.secret, String(r.body.mfaToken ?? ''), 'admin-mfa', ctx.now());
  if (!p) throw new HttpError(401, 'unauthenticated');
  const op = q.get(ctx.db, `SELECT * FROM operators WHERE id=?`, p.sub);
  if (!op || !verifyTotp(op.totp_secret, String(r.body.code ?? ''), ctx.now())) { audit(ctx.db, ctx.now(), { actorType: 'operator', actorId: p.sub, action: 'admin.mfa', outcome: 'denied' }); throw new HttpError(401, 'invalid_code'); }
  audit(ctx.db, ctx.now(), { actorType: 'operator', actorId: op.id, action: 'admin.login' });
  return { token: signToken(ctx.secret, { sub: op.id, aud: 'admin', exp: ctx.now() + ADMIN_SESSION }) };
});

const USERNAME = /^[a-z0-9][a-z0-9_.-]{2,31}$/i;
const usernameFree = (db: Ctx['db'], u: string, except?: string) => {
  const a = q.get(db, `SELECT id FROM households WHERE username=?`, u);
  const b = q.get(db, `SELECT household_id FROM username_aliases WHERE username=?`, u);
  return (!a || a.id === except) && !b;
};

route('POST', '/admin-api/households', 'operator', (r) => {
  const { ctx } = r;
  const username = str(r.body.username, 'username', 3, 32);
  if (!USERNAME.test(username)) throw bad('invalid_username');
  const contact = str(r.body.guardianContact, 'guardianContact', 3, 320);
  return tx(ctx.db, () => {
    if (!usernameFree(ctx.db, username)) throw conflict('username_taken');
    const id = uid(), now = ctx.now(), token = randomToken();
    q.run(ctx.db, `INSERT INTO households(id,username,status,guardian_contact,created_at,created_by) VALUES(?,?,'pending',?,?,?)`, id, username, contact, now, r.operator!.id);
    q.run(ctx.db, `INSERT INTO invitations(id,household_id,token_hash,role,created_by,expires_at,created_at) VALUES(?,?,?,?,?,?,?)`, uid(), id, sha256(token), 'owner', null, now + 7 * 86_400_000, now);
    audit(ctx.db, now, { actorType: 'operator', actorId: r.operator!.id, action: 'household.create', targetType: 'household', targetId: id, householdId: id });
    return created({ id, username, status: 'pending', ownerInvitation: token }); // delivery to guardian is manual/out-of-band
  });
});

route('GET', '/admin-api/households', 'operator', (r) => {
  const qs = (r.query.get('q') ?? '').trim().toLowerCase(), st = r.query.get('status');
  const rows = q.all(r.ctx.db, `SELECT h.id, h.username, h.status, h.paid_through, h.guardian_contact,
      (SELECT COUNT(*) FROM memberships m WHERE m.household_id=h.id AND m.status='active') AS member_count
      FROM households h WHERE h.status<>'deleted' AND lower(h.username) LIKE ? ${st ? 'AND h.status=?' : ''} ORDER BY h.created_at DESC LIMIT 100`, `%${qs}%`, ...(st ? [st] : []));
  return { households: rows.map((h) => ({ id: h.id, username: h.username, status: h.status, paidThrough: h.paid_through, memberCount: h.member_count, guardianContact: h.guardian_contact })) };
});

route('GET', '/admin-api/households/:id', 'operator', (r) => {
  const h = q.get(r.ctx.db, `SELECT * FROM households WHERE id=?`, r.params.id);
  if (!h) throw notFound();
  // billing view only: no chats, no birthdates, no photos, no task content
  return {
    id: h.id, username: h.username, status: h.status, paidThrough: h.paid_through, timezone: h.billing_tz, guardianContact: h.guardian_contact, suspendedReason: h.suspended_reason,
    memberCount: q.get(r.ctx.db, `SELECT COUNT(*) c FROM memberships WHERE household_id=? AND status='active'`, h.id)!.c,
    payments: q.all(r.ctx.db, `SELECT kind, amount_agorot, currency, provider_ref, received_at, period_start, period_end FROM payments WHERE household_id=? ORDER BY received_at DESC`, h.id),
    requests: q.all(r.ctx.db, `SELECT id, reference, status, created_at FROM payment_requests WHERE household_id=? ORDER BY created_at DESC LIMIT 10`, h.id),
    audit: q.all(r.ctx.db, `SELECT action, actor_type, outcome, reason, at FROM audit_log WHERE household_id=? ORDER BY id DESC LIMIT 30`, h.id),
  };
});

route('POST', '/admin-api/households/:id/payments', 'operator', (r) => {
  const { ctx } = r;
  const amount = int(r.body.amountAgorot, 'amount', 1, 10_000_000);
  if (r.body.currency !== 'ILS') throw bad('invalid_currency');
  if (amount !== ctx.price) throw bad('amount_mismatch', `One month costs ${ctx.price} agorot`);
  const ref = str(r.body.reference, 'reference', 4, 64);
  const receivedAt = ts(r.body.receivedAt, 'receivedAt');
  if (receivedAt > ctx.now() + 3_600_000) throw bad('invalid_receivedAt');
  return tx(ctx.db, () => {
    const h = q.get(ctx.db, `SELECT * FROM households WHERE id=?`, r.params.id);
    if (!h || h.status === 'deleted') throw notFound();
    if (q.get(ctx.db, `SELECT 1 FROM payments WHERE provider_ref=?`, ref)) throw conflict('duplicate_reference');
    const now = ctx.now();
    const from = Math.max(now, h.paid_through ?? 0); // no backdated debt, no lost remaining time
    const to = addMonthLocal(from, h.billing_tz);
    const auditId = audit(ctx.db, now, { actorType: 'operator', actorId: r.operator!.id, action: 'payment.verify', targetType: 'household', targetId: h.id, householdId: h.id, reason: `ref:${ref}` });
    q.run(ctx.db, `INSERT INTO payments(id,household_id,kind,amount_agorot,currency,provider_ref,received_at,verified_by,audit_id,period_start,period_end,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      uid(), h.id, 'receipt', amount, 'ILS', ref, receivedAt, r.operator!.id, auditId, from, to, now);
    const newStatus = h.status === 'suspended' ? 'suspended' : 'active'; // manual suspension is never overridden by payment
    q.run(ctx.db, `UPDATE households SET paid_through=?, status=? WHERE id=?`, to, newStatus, h.id);
    q.run(ctx.db, `UPDATE payment_requests SET status='verified' WHERE household_id=? AND status='pending'`, h.id);
    notify(ctx, h.id, guardiansOf(ctx.db, h.id), 'billing', 'payment_verified', 'billing');
    return { paidThrough: to, status: newStatus, periodStart: from };
  });
});

route('POST', '/admin-api/households/:id/refund', 'operator', (r) => {
  const { ctx } = r;
  const amount = int(r.body.amountAgorot, 'amount', 1, 10_000_000);
  const ref = str(r.body.reference, 'reference', 4, 64);
  const reason = str(r.body.reason, 'reason', 3, 300);
  return tx(ctx.db, () => {
    const h = q.get(ctx.db, `SELECT id FROM households WHERE id=?`, r.params.id);
    if (!h) throw notFound();
    if (q.get(ctx.db, `SELECT 1 FROM payments WHERE provider_ref=?`, ref)) throw conflict('duplicate_reference');
    const aid = audit(ctx.db, ctx.now(), { actorType: 'operator', actorId: r.operator!.id, action: 'payment.refund', targetType: 'household', targetId: h.id, householdId: h.id, reason });
    q.run(ctx.db, `INSERT INTO payments(id,household_id,kind,amount_agorot,currency,provider_ref,received_at,verified_by,audit_id,created_at) VALUES(?,?,'refund',?,'ILS',?,?,?,?,?)`, uid(), h.id, -amount, ref, ctx.now(), r.operator!.id, aid, ctx.now());
    return created({ ok: true }); // compensating record; receipts are never overwritten
  });
});

route('POST', '/admin-api/households/:id/suspend', 'operator', (r) => {
  const reason = str(r.body.reason, 'reason', 3, 300);
  const c = q.run(r.ctx.db, `UPDATE households SET status='suspended', suspended_reason=? WHERE id=? AND status IN('active','pending')`, reason, r.params.id);
  if (c.changes !== 1) throw conflict('not_suspendable');
  audit(r.ctx.db, r.ctx.now(), { actorType: 'operator', actorId: r.operator!.id, action: 'household.suspend', targetType: 'household', targetId: r.params.id, householdId: r.params.id, reason });
  return { status: 'suspended' };
});
route('POST', '/admin-api/households/:id/restore', 'operator', (r) => {
  const h = q.get(r.ctx.db, `SELECT * FROM households WHERE id=? AND status='suspended'`, r.params.id);
  if (!h) throw conflict('not_suspended');
  const status = h.paid_through ? 'active' : 'pending'; // entitlement still decides access by paid_through
  q.run(r.ctx.db, `UPDATE households SET status=?, suspended_reason=NULL WHERE id=?`, status, h.id);
  audit(r.ctx.db, r.ctx.now(), { actorType: 'operator', actorId: r.operator!.id, action: 'household.restore', targetType: 'household', targetId: h.id, householdId: h.id });
  return { status, entitlement: entitlementOf({ ...h, status }, r.ctx.now()).reason };
});

route('POST', '/admin-api/households/:id/rename', 'operator', (r) => {
  const next = str(r.body.username, 'username', 3, 32);
  if (!USERNAME.test(next)) throw bad('invalid_username');
  return tx(r.ctx.db, () => {
    const h = q.get(r.ctx.db, `SELECT * FROM households WHERE id=?`, r.params.id);
    if (!h) throw notFound();
    if (!usernameFree(r.ctx.db, next, h.id)) throw conflict('username_taken');
    q.run(r.ctx.db, `INSERT OR REPLACE INTO username_aliases(username,household_id) VALUES(?,?)`, h.username, h.id); // old name becomes a reserved alias
    q.run(r.ctx.db, `UPDATE households SET username=? WHERE id=?`, next, h.id);
    audit(r.ctx.db, r.ctx.now(), { actorType: 'operator', actorId: r.operator!.id, action: 'household.rename', targetType: 'household', targetId: h.id, householdId: h.id, reason: `${h.username}->${next}` });
    return { id: h.id, username: next }; // household_id is immutable
  });
});

route('GET', '/admin-api/overview', 'operator', (r) => {
  const now = r.ctx.now(), c = (sql: string, ...a: any[]) => q.get(r.ctx.db, sql, ...a)!.c as number;
  const monthAgo = now - 30 * 86_400_000;
  return {
    active: c(`SELECT COUNT(*) c FROM households WHERE status='active' AND paid_through>?`, now),
    expiring: c(`SELECT COUNT(*) c FROM households WHERE status='active' AND paid_through>? AND paid_through<=?`, now, now + 7 * 86_400_000),
    pending: c(`SELECT COUNT(*) c FROM households WHERE status='pending'`),
    pendingRequests: c(`SELECT COUNT(*) c FROM payment_requests WHERE status='pending'`),
    verifiedRevenueAgorot: c(`SELECT COALESCE(SUM(amount_agorot),0) c FROM payments WHERE received_at>?`, monthAgo),
    alerts: c(`SELECT COUNT(*) c FROM households WHERE status='active' AND paid_through<=?`, now),
  };
});
route('GET', '/admin-api/revenue', 'operator', (r) => {
  const from = r.query.get('from') ? Number(r.query.get('from')) : 0, to = r.query.get('to') ? Number(r.query.get('to')) : r.ctx.now();
  const sum = (kind: string) => q.get(r.ctx.db, `SELECT COALESCE(SUM(amount_agorot),0) c FROM payments WHERE kind=? AND received_at BETWEEN ? AND ?`, kind, from, to)!.c as number;
  const receipts = sum('receipt'), refunds = sum('refund');
  return { receiptsAgorot: receipts, refundsAgorot: refunds, netAgorot: receipts + refunds, outstandingRenewals: q.get(r.ctx.db, `SELECT COUNT(*) c FROM households WHERE status='active' AND paid_through<=?`, r.ctx.now())!.c };
});
route('GET', '/admin-api/audit', 'operator', (r) => {
  const action = r.query.get('action');
  return { events: q.all(r.ctx.db, `SELECT id, actor_type, actor_id, action, target_type, target_id, outcome, reason, at FROM audit_log ${action ? 'WHERE action=?' : ''} ORDER BY id DESC LIMIT 200`, ...(action ? [action] : [])) };
});

// Deletion: needs re-authentication + typed confirmation; executes after a delay (backup/retention aware)
route('POST', '/admin-api/households/:id/deletion', 'operator', (r) => {
  const { ctx } = r;
  const op = q.get(ctx.db, `SELECT * FROM operators WHERE id=?`, r.operator!.id)!;
  if (!verifyPassword(String(r.body.password ?? ''), op.pw_hash)) throw forbidden('reauth_required');
  const h = q.get(ctx.db, `SELECT * FROM households WHERE id=?`, r.params.id);
  if (!h) throw notFound();
  if (r.body.confirmUsername !== h.username) throw bad('confirmation_mismatch');
  const id = uid();
  q.run(ctx.db, `INSERT INTO deletion_jobs(id,household_id,run_after,status,created_by,created_at) VALUES(?,?,?,'scheduled',?,?)`, id, h.id, ctx.now() + 7 * 86_400_000, op.id, ctx.now());
  audit(ctx.db, ctx.now(), { actorType: 'operator', actorId: op.id, action: 'household.deletion.schedule', targetType: 'household', targetId: h.id, householdId: h.id });
  return created({ jobId: id, runAfter: ctx.now() + 7 * 86_400_000 });
});
