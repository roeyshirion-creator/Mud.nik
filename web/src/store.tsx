import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api, bus, session, ApiError } from './api';
import { translate, dir } from './i18n';
import type { Lang } from './i18n';

export interface HH { id: string; username: string; role: 'owner' | 'guardian' | 'teen' | 'child'; status: string; paidThrough: number | null; entitlement: string; competition: boolean; canCreateCoupons: boolean; canDm: boolean }
export interface Me { user: { id: string; email: string; displayName: string }; households: HH[] }
interface Ctx {
  lang: Lang; setLang(l: Lang): void; t(k: string, v?: Record<string, string | number>): string;
  theme: 'light' | 'dark'; setTheme(t: 'light' | 'dark'): void;
  me: Me | null; hh: HH | null; guardian: boolean; refresh(): Promise<void>; signedIn(token: string, household?: string): void; signOut(): void; switchHousehold(id: string): void;
  toast(msg: string): void; loadingMe: boolean; epoch: number;
}
const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export function Provider({ children }: { children: ReactNode }) {
  const [lang, setLangS] = useState<Lang>((lsGet('homi.lang') as Lang) || 'he');
  const [theme, setThemeS] = useState<'light' | 'dark'>((lsGet('homi.theme') as 'light' | 'dark') || 'light');
  const [me, setMe] = useState<Me | null>(null);
  const [loadingMe, setLoadingMe] = useState(!!session.token);
  const [msg, setMsg] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0); // bump to drop all cached paid data (household switch, entitlement loss, sign-out)
  const timer = useRef<number>();
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = dir(lang); }, [lang]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const refresh = useCallback(async () => {
    if (!session.token) { setMe(null); setLoadingMe(false); return; }
    try {
      const m: Me = await api.get('/api/me');
      setMe(m);
      if (!m.households.find((h) => h.id === session.household)) session.household = m.households[0]?.id ?? null;
    } catch (e) { if (e instanceof ApiError && e.status === 401) { session.token = null; setMe(null); } }
    setLoadingMe(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const un = () => { session.token = null; session.household = null; setMe(null); setEpoch((e) => e + 1); };
    const ent = () => { setEpoch((e) => e + 1); void refresh(); };
    bus.addEventListener('unauth', un); bus.addEventListener('entitlement', ent);
    return () => { bus.removeEventListener('unauth', un); bus.removeEventListener('entitlement', ent); };
  }, [refresh]);
  const hh = me?.households.find((h) => h.id === session.household) ?? me?.households[0] ?? null;
  const v = useMemo<Ctx>(() => ({
    lang, setLang: (l) => { lsSet('homi.lang', l); setLangS(l); }, t: (k, vars) => translate(lang, k, vars),
    theme, setTheme: (t) => { lsSet('homi.theme', t); setThemeS(t); },
    me, hh, guardian: hh?.role === 'owner' || hh?.role === 'guardian', refresh, loadingMe, epoch,
    signedIn: (token, household) => { session.token = token; if (household) session.household = household; setLoadingMe(true); setEpoch((e) => e + 1); void refresh(); },
    signOut: () => { session.token = null; session.household = null; setMe(null); setEpoch((e) => e + 1); location.hash = '#/'; },
    switchHousehold: (id) => { session.household = id; setEpoch((e) => e + 1); void refresh(); },
    toast: (m) => { setMsg(m); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setMsg(null), 3200); },
  }), [lang, theme, me, hh, refresh, loadingMe, epoch]);
  return (
    <C.Provider value={v}>
      {children}
      <div aria-live="polite" role="status">{msg && <div className="toast">{msg}</div>}</div>
    </C.Provider>
  );
}

export function useRoute(): { path: string; parts: string[]; query: URLSearchParams } {
  const get = () => { const h = location.hash.replace(/^#/, '') || '/'; const [p, qs] = h.split('?'); return { path: p, parts: p.split('/').filter(Boolean), query: new URLSearchParams(qs ?? '') }; };
  const [r, setR] = useState(get);
  useEffect(() => { const f = () => setR(get()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return r;
}
export const go = (p: string) => { location.hash = '#' + p; };
export const back = (fallback = '/') => { if (history.length > 1) history.back(); else go(fallback); };

/** Data hook with skeleton/error/retry; refetches when the epoch changes so no stale household data survives a switch or lapse. */
export function useData<T>(path: string | null, deps: unknown[] = []) {
  const { epoch } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const n = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const my = ++n.current; setLoading(true); setError(null);
    try { const d = await api.get<T>(path); if (my === n.current) setData(d); }
    catch (e) { if (my === n.current) { setData(null); setError(e as ApiError); } }
    if (my === n.current) setLoading(false);
  }, [path]);
  useEffect(() => { setData(null); void load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, epoch, ...deps]);
  return { data, error, loading, reload: load };
}
