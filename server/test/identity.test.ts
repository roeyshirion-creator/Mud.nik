import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkApp, api, body, operator, register, family, q, T0, DAY } from './helpers.ts';

test('E2E: operator provisions, guardian registers, pays, child joins with consent', () => {
  const fx = mkApp();
  const f = family(fx);
  const child = q.get(fx.app.ctx.db, `SELECT * FROM memberships WHERE household_id=? AND user_id=?`, f.hid, f.ids.itai)!;
  assert.equal(child.role, 'child');
  assert.equal(child.consent_by, f.ids.mom, 'guardian consent recorded');
  assert.ok(child.consent_at);
  const me = body(f.mom.get('/api/me'));
  assert.equal(me.households[0].entitlement, 'active');
});

test('age gate: stateless, minors cannot self-register as guardian and nothing is stored', () => {
  const fx = mkApp();
  const op = operator(fx);
  const c = body(op.post('/admin-api/households', { username: 'levi', guardianContact: 'x@y.z' }));
  assert.equal(body(api(fx).post('/api/auth/age-check', { year: 2015, month: 3 })).requiresGuardian, true);
  const before = q.get(fx.app.ctx.db, `SELECT COUNT(*) c FROM users`)!.c;
  const r = register(fx, c.ownerInvitation, 'kid@x.test', 12);
  assert.equal(r.status, 403);
  assert.equal(body(r).error.code, 'guardian_required');
  assert.equal(q.get(fx.app.ctx.db, `SELECT COUNT(*) c FROM users`)!.c, before, 'no account row kept');
  assert.equal(register(fx, c.ownerInvitation, 'ok@x.test', 41).status, 201, 'invite still usable after failed attempt (rolled back)');
});

test('invitation: single-use, replay, revoked, expired and garbage all look identical', () => {
  const fx = mkApp();
  const f = family(fx);
  const t = body(f.mom.post('/api/invitations', { role: 'teen' })).token;
  assert.equal(register(fx, t, 'a@x.test', 14).status, 201);
  const replay = register(fx, t, 'b@x.test', 14);
  assert.equal(replay.status, 400);
  const inv2 = body(f.mom.post('/api/invitations', { role: 'teen' }));
  assert.equal(f.mom.del('/api/invitations/' + inv2.id).status, 200);
  const revoked = register(fx, inv2.token, 'c@x.test', 14);
  const inv3 = body(f.mom.post('/api/invitations', { role: 'teen', hours: 1 }));
  fx.clock.t += 2 * 3_600_000;
  const expired = register(fx, inv3.token, 'd@x.test', 14);
  const garbage = register(fx, 'not-a-real-token', 'e@x.test', 14);
  for (const r of [revoked, expired, garbage]) { assert.equal(r.status, 400); assert.equal(body(r).error.code, 'invalid_invitation'); }
  // token only stored hashed
  assert.equal(q.get(fx.app.ctx.db, `SELECT COUNT(*) c FROM invitations WHERE token_hash=?`, t)!.c, 0);
});

test('invitation role must match age (teen invite cannot be used by an adult)', () => {
  const fx = mkApp();
  const f = family(fx);
  const t = body(f.mom.post('/api/invitations', { role: 'teen' })).token;
  assert.equal(register(fx, t, 'adult@x.test', 30).status, 400);
});

test('NEGATIVE: teen cannot invite, edit permissions, or remove members', () => {
  const fx = mkApp();
  const f = family(fx);
  assert.equal(f.roi.post('/api/invitations', { role: 'child' }).status, 403);
  assert.equal(f.roi.patch('/api/members/' + f.ids.itai, { canCreateCoupons: false }).status, 403);
  assert.equal(f.itai.patch('/api/members/' + f.ids.mom, { remove: true }).status, 403);
  assert.equal(f.mom.patch('/api/members/' + f.ids.itai, { canCreateCoupons: false }).status, 200);
  assert.equal(f.mom.patch('/api/members/' + f.ids.mom, { remove: true }).status, 403, 'owner cannot be removed');
});

test('login: neutral failure, throttling, recovery is enumeration-safe and single-use', () => {
  const fx = mkApp();
  const f = family(fx);
  const a = api(fx);
  const bad1 = a.post('/api/auth/login', { email: 'mom-cohen@x.test', password: 'wrong-password-1' });
  const bad2 = a.post('/api/auth/login', { email: 'nobody@x.test', password: 'wrong-password-1' });
  assert.deepEqual(body(bad1).error.code, body(bad2).error.code);
  const r1 = a.post('/api/auth/recover', { email: 'mom-cohen@x.test' });
  const r2 = a.post('/api/auth/recover', { email: 'ghost@x.test' });
  assert.equal(r1.status, 202); assert.deepEqual(r1.body, r2.body);
  const tok = JSON.parse(q.get(fx.app.ctx.db, `SELECT payload FROM outbox WHERE recipient='mom-cohen@x.test'`)!.payload).token;
  assert.equal(a.post('/api/auth/reset', { token: tok, password: 'brand-new-password' }).status, 200);
  assert.equal(a.post('/api/auth/reset', { token: tok, password: 'another-new-password' }).status, 400, 'single use');
  assert.equal(a.post('/api/auth/login', { email: 'mom-cohen@x.test', password: 'brand-new-password' }).status, 200);
  for (let i = 0; i < 9; i++) a.post('/api/auth/login', { email: 'brute@x.test', password: 'wrong-password-1' });
  assert.equal(a.post('/api/auth/login', { email: 'brute@x.test', password: 'wrong-password-1' }).status, 429);
  void f;
});

test('NEGATIVE: tampered / wrong-audience tokens are rejected; app token cannot call admin', () => {
  const fx = mkApp();
  const f = family(fx);
  assert.equal(api(fx).get('/api/me').status, 401);
  assert.equal(api(fx, f.tokens.mom + 'x').get('/api/me').status, 401);
  assert.equal(api(fx, f.tokens.mom).get('/admin-api/overview').status, 401);
  const op = operator(fx);
  assert.equal(op.get('/admin-api/overview').status, 200);
  assert.equal(api(fx, 'x').get('/admin-api/overview').status, 401);
  void T0; void DAY;
});
