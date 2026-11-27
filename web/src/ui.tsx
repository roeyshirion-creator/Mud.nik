import { useEffect, useId, useRef } from 'react';
import type { ReactNode, ButtonHTMLAttributes } from 'react';
import { Icon } from './icons';
import type { IconName } from './icons';
import { useApp, go, back, useData } from './store';
import { ApiError } from './api';
import { Offline } from './art';

export function Screen({ title, backTo, right, tabs, action, children, noHeader }: { title?: string; backTo?: string | boolean; right?: ReactNode; tabs?: boolean; action?: ReactNode; children: ReactNode; noHeader?: boolean }) {
  const { t, lang } = useApp();
  return (
    <div className="app" lang={lang}>
      {!noHeader && (
        <header className="hdr">
          {backTo !== undefined && backTo !== false && (
            <button className="iconbtn" aria-label={t('common.back')} onClick={() => (typeof backTo === 'string' ? go(backTo) : back())}><Icon name="back" /></button>
          )}
          <h1 id="screen-title">{title}</h1>
          {right}
        </header>
      )}
      <main className={'main' + (tabs ? ' hasTabs' : ' noTabs') + (action ? ' hasAction' : '')} aria-labelledby={title ? 'screen-title' : undefined}>{children}</main>
      {action && <div className={'actionbar' + (tabs ? ' withTabs' : '')}>{action}</div>}
      {tabs && <TabBar />}
    </div>
  );
}
const TABS: { to: string; icon: IconName; k: string; match: RegExp }[] = [
  { to: '/home', icon: 'home', k: 'tab.home', match: /^\/home/ },
  { to: '/tasks', icon: 'tasks', k: 'tab.tasks', match: /^\/(tasks|task|approvals|approval|open)/ },
  { to: '/chat', icon: 'chat', k: 'tab.chat', match: /^\/(chat|thread)/ },
  { to: '/calendar', icon: 'calendar', k: 'tab.calendar', match: /^\/(calendar|event)/ },
  { to: '/more', icon: 'more', k: 'tab.more', match: /^\/(more|rewards|coupon|leaderboard|archive|shopping|family|invite|privacy|support|notifications|billing|settings|redeem|reward)/ },
];
function TabBar() {
  const { t } = useApp();
  const p = location.hash.replace(/^#/, '') || '/';
  const unread = useData<{ unread: number }>('/api/notifications');
  return (
    <nav className="tabs" aria-label={t('tab.nav')}>
      {TABS.map((x) => (
        <button key={x.to} className="tab" aria-current={x.match.test(p) ? 'page' : undefined} onClick={() => go(x.to)}>
          <Icon name={x.icon} />{t(x.k)}
          {x.to === '/more' && (unread.data?.unread ?? 0) > 0 && <span className="badge" aria-label={t('notif.unread', { n: unread.data!.unread })}>{unread.data!.unread}</span>}
        </button>
      ))}
    </nav>
  );
}
export function Btn({ kind, busy, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'secondary' | 'quiet' | 'danger' | 'sm'; busy?: boolean }) {
  return <button {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={'btn ' + (kind ?? '') + ' ' + (p.className ?? '')}>{children}</button>;
}
export function Field({ label, error, hint, children }: { label: string; error?: string | null; hint?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId(); const d = error ? id + 'e' : hint ? id + 'h' : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id, d)}
      {error ? <div className="err" id={id + 'e'} role="alert">{error}</div> : hint ? <div className="hint" id={id + 'h'}>{hint}</div> : null}
    </div>
  );
}
export function TextField({ label, value, onChange, error, hint, type = 'text', multiline, autoComplete, dirAuto, inputMode, maxLength }: { label: string; value: string; onChange(v: string): void; error?: string | null; hint?: string; type?: string; multiline?: boolean; autoComplete?: string; dirAuto?: boolean; inputMode?: 'numeric' | 'text' | 'email'; maxLength?: number }) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(id, d) => multiline
        ? <textarea id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={d} maxLength={maxLength} />
        : <input id={id} className="input" type={type} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={d} autoComplete={autoComplete} dir={dirAuto || type === 'email' || type === 'password' ? 'auto' : undefined} inputMode={inputMode} maxLength={maxLength} />}
    </Field>
  );
}
export function Card({ tone, children, as: As = 'section', ...rest }: { tone?: 'mint' | 'blue' | 'yellow' | 'coral'; children: ReactNode; as?: any; [k: string]: any }) {
  return <As className={'card ' + (tone ?? '')} {...rest}>{children}</As>;
}
export function Row({ icon, title, sub, right, onClick, label }: { icon?: IconName; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; label?: string }) {
  const Tag: any = onClick ? 'button' : 'div';
  return (
    <Tag className="row" onClick={onClick} aria-label={label} style={onClick ? undefined : { cursor: 'default' }}>
      {icon && <Icon name={icon} />}
      <span className="grow"><span className="t">{title}</span>{sub && <span className="sec">{sub}</span>}</span>
      {right}{onClick && !right && <Icon name="chevron" size={20} />}
    </Tag>
  );
}
export function Status({ tone, children }: { tone?: 'ok' | 'wait' | 'bad'; children: ReactNode }) { return <span className={'status ' + (tone ?? '')}>{children}</span>; }
export function Seg<T extends string>({ value, onChange, items, label }: { value: T; onChange(v: T): void; items: { v: T; label: string }[]; label: string }) {
  return <div className="seg" role="tablist" aria-label={label}>{items.map((i) => <button key={i.v} role="tab" aria-selected={value === i.v} onClick={() => onChange(i.v)}>{i.label}</button>)}</div>;
}
export function Skeleton({ rows = 3, h = 64 }: { rows?: number; h?: number }) {
  const { t } = useApp();
  return <div className="list" aria-busy="true" aria-label={t('common.loading')}>{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: h }} />)}</div>;
}
export function Empty({ art, title, text, action }: { art: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return <div className="empty">{art}<h2>{title}</h2>{text && <p className="sec">{text}</p>}{action}</div>;
}
export function ErrorState({ error, retry }: { error: ApiError; retry(): void }) {
  const { t } = useApp();
  const offline = error.status === 0;
  return (
    <div className="empty" role="alert">
      {offline && <Offline />}
      <h2>{offline ? t('err.offline') : error.status === 402 ? t('err.entitlement') : error.status === 403 || error.status === 404 ? t('err.denied') : t('err.generic')}</h2>
      {error.diag && <p className="hint">{t('err.diag', { id: error.diag })}</p>}
      {error.status === 403 || error.status === 404 ? <Btn kind="secondary" onClick={() => go('/home')}>{t('err.safeReturn')}</Btn> : <Btn kind="secondary" onClick={retry}>{t('common.retry')}</Btn>}
    </div>
  );
}
/** Renders loading skeleton / error with Retry / children - the standard data-screen contract. */
export function Async<T>({ q, children, rows, h }: { q: { data: T | null; error: ApiError | null; loading: boolean; reload(): void }; children: (d: T) => ReactNode; rows?: number; h?: number }) {
  if (q.error) return <ErrorState error={q.error} retry={q.reload} />;
  if (q.loading || !q.data) return <Skeleton rows={rows} h={h} />;
  return <>{children(q.data)}</>;
}
export function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const { t } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="sheetwrap" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center' }}><h2 style={{ flex: 1 }}>{title}</h2><button className="iconbtn" aria-label={t('common.close')} onClick={onClose}><Icon name="close" /></button></div>
        {children}
      </div>
    </div>
  );
}
export function Ring({ done, total, label }: { done: number; total: number; label: string }) {
  const r = 30, c = 2 * Math.PI * r, f = total ? done / total : 0;
  return (
    <svg className="ring" viewBox="0 0 72 72" role="img" aria-label={label}>
      <circle cx="36" cy="36" r={r} fill="none" stroke="var(--border)" strokeWidth="8" />
      <circle cx="36" cy="36" r={r} fill="none" stroke="var(--primary)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 36 36)" />
      <text x="36" y="41" textAnchor="middle" fontSize="16" fontWeight="700" fill="var(--ink)">{done}/{total}</text>
    </svg>
  );
}
/** Guard hook for submit handlers: busy flag + inline error + preserved input. */
import { useState } from 'react';
export function useAction() {
  const { t } = useApp();
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [code, setCode] = useState<string | null>(null);
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true); setError(null); setCode(null);
    try { return await fn(); }
    catch (e) { const a = e as ApiError; setCode(a.code); setError(a.status === 0 ? t('err.offline') : t('code.' + a.code) !== 'code.' + a.code ? t('code.' + a.code) : t('err.generic')); }
    finally { setBusy(false); }
  }
  return { busy, error, code, run, clear: () => setError(null) };
}
export const pointsLabel = (t: (k: string, v?: any) => string, n: number) => t('pts', { n });
