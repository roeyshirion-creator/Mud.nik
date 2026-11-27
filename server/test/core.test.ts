import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkApp, api, body, family, q, T0, DAY } from './helpers.ts';
import { nextOccurrences, addMonthLocal, zonedToUtc } from '../src/time.ts';

const mk = (f: any, extra: any = {}) => body(f.mom.post('/api/tasks', { title: 'Take out trash', points: 20, ...extra })).id as string;
const pts = (f: any, who: 'roi' | 'itai' | 'mom') => body(f[who].get('/api/points'));

test('E2E: assign -> complete -> approve awards XP exactly once', () => {
  const f = family(mkApp());
  const id = mk(f, { assigneeId: f.ids.itai });
  assert.equal(f.itai.post(`/api/tasks/${id}/complete`, { note: 'done' }).status, 200);
  assert.equal(body(f.itai.get(`/api/tasks/${id}`)).task.status, 'submitted', 'submission != approval');
  assert.equal(pts(f, 'itai').spendable, 0);
  assert.equal(f.mom.post(`/api/tasks/${id}/approve`).status, 200);
  assert.equal(f.mom.post(`/api/tasks/${id}/approve`).status, 409, 'double approval rejected');
  assert.deepEqual({ l: pts(f, 'itai').lifetime, w: pts(f, 'itai').weekly, s: pts(f, 'itai').spendable }, { l: 20, w: 20, s: 20 });
});

test('NEGATIVE: self-approval, child approving, wrong assignee, cross-role actions are rejected', () => {
  const f = family(mkApp());
  const id = mk(f, { assigneeId: f.ids.roi });
  assert.equal(f.itai.post(`/api/tasks/${id}/complete`).status, 403, 'not the assignee');
  assert.equal(f.roi.post(`/api/tasks/${id}/complete`).status, 200);
  assert.equal(f.roi.post(`/api/tasks/${id}/approve`).status, 403, 'teen cannot self-approve');
  assert.equal(f.itai.post(`/api/tasks/${id}/approve`).status, 403);
  assert.equal(f.itai.post('/api/tasks', { title: 'x' }).status, 403);
  assert.equal(f.roi.get('/api/tasks?scope=approvals').status, 403);
  assert.equal(f.itai.post(`/api/tasks/${id}/reject`, { reason: 'nope' }).status, 403);
});

test('reject keeps original submission, requires constructive reason, resubmit then approve awards once', () => {
  const f = family(mkApp());
  const id = mk(f, { assigneeId: f.itai });
  f.mom.post('/api/tasks', {});
  const t2 = mk(f, { assigneeId: f.ids.itai });
  f.itai.post(`/api/tasks/${t2}/complete`, { note: 'first try' });
  assert.equal(f.mom.post(`/api/tasks/${t2}/reject`, {}).status, 400, 'reason required');
  assert.equal(f.mom.post(`/api/tasks/${t2}/reject`, { reason: 'Please also wipe the counters' }).status, 200);
  const hist = body(f.itai.get(`/api/tasks/${t2}`)).events.map((e: any) => e.kind + ':' + (e.note ?? ''));
  assert.ok(hist.includes('submitted:first try'), 'original submission preserved');
  assert.equal(pts(f, 'itai').spendable, 0, 'no penalty, no award');
  f.itai.post(`/api/tasks/${t2}/complete`, { note: 'counters done' });
  f.mom.post(`/api/tasks/${t2}/approve`);
  assert.equal(pts(f, 'itai').spendable, 20);
  void id;
});

test('CONCURRENCY: two siblings claim the same open task - exactly one wins, other gets clear 409', () => {
  const f = family(mkApp());
  const id = mk(f);
  const a = f.roi.post(`/api/tasks/${id}/claim`), b = f.itai.post(`/api/tasks/${id}/claim`);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(body(a.status === 409 ? a : b).error.code, 'already_claimed');
  const t = body(f.mom.get(`/api/tasks/${id}`)).task;
  assert.equal(t.assigneeId, a.status === 200 ? f.ids.roi : f.ids.itai);
});

test('"I already did it" on an open task credits the completer once', () => {
  const f = family(mkApp());
  const id = mk(f);
  assert.equal(f.itai.post(`/api/tasks/${id}/complete`).status, 200);
  assert.equal(f.itai.post(`/api/tasks/${id}/complete`).status, 200, 'idempotent retry');
  assert.equal(f.roi.post(`/api/tasks/${id}/claim`).status, 409, 'cannot claim a finished task');
  f.mom.post(`/api/tasks/${id}/approve`);
  assert.equal(pts(f, 'itai').spendable, 20);
  assert.equal(pts(f, 'roi').spendable, 0);
});

test('guardian-completed chore is auto-approved (no self-approval deadlock) and awards once', () => {
  const f = family(mkApp());
  const id = mk(f, { assigneeId: f.ids.mom });
  f.mom.post(`/api/tasks/${id}/complete`); f.mom.post(`/api/tasks/${id}/complete`);
  assert.equal(pts(f, 'mom').spendable, 20);
});

test('proof required; category cannot be basic care; points bounded', () => {
  const f = family(mkApp());
  const id = mk(f, { assigneeId: f.ids.itai, proofRequired: true });
  assert.equal(f.itai.post(`/api/tasks/${id}/complete`, {}).status, 422);
  assert.equal(f.itai.post(`/api/tasks/${id}/complete`, { proofRef: 'media/abc' }).status, 200);
  assert.equal(f.mom.post('/api/tasks', { title: 'Eat dinner', category: 'meals', points: 5 }).status, 400);
  assert.equal(f.mom.post('/api/tasks', { title: 'x', points: 5000 }).status, 400);
});

test('help request notifies guardians without reassigning', () => {
  const f = family(mkApp());
  const id = mk(f, { assigneeId: f.ids.itai });
  assert.equal(f.roi.post(`/api/tasks/${id}/help`, {}).status, 403);
  assert.equal(f.itai.post(`/api/tasks/${id}/help`, { reason: 'groceries are heavy' }).status, 201);
  assert.equal(body(f.itai.get(`/api/tasks/${id}`)).task.assigneeId, f.ids.itai);
  assert.ok(body(f.mom.get('/api/notifications')).notifications.some((n: any) => n.title === 'help_requested'));
});

test('ledger is append-only; spending never lowers lifetime/weekly; redeem is idempotent and never double-charges', () => {
  const fx = mkApp(); const f = family(fx);
  const id = mk(f, { assigneeId: f.ids.itai, points: 150 });
  f.itai.post(`/api/tasks/${id}/complete`); f.mom.post(`/api/tasks/${id}/approve`);
  const rw = body(f.mom.post('/api/rewards', { title: 'Movie night pick', cost: 100 })).id;
  assert.equal(f.itai.post(`/api/rewards/${rw}/redeem`).status, 400, 'idempotency key required');
  const k = { 'idempotency-key': 'retry-key-0001' };
  const r1 = f.itai.post(`/api/rewards/${rw}/redeem`, {}, k), r2 = f.itai.post(`/api/rewards/${rw}/redeem`, {}, k);
  assert.equal(r1.status, 201); assert.equal(body(r2).idempotent, true);
  const p = pts(f, 'itai');
  assert.deepEqual({ l: p.lifetime, w: p.weekly, s: p.spendable }, { l: 150, w: 150, s: 50 });
  assert.equal(f.itai.post(`/api/rewards/${rw}/redeem`, {}, { 'idempotency-key': 'another-key-02' }).status, 409, 'insufficient points');
  assert.equal(q.get(fx.app.ctx.db, `SELECT COUNT(*) c FROM redemptions`)!.c, 1);
  assert.throws(() => q.run(fx.app.ctx.db, `UPDATE xp_ledger SET amount=999`), /immutable/);
  // cancel before delivery refunds exactly once
  const rid = body(r1).redemptionId;
  assert.equal(f.itai.post(`/api/redemptions/${rid}/fulfill`, { status: 'cancelled' }).status, 403);
  assert.equal(f.mom.post(`/api/redemptions/${rid}/fulfill`, { status: 'cancelled' }).status, 200);
  assert.equal(f.mom.post(`/api/redemptions/${rid}/fulfill`, { status: 'cancelled' }).status, 409);
  assert.equal(pts(f, 'itai').spendable, 150);
});

test('child reward proposal: guardian sets final price or declines privately', () => {
  const f = family(mkApp());
  const id = body(f.itai.post('/api/rewards/propose', { title: 'Choose the movie', suggestedCost: 10 })).id;
  assert.equal(f.itai.post(`/api/rewards/${id}/review`, { decision: 'approve' }).status, 403);
  assert.equal(body(f.roi.get('/api/rewards')).proposals.length, 0, 'siblings do not see each other\'s proposals');
  assert.equal(f.mom.post(`/api/rewards/${id}/review`, { decision: 'approve', cost: 80 }).status, 200);
  assert.equal(body(f.itai.get('/api/rewards')).catalog[0].cost, 80);
});

test('coupons: voluntary accept/decline, transfer reassigns task, chain of custody, expiry at request time', () => {
  const fx = mkApp(); const f = family(fx);
  const exp = T0 + 5 * DAY;
  const cp = body(f.itai.post('/api/coupons', { recipientId: f.ids.roi, kind: 'task_transfer', title: "I'll do one chore", expiresAt: exp })).id;
  const task = mk(f, { assigneeId: f.ids.roi });
  assert.equal(f.roi.post(`/api/coupons/${cp}/redeem`, { taskId: task }).status, 409, 'must accept first');
  assert.equal(f.itai.post(`/api/coupons/${cp}/accept`).status, 409, 'issuer cannot accept own gift');
  assert.equal(f.roi.post(`/api/coupons/${cp}/accept`).status, 200);
  assert.equal(f.roi.post(`/api/coupons/${cp}/redeem`, { taskId: task }).status, 200);
  assert.equal(body(f.mom.get(`/api/tasks/${task}`)).task.assigneeId, f.ids.itai);
  assert.equal(f.roi.post(`/api/coupons/${cp}/redeem`, { taskId: task }).status, 409, 'single use');
  assert.deepEqual(body(f.roi.get(`/api/coupons/${cp}`)).chain.map((c: any) => c.action), ['offered', 'accepted', 'redeemed']);
  // decline carries no penalty
  const c2 = body(f.itai.post('/api/coupons', { recipientId: f.ids.roi, kind: 'custom', title: 'Back rub', expiresAt: exp })).id;
  assert.equal(f.roi.post(`/api/coupons/${c2}/decline`).status, 200);
});
test('coupons: expiry rejects redemption; guardian can disable child coupon creation; no stranger recipients', () => {
  const fx = mkApp(); const f = family(fx);
  const exp = T0 + 1 * DAY;
  const c = body(f.roi.post('/api/coupons', { recipientId: f.ids.itai, kind: 'custom', title: 'x', expiresAt: exp })).id;
  f.itai.post(`/api/coupons/${c}/accept`);
  fx.clock.t = exp + 1000;
  assert.equal(f.itai.post(`/api/coupons/${c}/redeem`).status, 409);
  assert.equal(body(f.itai.post(`/api/coupons/${c}/redeem`)).error.code, 'coupon_expired');
  f.mom.patch('/api/members/' + f.ids.itai, { canCreateCoupons: false });
  assert.equal(f.itai.post('/api/coupons', { recipientId: f.ids.roi, kind: 'custom', title: 'x', expiresAt: fx.clock.t + DAY }).status, 403);
  assert.equal(f.roi.post('/api/coupons', { recipientId: 'someone-outside', kind: 'custom', title: 'x', expiresAt: fx.clock.t + DAY }).status, 400);
});

test('chat: participants only, idempotent send, unread counts, no bodies in notifications, DM guardian switch', () => {
  const fx = mkApp(); const f = family(fx);
  const fam = body(f.mom.get('/api/conversations')).conversations[0].id;
  const send = (who: any, text: string, cid: string, conv = fam) => who.post('/api/messages', { conversationId: conv, body: text, clientId: cid });
  assert.equal(send(f.mom, 'Dinner at 7', 'cid-00000001').status, 201);
  assert.equal(body(send(f.mom, 'Dinner at 7', 'cid-00000001')).deduplicated, true);
  assert.equal(body(f.itai.get('/api/messages?conversationId=' + fam)).messages.length, 1);
  assert.equal(body(f.itai.get('/api/conversations')).conversations[0].unread, 1);
  f.itai.post(`/api/conversations/${fam}/read`);
  assert.equal(body(f.itai.get('/api/conversations')).conversations[0].unread, 0);
  assert.ok(!JSON.stringify(body(f.itai.get('/api/notifications'))).includes('Dinner'));
  const dm = body(f.roi.post('/api/conversations/direct', { userId: f.ids.itai })).id;
  send(f.roi, 'secret from sibling', 'cid-00000002', dm);
  const mom = f.mom.get('/api/messages?conversationId=' + dm);
  assert.equal(mom.status, 404, 'guardians are not silent participants of private threads');
  assert.equal(f.roi.post('/api/conversations/direct', { userId: 'stranger' }).status, 400);
  f.mom.patch('/api/members/' + f.ids.itai, { canDm: false });
  assert.equal(f.roi.post('/api/conversations/direct', { userId: f.ids.itai }).status, 403);
  const other = family(fx, 'other');
  assert.equal(other.mom.get('/api/messages?conversationId=' + fam).status, 404, 'cross-tenant conversation');
  assert.equal(other.mom.post('/api/messages', { conversationId: fam, body: 'hi', clientId: 'cid-00000003' }).status, 404);
});

test('calendar, rsvp and shopping list are household scoped', () => {
  const fx = mkApp(); const f = family(fx); const other = family(fx, 'other');
  const ev = body(f.mom.post('/api/events', { title: 'Family dinner', startsAt: T0 + DAY, endsAt: T0 + DAY + 3600_000 })).id;
  assert.equal(f.roi.post(`/api/events/${ev}/rsvp`, { status: 'going' }).status, 200);
  assert.equal(body(f.roi.get('/api/events')).events[0].myRsvp, 'going');
  assert.equal(other.mom.post(`/api/events/${ev}/rsvp`, { status: 'going' }).status, 404);
  assert.equal(body(other.mom.get('/api/events')).events.length, 0);
  assert.equal(f.mom.post('/api/events', { title: 'bad', startsAt: 10, endsAt: 5 }).status, 400);
  const it = body(f.roi.post('/api/shopping', { text: 'Milk', qty: 2 })).id;
  assert.equal(f.itai.post(`/api/shopping/${it}/check`, { checked: true }).status, 200);
  assert.equal(body(f.mom.get('/api/shopping')).items[0].checked, true);
  assert.equal(other.mom.post(`/api/shopping/${it}/check`, { checked: false }).status, 404);
});

test('competition: opt-in only, positive framing, archive on close, ties share the win, no reset of lifetime', () => {
  const fx = mkApp(); const f = family(fx);
  const done = (who: any, id: string, pts: number) => { const t = mk(f, { assigneeId: id, points: pts }); who.post(`/api/tasks/${t}/complete`); f.mom.post(`/api/tasks/${t}/approve`); };
  done(f.roi, f.ids.roi, 30); done(f.itai, f.ids.itai, 30);
  assert.equal(body(f.roi.get('/api/leaderboard')).ranking, undefined, 'not opted in -> no rankings shown');
  f.roi.put('/api/prefs', { competition: true }); f.itai.put('/api/prefs', { competition: true });
  const lb = body(f.roi.get('/api/leaderboard'));
  assert.equal(lb.ranking.length, 2);
  assert.ok(!JSON.stringify(lb).match(/behind|lose|last/i));
  assert.equal(body(f.mom.get('/api/leaderboard')).ranking, undefined, 'guardian not opted in');
  // close the week: advance into next week (membership still valid: refresh payment)
  fx.clock.t += 5 * DAY; // Mon 30 Nov
  assert.equal(fx.app.runJobs().weeks, 1);
  assert.equal(fx.app.runJobs().weeks, 0, 'idempotent');
  const arch = body(f.itai.get('/api/competition/archive')).weeks[0];
  assert.equal(arch.results.winners.length, 2, 'tie shares');
  assert.equal(pts(f, 'itai').lifetime, 30);
});

test('recurrence: DST-safe next occurrences; lapse never back-fills; missed ones skipped', () => {
  const tz = 'Asia/Jerusalem';
  // Israel DST ends Sun 25 Oct 2026 at 02:00 local: 08:00 local is 05:00Z before and 06:00Z from that day on
  const after = Date.UTC(2026, 9, 23, 12);
  const occ = nextOccurrences({ freq: 'daily', time: '08:00' }, after, tz, 4).map((t) => new Date(t).toISOString());
  assert.deepEqual(occ, ['2026-10-24T05:00:00.000Z', '2026-10-25T06:00:00.000Z', '2026-10-26T06:00:00.000Z', '2026-10-27T06:00:00.000Z']);
  assert.equal(new Date(addMonthLocal(Date.UTC(2026, 0, 31, 10), tz)).toISOString(), '2026-02-28T10:00:00.000Z');
  assert.equal(zonedToUtc({ y: 2026, m: 7, d: 1, h: 8, mi: 0, s: 0 }, tz), Date.UTC(2026, 6, 1, 5));
  const wk = nextOccurrences({ freq: 'weekly', byWeekday: [0, 3], time: '18:30' }, Date.UTC(2026, 10, 25, 20), tz, 3);
  assert.equal(wk.length, 3);
  const fx = mkApp(); const f = family(fx);
  const id = mk(f, { assigneeId: f.ids.itai, points: 5, recurrence: { freq: 'daily', time: '08:00' } });
  assert.ok(body(f.mom.get(`/api/tasks/${id}`)).task.dueAt > T0);
  fx.clock.t += 3 * DAY; // paid_through is +30d, three days missed
  assert.equal(fx.app.runJobs().recurring, 1);
  const n = q.get(fx.app.ctx.db, `SELECT COUNT(*) c FROM tasks WHERE series_id=?`, id)!.c;
  assert.equal(n, 2, 'one new occurrence, missed days are not back-filled');
  fx.clock.t += 40 * DAY; // membership lapsed
  assert.equal(fx.app.runJobs().recurring, 0, 'nothing generated while lapsed');
});

test('privacy: export is own data only; account deletion needs password; legal docs are marked draft', () => {
  const fx = mkApp(); const f = family(fx);
  const conv = body(f.itai.get('/api/conversations')).conversations[0].id;
  f.mom.post('/api/messages', { conversationId: conv, body: 'mom secret', clientId: 'cid-aaaa0001' });
  f.itai.post('/api/messages', { conversationId: conv, body: 'itai msg', clientId: 'cid-aaaa0002' });
  const ex = JSON.stringify(body(f.itai.get('/api/privacy/export')));
  assert.ok(ex.includes('itai msg') && !ex.includes('mom secret'));
  assert.equal(f.itai.post('/api/privacy/delete-account', { password: 'wrong-wrong-wrong' }).status, 403);
  assert.equal(f.itai.post('/api/privacy/delete-account', { password: 'correct-horse-battery' }).status, 200);
  assert.equal(f.itai.get('/api/me').status, 401);
  assert.equal(body(api(fx).get('/api/legal/terms')).status, 'DRAFT_REQUIRES_QUALIFIED_LEGAL_REVIEW');
  assert.equal(f.mom.post('/api/privacy/delete-account', { password: 'correct-horse-battery' }).status, 409, 'owner with members must hand over first');
});

test('malformed input never 500s and never leaks internals', () => {
  const f = family(mkApp());
  for (const b of [{}, { title: 5 }, { title: 'x', points: 'many' }, { title: 'x', dueAt: 'tomorrow' }, null]) assert.equal(f.mom.post('/api/tasks', b as any).status, 400);
  assert.equal(f.mom.get('/api/nope').status, 404);
  assert.equal(JSON.stringify(f.mom.post('/api/tasks', { title: '' }).body).includes('at '), false);
});
