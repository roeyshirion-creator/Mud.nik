import { q, tx } from './db.ts';
import type { Ctx, Req } from './core.ts';
import { route, bad, conflict, notFound, forbidden, created, str, optStr, int, oneOf, ts, need, audit, notify, guardiansOf, isGuardian, HttpError } from './core.ts';
import { uid } from './security.ts';
import { nextOccurrences, weekStart, addDaysLocal } from './time.ts';
import type { Recurrence } from './time.ts';

// Categories exclude food, sleep, education and basic care: those must never depend on points.
export const CATEGORIES = ['cleaning', 'kitchen', 'laundry', 'pets', 'errands', 'custom'] as const;

function event(db: Ctx['db'], hid: string, taskId: string, actor: string | null, kind: string, now: number, note?: string | null, proof?: string | null) {
  q.run(db, `INSERT INTO task_events(household_id,task_id,actor_id,kind,note,proof_ref,at) VALUES(?,?,?,?,?,?,?)`, hid, taskId, actor, kind, note ?? null, proof ?? null, now);
}
const present = (t: any) => ({
  id: t.id, title: t.title, description: t.description, category: t.category, assigneeId: t.assignee_id, completedBy: t.completed_by,
  points: t.points, dueAt: t.due_at, status: t.status, requiresApproval: !!t.requires_approval, proofRequired: !!t.proof_required,
  eligibleRoles: String(t.eligible_roles).split(','), recurrence: t.recurrence ? JSON.parse(t.recurrence) : null, version: t.version, approvedAt: t.approved_at,
});
export function award(ctx: Ctx, t: any, userId: string, by: string | null, points: number) {
  // Exactly one award per task: UNIQUE ref makes a replay a no-op even if called twice.
  if (points > 0) q.run(ctx.db, `INSERT OR IGNORE INTO xp_ledger(household_id,user_id,kind,amount,ref,task_id,created_by,at) VALUES(?,?,'earn',?,?,?,?,?)`, t.household_id, userId, points, `task-award:${t.id}`, t.id, by, ctx.now());
}

function getTask(r: Req, id: string) {
  const t = q.get(r.ctx.db, `SELECT * FROM tasks WHERE id=? AND household_id=?`, id, r.mem!.household_id);
  if (!t) throw notFound(); // same answer for "does not exist" and "belongs to another family"
  return t;
}

route('POST', '/api/recurrence/preview', 'paid', (r) => {
  const rule = r.body.recurrence as Recurrence;
  oneOf(rule?.freq, 'recurrence', ['daily', 'weekdays', 'weekly', 'monthly'] as const);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(rule.time))) throw bad('invalid_recurrence');
  return { next: nextOccurrences(rule, r.ctx.now(), String(r.household!.billing_tz), 3), timezone: r.household!.billing_tz };
});

route('POST', '/api/tasks', 'paid', (r) => {
  need(r, 'task.create');
  const b = r.body, { ctx } = r, hid = r.mem!.household_id;
  const title = str(b.title, 'title', 1, 120);
  const points = b.points == null ? 0 : int(b.points, 'points', 0, 1000);
  const category = b.category == null ? 'custom' : oneOf(b.category, 'category', CATEGORIES);
  const assignee = b.assigneeId == null ? null : String(b.assigneeId);
  if (assignee && !q.get(ctx.db, `SELECT 1 FROM memberships WHERE household_id=? AND user_id=? AND status='active'`, hid, assignee)) throw bad('invalid_assignee');
  const recurrence: Recurrence | null = b.recurrence ?? null;
  let due = b.dueAt == null ? null : ts(b.dueAt, 'dueAt');
  if (recurrence) {
    oneOf(recurrence.freq, 'recurrence', ['daily', 'weekdays', 'weekly', 'monthly'] as const);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(recurrence.time)) throw bad('invalid_recurrence');
    if (!due) due = nextOccurrences(recurrence, ctx.now(), String(r.household!.billing_tz), 1)[0] ?? null;
  }
  const id = uid();
  tx(ctx.db, () => {
    q.run(ctx.db, `INSERT INTO tasks(id,household_id,series_id,title,description,category,created_by,assignee_id,points,due_at,status,requires_approval,proof_required,recurrence,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, hid, recurrence ? id : null, title, optStr(b.description, 'description', 2000), category, r.user!.id, assignee, points, due,
      assignee ? 'assigned' : 'open', b.requiresApproval === false ? 0 : 1, b.proofRequired ? 1 : 0, recurrence ? JSON.stringify(recurrence) : null, ctx.now());
    event(ctx.db, hid, id, r.user!.id, 'created', ctx.now());
    if (assignee && assignee !== r.user!.id) notify(ctx, hid, [assignee], 'task', 'task_assigned', `task:${id}`);
  });
  return created({ id });
});

route('GET', '/api/tasks', 'paid', (r) => {
  const scope = r.query.get('scope') ?? 'mine', hid = r.mem!.household_id, me = r.user!.id;
  const where: Record<string, [string, any[]]> = {
    mine: [`assignee_id=? AND status IN('assigned','submitted','rejected')`, [me]],
    open: [`status='open'`, []],
    household: [`status IN('open','assigned','submitted','rejected')`, []],
    history: [`status IN('approved','cancelled') AND (assignee_id=? OR ?=1)`, [me, isGuardian(r.mem!.role) ? 1 : 0]],
    approvals: [`status='submitted'`, []],
  };
  const w = where[scope];
  if (!w) throw bad('invalid_scope');
  if (scope === 'approvals') need(r, 'task.approve');
  const rows = q.all(r.ctx.db, `SELECT * FROM tasks WHERE household_id=? AND ${w[0]} ORDER BY COALESCE(due_at, 9e15), created_at LIMIT 200`, hid, ...w[1]);
  const names = new Map(q.all(r.ctx.db, `SELECT user_id, u.display_name n FROM memberships m JOIN users u ON u.id=m.user_id WHERE household_id=?`, hid).map((x) => [x.user_id, x.n]));
  return { tasks: rows.filter((t) => scope !== 'open' || String(t.eligible_roles).split(',').includes(r.mem!.role)).map((t) => ({ ...present(t), assigneeName: names.get(t.assignee_id) ?? null, completedByName: names.get(t.completed_by) ?? null })) };
});

route('GET', '/api/tasks/:id', 'paid', (r) => {
  const t = getTask(r, r.params.id);
  const events = q.all(r.ctx.db, `SELECT e.kind, e.note, e.proof_ref, e.at, u.display_name actor FROM task_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.task_id=? ORDER BY e.id`, t.id);
  return { task: present(t), events };
});

route('PATCH', '/api/tasks/:id', 'paid', (r) => {
  need(r, 'task.edit');
  const t = getTask(r, r.params.id);
  if (t.status === 'approved') throw conflict('task_closed');
  const b = r.body, sets: string[] = [], args: any[] = [];
  if (b.title != null) { sets.push('title=?'); args.push(str(b.title, 'title', 1, 120)); }
  if (b.description !== undefined) { sets.push('description=?'); args.push(optStr(b.description, 'description', 2000)); }
  if (b.dueAt !== undefined) { sets.push('due_at=?'); args.push(b.dueAt == null ? null : ts(b.dueAt, 'dueAt')); }
  if (b.points != null) { sets.push('points=?'); args.push(int(b.points, 'points', 0, 1000)); }
  if (!sets.length) throw bad('nothing_to_update');
  tx(r.ctx.db, () => {
    q.run(r.ctx.db, `UPDATE tasks SET ${sets.join(',')}, version=version+1 WHERE id=? AND household_id=?`, ...args, t.id, t.household_id);
    event(r.ctx.db, t.household_id, t.id, r.user!.id, 'edited', r.ctx.now());
    if (t.assignee_id && t.assignee_id !== r.user!.id) notify(r.ctx, t.household_id, [t.assignee_id], 'task', 'task_changed', `task:${t.id}`);
  });
  return { ok: true };
});

route('POST', '/api/tasks/:id/cancel', 'paid', (r) => {
  need(r, 'task.edit');
  const c = q.run(r.ctx.db, `UPDATE tasks SET status='cancelled', version=version+1 WHERE id=? AND household_id=? AND status IN('open','assigned','rejected')`, r.params.id, r.mem!.household_id);
  if (c.changes !== 1) throw conflict('task_not_cancellable');
  event(r.ctx.db, r.mem!.household_id, r.params.id, r.user!.id, 'cancelled', r.ctx.now());
  return { ok: true };
});

route('POST', '/api/tasks/:id/claim', 'paid', (r) => {
  const t = getTask(r, r.params.id);
  if (!String(t.eligible_roles).split(',').includes(r.mem!.role)) throw forbidden('not_eligible');
  return tx(r.ctx.db, () => {
    const c = q.run(r.ctx.db, `UPDATE tasks SET status='assigned', assignee_id=?, version=version+1 WHERE id=? AND household_id=? AND status='open'`, r.user!.id, t.id, t.household_id);
    if (c.changes !== 1) throw conflict('already_claimed', 'Someone else claimed this task first'); // exactly one winner
    event(r.ctx.db, t.household_id, t.id, r.user!.id, 'claimed', r.ctx.now());
    if (t.created_by !== r.user!.id) notify(r.ctx, t.household_id, [t.created_by], 'task', 'task_claimed', `task:${t.id}`);
    return { ok: true, status: 'assigned' };
  });
});

route('POST', '/api/tasks/:id/complete', 'paid', (r) => {
  const { ctx } = r, t = getTask(r, r.params.id), me = r.user!.id;
  const note = optStr(r.body.note, 'note', 500), proof = optStr(r.body.proofRef, 'proofRef', 300);
  return tx(ctx.db, () => {
    // idempotent retry: same member re-submitting returns the current state without side effects
    if ((t.status === 'submitted' || t.status === 'approved') && t.completed_by === me) return { status: t.status, idempotent: true };
    if (t.proof_required && !proof) throw new HttpError(422, 'proof_required');
    if (!String(t.eligible_roles).split(',').includes(r.mem!.role)) throw forbidden('not_eligible');
    const auto = !t.requires_approval || isGuardian(r.mem!.role); // guardians' own chores need no second approver
    const next = auto ? 'approved' : 'submitted';
    // Atomic: assigned-to-me, or still open ("I already did it" -> correct attribution to the completer), or resubmission after changes requested.
    const c = q.run(ctx.db, `UPDATE tasks SET status=?, assignee_id=?, completed_by=?, version=version+1, approved_at=? WHERE id=? AND household_id=? AND (
        (status IN('assigned','rejected') AND assignee_id=?) OR status='open')`, next, me, me, auto ? ctx.now() : null, t.id, t.household_id, me);
    if (c.changes !== 1) throw t.status === 'open' || t.assignee_id === me ? conflict('task_state_changed') : forbidden('not_assignee');
    event(ctx.db, t.household_id, t.id, me, 'submitted', ctx.now(), note, proof);
    if (auto) { award(ctx, t, me, null, t.points); event(ctx.db, t.household_id, t.id, null, 'approved', ctx.now()); }
    else notify(ctx, t.household_id, guardiansOf(ctx.db, t.household_id), 'approval', 'approval_needed', `task:${t.id}`);
    return { status: next, expectedPoints: t.points };
  });
});

route('POST', '/api/tasks/:id/approve', 'paid', (r) => {
  need(r, 'task.approve');
  const { ctx } = r, t = getTask(r, r.params.id);
  const points = r.body.points == null ? t.points : int(r.body.points, 'points', 0, 1000);
  return tx(ctx.db, () => {
    if (t.completed_by === r.user!.id) throw forbidden('self_approval');
    const c = q.run(ctx.db, `UPDATE tasks SET status='approved', points=?, approved_at=?, version=version+1 WHERE id=? AND household_id=? AND status='submitted'`, points, ctx.now(), t.id, t.household_id);
    if (c.changes !== 1) throw conflict('not_awaiting_approval');
    award(ctx, { ...t, points }, t.completed_by, r.user!.id, points); // single award, same transaction
    event(ctx.db, t.household_id, t.id, r.user!.id, 'approved', ctx.now(), r.body.note ? str(r.body.note, 'note', 1, 300) : null);
    notify(ctx, t.household_id, [t.completed_by], 'task', 'task_approved', `task:${t.id}`);
    audit(ctx.db, ctx.now(), { actorType: 'user', actorId: r.user!.id, action: 'task.approve', targetType: 'task', targetId: t.id, householdId: t.household_id });
    return { status: 'approved', awarded: points };
  });
});

route('POST', '/api/tasks/:id/reject', 'paid', (r) => {
  need(r, 'task.approve');
  const { ctx } = r, t = getTask(r, r.params.id);
  const reason = str(r.body.reason, 'reason', 3, 300); // constructive reason required; original submission stays in history
  return tx(ctx.db, () => {
    const c = q.run(ctx.db, `UPDATE tasks SET status='rejected', version=version+1 WHERE id=? AND household_id=? AND status='submitted'`, t.id, t.household_id);
    if (c.changes !== 1) throw conflict('not_awaiting_approval');
    event(ctx.db, t.household_id, t.id, r.user!.id, 'changes_requested', ctx.now(), reason);
    notify(ctx, t.household_id, [t.completed_by], 'task', 'task_changes_requested', `task:${t.id}`);
    return { status: 'rejected' };
  });
});

route('POST', '/api/tasks/:id/help', 'paid', (r) => {
  const t = getTask(r, r.params.id);
  if (t.assignee_id !== r.user!.id) throw forbidden('not_assignee');
  const reason = r.body.reason == null ? null : str(r.body.reason, 'reason', 1, 300);
  const proposed = r.body.proposedDueAt == null ? null : ts(r.body.proposedDueAt, 'proposedDueAt');
  tx(r.ctx.db, () => { // never reassigns; consent-based, guardian decides
    event(r.ctx.db, t.household_id, t.id, r.user!.id, 'help_requested', r.ctx.now(), [reason, proposed ? 'proposed:' + proposed : null].filter(Boolean).join(' | ') || null);
    notify(r.ctx, t.household_id, guardiansOf(r.ctx.db, t.household_id), 'help', 'help_requested', `task:${t.id}`);
  });
  return created({ ok: true });
});

// ===== Points: derived from the append-only ledger. Spending never lowers lifetime/weekly.
export function balances(ctx: Ctx, hid: string, userId: string, tz: string) {
  const ws = weekStart(ctx.now(), tz);
  const g = (sql: string, ...a: any[]) => (q.get(ctx.db, sql, ...a)!.c as number) ?? 0;
  return {
    lifetime: g(`SELECT COALESCE(SUM(amount),0) c FROM xp_ledger WHERE household_id=? AND user_id=? AND kind IN('earn','correction') AND amount>0`, hid, userId),
    weekly: g(`SELECT COALESCE(SUM(amount),0) c FROM xp_ledger WHERE household_id=? AND user_id=? AND kind IN('earn','correction') AND amount>0 AND at>=?`, hid, userId, ws),
    spendable: g(`SELECT COALESCE(SUM(amount),0) c FROM xp_ledger WHERE household_id=? AND user_id=?`, hid, userId),
  };
}
route('GET', '/api/points', 'paid', (r) => ({
  ...balances(r.ctx, r.mem!.household_id, r.user!.id, r.household!.billing_tz),
  ledger: q.all(r.ctx.db, `SELECT kind, amount, task_id, at FROM xp_ledger WHERE household_id=? AND user_id=? ORDER BY id DESC LIMIT 50`, r.mem!.household_id, r.user!.id),
}));

// ===== Competition: opt-in, positive framing only (no "behind by", no negative rank, no public comparison of opted-out members)
const TEAM_GOAL = 20;
route('GET', '/api/leaderboard', 'paid', (r) => {
  const { ctx } = r, hid = r.mem!.household_id, tz = r.household!.billing_tz, ws = weekStart(ctx.now(), tz);
  const me = r.user!.id, optedIn = !!r.mem!.competition_opt_in;
  const personal = balances(ctx, hid, me, tz);
  const done = q.get(ctx.db, `SELECT COUNT(*) c FROM tasks WHERE household_id=? AND status='approved' AND approved_at>=?`, hid, ws)!.c as number;
  const out: any = { weekStart: ws, weekEnd: addDaysLocal(ws, 7, tz), optedIn, personal: { weekly: personal.weekly }, team: { goal: TEAM_GOAL, done } };
  if (optedIn) {
    const rows = q.all(ctx.db, `SELECT u.id, u.display_name n, COALESCE((SELECT SUM(amount) FROM xp_ledger l WHERE l.household_id=m.household_id AND l.user_id=m.user_id AND l.kind IN('earn','correction') AND l.amount>0 AND l.at>=?),0) pts
       FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.household_id=? AND m.status='active' AND m.competition_opt_in=1 ORDER BY pts DESC, u.display_name`, ws, hid);
    out.ranking = rows.map((x, i) => ({ userId: x.id, name: x.n, points: x.pts, rank: i + 1 }));
    // Truthful positive nudge only: an open task that is worth at least the gap to the next rank up.
    const idx = rows.findIndex((x) => x.id === me);
    if (idx > 0) {
      const gap = rows[idx - 1].pts - rows[idx].pts + 1;
      const t = q.get(ctx.db, `SELECT id FROM tasks WHERE household_id=? AND status='open' AND points>=? AND eligible_roles LIKE ? ORDER BY points LIMIT 1`, hid, gap, `%${r.mem!.role}%`);
      if (t) out.nudge = { kind: 'could_move_up', taskId: t.id };
    }
  }
  return out;
});
route('GET', '/api/competition/archive', 'paid', (r) => ({
  weeks: q.all(r.ctx.db, `SELECT week_start, results, closed_at FROM competition_weeks WHERE household_id=? ORDER BY week_start DESC LIMIT 52`, r.mem!.household_id).map((w) => ({ weekStart: w.week_start, results: JSON.parse(w.results), closedAt: w.closed_at })),
}));

// ===== Scheduled jobs (idempotent; expiry/entitlement does not depend on them)
export function closeWeeks(ctx: Ctx): number {
  let n = 0;
  for (const h of q.all(ctx.db, `SELECT id, billing_tz FROM households WHERE status='active'`)) {
    const cur = weekStart(ctx.now(), h.billing_tz);
    const prev = weekStart(cur - 1, h.billing_tz);
    if (q.get(ctx.db, `SELECT 1 FROM competition_weeks WHERE household_id=? AND week_start=?`, h.id, prev)) continue;
    tx(ctx.db, () => {
      const rows = q.all(ctx.db, `SELECT user_id, SUM(amount) pts FROM xp_ledger WHERE household_id=? AND kind IN('earn','correction') AND amount>0 AND at>=? AND at<? AND user_id IN
        (SELECT user_id FROM memberships WHERE household_id=? AND competition_opt_in=1) GROUP BY user_id ORDER BY pts DESC`, h.id, prev, cur, h.id);
      const top = rows[0]?.pts ?? 0;
      const winners = top > 0 ? rows.filter((x) => x.pts === top).map((x) => x.user_id) : []; // ties share the title
      q.run(ctx.db, `INSERT OR IGNORE INTO competition_weeks(household_id,week_start,results,closed_at) VALUES(?,?,?,?)`, h.id, prev, JSON.stringify({ rows, winners }), ctx.now());
      n++;
    });
  }
  return n;
}

export function generateRecurring(ctx: Ctx): number {
  let n = 0;
  const heads = q.all(ctx.db, `SELECT t.* FROM tasks t WHERE t.series_id IS NOT NULL AND t.recurrence IS NOT NULL AND t.status<>'cancelled'
     AND t.created_at=(SELECT MAX(created_at) FROM tasks x WHERE x.series_id=t.series_id) AND COALESCE(t.due_at,0)<=?`, ctx.now());
  for (const t of heads) {
    const h = q.get(ctx.db, `SELECT billing_tz, status, paid_through FROM households WHERE id=?`, t.household_id)!;
    if (h.status !== 'active' || h.paid_through <= ctx.now()) continue; // lapse never back-fills chores
    const next = nextOccurrences(JSON.parse(t.recurrence), ctx.now(), h.billing_tz, 1)[0]; // strictly after now: missed ones are skipped
    if (!next) continue;
    const id = uid();
    tx(ctx.db, () => {
      q.run(ctx.db, `INSERT INTO tasks(id,household_id,series_id,title,description,category,created_by,assignee_id,points,due_at,status,requires_approval,proof_required,recurrence,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, t.household_id, t.series_id, t.title, t.description, t.category, t.created_by, t.assignee_id, t.points, next, t.assignee_id ? 'assigned' : 'open', t.requires_approval, t.proof_required, t.recurrence, ctx.now() + 1);
      event(ctx.db, t.household_id, id, null, 'created', ctx.now());
    });
    n++;
  }
  return n;
}

const PURGE = ['messages','read_cursors','conversation_members','conversations','message_reports','event_rsvps','events','shopping_items','notifications','coupon_chain','coupons','redemptions','rewards','xp_ledger','task_events','tasks','competition_weeks','invitations','payment_requests'];
/** Executes due deletion jobs. Payments and the audit log are retained (financial/legal record); personal content is purged. */
export function runDeletionJobs(ctx: Ctx): number {
  let n = 0;
  for (const j of q.all(ctx.db, `SELECT * FROM deletion_jobs WHERE status='scheduled' AND run_after<=?`, ctx.now())) {
    tx(ctx.db, () => {
      q.run(ctx.db, `INSERT OR REPLACE INTO flags(key,value) VALUES('purging','1')`);
      const hid = j.household_id;
      const members = q.all(ctx.db, `SELECT user_id FROM memberships WHERE household_id=?`, hid).map((m) => m.user_id);
      const cid = q.all(ctx.db, `SELECT id FROM conversations WHERE household_id=?`, hid).map((c) => c.id);
      for (const c of cid) { q.run(ctx.db, `DELETE FROM conversation_members WHERE conversation_id=?`, c); q.run(ctx.db, `DELETE FROM read_cursors WHERE conversation_id=?`, c); }
      q.run(ctx.db, `DELETE FROM event_rsvps WHERE event_id IN(SELECT id FROM events WHERE household_id=?)`, hid);
      q.run(ctx.db, `DELETE FROM coupon_chain WHERE coupon_id IN(SELECT id FROM coupons WHERE household_id=?)`, hid);
      for (const t of PURGE) if (!['messages','read_cursors','conversation_members','event_rsvps','coupon_chain'].includes(t)) q.run(ctx.db, `DELETE FROM ${t} WHERE household_id=?`, hid);
      q.run(ctx.db, `DELETE FROM messages WHERE household_id=?`, hid);
      q.run(ctx.db, `DELETE FROM memberships WHERE household_id=?`, hid);
      for (const u of members) if (!q.get(ctx.db, `SELECT 1 FROM memberships WHERE user_id=?`, u)) q.run(ctx.db, `UPDATE users SET deleted_at=?, email=?, display_name='Former member', pw_hash='' WHERE id=?`, ctx.now(), `deleted+${u}@invalid`, u);
      q.run(ctx.db, `UPDATE households SET status='deleted', guardian_contact=NULL WHERE id=?`, hid);
      q.run(ctx.db, `UPDATE deletion_jobs SET status='done' WHERE id=?`, j.id);
      q.run(ctx.db, `DELETE FROM flags WHERE key='purging'`);
      audit(ctx.db, ctx.now(), { actorType: 'system', action: 'household.deleted', targetType: 'household', targetId: hid, householdId: hid });
    });
    n++;
  }
  return n;
}
