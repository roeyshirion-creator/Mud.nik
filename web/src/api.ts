export class ApiError extends Error {
  status: number; code: string; reason?: string; diag?: string;
  constructor(status: number, code: string, message: string, reason?: string, diag?: string) { super(message); this.status = status; this.code = code; this.reason = reason; this.diag = diag; }
}
const K = { token: 'homi.token', hh: 'homi.household', admin: 'homi.admin', queue: 'homi.queue' };
const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage unavailable: session only */ } },
};
export const session = {
  get token() { return ls.get(K.token); }, set token(v: string | null) { ls.set(K.token, v); },
  get household() { return ls.get(K.hh); }, set household(v: string | null) { ls.set(K.hh, v); },
  get admin() { return ls.get(K.admin); }, set admin(v: string | null) { ls.set(K.admin, v); },
};
export const bus = new EventTarget();
const emit = (n: string, d?: unknown) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));

export async function call<T = any>(method: string, url: string, body?: unknown, o: { admin?: boolean; headers?: Record<string, string> } = {}): Promise<T> {
  const h: Record<string, string> = { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...o.headers };
  const tok = o.admin ? session.admin : session.token;
  if (tok) h.authorization = 'Bearer ' + tok;
  if (!o.admin && session.household) h['x-household'] = session.household;
  let res: Response;
  try { res = await fetch(url, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, 'offline', 'offline'); }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data as T;
  const e = data?.error ?? {};
  if (res.status === 401 && !url.includes('/auth/login') && !url.includes('/admin-api/login') && !url.includes('/mfa')) emit(o.admin ? 'admin-unauth' : 'unauth');
  if (res.status === 402) emit('entitlement', e.reason); // paid-content state must be dropped by the app
  throw new ApiError(res.status, e.code ?? 'error', e.message ?? 'error', e.reason, e.diagnosticId);
}
export const api = {
  get: <T = any>(u: string) => call<T>('GET', u),
  post: <T = any>(u: string, b: unknown = {}, headers?: Record<string, string>) => call<T>('POST', u, b, { headers }),
  patch: <T = any>(u: string, b: unknown) => call<T>('PATCH', u, b),
  put: <T = any>(u: string, b: unknown) => call<T>('PUT', u, b),
  del: <T = any>(u: string) => call<T>('DELETE', u),
};
export const adminApi = {
  get: <T = any>(u: string) => call<T>('GET', u, undefined, { admin: true }),
  post: <T = any>(u: string, b: unknown = {}) => call<T>('POST', u, b, { admin: true }),
};

// ---- offline command queue: pending commands are persisted with idempotency keys and never shown as confirmed.
interface Queued { id: string; url: string; body: any; household: string | null }
const readQ = (): Queued[] => { try { return JSON.parse(ls.get(K.queue) ?? '[]'); } catch { return []; } };
export const queue = {
  all: readQ,
  push(item: Queued) { ls.set(K.queue, JSON.stringify([...readQ(), item])); emit('queue'); },
  clear() { ls.set(K.queue, null); emit('queue'); },
  async flush() {
    for (const it of readQ()) {
      try {
        await call('POST', it.url, it.body, { headers: it.household ? { 'x-household': it.household } : {} });
      } catch (e) { if (e instanceof ApiError && e.status === 0) return; /* still offline */ }
      ls.set(K.queue, JSON.stringify(readQ().filter((x) => x.id !== it.id))); // delivered or permanently rejected (e.g. 4xx): drop
      emit('queue');
    }
  },
};
/** Idempotent command: sent now, or persisted for retry when offline. Returns 'sent' | 'queued'. */
export async function command(url: string, body: Record<string, unknown> & { clientId?: string }): Promise<'sent' | 'queued'> {
  try { await call('POST', url, body); return 'sent'; }
  catch (e) {
    if (e instanceof ApiError && e.status === 0) { queue.push({ id: String(body.clientId ?? crypto.randomUUID()), url, body, household: session.household }); return 'queued'; }
    throw e;
  }
}
if (typeof window !== 'undefined') window.addEventListener('online', () => void queue.flush());
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
