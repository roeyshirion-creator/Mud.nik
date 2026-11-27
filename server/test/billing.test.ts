import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkApp, api, body, operator, register, family, payFor, q, T0, DAY } from './helpers.ts';
import { totp } from '../src/security.ts';

test('operator: password alone is not enough; MFA required; wrong code denied and audited', () => {
  const fx = mkApp();
  const a = api(fx);
  const l = a.post('/admin-api/login', { email: 'op@homi.test', password: 'operator-pass-123' });
  assert.equal(api(fx, body(l).mfaToken).get('/admin-api/overview').status, 401, 'mfa token is not a session');
  assert.equal(a.post('/admin-api/mfa', { mfaToken: body(l).mfaToken, code: '000000' }).status, 401);
  assert.equal(a.post('/admin-api/login', { email: 'op@homi.test', password: 'nope-nope-nope' }).status, 401);
  assert.equal(a.post('/admin-api/mfa', { mfaToken: body(l).mfaToken, code: totp(fx.totpSecret, fx.clock.t) }).status, 200);
  assert.ok(q.get(fx.app.ctx.db, `SELECT 1 FROM audit_log WHERE action='admin.mfa' AND outcome='denied'`));
});

test('payment: pending household has no access until verified; request never grants access', () => {
  const fx = mkApp();
  const op = operator(fx);
  const c = body(op.post('/admin-api/households', { username: 'azulay', guardianContact: 'g@x.z' }));
  const mom = body(register(fx, c.ownerInvitation, 'mom@x.test', 38));
  const m = api(fx, mom.token, c.id);
  assert.equal(m.get('/api/tasks').status, 402);
  assert.equal(body(m.get('/api/tasks')).error.reason, 'pending_payment');
  assert.equal(m.post('/api/billing/request', { reference: 'BIT-123456' }).status, 201);
  assert.equal(m.get('/api/tasks').status, 402, 'request alone grants nothing');
  assert.equal(m.post('/api/billing/request', { reference: 'BIT-123457' }).status, 409);
  assert.equal(body(m.get('/api/billing/status')).entitlement, 'pending_payment');
  assert.equal(payFor(fx, c.id, 'BIT-123456').status, 200);
  assert.equal(m.get('/api/tasks?scope=mine').status, 200);
});

test('payment: extends from max(now, paid_through) by one calendar month, no backdated debt', () => {
  const fx = mkApp();
  const f = family(fx);
  const h1 = q.get(fx.app.ctx.db, `SELECT paid_through p FROM households WHERE id=?`, f.hid)!.p;
  assert.equal(new Date(h1).toISOString(), '2026-12-25T09:00:00.000Z'); // Nov 25 09:00Z -> Dec 25 09:00Z (Israel is UTC+2 both dates)
  // early renewal keeps remaining time
  fx.clock.t += 10 * DAY;
  payFor(fx, f.hid, 'BIT-early');
  assert.equal(new Date(q.get(fx.app.ctx.db, `SELECT paid_through p FROM households WHERE id=?`, f.hid)!.p).toISOString(), '2027-01-25T09:00:00.000Z');
  // lapsed renewal starts from now, not from the old end date
  fx.clock.t = Date.UTC(2027, 4, 1, 9);
  payFor(fx, f.hid, 'BIT-late');
  assert.equal(new Date(q.get(fx.app.ctx.db, `SELECT paid_through p FROM households WHERE id=?`, f.hid)!.p).toISOString(), '2027-06-01T09:00:00.000Z');
});

test('payment: duplicate reference, wrong amount, wrong currency rejected; receipts immutable', () => {
  const fx = mkApp();
  const f = family(fx);
  const op = f.op;
  assert.equal(op.post(`/admin-api/households/${f.hid}/payments`, { amountAgorot: 1000, currency: 'ILS', reference: 'BIT-cohen-1', receivedAt: T0 }).status, 409);
  assert.equal(op.post(`/admin-api/households/${f.hid}/payments`, { amountAgorot: 999, currency: 'ILS', reference: 'BIT-x1', receivedAt: T0 }).status, 400);
  assert.equal(op.post(`/admin-api/households/${f.hid}/payments`, { amountAgorot: 1000, currency: 'USD', reference: 'BIT-x2', receivedAt: T0 }).status, 400);
  assert.throws(() => q.run(fx.app.ctx.db, `UPDATE payments SET amount_agorot=5`), /immutable_record/);
  assert.throws(() => q.run(fx.app.ctx.db, `DELETE FROM payments`), /immutable_record/);
  assert.equal(op.post(`/admin-api/households/${f.hid}/refund`, { amountAgorot: 1000, reference: 'RF-1', reason: 'customer request' }).status, 201);
  assert.equal(body(op.get('/admin-api/revenue')).netAgorot, 0);
});

test('ENTITLEMENT: expiry enforced at request time on paid routes; billing/privacy/support stay available', () => {
  const fx = mkApp();
  const f = family(fx);
  assert.equal(f.itai.get('/api/tasks?scope=mine').status, 200);
  fx.clock.t += 31 * DAY; // no scheduled job ran; sessions (14d) also lapsed, so sign in again
  const again = (e: string) => api(fx, body(api(fx).post('/api/auth/login', { email: e, password: 'correct-horse-battery' })).token, f.hid);
  const mom = again('mom-cohen@x.test'), itai = again('itai-cohen@x.test');
  assert.equal(f.itai.get('/api/me').status, 401, 'expired session token rejected');
  for (const who of [mom, itai]) {
    assert.equal(who.get('/api/tasks?scope=mine').status, 402);
    assert.equal(who.get('/api/conversations').status, 402);
    assert.equal(who.post('/api/messages', { conversationId: 'x', body: 'hi', clientId: 'abcdefgh' }).status, 402);
    assert.equal(who.get('/api/billing/status').status, 200);
    assert.equal(who.get('/api/privacy/export').status, 200);
    assert.equal(who.post('/api/support', { category: 'other', description: 'cannot access' }).status, 201);
  }
  assert.equal(body(itai.get('/api/billing/status')).guardianOnlyRenewal, true);
  assert.equal(itai.post('/api/billing/request', { reference: 'BIT-99999' }).status, 403, 'child cannot pay');
  assert.equal(mom.post('/api/billing/request', { reference: 'BIT-99999' }).status, 201);
  payFor(fx, f.hid, 'BIT-renew');
  assert.equal(itai.get('/api/tasks?scope=mine').status, 200, 'same household id restored on renewal');
});

test('ENTITLEMENT: manual suspension overrides paid_through, payment cannot lift it, restore validates period', () => {
  const fx = mkApp();
  const f = family(fx);
  assert.equal(f.op.post(`/admin-api/households/${f.hid}/suspend`, { reason: 'abuse report' }).status, 200);
  assert.equal(f.mom.get('/api/tasks').status, 402);
  assert.equal(body(f.mom.get('/api/tasks')).error.reason, 'suspended');
  payFor(fx, f.hid, 'BIT-while-suspended');
  assert.equal(f.mom.get('/api/tasks').status, 402, 'still suspended');
  assert.equal(f.op.post(`/admin-api/households/${f.hid}/restore`).status, 200);
  assert.equal(f.mom.get('/api/tasks').status, 200);
});

test('NEGATIVE: cross-tenant - guessing another family id/task id/header yields 404 and leaks nothing', () => {
  const fx = mkApp();
  const a = family(fx, 'alpha'), b = family(fx, 'beta');
  const t = body(a.mom.post('/api/tasks', { title: 'Secret chore', points: 10 })).id;
  assert.equal(b.mom.get('/api/tasks/' + t).status, 404);
  assert.equal(b.mom.post(`/api/tasks/${t}/claim`).status, 404);
  assert.equal(b.mom.post(`/api/tasks/${t}/approve`).status, 404);
  // forged household header
  const evil = api(fx, a.tokens.mom, b.hid);
  assert.equal(evil.get('/api/tasks').status, 404);
  assert.equal(evil.get('/api/household').status, 404);
  // lists never contain other families' rows
  body(b.mom.post('/api/tasks', { title: 'Beta only' }));
  assert.deepEqual(body(a.mom.get('/api/tasks?scope=household')).tasks.map((x: any) => x.title), ['Secret chore']);
  // assignee must belong to the same household
  assert.equal(b.mom.post('/api/tasks', { title: 'x', assigneeId: a.ids.itai }).status, 400);
});

test('OPERATOR PRIVACY: admin detail exposes billing facts only - no chats, tasks, birthdates', () => {
  const fx = mkApp();
  const f = family(fx);
  const conv = body(f.itai.get('/api/conversations')).conversations[0].id;
  f.itai.post('/api/messages', { conversationId: conv, body: 'my private secret', clientId: 'client-aaa1' });
  const detail = JSON.stringify(body(f.op.get(`/admin-api/households/${f.hid}`)));
  assert.ok(!detail.includes('private secret'));
  assert.ok(!/birth|message|body/i.test(detail));
  const list = body(f.op.get('/admin-api/households?q=coh')).households[0];
  assert.deepEqual(Object.keys(list).sort(), ['guardianContact', 'id', 'memberCount', 'paidThrough', 'status', 'username']);
  assert.equal(list.memberCount, 3);
});

test('rename: atomic, household_id immutable, old name reserved as alias, uniqueness enforced', () => {
  const fx = mkApp();
  const a = family(fx, 'alpha'), b = family(fx, 'beta');
  assert.equal(a.op.post(`/admin-api/households/${a.hid}/rename`, { username: 'beta' }).status, 409);
  assert.equal(a.op.post(`/admin-api/households/${a.hid}/rename`, { username: 'alpha-new' }).status, 200);
  assert.equal(a.op.post(`/admin-api/households/${b.hid}/rename`, { username: 'alpha' }).status, 409, 'old name is a reserved alias');
  assert.equal(a.mom.get('/api/household').status, 200);
  assert.equal(body(a.mom.get('/api/household')).username, 'alpha-new');
});

test('deletion: needs reauth + typed confirmation; purges personal data, keeps receipts and audit', () => {
  const fx = mkApp();
  const f = family(fx);
  f.mom.post('/api/tasks', { title: 'x', points: 5 });
  assert.equal(f.op.post(`/admin-api/households/${f.hid}/deletion`, { password: 'wrong-wrong-wrong', confirmUsername: 'cohen' }).status, 403);
  assert.equal(f.op.post(`/admin-api/households/${f.hid}/deletion`, { password: 'operator-pass-123', confirmUsername: 'nope' }).status, 400);
  assert.equal(f.op.post(`/admin-api/households/${f.hid}/deletion`, { password: 'operator-pass-123', confirmUsername: 'cohen' }).status, 201);
  assert.equal(fx.app.runJobs().deletions, 0, 'not before the delay');
  fx.clock.t += 8 * DAY;
  assert.equal(fx.app.runJobs().deletions, 1);
  const c = (s: string) => q.get(fx.app.ctx.db, s)!.c;
  assert.equal(c(`SELECT COUNT(*) c FROM tasks`), 0);
  assert.equal(c(`SELECT COUNT(*) c FROM memberships`), 0);
  assert.equal(c(`SELECT COUNT(*) c FROM payments`), 1, 'financial record retained');
  assert.ok(c(`SELECT COUNT(*) c FROM audit_log`) > 0);
  assert.equal(f.mom.get('/api/me').status, 401, 'users anonymized');
});
