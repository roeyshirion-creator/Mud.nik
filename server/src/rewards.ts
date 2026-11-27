import { q, tx } from './db.ts';
import { route, bad, conflict, notFound, forbidden, created, str, optStr, int, oneOf, ts, need, audit, notify, guardiansOf, isGuardian, HttpError } from './core.ts';
import { uid } from './security.ts';
import { balances, CATEGORIES } from './tasks.ts';

// ===== Rewards
route('GET', '/api/rewards', 'paid', (r) => {
  const hid = r.mem!.household_id, g = isGuardian(r.mem!.role);
  const catalog = q.all(r.ctx.db, `SELECT id,title,description,cost FROM rewards WHERE household_id=? AND status='catalog' ORDER BY cost`, hid);
  const proposals = q.all(r.ctx.db, `SELECT id,title,description,cost,status,proposed_by FROM rewards WHERE household_id=? AND status IN('proposed','declined') ${g ? '' : 'AND proposed_by=?'} ORDER BY created_at DESC LIMIT 30`, hid, ...(g ? [] : [r.user!.id]));
  return { catalog, proposals, spendable: balances(r.ctx, hid, r.user!.id, r.household!.billing_tz).spendable };
});
route('POST', '/api/rewards', 'paid', (r) => {
  need(r, 'reward.manage');
  const id = uid();
  q.run(r.ctx.db, `INSERT INTO rewards(id,household_id,title,description,cost,status,created_by,created_at) VALUES(?,?,?,?,?,'catalog',?,?)`, id, r.mem!.household_id, str(r.body.title, 'title', 1, 80), optStr(r.body.description, 'description', 300), int(r.body.cost, 'cost', 1, 100000), r.user!.id, r.ctx.now());
  return created({ id });
});
route('POST', '/api/rewards/propose', 'paid', (r) => {
  const id = uid();
  const cost = r.body.suggestedCost == null ? null : int(r.body.suggestedCost, 'suggestedCost', 1, 100000);
  tx(r.ctx.db, () => {
    q.run(r.ctx.db, `INSERT INTO rewards(id,household_id,title,description,cost,status,proposed_by,created_at) VALUES(?,?,?,?,?,'proposed',?,?)`, id, r.mem!.household_id, str(r.body.title, 'title', 1, 80), optStr(r.body.description, 'description', 300), cost, r.user!.id, r.ctx.now());
    notify(r.ctx, r.mem!.household_id, guardiansOf(r.ctx.db, r.mem!.household_id), 'reward', 'reward_proposed', `reward:${id}`);
  });
  return created({ id, status: 'proposed' });
});
route('POST', '/api/rewards/:id/review', 'paid', (r) => {
  need(r, 'reward.manage');
  const rw = q.get(r.ctx.db, `SELECT * FROM rewards WHERE id=? AND household_id=? AND status='proposed'`, r.params.id, r.mem!.household_id);
  if (!rw) throw notFound();
  const d = oneOf(r.body.decision, 'decision', ['approve', 'decline'] as const);
  if (d === 'approve') {
    const cost = int(r.body.cost ?? rw.cost, 'cost', 1, 100000); // guardian sets the final price
    q.run(r.ctx.db, `UPDATE rewards SET status='catalog', cost=? WHERE id=?`, cost, rw.id);
  } else q.run(r.ctx.db, `UPDATE rewards SET status='declined' WHERE id=?`, rw.id);
  notify(r.ctx, rw.household_id, [rw.proposed_by], 'reward', d === 'approve' ? 'reward_approved' : 'reward_declined', `reward:${rw.id}`);
  return { status: d === 'approve' ? 'catalog' : 'declined' };
});

route('POST', '/api/rewards/:id/redeem', 'paid', (r) => {
  const key = r.headers['idempotency-key'];
  if (!key || key.length < 8 || key.length > 80) throw bad('idempotency_key_required');
  const { ctx } = r, hid = r.mem!.household_id, me = r.user!.id;
  return tx(ctx.db, () => {
    const ref = `redeem:${me}:${key}`;
    const prior = q.get(ctx.db, `SELECT id,status,cost FROM redemptions WHERE ref=?`, ref);
    if (prior) return { redemptionId: prior.id, status: prior.status, cost: prior.cost, idempotent: true }; // retry never charges twice
    const rw = q.get(ctx.db, `SELECT * FROM rewards WHERE id=? AND household_id=? AND status='catalog'`, r.params.id, hid);
    if (!rw) throw notFound();
    const bal = balances(ctx, hid, me, r.household!.billing_tz).spendable;
    if (bal < rw.cost) throw new HttpError(409, 'insufficient_points');
    const id = uid();
    q.run(ctx.db, `INSERT INTO xp_ledger(household_id,user_id,kind,amount,ref,created_by,at) VALUES(?,?,'spend',?,?,?,?)`, hid, me, -rw.cost, `spend:${ref}`, me, ctx.now());
    q.run(ctx.db, `INSERT INTO redemptions(id,household_id,reward_id,user_id,cost,status,ref,at) VALUES(?,?,?,?,?,'pending',?,?)`, id, hid, rw.id, me, rw.cost, ref, ctx.now());
    notify(ctx, hid, guardiansOf(ctx.db, hid), 'reward', 'redemption_pending', `redemption:${id}`);
    return created({ redemptionId: id, status: 'pending', cost: rw.cost, remaining: bal - rw.cost });
  });
});
route('GET', '/api/redemptions', 'paid', (r) => {
  const g = isGuardian(r.mem!.role);
  return { redemptions: q.all(r.ctx.db, `SELECT d.id, d.status, d.cost, d.at, d.user_id, w.title FROM redemptions d JOIN rewards w ON w.id=d.reward_id WHERE d.household_id=? ${g ? '' : 'AND d.user_id=?'} ORDER BY d.at DESC LIMIT 50`, r.mem!.household_id, ...(g ? [] : [r.user!.id])) };
});
route('POST', '/api/redemptions/:id/fulfill', 'paid', (r) => {
  need(r, 'reward.fulfill');
  const st = oneOf(r.body.status, 'status', ['delivered', 'cancelled'] as const);
  return tx(r.ctx.db, () => {
    const d = q.get(r.ctx.db, `SELECT * FROM redemptions WHERE id=? AND household_id=?`, r.params.id, r.mem!.household_id);
    if (!d) throw notFound();
    const c = q.run(r.ctx.db, `UPDATE redemptions SET status=? WHERE id=? AND status='pending'`, st, d.id);
    if (c.changes !== 1) throw conflict('already_resolved');
    if (st === 'cancelled') q.run(r.ctx.db, `INSERT OR IGNORE INTO xp_ledger(household_id,user_id,kind,amount,ref,created_by,at) VALUES(?,?,'refund',?,?,?,?)`, d.household_id, d.user_id, d.cost, `refund:${d.id}`, r.user!.id, r.ctx.now()); // undelivered => points returned exactly once
    notify(r.ctx, d.household_id, [d.user_id], 'reward', st === 'delivered' ? 'redemption_delivered' : 'redemption_cancelled', `redemption:${d.id}`);
    return { status: st };
  });
});

// ===== Coupons (voluntary, accept/decline without penalty, chain of custody)
const chain = (db: any, id: string, from: string | null, to: string | null, action: string, now: number) => q.run(db, `INSERT INTO coupon_chain(coupon_id,from_user,to_user,action,at) VALUES(?,?,?,?,?)`, id, from, to, action, now);
const cp = (c: any, now: number) => ({ id: c.id, issuerId: c.issuer_id, ownerId: c.owner_id, kind: c.kind, title: c.title, terms: c.terms, status: c.status === 'accepted' && c.expires_at <= now ? 'expired' : c.status, expiresAt: c.expires_at });

route('POST', '/api/coupons', 'paid', (r) => {
  if (!isGuardian(r.mem!.role) && !r.mem!.can_create_coupons) throw forbidden('coupons_disabled'); // guardian can disable per child
  const { ctx } = r, hid = r.mem!.household_id, now = ctx.now();
  const to = str(r.body.recipientId, 'recipientId', 1, 64);
  if (to === r.user!.id) throw bad('invalid_recipient');
  if (!q.get(ctx.db, `SELECT 1 FROM memberships WHERE household_id=? AND user_id=? AND status='active'`, hid, to)) throw bad('invalid_recipient');
  const exp = ts(r.body.expiresAt, 'expiresAt');
  if (exp <= now || exp > now + 180 * 86_400_000) throw bad('invalid_expiresAt');
  const kind = oneOf(r.body.kind, 'kind', ['task_transfer', 'custom'] as const);
  const id = uid();
  tx(ctx.db, () => {
    q.run(ctx.db, `INSERT INTO coupons(id,household_id,issuer_id,owner_id,kind,title,terms,status,expires_at,created_at) VALUES(?,?,?,?,?,?,?,'offered',?,?)`, id, hid, r.user!.id, to, kind, str(r.body.title, 'title', 1, 80), optStr(r.body.terms, 'terms', 300), exp, now);
    chain(ctx.db, id, r.user!.id, to, 'offered', now);
    notify(ctx, hid, [to], 'coupon', 'coupon_offered', `coupon:${id}`);
  });
  return created({ id, status: 'offered' });
});
route('GET', '/api/coupons', 'paid', (r) => {
  const me = r.user!.id, now = r.ctx.now(), hid = r.mem!.household_id;
  const rows = q.all(r.ctx.db, `SELECT * FROM coupons WHERE household_id=? AND (owner_id=? OR issuer_id=?) ORDER BY created_at DESC LIMIT 100`, hid, me, me).map((c) => cp(c, now));
  return { coupons: rows };
});
route('GET', '/api/coupons/:id', 'paid', (r) => {
  const c = q.get(r.ctx.db, `SELECT * FROM coupons WHERE id=? AND household_id=? AND (owner_id=? OR issuer_id=? OR ?=1)`, r.params.id, r.mem!.household_id, r.user!.id, r.user!.id, isGuardian(r.mem!.role) ? 1 : 0);
  if (!c) throw notFound();
  return { coupon: cp(c, r.ctx.now()), chain: q.all(r.ctx.db, `SELECT from_user,to_user,action,at FROM coupon_chain WHERE coupon_id=? ORDER BY id`, c.id) };
});
route('POST', '/api/coupons/:id/accept', 'paid', (r) => {
  const c = q.run(r.ctx.db, `UPDATE coupons SET status='accepted' WHERE id=? AND household_id=? AND owner_id=? AND status='offered' AND expires_at>?`, r.params.id, r.mem!.household_id, r.user!.id, r.ctx.now());
  if (c.changes !== 1) throw conflict('coupon_not_acceptable');
  chain(r.ctx.db, r.params.id, null, r.user!.id, 'accepted', r.ctx.now());
  return { status: 'accepted' };
});
route('POST', '/api/coupons/:id/decline', 'paid', (r) => {
  const c = q.run(r.ctx.db, `UPDATE coupons SET status='declined' WHERE id=? AND household_id=? AND owner_id=? AND status='offered'`, r.params.id, r.mem!.household_id, r.user!.id);
  if (c.changes !== 1) throw conflict('coupon_not_declinable'); // refusal carries no penalty and is not shown to the issuer as a failure
  chain(r.ctx.db, r.params.id, null, r.user!.id, 'declined', r.ctx.now());
  return { status: 'declined' };
});
route('POST', '/api/coupons/:id/transfer', 'paid', (r) => {
  const to = str(r.body.toUserId, 'toUserId', 1, 64);
  if (!q.get(r.ctx.db, `SELECT 1 FROM memberships WHERE household_id=? AND user_id=? AND status='active'`, r.mem!.household_id, to) || to === r.user!.id) throw bad('invalid_recipient');
  return tx(r.ctx.db, () => {
    const c = q.run(r.ctx.db, `UPDATE coupons SET owner_id=?, status='offered' WHERE id=? AND household_id=? AND owner_id=? AND status='accepted' AND expires_at>?`, to, r.params.id, r.mem!.household_id, r.user!.id, r.ctx.now());
    if (c.changes !== 1) throw conflict('coupon_not_transferable');
    chain(r.ctx.db, r.params.id, r.user!.id, to, 'transferred', r.ctx.now());
    notify(r.ctx, r.mem!.household_id, [to], 'coupon', 'coupon_offered', `coupon:${r.params.id}`);
    return { status: 'offered' };
  });
});
route('POST', '/api/coupons/:id/redeem', 'paid', (r) => {
  const { ctx } = r, hid = r.mem!.household_id, me = r.user!.id, now = ctx.now();
  return tx(ctx.db, () => {
    const c = q.get(ctx.db, `SELECT * FROM coupons WHERE id=? AND household_id=? AND owner_id=?`, r.params.id, hid, me);
    if (!c) throw notFound();
    if (c.expires_at <= now && c.status !== 'redeemed') throw conflict('coupon_expired'); // expiry is evaluated at request time
    if (c.status !== 'accepted') throw conflict('coupon_not_redeemable');
    if (c.kind === 'task_transfer') {
      const taskId = str(r.body.taskId, 'taskId', 1, 64);
      const t = q.get(ctx.db, `SELECT * FROM tasks WHERE id=? AND household_id=? AND assignee_id=? AND status IN('assigned','rejected')`, taskId, hid, me);
      if (!t || !(CATEGORIES as readonly string[]).includes(t.category)) throw bad('task_not_eligible');
      if (!q.get(ctx.db, `SELECT 1 FROM memberships WHERE household_id=? AND user_id=? AND status='active'`, hid, c.issuer_id)) throw conflict('issuer_unavailable');
      const ok = q.run(ctx.db, `UPDATE coupons SET status='redeemed', redeemed_task_id=? WHERE id=? AND status='accepted' AND expires_at>?`, taskId, c.id, now);
      if (ok.changes !== 1) throw conflict('coupon_not_redeemable');
      q.run(ctx.db, `UPDATE tasks SET assignee_id=?, version=version+1 WHERE id=? AND household_id=? AND assignee_id=?`, c.issuer_id, taskId, hid, me);
      q.run(ctx.db, `INSERT INTO task_events(household_id,task_id,actor_id,kind,note,at) VALUES(?,?,?,?,?,?)`, hid, taskId, me, 'coupon_transfer', `coupon:${c.id}`, now);
      chain(ctx.db, c.id, me, c.issuer_id, 'redeemed', now);
      notify(ctx, hid, [c.issuer_id, ...guardiansOf(ctx.db, hid)], 'coupon', 'coupon_redeemed', `task:${taskId}`);
      return { status: 'redeemed', taskId };
    }
    const ok = q.run(ctx.db, `UPDATE coupons SET status='redeemed' WHERE id=? AND status='accepted' AND expires_at>?`, c.id, now);
    if (ok.changes !== 1) throw conflict('coupon_not_redeemable');
    chain(ctx.db, c.id, me, c.issuer_id, 'redeemed', now);
    notify(ctx, hid, [c.issuer_id], 'coupon', 'coupon_redeemed', `coupon:${c.id}`);
    return { status: 'redeemed' };
  });
});
