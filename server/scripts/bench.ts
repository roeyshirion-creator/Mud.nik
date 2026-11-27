// In-process micro-benchmark (NOT a load test): single SQLite connection, no network, no concurrency.
// Synthetic data only. Usage: node server/scripts/bench.ts
import { openDb, q } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { signToken, uid } from '../src/security.ts';

const H = 2500, PER = 4; // 10,000 users in 2,500 households
const db = openDb(); const now = Date.now(); const secret = 'bench-secret-bench-secret';
const app = createApp({ db, secret, now: () => now });
const t0 = performance.now();
db.exec('BEGIN');
const fams: { hid: string; users: string[] }[] = [];
for (let h = 0; h < H; h++) {
  const hid = uid(); q.run(db, `INSERT INTO households(id,username,status,paid_through,created_at) VALUES(?,?,'active',?,?)`, hid, 'h' + h, now + 30 * 86400000, now);
  const users: string[] = [];
  for (let u = 0; u < PER; u++) { const id = uid(); users.push(id); q.run(db, `INSERT INTO users(id,email,display_name,pw_hash,created_at) VALUES(?,?,?,?,?)`, id, `u${h}-${u}@b.test`, 'U' + u, 'x', now); q.run(db, `INSERT INTO memberships(household_id,user_id,role,joined_at) VALUES(?,?,?,?)`, hid, id, u === 0 ? 'owner' : 'child', now); }
  for (let t = 0; t < 20; t++) { const id = uid(); q.run(db, `INSERT INTO tasks(id,household_id,title,created_by,assignee_id,points,due_at,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)`, id, hid, 'Task ' + t, users[0], t % 3 ? users[1 + (t % 3)] : null, 10, now + t * 3600000, t % 3 ? 'assigned' : 'open', now + t); }
  q.run(db, `INSERT INTO conversations(id,household_id,kind,key,created_at) VALUES(?,?,'family','family',?)`, 'c' + h, hid, now);
  for (let m = 0; m < 40; m++) q.run(db, `INSERT INTO messages(household_id,conversation_id,sender_id,body,client_id,at) VALUES(?,?,?,?,?,?)`, hid, 'c' + h, users[m % PER], 'hello ' + m, `${h}-${m}`, now + m);
  fams.push({ hid, users });
}
db.exec('COMMIT');
console.log(`seeded ${H * PER} users, ${H * 20} tasks, ${H * 40} messages in ${(performance.now() - t0 | 0)} ms`);

const tok = (u: string) => 'Bearer ' + signToken(secret, { sub: u, aud: 'app', exp: now + 3600000 });
const pct = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.floor(a.length * p)];
function measure(name: string, n: number, fn: (i: number) => { status: number }) {
  const lat: number[] = []; let bad = 0;
  for (let i = 0; i < n; i++) { const s = performance.now(); const r = fn(i); lat.push(performance.now() - s); if (r.status >= 400) bad++; }
  console.log(`${name.padEnd(28)} n=${n}  p50=${pct([...lat], .5).toFixed(2)}ms  p95=${pct([...lat], .95).toFixed(2)}ms  p99=${pct([...lat], .99).toFixed(2)}ms  errors=${bad}`);
}
const pick = (i: number) => fams[(i * 7919) % H];
measure('GET /api/tasks?scope=household', 2000, (i) => { const f = pick(i); return app.handle('GET', '/api/tasks?scope=household', undefined, { authorization: tok(f.users[1]), 'x-household': f.hid }); });
measure('GET /api/tasks?scope=mine', 2000, (i) => { const f = pick(i); return app.handle('GET', '/api/tasks?scope=mine', undefined, { authorization: tok(f.users[1]), 'x-household': f.hid }); });
measure('GET /api/messages (page 50)', 2000, (i) => { const f = pick(i); return app.handle('GET', '/api/messages?conversationId=c' + (fams.indexOf(f)), undefined, { authorization: tok(f.users[1]), 'x-household': f.hid }); });
measure('POST /api/messages', 2000, (i) => { const f = pick(i); return app.handle('POST', '/api/messages', { conversationId: 'c' + fams.indexOf(f), body: 'bench', clientId: 'bench-client-' + i }, { authorization: tok(f.users[1]), 'x-household': f.hid }); });
measure('GET /api/points', 2000, (i) => { const f = pick(i); return app.handle('GET', '/api/points', undefined, { authorization: tok(f.users[1]), 'x-household': f.hid }); });
