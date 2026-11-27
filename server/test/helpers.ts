import { openDb, q } from '../src/db.ts';
import { createApp } from '../src/app.ts';
import { hashPassword, newTotpSecret, totp, uid } from '../src/security.ts';

export const T0 = Date.UTC(2026, 10, 25, 9, 0, 0); // Wed 25 Nov 2026
export const DAY = 86_400_000;
export function mkApp() {
  const clock = { t: T0 };
  const app = createApp({ db: openDb(), secret: 'test-secret-0123456789', now: () => clock.t });
  const totpSecret = newTotpSecret();
  q.run(app.ctx.db, `INSERT INTO operators(id,email,pw_hash,totp_secret,created_at) VALUES(?,?,?,?,?)`, 'op1', 'op@homi.test', hashPassword('operator-pass-123'), totpSecret, T0);
  return { app, clock, totpSecret };
}
export type Fx = ReturnType<typeof mkApp>;

export function api(fx: Fx, token?: string, household?: string) {
  const h = (): Record<string, string> => ({ ...(token ? { authorization: 'Bearer ' + token } : {}), ...(household ? { 'x-household': household } : {}) });
  return {
    get: (u: string) => fx.app.handle('GET', u, undefined, h()),
    post: (u: string, b: unknown = {}, extra: Record<string, string> = {}) => fx.app.handle('POST', u, b, { ...h(), ...extra }),
    patch: (u: string, b: unknown = {}) => fx.app.handle('PATCH', u, b, h()),
    put: (u: string, b: unknown = {}) => fx.app.handle('PUT', u, b, h()),
    del: (u: string) => fx.app.handle('DELETE', u, undefined, h()),
  };
}
export const body = (r: { body: any }) => r.body as any;

export function operator(fx: Fx) {
  const a = api(fx);
  const l = a.post('/admin-api/login', { email: 'op@homi.test', password: 'operator-pass-123' });
  const m = a.post('/admin-api/mfa', { mfaToken: body(l).mfaToken, code: totp(fx.totpSecret, fx.clock.t) });
  return api(fx, body(m).token);
}
const birth = (age: number) => ({ year: new Date(T0).getUTCFullYear() - age - 1, month: 1 });
export function register(fx: Fx, invite: string, email: string, age: number, name = email.split('@')[0]) {
  const r = api(fx).post('/api/auth/register', { invite, email, password: 'correct-horse-battery', displayName: name, birth: birth(age) });
  return r;
}
export function payFor(fx: Fx, hid: string, ref: string) {
  return operator(fx).post(`/admin-api/households/${hid}/payments`, { amountAgorot: 1000, currency: 'ILS', reference: ref, receivedAt: fx.clock.t });
}

/** A fully provisioned, paid household: owner(mom), teen(roi), child(itai). */
export function family(fx: Fx, username = 'cohen') {
  const op = operator(fx);
  const c = body(op.post('/admin-api/households', { username, guardianContact: 'mom@example.com' }));
  const hid = c.id as string;
  const mom = body(register(fx, c.ownerInvitation, `mom-${username}@x.test`, 40, 'Mom'));
  payFor(fx, hid, 'BIT-' + username + '-1');
  const momApi = api(fx, mom.token, hid);
  const inv = (role: string) => body(momApi.post('/api/invitations', { role })).token as string;
  const roi = body(register(fx, inv('teen'), `roi-${username}@x.test`, 15, 'Roi'));
  const itai = body(register(fx, inv('child'), `itai-${username}@x.test`, 9, 'Itai'));
  const me = (t: string) => body(api(fx, t, hid).get('/api/me')).user.id as string;
  return {
    hid, mom: momApi, roi: api(fx, roi.token, hid), itai: api(fx, itai.token, hid),
    ids: { mom: me(mom.token), roi: me(roi.token), itai: me(itai.token) }, tokens: { mom: mom.token, roi: roi.token, itai: itai.token }, op,
  };
}
export { q, uid };
