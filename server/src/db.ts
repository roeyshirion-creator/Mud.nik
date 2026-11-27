import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;
export type Row = Record<string, any>;

const IMMUTABLE = ['task_events', 'xp_ledger', 'payments', 'audit_log', 'coupon_chain'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS flags(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS operators(
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, pw_hash TEXT NOT NULL,
  totp_secret TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS households(
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  status TEXT NOT NULL CHECK(status IN('pending','active','suspended','deleted')),
  paid_through INTEGER, billing_tz TEXT NOT NULL DEFAULT 'Asia/Jerusalem',
  guardian_contact TEXT, suspended_reason TEXT, created_at INTEGER NOT NULL, created_by TEXT);
CREATE TABLE IF NOT EXISTS username_aliases(
  username TEXT PRIMARY KEY COLLATE NOCASE, household_id TEXT NOT NULL REFERENCES households(id));
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, display_name TEXT NOT NULL,
  pw_hash TEXT NOT NULL, created_at INTEGER NOT NULL, deleted_at INTEGER);
CREATE TABLE IF NOT EXISTS memberships(
  household_id TEXT NOT NULL REFERENCES households(id), user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN('owner','guardian','teen','child')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','removed')),
  consent_by TEXT, consent_at INTEGER,
  competition_opt_in INTEGER NOT NULL DEFAULT 0, can_create_coupons INTEGER NOT NULL DEFAULT 1,
  can_dm INTEGER NOT NULL DEFAULT 1, joined_at INTEGER NOT NULL,
  PRIMARY KEY(household_id, user_id));
CREATE TABLE IF NOT EXISTS invitations(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id),
  token_hash TEXT UNIQUE NOT NULL, role TEXT NOT NULL CHECK(role IN('owner','guardian','teen','child')),
  created_by TEXT, expires_at INTEGER NOT NULL, used_at INTEGER, used_by TEXT, revoked_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS recovery_tokens(
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
CREATE TABLE IF NOT EXISTS outbox(
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, recipient TEXT NOT NULL,
  template TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER);
CREATE TABLE IF NOT EXISTS payment_requests(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), reference TEXT NOT NULL,
  requested_by TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','verified','rejected')),
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payments(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id),
  kind TEXT NOT NULL CHECK(kind IN('receipt','refund','correction')),
  amount_agorot INTEGER NOT NULL, currency TEXT NOT NULL CHECK(currency='ILS'),
  provider_ref TEXT NOT NULL UNIQUE, received_at INTEGER NOT NULL, verified_by TEXT NOT NULL, audit_id INTEGER,
  period_start INTEGER, period_end INTEGER, created_at INTEGER NOT NULL,
  CHECK((kind='receipt' AND amount_agorot>0) OR (kind<>'receipt' AND amount_agorot<0)));
CREATE TABLE IF NOT EXISTS tasks(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), series_id TEXT,
  title TEXT NOT NULL, description TEXT, category TEXT NOT NULL DEFAULT 'custom',
  created_by TEXT NOT NULL, assignee_id TEXT, completed_by TEXT,
  points INTEGER NOT NULL DEFAULT 0 CHECK(points>=0 AND points<=1000), due_at INTEGER,
  status TEXT NOT NULL CHECK(status IN('open','assigned','submitted','approved','rejected','cancelled')),
  requires_approval INTEGER NOT NULL DEFAULT 1, proof_required INTEGER NOT NULL DEFAULT 0,
  eligible_roles TEXT NOT NULL DEFAULT 'owner,guardian,teen,child', recurrence TEXT,
  version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, approved_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_tasks_h ON tasks(household_id, status, due_at);
CREATE INDEX IF NOT EXISTS idx_tasks_a ON tasks(household_id, assignee_id);
CREATE TABLE IF NOT EXISTS task_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, household_id TEXT NOT NULL, task_id TEXT NOT NULL, actor_id TEXT,
  kind TEXT NOT NULL, note TEXT, proof_ref TEXT, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_te ON task_events(task_id, id);
CREATE TABLE IF NOT EXISTS xp_ledger(
  id INTEGER PRIMARY KEY AUTOINCREMENT, household_id TEXT NOT NULL, user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN('earn','spend','correction','refund')), amount INTEGER NOT NULL,
  ref TEXT NOT NULL UNIQUE, task_id TEXT, created_by TEXT, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_xp ON xp_ledger(household_id, user_id, at);
CREATE TABLE IF NOT EXISTS rewards(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), title TEXT NOT NULL,
  description TEXT, cost INTEGER CHECK(cost IS NULL OR cost>0),
  status TEXT NOT NULL CHECK(status IN('catalog','proposed','declined','retired')),
  proposed_by TEXT, created_by TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS redemptions(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL, reward_id TEXT NOT NULL, user_id TEXT NOT NULL,
  cost INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','delivered','cancelled')),
  ref TEXT NOT NULL UNIQUE, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS coupons(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), issuer_id TEXT NOT NULL,
  owner_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN('task_transfer','custom')), title TEXT NOT NULL,
  terms TEXT, status TEXT NOT NULL CHECK(status IN('offered','accepted','declined','redeemed','expired','cancelled')),
  expires_at INTEGER NOT NULL, redeemed_task_id TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS coupon_chain(
  id INTEGER PRIMARY KEY AUTOINCREMENT, coupon_id TEXT NOT NULL, from_user TEXT, to_user TEXT, action TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS conversations(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), kind TEXT NOT NULL CHECK(kind IN('family','direct')),
  key TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(household_id,key));
CREATE TABLE IF NOT EXISTS conversation_members(conversation_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(conversation_id,user_id));
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, household_id TEXT NOT NULL, conversation_id TEXT NOT NULL, sender_id TEXT NOT NULL,
  body TEXT NOT NULL, client_id TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE(sender_id, client_id));
CREATE INDEX IF NOT EXISTS idx_msg ON messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS read_cursors(conversation_id TEXT NOT NULL, user_id TEXT NOT NULL, last_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(conversation_id,user_id));
CREATE TABLE IF NOT EXISTS message_reports(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL, message_id INTEGER NOT NULL, reporter_id TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), title TEXT NOT NULL,
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, all_day INTEGER NOT NULL DEFAULT 0, location TEXT, notes TEXT,
  created_by TEXT NOT NULL, created_at INTEGER NOT NULL, CHECK(ends_at>=starts_at));
CREATE INDEX IF NOT EXISTS idx_ev ON events(household_id, starts_at);
CREATE TABLE IF NOT EXISTS event_rsvps(event_id TEXT NOT NULL, user_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('going','maybe','no')), at INTEGER NOT NULL, PRIMARY KEY(event_id,user_id));
CREATE TABLE IF NOT EXISTS shopping_items(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL REFERENCES households(id), text TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1,
  assignee_id TEXT, checked INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, created_by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY AUTOINCREMENT, household_id TEXT NOT NULL, user_id TEXT NOT NULL, kind TEXT NOT NULL,
  title TEXT NOT NULL, target TEXT, at INTEGER NOT NULL, read_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_n ON notifications(user_id, household_id, id);
CREATE TABLE IF NOT EXISTS competition_weeks(
  household_id TEXT NOT NULL, week_start INTEGER NOT NULL, results TEXT NOT NULL, closed_at INTEGER NOT NULL, PRIMARY KEY(household_id,week_start));
CREATE TABLE IF NOT EXISTS support_requests(
  id TEXT PRIMARY KEY, household_id TEXT, user_id TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, diagnostic_id TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS deletion_jobs(
  id TEXT PRIMARY KEY, household_id TEXT NOT NULL, run_after INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN('scheduled','done','cancelled')), created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor_type TEXT NOT NULL, actor_id TEXT, action TEXT NOT NULL,
  target_type TEXT, target_id TEXT, household_id TEXT, outcome TEXT NOT NULL, reason TEXT, at INTEGER NOT NULL);
`;

export function openDb(path = ':memory:'): DB {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON;');
  db.exec(SCHEMA);
  for (const t of IMMUTABLE) {
    for (const op of ['UPDATE', 'DELETE']) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS ${t}_no_${op.toLowerCase()} BEFORE ${op} ON ${t}
        WHEN NOT EXISTS(SELECT 1 FROM flags WHERE key='purging' AND '${t}' NOT IN ('payments','audit_log'))
        BEGIN SELECT RAISE(ABORT,'immutable_record'); END;`);
    }
  }
  return db;
}

export const q = {
  get: <T = Row>(db: DB, sql: string, ...a: any[]): T | undefined => db.prepare(sql).get(...a) as any,
  all: <T = Row>(db: DB, sql: string, ...a: any[]): T[] => db.prepare(sql).all(...a) as any,
  run: (db: DB, sql: string, ...a: any[]) => db.prepare(sql).run(...a),
};

const depth = new WeakMap<DB, number>();
/** Transaction with savepoint nesting. All points/ownership/unique-claim changes go through this. */
export function tx<T>(db: DB, fn: () => T): T {
  const d = depth.get(db) ?? 0;
  const sp = `sp${d}`;
  db.exec(d === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
  depth.set(db, d + 1);
  try {
    const r = fn();
    depth.set(db, d);
    db.exec(d === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return r;
  } catch (e) {
    depth.set(db, d);
    db.exec(d === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw e;
  }
}
