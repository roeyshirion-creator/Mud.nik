// Synthetic demo data for local screenshots/dev ONLY. Goes through the real API; never run against production data.
import { rmSync, writeFileSync } from 'node:fs';
import { openDb, q } from './db.ts';
import { createApp } from './app.ts';
import { hashPassword, newTotpSecret, uid } from './security.ts';

const path = process.env.HOMI_DB ?? 'demo.db';
for (const f of [path, path + '-wal', path + '-shm']) rmSync(f, { force: true });
const db = openDb(path);
const app = createApp({ db, secret: process.env.HOMI_SECRET ?? 'demo-secret-demo-secret' });
const totpSecret = newTotpSecret();
q.run(db, `INSERT INTO operators(id,email,pw_hash,totp_secret,created_at) VALUES(?,?,?,?,?)`, uid(), 'operator@demo.test', hashPassword('operator-demo-pass'), totpSecret, Date.now());
const PW = 'demo-password-123';
const call = (m: string, u: string, b?: unknown, h: Record<string, string> = {}) => { const r = app.handle(m, u, b, h); if (r.status >= 400) throw new Error(`${m} ${u} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body as any; };
const birth = (age: number) => ({ year: new Date().getFullYear() - age - 1, month: 1 });
const opTok = () => { const l = call('POST', '/admin-api/login', { email: 'operator@demo.test', password: 'operator-demo-pass' }); return call('POST', '/admin-api/mfa', { mfaToken: l.mfaToken, code: require_totp(totpSecret) }).token as string; };
import { totp } from './security.ts';
function require_totp(s: string) { return totp(s, Date.now()); }
const op = { authorization: 'Bearer ' + opTok() };
const pay = (hid: string, ref: string) => call('POST', `/admin-api/households/${hid}/payments`, { amountAgorot: 1000, currency: 'ILS', reference: ref, receivedAt: Date.now() }, op);

function makeFamily(username: string, names: [string, string, string], emails: [string, string, string]) {
  const h = call('POST', '/admin-api/households', { username, guardianContact: `${emails[0]}` }, op);
  const mom = call('POST', '/api/auth/register', { invite: h.ownerInvitation, email: emails[0], password: PW, displayName: names[0], birth: birth(41) });
  return { hid: h.id as string, mom, names, emails };
}
const fam = makeFamily('cohen', ['Dana', 'Roi', 'Itai'], ['dana@demo.test', 'roi@demo.test', 'itai@demo.test']);
pay(fam.hid, 'BIT-DEMO-0001');
const H = (t: string) => ({ authorization: 'Bearer ' + t, 'x-household': fam.hid });
const inv = (role: string) => call('POST', '/api/invitations', { role }, H(fam.mom.token)).token;
const roi = call('POST', '/api/auth/register', { invite: inv('teen'), email: fam.emails[1], password: PW, displayName: fam.names[1], birth: birth(15) });
const itai = call('POST', '/api/auth/register', { invite: inv('child'), email: fam.emails[2], password: PW, displayName: fam.names[2], birth: birth(9) });
const uidOf = (t: string) => call('GET', '/api/me', undefined, H(t)).user.id as string;
const ids = { mom: uidOf(fam.mom.token), roi: uidOf(roi.token), itai: uidOf(itai.token) };
const M = H(fam.mom.token), R = H(roi.token), I = H(itai.token);
const day = 86400000, at = (d: number, h: number) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.getTime(); };
const t1 = call('POST', '/api/tasks', { title: 'Load the dishwasher', description: 'Rinse plates first. Pots go by hand.', assigneeId: ids.itai, points: 20, dueAt: at(0, 19) }, M).id;
call('POST', '/api/tasks', { title: 'Feed the dog', assigneeId: ids.roi, points: 10, dueAt: at(0, 18), recurrence: { freq: 'daily', time: '18:00' } }, M);
call('POST', '/api/tasks', { title: 'Take out the recycling', points: 15, dueAt: at(1, 10) }, M);
call('POST', '/api/tasks', { title: 'Water the plants', points: 8, dueAt: at(2, 9) }, M);
const t5 = call('POST', '/api/tasks', { title: 'Tidy your room', assigneeId: ids.roi, points: 30, proofRequired: false }, M).id;
const t6 = call('POST', '/api/tasks', { title: 'Wipe the kitchen counters', assigneeId: ids.itai, points: 12 }, M).id;
call('POST', `/api/tasks/${t5}/complete`, { note: 'Done, bed made too' }, R);
call('POST', `/api/tasks/${t6}/complete`, { note: 'All wiped' }, I);
const done = call('POST', '/api/tasks', { title: 'Fold the laundry', assigneeId: ids.itai, points: 25 }, M).id;
call('POST', `/api/tasks/${done}/complete`, {}, I); call('POST', `/api/tasks/${done}/approve`, {}, M);
call('POST', `/api/tasks/${t6}/approve`, {}, M);
call('PUT', '/api/prefs', { competition: true }, R); call('PUT', '/api/prefs', { competition: true }, I);
call('POST', '/api/rewards', { title: 'Pick the movie for family night', cost: 20 }, M);
call('POST', '/api/rewards', { title: 'An extra 30 minutes of game time', cost: 60 }, M);
call('POST', '/api/rewards/propose', { title: 'Ice cream outing', suggestedCost: 80 }, I);
call('POST', '/api/coupons', { recipientId: ids.itai, kind: 'task_transfer', title: 'I will do one of your chores', terms: 'Once, any day this week', expiresAt: Date.now() + 10 * day }, R);
const conv = call('GET', '/api/conversations', undefined, M).conversations[0].id;
call('POST', '/api/messages', { conversationId: conv, body: 'Dinner at 7 tonight, who wants to help cook?', clientId: 'demo-msg-0001' }, M);
call('POST', '/api/messages', { conversationId: conv, body: 'I can chop vegetables!', clientId: 'demo-msg-0002' }, I);
call('POST', '/api/messages', { conversationId: conv, body: 'I will set the table', clientId: 'demo-msg-0003' }, R);
call('POST', '/api/events', { title: 'Family dinner', startsAt: at(0, 19), endsAt: at(0, 21) }, M);
call('POST', '/api/events', { title: 'Grandma visits', startsAt: at(3, 0), endsAt: at(3, 23), allDay: true }, M);
call('POST', '/api/shopping', { text: 'Milk', qty: 2 }, M); call('POST', '/api/shopping', { text: 'Bread' }, M);
void t1;

// Second household: paid period ended (S09)  /  third: awaiting payment (S07)
const lapsed = makeFamily('levi', ['Noa', 'x', 'y'], ['noa@demo.test', 'x', 'y']); pay(lapsed.hid, 'BIT-DEMO-0002');
q.run(db, `UPDATE households SET paid_through=? WHERE id=?`, Date.now() - 3 * day, lapsed.hid);
const fresh = makeFamily('azulay', ['Gal', 'x', 'y'], ['gal@demo.test', 'x', 'y']);
writeFileSync(path + '.json', JSON.stringify({ totpSecret, password: PW, households: { cohen: fam.hid, levi: lapsed.hid, azulay: fresh.hid }, emails: { dana: 'dana@demo.test', roi: 'roi@demo.test', itai: 'itai@demo.test', noa: 'noa@demo.test', gal: 'gal@demo.test' }, taskPending: t5, conv }));
console.log('demo ready:', path);
