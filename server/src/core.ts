import type { DB, Row } from './db.ts';
import { q } from './db.ts';
import { verifyToken } from './security.ts';

export type Role = 'owner' | 'guardian' | 'teen' | 'child';
export const isGuardian = (r: string) => r === 'owner' || r === 'guardian';

export class HttpError extends Error {
  status: number; code: string;
  constructor(status: number, code: string, message?: string) { super(message ?? code); this.status = status; this.code = code; }
}
export const bad = (code: string, msg?: string) => new HttpError(400, code, msg);
export const forbidden = (code = 'forbidden') => new HttpError(403, code);
export const notFound = () => new HttpError(404, 'not_found');
export const conflict = (code: string, msg?: string) => new HttpError(409, code, msg);

export interface Bus { subscribers: Set<(e: { householdId: string; type: string; data: any }) => void> }
export interface Ctx { db: DB; secret: string; now: () => number; price: number; bus: Bus; attempts: Map<string, number[]> }

export interface Req {
  ctx: Ctx; method: string; path: string; query: URLSearchParams; params: Record<string, string>;
  body: any; headers: Record<string, string>;
  user?: { id: string; email: string; display_name: string };
  mem?: Row & { role: Role; household_id: string };
  household?: Row;
  operator?: { id: string; email: string };
}
export interface Reply { status: number; body: unknown }
export const created = (body: unknown): Reply => ({ status: 201, body });
export const accepted = (body: unknown): Reply => ({ status: 202, body });

// ---------- authorization matrix (single source of truth)
const MATRIX: Record<string, Role[]> = {
  'task.create': ['owner', 'guardian'], 'task.edit': ['owner', 'guardian'], 'task.approve': ['owner', 'guardian'],
  'member.invite': ['owner', 'guardian'], 'member.manage': ['owner', 'guardian'],
  'reward.manage': ['owner', 'guardian'], 'reward.fulfill': ['owner', 'guardian'],
  'billing.manage': ['owner', 'guardian'], 'moderation.view': ['owner', 'guardian'],
  'privacy.household': ['owner'],
};
export function can(role: Role, action: string): boolean { return (MATRIX[action] ?? []).includes(role); }
export function need(r: Req, action: string) { if (!r.mem || !can(r.mem.role, action)) throw forbidden(); }

// ---------- entitlement (evaluated per request; manual suspension overrides paid_through)
export interface Entitlement { ok: boolean; reason: 'active' | 'pending_payment' | 'expired' | 'suspended' | 'deleted' }
export function entitlementOf(h: Row, now: number): Entitlement {
  if (h.status === 'deleted') return { ok: false, reason: 'deleted' };
  if (h.status === 'suspended') return { ok: false, reason: 'suspended' };
  if (h.status === 'pending' || h.paid_through == null) return { ok: false, reason: 'pending_payment' };
  if (h.paid_through <= now) return { ok: false, reason: 'expired' };
  return { ok: true, reason: 'active' };
}

export function audit(db: DB, now: number, a: { actorType: 'user' | 'operator' | 'system'; actorId?: string | null; action: string; targetType?: string; targetId?: string; householdId?: string | null; outcome?: string; reason?: string }) {
  const r = q.run(db, `INSERT INTO audit_log(actor_type,actor_id,action,target_type,target_id,household_id,outcome,reason,at) VALUES(?,?,?,?,?,?,?,?,?)`,
    a.actorType, a.actorId ?? null, a.action, a.targetType ?? null, a.targetId ?? null, a.householdId ?? null, a.outcome ?? 'ok', a.reason ?? null, now);
  return Number(r.lastInsertRowid);
}

export function notify(ctx: Ctx, householdId: string, userIds: string[], kind: string, title: string, target?: string) {
  for (const u of new Set(userIds)) q.run(ctx.db, `INSERT INTO notifications(household_id,user_id,kind,title,target,at) VALUES(?,?,?,?,?,?)`, householdId, u, kind, title, target ?? null, ctx.now());
  for (const s of ctx.bus.subscribers) s({ householdId, type: 'notification', data: { kind, target } });
}
export const guardiansOf = (db: DB, hid: string) => q.all<{ user_id: string }>(db, `SELECT user_id FROM memberships WHERE household_id=? AND status='active' AND role IN('owner','guardian')`, hid).map((x) => x.user_id);

// ---------- validation helpers
export function str(v: unknown, name: string, min = 1, max = 500): string {
  if (typeof v !== 'string') throw bad('invalid_' + name);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad('invalid_' + name);
  return s;
}
export function optStr(v: unknown, name: string, max = 500): string | null { return v == null || v === '' ? null : str(v, name, 1, max); }
export function int(v: unknown, name: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw bad('invalid_' + name);
  return v;
}
export function oneOf<T extends string>(v: unknown, name: string, vals: readonly T[]): T {
  if (typeof v !== 'string' || !(vals as readonly string[]).includes(v)) throw bad('invalid_' + name);
  return v as T;
}
export function ts(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 4_102_444_800_000) throw bad('invalid_' + name);
  return Math.floor(v);
}

// ---------- routing
export type Access = 'public' | 'user' | 'member' | 'paid' | 'operator' | 'operator-mfa';
export interface Route { method: string; re: RegExp; keys: string[]; access: Access; handler: (r: Req) => unknown }
export const routes: Route[] = [];
export function route(method: string, pattern: string, access: Access, handler: (r: Req) => unknown) {
  const keys: string[] = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, access, handler });
}

function bearer(h: Record<string, string>): string | null {
  const a = h['authorization'];
  return a && a.startsWith('Bearer ') ? a.slice(7) : null;
}

export function resolveMembership(r: Req) {
  const { db } = r.ctx;
  const wanted = r.headers['x-household'];
  const rows = q.all(db, `SELECT m.*, h.status AS h_status FROM memberships m JOIN households h ON h.id=m.household_id
     WHERE m.user_id=? AND m.status='active' AND h.status<>'deleted' ${wanted ? 'AND m.household_id=?' : ''}`, ...(wanted ? [r.user!.id, wanted] : [r.user!.id]));
  if (wanted) { if (rows.length !== 1) throw notFound(); }
  else if (rows.length === 0) throw new HttpError(403, 'no_household');
  else if (rows.length > 1) throw bad('household_required');
  r.mem = rows[0] as any;
  r.household = q.get(db, `SELECT * FROM households WHERE id=?`, r.mem!.household_id)!;
}

export function dispatch(ctx: Ctx, method: string, rawUrl: string, headers: Record<string, string>, body: any): Reply {
  try {
    const url = new URL(rawUrl, 'http://x');
    for (const rt of routes) {
      if (rt.method !== method) continue;
      const m = rt.re.exec(url.pathname);
      if (!m) continue;
      const params: Record<string, string> = {};
      rt.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      const req: Req = { ctx, method, path: url.pathname, query: url.searchParams, params, body: body ?? {}, headers };
      authenticate(rt.access, req);
      const out = rt.handler(req) as any;
      if (out && typeof out === 'object' && typeof out.status === 'number' && 'body' in out) return out as Reply;
      return { status: 200, body: out ?? { ok: true } };
    }
    return { status: 404, body: { error: { code: 'not_found', message: 'Not found' } } };
  } catch (e: any) {
    if (e instanceof HttpError) return { status: e.status, body: { error: { code: e.code, message: e.message, ...(e.status === 402 ? { reason: (e as any).reason } : {}) } } };
    const diag = Math.random().toString(36).slice(2, 10);
    console.error('[diag ' + diag + ']', e?.message); // never log bodies/tokens
    return { status: 500, body: { error: { code: 'internal', message: 'Something went wrong', diagnosticId: diag } } };
  }
}

function authenticate(access: Access, req: Req) {
  if (access === 'public') return;
  const { ctx } = req;
  const tok = bearer(req.headers);
  if (access === 'operator' || access === 'operator-mfa') {
    const p = tok && verifyToken(ctx.secret, tok, 'admin', ctx.now());
    if (!p) throw new HttpError(401, 'unauthenticated');
    const op = q.get(ctx.db, `SELECT id,email FROM operators WHERE id=?`, p.sub);
    if (!op) throw new HttpError(401, 'unauthenticated');
    req.operator = op as any;
    return;
  }
  const p = tok && verifyToken(ctx.secret, tok, 'app', ctx.now());
  if (!p) throw new HttpError(401, 'unauthenticated');
  const u = q.get(ctx.db, `SELECT id,email,display_name FROM users WHERE id=? AND deleted_at IS NULL`, p.sub);
  if (!u) throw new HttpError(401, 'unauthenticated');
  req.user = u as any;
  if (access === 'user') return;
  resolveMembership(req);
  if (access === 'paid') {
    const e = entitlementOf(req.household!, ctx.now());
    if (!e.ok) { const err: any = new HttpError(402, 'entitlement_required'); err.reason = e.reason; throw err; }
  }
}
