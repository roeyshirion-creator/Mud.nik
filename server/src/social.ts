import { q, tx } from './db.ts';
import type { Req } from './core.ts';
import { route, bad, conflict, notFound, forbidden, created, str, optStr, int, oneOf, ts, need, audit, notify, isGuardian, entitlementOf, HttpError } from './core.ts';
import { uid, verifyPassword } from './security.ts';

// ===== Chat: household-scoped, participant-checked, idempotent by (sender, clientId). Bodies are never logged or put in notifications.
const directKey = (a: string, b: string) => [a, b].sort().join(':');
function familyConv(r: Req) {
  const hid = r.mem!.household_id;
  let c = q.get(r.ctx.db, `SELECT * FROM conversations WHERE household_id=? AND key='family'`, hid);
  if (!c) { const id = uid(); q.run(r.ctx.db, `INSERT INTO conversations(id,household_id,kind,key,created_at) VALUES(?,?,'family','family',?)`, id, hid, r.ctx.now()); c = q.get(r.ctx.db, `SELECT * FROM conversations WHERE id=?`, id)!; }
  return c;
}
function convFor(r: Req, id: string) {
  const c = q.get(r.ctx.db, `SELECT * FROM conversations WHERE id=? AND household_id=?`, id, r.mem!.household_id);
  if (!c) throw notFound();
  if (c.kind === 'direct' && !q.get(r.ctx.db, `SELECT 1 FROM conversation_members WHERE conversation_id=? AND user_id=?`, c.id, r.user!.id)) throw notFound();
  return c;
}
route('GET', '/api/conversations', 'paid', (r) => {
  const fam = familyConv(r), me = r.user!.id, hid = r.mem!.household_id;
  const rows = [fam, ...q.all(r.ctx.db, `SELECT c.* FROM conversations c JOIN conversation_members m ON m.conversation_id=c.id WHERE c.household_id=? AND c.kind='direct' AND m.user_id=?`, hid, me)];
  return { conversations: rows.map((c) => {
    const last = q.get(r.ctx.db, `SELECT MAX(id) m FROM messages WHERE conversation_id=?`, c.id)!.m ?? 0;
    const cur = q.get(r.ctx.db, `SELECT last_id FROM read_cursors WHERE conversation_id=? AND user_id=?`, c.id, me)?.last_id ?? 0;
    const unread = q.get(r.ctx.db, `SELECT COUNT(*) n FROM messages WHERE conversation_id=? AND id>? AND sender_id<>?`, c.id, cur, me)!.n;
    const other = c.kind === 'direct' ? q.get(r.ctx.db, `SELECT u.id, u.display_name n FROM conversation_members m JOIN users u ON u.id=m.user_id WHERE m.conversation_id=? AND m.user_id<>?`, c.id, me) : null;
    return { id: c.id, kind: c.kind, withUser: other ? { id: other.id, name: other.n } : null, unread, lastId: last };
  }) };
});
route('POST', '/api/conversations/direct', 'paid', (r) => {
  const to = str(r.body.userId, 'userId', 1, 64), me = r.user!.id, hid = r.mem!.household_id;
  const peer = q.get(r.ctx.db, `SELECT can_dm FROM memberships WHERE household_id=? AND user_id=? AND status='active'`, hid, to);
  if (!peer || to === me) throw bad('invalid_recipient'); // only household members can ever be reached: no stranger discovery
  if (!r.mem!.can_dm || !peer.can_dm) throw forbidden('dm_disabled'); // guardian setting
  return tx(r.ctx.db, () => {
    const key = directKey(me, to);
    let c = q.get(r.ctx.db, `SELECT id FROM conversations WHERE household_id=? AND key=?`, hid, key);
    if (!c) {
      const id = uid();
      q.run(r.ctx.db, `INSERT INTO conversations(id,household_id,kind,key,created_at) VALUES(?,?,'direct',?,?)`, id, hid, key, r.ctx.now());
      q.run(r.ctx.db, `INSERT INTO conversation_members(conversation_id,user_id) VALUES(?,?),(?,?)`, id, me, id, to);
      c = { id };
    }
    return { id: c.id };
  });
});
route('POST', '/api/messages', 'paid', (r) => {
  const c = convFor(r, str(r.body.conversationId, 'conversationId', 1, 64));
  const body = str(r.body.body, 'body', 1, 2000), clientId = str(r.body.clientId, 'clientId', 8, 80);
  return tx(r.ctx.db, () => {
    const dup = q.get(r.ctx.db, `SELECT id, at FROM messages WHERE sender_id=? AND client_id=?`, r.user!.id, clientId);
    if (dup) return { id: dup.id, at: dup.at, deduplicated: true }; // retry after a lost connection never duplicates
    const res = q.run(r.ctx.db, `INSERT INTO messages(household_id,conversation_id,sender_id,body,client_id,at) VALUES(?,?,?,?,?,?)`, c.household_id, c.id, r.user!.id, body, clientId, r.ctx.now());
    const targets = c.kind === 'family'
      ? q.all(r.ctx.db, `SELECT user_id FROM memberships WHERE household_id=? AND status='active' AND user_id<>?`, c.household_id, r.user!.id)
      : q.all(r.ctx.db, `SELECT user_id FROM conversation_members WHERE conversation_id=? AND user_id<>?`, c.id, r.user!.id);
    notify(r.ctx, c.household_id, targets.map((t) => t.user_id), 'chat', 'new_message', `chat:${c.id}`); // no body in the notification
    return created({ id: Number(res.lastInsertRowid), at: r.ctx.now() });
  });
});
route('GET', '/api/messages', 'paid', (r) => {
  const c = convFor(r, r.query.get('conversationId') ?? '');
  const before = Number(r.query.get('before') ?? 9e15), limit = Math.min(Number(r.query.get('limit') ?? 50) || 50, 100);
  const rows = q.all(r.ctx.db, `SELECT m.id, m.sender_id, u.display_name sender, m.body, m.at FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=? AND m.id<? ORDER BY m.id DESC LIMIT ?`, c.id, before, limit).reverse();
  return { messages: rows.map((m) => ({ id: m.id, senderId: m.sender_id, sender: m.sender, body: m.body, at: m.at })), nextBefore: rows.length === limit ? rows[0].id : null };
});
route('POST', '/api/conversations/:id/read', 'paid', (r) => {
  const c = convFor(r, r.params.id);
  const last = q.get(r.ctx.db, `SELECT COALESCE(MAX(id),0) m FROM messages WHERE conversation_id=?`, c.id)!.m;
  q.run(r.ctx.db, `INSERT INTO read_cursors(conversation_id,user_id,last_id) VALUES(?,?,?) ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_id=excluded.last_id`, c.id, r.user!.id, last);
  return { ok: true };
});
route('POST', '/api/messages/:id/report', 'paid', (r) => {
  const m = q.get(r.ctx.db, `SELECT id, conversation_id FROM messages WHERE id=? AND household_id=?`, Number(r.params.id), r.mem!.household_id);
  if (!m) throw notFound();
  convFor(r, m.conversation_id); // must be a participant to report
  const id = uid();
  q.run(r.ctx.db, `INSERT INTO message_reports(id,household_id,message_id,reporter_id,reason,created_at) VALUES(?,?,?,?,?,?)`, id, r.mem!.household_id, m.id, r.user!.id, str(r.body.reason, 'reason', 2, 300), r.ctx.now());
  return created({ id });
});
route('GET', '/api/reports', 'paid', (r) => { need(r, 'moderation.view'); return { reports: q.all(r.ctx.db, `SELECT id, message_id, reason, created_at FROM message_reports WHERE household_id=? ORDER BY created_at DESC LIMIT 50`, r.mem!.household_id) }; });

// ===== Calendar
route('GET', '/api/events', 'paid', (r) => {
  const from = Number(r.query.get('from') ?? 0), to = Number(r.query.get('to') ?? 4e12);
  const rows = q.all(r.ctx.db, `SELECT e.*, (SELECT status FROM event_rsvps WHERE event_id=e.id AND user_id=?) my FROM events e WHERE e.household_id=? AND e.ends_at>=? AND e.starts_at<=? ORDER BY e.starts_at LIMIT 300`, r.user!.id, r.mem!.household_id, from, to);
  return { events: rows.map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at, endsAt: e.ends_at, allDay: !!e.all_day, location: e.location, notes: e.notes, myRsvp: e.my ?? null })) };
});
route('POST', '/api/events', 'paid', (r) => {
  const s = ts(r.body.startsAt, 'startsAt'), e = r.body.endsAt == null ? s : ts(r.body.endsAt, 'endsAt');
  if (e < s) throw bad('invalid_endsAt');
  const id = uid();
  tx(r.ctx.db, () => {
    q.run(r.ctx.db, `INSERT INTO events(id,household_id,title,starts_at,ends_at,all_day,location,notes,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`, id, r.mem!.household_id, str(r.body.title, 'title', 1, 120), s, e, r.body.allDay ? 1 : 0, optStr(r.body.location, 'location', 120), optStr(r.body.notes, 'notes', 500), r.user!.id, r.ctx.now()); // free-text place only; no precise location is collected
    const others = q.all(r.ctx.db, `SELECT user_id FROM memberships WHERE household_id=? AND status='active' AND user_id<>?`, r.mem!.household_id, r.user!.id).map((x) => x.user_id);
    notify(r.ctx, r.mem!.household_id, others, 'event', 'event_added', `event:${id}`);
  });
  return created({ id });
});
route('POST', '/api/events/:id/rsvp', 'paid', (r) => {
  const ev = q.get(r.ctx.db, `SELECT id FROM events WHERE id=? AND household_id=?`, r.params.id, r.mem!.household_id);
  if (!ev) throw notFound();
  const st = oneOf(r.body.status, 'status', ['going', 'maybe', 'no'] as const);
  q.run(r.ctx.db, `INSERT INTO event_rsvps(event_id,user_id,status,at) VALUES(?,?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET status=excluded.status, at=excluded.at`, ev.id, r.user!.id, st, r.ctx.now());
  return { status: st };
});
route('DELETE', '/api/events/:id', 'paid', (r) => {
  const e = q.get(r.ctx.db, `SELECT created_by FROM events WHERE id=? AND household_id=?`, r.params.id, r.mem!.household_id);
  if (!e) throw notFound();
  if (e.created_by !== r.user!.id && !isGuardian(r.mem!.role)) throw forbidden();
  q.run(r.ctx.db, `DELETE FROM event_rsvps WHERE event_id=?`, r.params.id);
  q.run(r.ctx.db, `DELETE FROM events WHERE id=?`, r.params.id);
  return { ok: true };
});

// ===== Shopping list (per-item last-write-wins on checked state; adds never conflict)
route('GET', '/api/shopping', 'paid', (r) => ({ items: q.all(r.ctx.db, `SELECT id,text,qty,assignee_id,checked,updated_at FROM shopping_items WHERE household_id=? ORDER BY checked, updated_at DESC LIMIT 300`, r.mem!.household_id).map((i) => ({ id: i.id, text: i.text, qty: i.qty, assigneeId: i.assignee_id, checked: !!i.checked, updatedAt: i.updated_at })) }));
route('POST', '/api/shopping', 'paid', (r) => {
  const id = uid();
  q.run(r.ctx.db, `INSERT INTO shopping_items(id,household_id,text,qty,updated_at,created_by) VALUES(?,?,?,?,?,?)`, id, r.mem!.household_id, str(r.body.text, 'text', 1, 120), r.body.qty == null ? 1 : int(r.body.qty, 'qty', 1, 99), r.ctx.now(), r.user!.id);
  return created({ id });
});
route('POST', '/api/shopping/:id/check', 'paid', (r) => {
  if (typeof r.body.checked !== 'boolean') throw bad('invalid_checked');
  const c = q.run(r.ctx.db, `UPDATE shopping_items SET checked=?, updated_at=? WHERE id=? AND household_id=?`, r.body.checked ? 1 : 0, r.ctx.now(), r.params.id, r.mem!.household_id);
  if (c.changes !== 1) throw notFound();
  return { ok: true };
});

// ===== Notifications (inbox is an entitled feature; titles are template keys, never message content)
route('GET', '/api/notifications', 'paid', (r) => {
  const rows = q.all(r.ctx.db, `SELECT id,kind,title,target,at,read_at FROM notifications WHERE household_id=? AND user_id=? ORDER BY id DESC LIMIT 100`, r.mem!.household_id, r.user!.id);
  return { notifications: rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, target: n.target, at: n.at, read: !!n.read_at })), unread: rows.filter((n) => !n.read_at).length };
});
route('POST', '/api/notifications/read-all', 'paid', (r) => { q.run(r.ctx.db, `UPDATE notifications SET read_at=? WHERE household_id=? AND user_id=? AND read_at IS NULL`, r.ctx.now(), r.mem!.household_id, r.user!.id); return { ok: true }; });

// ===== Support, privacy, legal: available even when membership is expired/suspended
route('POST', '/api/support', 'member', (r) => {
  const id = uid();
  q.run(r.ctx.db, `INSERT INTO support_requests(id,household_id,user_id,category,description,diagnostic_id,created_at) VALUES(?,?,?,?,?,?,?)`, id, r.mem!.household_id, r.user!.id, oneOf(r.body.category, 'category', ['account', 'billing', 'safety', 'bug', 'other'] as const), str(r.body.description, 'description', 5, 2000), optStr(r.body.diagnosticId, 'diagnosticId', 40), r.ctx.now());
  return created({ id });
});
route('GET', '/api/privacy/export', 'member', (r) => {
  const me = r.user!.id, hid = r.mem!.household_id;
  audit(r.ctx.db, r.ctx.now(), { actorType: 'user', actorId: me, action: 'privacy.export', householdId: hid });
  return {
    profile: { email: r.user!.email, displayName: r.user!.display_name, role: r.mem!.role },
    points: q.all(r.ctx.db, `SELECT kind, amount, at FROM xp_ledger WHERE user_id=? AND household_id=?`, me, hid),
    tasks: q.all(r.ctx.db, `SELECT title, status, points FROM tasks WHERE household_id=? AND (assignee_id=? OR completed_by=?)`, hid, me, me),
    messagesSent: q.all(r.ctx.db, `SELECT body, at FROM messages WHERE sender_id=? AND household_id=?`, me, hid),
  };
});
route('POST', '/api/privacy/delete-account', 'member', (r) => {
  const me = r.user!.id;
  const u = q.get(r.ctx.db, `SELECT pw_hash FROM users WHERE id=?`, me)!;
  if (!verifyPassword(String(r.body.password ?? ''), u.pw_hash)) throw forbidden('reauth_required');
  if (r.mem!.role === 'owner' && q.get(r.ctx.db, `SELECT COUNT(*) c FROM memberships WHERE household_id=? AND status='active' AND user_id<>?`, r.mem!.household_id, me)!.c > 0) throw conflict('owner_has_members', 'Transfer ownership or close the household first');
  tx(r.ctx.db, () => {
    q.run(r.ctx.db, `UPDATE memberships SET status='removed' WHERE user_id=?`, me);
    q.run(r.ctx.db, `UPDATE users SET deleted_at=?, email=?, display_name='Former member', pw_hash='' WHERE id=?`, r.ctx.now(), `deleted+${me}@invalid`, me);
    audit(r.ctx.db, r.ctx.now(), { actorType: 'user', actorId: me, action: 'account.delete', householdId: r.mem!.household_id });
  });
  return { ok: true };
});
route('GET', '/api/legal/:doc', 'public', (r) => {
  const doc = oneOf(r.params.doc, 'doc', ['terms', 'privacy'] as const);
  return { doc, status: 'DRAFT_REQUIRES_QUALIFIED_LEGAL_REVIEW', updated: '2026-11-27', text: LEGAL[doc] };
});
const LEGAL = {
  terms: 'DRAFT - not legal advice. Homi is a private family workspace. Households are created by the operator; each member has an individual account. A guardian invites minors and consents on their behalf. Access is paid per household per month (ILS 10) and ends when the paid period ends; data is retained for a limited period (proposed 12 months, subject to legal review) and then deleted. Points have no cash value and cannot be wagered.',
  privacy: 'DRAFT - must match actual processing and be reviewed by qualified counsel. We process: email, display name, role, tasks, points ledger, messages, calendar items. We do not store birth dates (only an age check at sign-up is performed). Processors, retention periods and legal bases are listed in docs/PRIVACY_DATA_MAP.md. Deletion: account deletion in-app; household deletion through the operator after verification.',
} as const;
export { entitlementOf, HttpError };
