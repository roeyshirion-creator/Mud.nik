import { q, tx } from './db.ts';
import type { Ctx } from './core.ts';
import { route, HttpError, bad, forbidden, notFound, conflict, created, accepted, str, oneOf, int, need, isGuardian, audit, notify, guardiansOf, entitlementOf, can } from './core.ts';
import { hashPassword, verifyPassword, signToken, sha256, randomToken, uid } from './security.ts';

const DAY = 86_400_000;
export const SESSION_MS = 14 * DAY;

export function ageFrom(year: number, month: number, now: number): number {
  const d = new Date(now);
  let age = d.getUTCFullYear() - year;
  if (d.getUTCMonth() + 1 < month) age--;
  return age;
}
function birthOf(b: any, now: number): number {
  const year = int(b?.year, 'birth', 1900, new Date(now).getUTCFullYear());
  const month = int(b?.month, 'birth', 1, 12);
  return ageFrom(year, month, now);
}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function throttle(ctx: Ctx, key: string) {
  const now = ctx.now();
  const hits = (ctx.attempts.get(key) ?? []).filter((t) => now - t < 15 * 60_000);
  if (hits.length >= 8) throw new HttpError(429, 'too_many_attempts');
  hits.push(now);
  ctx.attempts.set(key, hits);
}

export function redeemInvitation(ctx: Ctx, token: string, userId: string, age: number) {
  const now = ctx.now();
  const inv = q.get(ctx.db, `SELECT * FROM invitations WHERE token_hash=?`, sha256(token));
  if (!inv || inv.used_at || inv.revoked_at || inv.expires_at <= now) throw bad('invalid_invitation', 'Invitation is not valid');
  const role = inv.role as string;
  if ((role === 'owner' || role === 'guardian') && age < 18) throw forbidden('guardian_required');
  if (role === 'teen' && !(age >= 13 && age < 18)) throw bad('role_age_mismatch');
  if (role === 'child' && age >= 13) throw bad('role_age_mismatch');
  const h = q.get(ctx.db, `SELECT status FROM households WHERE id=?`, inv.household_id);
  if (!h || h.status === 'deleted') throw bad('invalid_invitation');
  const minor = role === 'teen' || role === 'child';
  const claimed = q.run(ctx.db, `UPDATE invitations SET used_at=?, used_by=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL`, now, userId, inv.id);
  if (claimed.changes !== 1) throw bad('invalid_invitation');
  const existing = q.get(ctx.db, `SELECT status FROM memberships WHERE household_id=? AND user_id=?`, inv.household_id, userId);
  if (existing) q.run(ctx.db, `UPDATE memberships SET status='active', role=?, consent_by=?, consent_at=? WHERE household_id=? AND user_id=?`, role, minor ? inv.created_by : null, minor ? now : null, inv.household_id, userId);
  else q.run(ctx.db, `INSERT INTO memberships(household_id,user_id,role,consent_by,consent_at,joined_at) VALUES(?,?,?,?,?,?)`, inv.household_id, userId, role, minor ? inv.created_by : null, minor ? now : null, now);
  audit(ctx.db, now, { actorType: 'user', actorId: userId, action: 'member.join', targetType: 'household', targetId: inv.household_id, householdId: inv.household_id, reason: role });
  return { householdId: inv.household_id as string, role };
}

const session = (ctx: Ctx, id: string) => signToken(ctx.secret, { sub: id, aud: 'app', exp: ctx.now() + SESSION_MS });

route('POST', '/api/auth/age-check', 'public', (r) => {
  const age = birthOf(r.body, r.ctx.now()); // stateless: nothing is stored
  return { band: age >= 18 ? 'adult' : 'minor', requiresGuardian: age < 18 };
});

route('POST', '/api/auth/register', 'public', (r) => {
  const { ctx } = r;
  const email = str(r.body.email, 'email', 3, 320).toLowerCase();
  if (!EMAIL.test(email)) throw bad('invalid_email');
  const password = str(r.body.password, 'password', 10, 200);
  const name = str(r.body.displayName, 'displayName', 1, 40);
  const invite = str(r.body.invite, 'invite', 8, 200);
  const age = birthOf(r.body.birth, ctx.now());
  throttle(ctx, 'reg:' + invite.slice(0, 6));
  return tx(ctx.db, () => {
    if (q.get(ctx.db, `SELECT 1 FROM users WHERE email=?`, email)) throw conflict('account_exists', 'Sign in and redeem the invitation instead');
    const id = uid();
    q.run(ctx.db, `INSERT INTO users(id,email,display_name,pw_hash,created_at) VALUES(?,?,?,?,?)`, id, email, name, hashPassword(password), ctx.now());
    const m = redeemInvitation(ctx, invite, id, age); // throws -> whole tx rolls back, no user row kept
    return created({ token: session(ctx, id), householdId: m.householdId, role: m.role });
  });
});

route('POST', '/api/invitations/redeem', 'user', (r) => {
  const age = birthOf(r.body.birth, r.ctx.now());
  const m = tx(r.ctx.db, () => redeemInvitation(r.ctx, str(r.body.invite, 'invite', 8, 200), r.user!.id, age));
  return m;
});

route('POST', '/api/auth/login', 'public', (r) => {
  const { ctx } = r;
  const email = str(r.body.email, 'email', 3, 320).toLowerCase();
  throttle(ctx, 'login:' + email);
  const u = q.get(ctx.db, `SELECT * FROM users WHERE email=? AND deleted_at IS NULL`, email);
  const ok = u ? verifyPassword(String(r.body.password ?? ''), u.pw_hash) : (verifyPassword('x', 'scrypt$AAAA$AAAA'), false);
  if (!u || !ok) throw new HttpError(401, 'invalid_credentials', 'Check your details and try again');
  return { token: session(ctx, u.id) };
});

route('POST', '/api/auth/recover', 'public', (r) => {
  const { ctx } = r;
  const email = str(r.body.email, 'email', 3, 320).toLowerCase();
  throttle(ctx, 'rec:' + email);
  const u = q.get(ctx.db, `SELECT id FROM users WHERE email=? AND deleted_at IS NULL`, email);
  if (u) {
    const token = randomToken();
    q.run(ctx.db, `INSERT INTO recovery_tokens(token_hash,user_id,expires_at) VALUES(?,?,?)`, sha256(token), u.id, ctx.now() + 3_600_000);
    // Delivery is an external dependency (email provider) - see docs/RELEASE_BLOCKERS.md
    q.run(ctx.db, `INSERT INTO outbox(channel,recipient,template,payload,created_at) VALUES('email',?,?,?,?)`, email, 'recovery', JSON.stringify({ token }), ctx.now());
  }
  return accepted({ message: 'If the account exists, a recovery link was sent.' }); // identical either way
});

route('POST', '/api/auth/reset', 'public', (r) => {
  const { ctx } = r;
  const pw = str(r.body.password, 'password', 10, 200);
  const h = sha256(str(r.body.token, 'token', 8, 200));
  return tx(ctx.db, () => {
    const t = q.get(ctx.db, `SELECT * FROM recovery_tokens WHERE token_hash=?`, h);
    if (!t || t.used_at || t.expires_at <= ctx.now()) throw bad('invalid_token');
    q.run(ctx.db, `UPDATE recovery_tokens SET used_at=? WHERE token_hash=?`, ctx.now(), h);
    q.run(ctx.db, `UPDATE users SET pw_hash=? WHERE id=?`, hashPassword(pw), t.user_id);
    audit(ctx.db, ctx.now(), { actorType: 'user', actorId: t.user_id, action: 'auth.password_reset' });
    return { ok: true };
  });
});

route('GET', '/api/me', 'user', (r) => {
  const rows = q.all(r.ctx.db, `SELECT m.household_id, m.role, m.competition_opt_in, m.can_create_coupons, m.can_dm, h.username, h.status, h.paid_through
    FROM memberships m JOIN households h ON h.id=m.household_id WHERE m.user_id=? AND m.status='active' AND h.status<>'deleted'`, r.user!.id);
  return {
    user: { id: r.user!.id, email: r.user!.email, displayName: r.user!.display_name },
    households: rows.map((h) => ({ id: h.household_id, username: h.username, role: h.role, status: h.status, paidThrough: h.paid_through,
      entitlement: entitlementOf(h, r.ctx.now()).reason, competition: !!h.competition_opt_in, canCreateCoupons: !!h.can_create_coupons, canDm: !!h.can_dm })),
  };
});

route('GET', '/api/household', 'member', (r) => {
  const e = entitlementOf(r.household!, r.ctx.now());
  const out: any = { id: r.household!.id, username: r.household!.username, status: r.household!.status, paidThrough: r.household!.paid_through, entitlement: e.reason, role: r.mem!.role, timezone: r.household!.billing_tz };
  if (e.ok) out.members = membersOf(r);
  return out;
});

function membersOf(r: any) {
  return q.all(r.ctx.db, `SELECT u.id, u.display_name, m.role, m.competition_opt_in, m.can_create_coupons, m.can_dm FROM memberships m JOIN users u ON u.id=m.user_id
     WHERE m.household_id=? AND m.status='active' ORDER BY m.joined_at`, r.mem!.household_id)
    .map((x) => ({ id: x.id, displayName: x.display_name, role: x.role, competition: !!x.competition_opt_in, canCreateCoupons: !!x.can_create_coupons, canDm: !!x.can_dm }));
}
route('GET', '/api/members', 'paid', (r) => ({ members: membersOf(r) }));

route('POST', '/api/invitations', 'paid', (r) => {
  need(r, 'member.invite');
  const role = oneOf(r.body.role, 'role', ['guardian', 'teen', 'child'] as const);
  const hours = r.body.hours == null ? 48 : int(r.body.hours, 'hours', 1, 168);
  const token = randomToken();
  const id = uid(), now = r.ctx.now();
  q.run(r.ctx.db, `INSERT INTO invitations(id,household_id,token_hash,role,created_by,expires_at,created_at) VALUES(?,?,?,?,?,?,?)`, id, r.mem!.household_id, sha256(token), role, r.user!.id, now + hours * 3_600_000, now);
  audit(r.ctx.db, now, { actorType: 'user', actorId: r.user!.id, action: 'invitation.create', targetType: 'invitation', targetId: id, householdId: r.mem!.household_id, reason: role });
  return created({ id, token, role, expiresAt: now + hours * 3_600_000 }); // the raw token is shown exactly once
});
route('GET', '/api/invitations', 'paid', (r) => {
  need(r, 'member.invite');
  return { invitations: q.all(r.ctx.db, `SELECT id,role,expires_at,used_at,revoked_at FROM invitations WHERE household_id=? ORDER BY created_at DESC LIMIT 50`, r.mem!.household_id) };
});
route('DELETE', '/api/invitations/:id', 'paid', (r) => {
  need(r, 'member.invite');
  const c = q.run(r.ctx.db, `UPDATE invitations SET revoked_at=? WHERE id=? AND household_id=? AND used_at IS NULL AND revoked_at IS NULL`, r.ctx.now(), r.params.id, r.mem!.household_id);
  if (c.changes !== 1) throw notFound();
  audit(r.ctx.db, r.ctx.now(), { actorType: 'user', actorId: r.user!.id, action: 'invitation.revoke', targetId: r.params.id, householdId: r.mem!.household_id });
  return { ok: true };
});

route('PATCH', '/api/members/:userId', 'paid', (r) => {
  need(r, 'member.manage'); // teens/children can never edit permissions - enforced here, not in the UI
  const t = q.get(r.ctx.db, `SELECT * FROM memberships WHERE household_id=? AND user_id=? AND status='active'`, r.mem!.household_id, r.params.userId);
  if (!t) throw notFound();
  if (t.role === 'owner' && r.mem!.role !== 'owner') throw forbidden();
  const b = r.body;
  const flag = (v: unknown) => (v === true ? 1 : v === false ? 0 : null);
  if (flag(b.canCreateCoupons) !== null) q.run(r.ctx.db, `UPDATE memberships SET can_create_coupons=? WHERE household_id=? AND user_id=?`, flag(b.canCreateCoupons), t.household_id, t.user_id);
  if (flag(b.canDm) !== null) q.run(r.ctx.db, `UPDATE memberships SET can_dm=? WHERE household_id=? AND user_id=?`, flag(b.canDm), t.household_id, t.user_id);
  if (b.remove === true) {
    if (t.role === 'owner') throw forbidden('owner_cannot_be_removed');
    q.run(r.ctx.db, `UPDATE memberships SET status='removed' WHERE household_id=? AND user_id=?`, t.household_id, t.user_id);
  }
  audit(r.ctx.db, r.ctx.now(), { actorType: 'user', actorId: r.user!.id, action: 'member.update', targetType: 'user', targetId: t.user_id, householdId: t.household_id });
  return { ok: true };
});

route('PUT', '/api/prefs', 'member', (r) => {
  if (typeof r.body.competition !== 'boolean') throw bad('invalid_competition');
  q.run(r.ctx.db, `UPDATE memberships SET competition_opt_in=? WHERE household_id=? AND user_id=?`, r.body.competition ? 1 : 0, r.mem!.household_id, r.user!.id);
  return { competition: r.body.competition };
});

export { notify, guardiansOf, can, isGuardian };
