import { useState } from 'react';
import { Screen, Btn, TextField, Card, Sheet, useAction, Field } from '../ui';
import { HouseHero, Success } from '../art';
import { useApp, go } from '../store';
import { api } from '../api';

const BIRTH = 'homi.birth';
const readBirth = (): { year: number; month: number } | null => { try { return JSON.parse(sessionStorage.getItem(BIRTH) ?? 'null'); } catch { return null; } };

export function LangSheet({ onClose }: { onClose(): void }) {
  const { t, lang, setLang, theme, setTheme } = useApp();
  return (
    <Sheet title={t('lang.title')} onClose={onClose}>
      <div className="chips" role="group" aria-label={t('lang.title')}>
        <button className="chip" aria-pressed={lang === 'he'} onClick={() => setLang('he')}>עברית</button>
        <button className="chip" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
      </div>
      <div className="chips" role="group" aria-label={t('theme.title')}>
        <button className="chip" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>{t('theme.light')}</button>
        <button className="chip" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>{t('theme.dark')}</button>
      </div>
    </Sheet>
  );
}

export function Welcome() { // S01
  const { t } = useApp(); const [lang, setLang] = useState(false);
  return (
    <Screen noHeader action={<><Btn onClick={() => go('/age')}>{t('welcome.create')}</Btn><div style={{ display: 'flex', gap: 8 }}><Btn kind="quiet" onClick={() => go('/login')}>{t('welcome.signin')}</Btn><Btn kind="quiet" onClick={() => setLang(true)}>{t('welcome.language')}</Btn></div></>}>
      <div className="hero" style={{ paddingTop: 'calc(var(--safe-top) + 24px)' }}>
        <HouseHero label={t('art.house')} />
        <div className="wordmark" aria-label="Homi">Homi</div>
        <h1 style={{ fontSize: 24 }}>{t('welcome.tagline')}</h1>
        <p className="sec">{t('welcome.sub')}</p>
      </div>
      {lang && <LangSheet onClose={() => setLang(false)} />}
    </Screen>
  );
}

export function AgeGate() { // S02
  const { t, lang } = useApp();
  const now = new Date(); const [m, setM] = useState(''); const [y, setY] = useState('');
  const a = useAction();
  const months = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en', { month: 'long' }).format(new Date(2000, i, 1)));
  async function next() {
    if (!m || !y) return;
    const r = await a.run(() => api.post('/api/auth/age-check', { year: Number(y), month: Number(m) }));
    if (!r) return;
    try { sessionStorage.setItem(BIRTH, JSON.stringify({ year: Number(y), month: Number(m) })); } catch { /* ignore */ }
    go(r.requiresGuardian ? '/consent' : '/join');
  }
  return (
    <Screen title={t('age.title')} backTo="/" action={<Btn onClick={next} busy={a.busy} disabled={!m || !y}>{t('common.continue')}</Btn>}>
      <Field label={t('age.month')}>{(id) => <select id={id} className="input" value={m} onChange={(e) => setM(e.target.value)}><option value="">—</option>{months.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}</select>}</Field>
      <Field label={t('age.year')}>{(id) => <select id={id} className="input" value={y} onChange={(e) => setY(e.target.value)}><option value="">—</option>{Array.from({ length: 100 }, (_, i) => now.getFullYear() - i).map((v) => <option key={v} value={v}>{v}</option>)}</select>}</Field>
      <Card tone="blue"><h2>{t('age.why')}</h2><p>{t('age.whyText')}</p></Card>
      <Card><p className="sec">{t('age.notice')}</p></Card>
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
    </Screen>
  );
}

export function GuardianConsent() { // S03 - minors never self-register; a guardian issues the invitation and gives consent
  const { t } = useApp();
  return (
    <Screen title={t('consent.title')} backTo="/age" action={<><Btn onClick={() => go('/join')}>{t('consent.haveInvite')}</Btn><Btn kind="quiet" onClick={() => go('/')}>{t('common.cancel')}</Btn></>}>
      <Card tone="mint"><h2>{t('consent.summary')}</h2><p>{t('consent.summaryText')}</p></Card>
      <Card><h2>{t('consent.how')}</h2><ol style={{ margin: 0, paddingInlineStart: 20 }}><li>{t('consent.step1')}</li><li>{t('consent.step2')}</li><li>{t('consent.step3')}</li></ol></Card>
      <Card><h2>{t('consent.privacy')}</h2><p className="sec">{t('consent.privacyText')}</p></Card>
    </Screen>
  );
}

export function Login() { // S04
  const { t, signedIn } = useApp();
  const [email, setE] = useState(''); const [pw, setP] = useState(''); const [show, setS] = useState(false); const a = useAction();
  async function submit(e: React.FormEvent) { e.preventDefault(); const r = await a.run(() => api.post('/api/auth/login', { email, password: pw })); if (r) { signedIn(r.token); go('/home'); } }
  return (
    <Screen title={t('login.title')} backTo="/" action={<><Btn onClick={submit} busy={a.busy} disabled={!email || !pw}>{t('login.submit')}</Btn><Btn kind="quiet" onClick={() => go('/recover')}>{t('login.forgot')}</Btn></>}>
      <form onSubmit={submit} className="list" style={{ gap: 16 }}>
        <TextField label={t('login.email')} type="email" value={email} onChange={setE} autoComplete="username" />
        <TextField label={t('login.password')} type={show ? 'text' : 'password'} value={pw} onChange={setP} autoComplete="current-password" error={a.error} />
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={show} onChange={(e) => setS(e.target.checked)} style={{ width: 22, height: 22 }} />{t('login.show')}</label>
        <button type="submit" className="sr">{t('login.submit')}</button>
      </form>
    </Screen>
  );
}

export function Recovery() { // S05
  const { t } = useApp(); const [email, setE] = useState(''); const [sent, setSent] = useState(false); const a = useAction();
  return (
    <Screen title={t('recover.title')} backTo="/login" action={!sent ? <Btn busy={a.busy} disabled={!email} onClick={async () => { if (await a.run(() => api.post('/api/auth/recover', { email }))) setSent(true); }}>{t('recover.send')}</Btn> : <Btn onClick={() => go('/login')}>{t('common.back')}</Btn>}>
      {!sent ? <TextField label={t('recover.email')} type="email" value={email} onChange={setE} error={a.error} /> : <div className="empty"><Success /><h2>{t('recover.sentTitle')}</h2><p className="sec" role="status">{t('recover.neutral')}</p></div>}
    </Screen>
  );
}

export function Join() { // S06 - household access with a single-use invitation (register or redeem)
  const { t, me, signedIn, refresh } = useApp();
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [invite, setI] = useState(q.get('invite') ?? ''); const [email, setE] = useState(''); const [pw, setP] = useState(''); const [name, setN] = useState('');
  const a = useAction(); const birth = readBirth();
  const [by, setBy] = useState(birth ? String(birth.year) : ''); const [bm, setBm] = useState(birth ? String(birth.month) : '');
  const signed = !!me;
  async function submit() {
    const b = { year: Number(by), month: Number(bm) };
    if (signed) { const r = await a.run(() => api.post('/api/invitations/redeem', { invite, birth: b })); if (r) { await refresh(); go('/home'); } return; }
    const r = await a.run(() => api.post('/api/auth/register', { invite, email, password: pw, displayName: name, birth: b }));
    if (r) { signedIn(r.token, r.householdId); go('/home'); }
  }
  const ready = invite && by && bm && (signed || (email && pw.length >= 10 && name));
  return (
    <Screen title={t('join.title')} backTo={signed ? undefined : '/age'} action={<Btn onClick={submit} busy={a.busy} disabled={!ready}>{t('join.submit')}</Btn>}>
      <Card tone="mint"><p>{t('join.explain')}</p></Card>
      <TextField label={t('join.invite')} value={invite} onChange={setI} dirAuto hint={t('join.inviteHint')} error={a.code === 'invalid_invitation' ? t('code.invalid_invitation') : null} />
      {!signed && <><TextField label={t('join.name')} value={name} onChange={setN} maxLength={40} />
        <TextField label={t('login.email')} type="email" value={email} onChange={setE} autoComplete="email" error={a.code === 'account_exists' ? t('code.account_exists') : null} />
        <TextField label={t('join.password')} type="password" value={pw} onChange={setP} autoComplete="new-password" hint={t('join.passwordHint')} /></>}
      {(signed || !birth) && <div style={{ display: 'flex', gap: 12 }}>
        <TextField label={t('age.month')} value={bm} onChange={setBm} inputMode="numeric" maxLength={2} /><TextField label={t('age.year')} value={by} onChange={setBy} inputMode="numeric" maxLength={4} /></div>}
      {a.error && a.code !== 'invalid_invitation' && a.code !== 'account_exists' && <div className="banner err" role="alert">{a.error}</div>}
      {signed && <Btn kind="quiet" onClick={() => go('/home')}>{t('common.back')}</Btn>}
    </Screen>
  );
}
