import { useState } from 'react';
import { Screen, Btn, TextField, Card, Row, Async, Status, useAction, Sheet, Field } from '../ui';
import { useApp, go, useData } from '../store';
import { api } from '../api';
import { LangSheet } from './entry';
import { fmtDate } from '../i18n';

export function More() {
  const { t, guardian, me, hh, switchHousehold, signOut } = useApp(); const [lang, setLang] = useState(false);
  return (
    <Screen title={t('tab.more')} tabs>
      {(me?.households.length ?? 0) > 1 && <Card><Field label={t('more.household')}>{(id) => <select id={id} className="input" value={hh?.id} onChange={(e) => switchHousehold(e.target.value)}>{me!.households.map((h) => <option key={h.id} value={h.id}>{h.username}</option>)}</select>}</Field></Card>}
      <div className="list">
        <Row icon="gift" title={t('rewards.title')} onClick={() => go('/rewards')} />
        <Row icon="ticket" title={t('coupons.title')} onClick={() => go('/coupons')} />
        <Row icon="trophy" title={t('lb.title')} onClick={() => go('/leaderboard')} />
        <Row icon="cart" title={t('shop.title')} onClick={() => go('/shopping')} />
        <Row icon="bell" title={t('notif.title')} onClick={() => go('/notifications')} />
        {guardian && <Row icon="users" title={t('family.title')} onClick={() => go('/family')} />}
        {guardian && <Row icon="card" title={t('billing.title')} onClick={() => go('/billing')} />}
        <Row icon="bell" title={t('notifset.title')} onClick={() => go('/notif-settings')} />
        <Row icon="shield" title={t('privacy.title')} onClick={() => go('/privacy')} />
        <Row icon="help" title={t('support.title')} onClick={() => go('/support')} />
        <Row icon="globe" title={t('lang.title')} onClick={() => setLang(true)} />
        <Row icon="logout" title={t('more.signout')} onClick={signOut} />
      </div>
      {lang && <LangSheet onClose={() => setLang(false)} />}
    </Screen>
  );
}

export function Family() { // S44
  const { t, me } = useApp(); const m = useData<{ members: any[] }>('/api/members'); const inv = useData<{ invitations: any[] }>('/api/invitations'); const a = useAction();
  return (
    <Screen title={t('family.title')} backTo="/more" tabs action={<Btn onClick={() => go('/invite')}>{t('family.invite')}</Btn>}>
      <Async q={m}>{(d) => <div className="list">{d.members.map((x) => <Card key={x.id}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><strong className="grow1">{x.displayName}{x.id === me?.user.id ? ' ' + t('lb.you') : ''}</strong><Status>{t('role.' + x.role)}</Status></div>
        {(x.role === 'teen' || x.role === 'child') && <><label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" style={{ width: 22, height: 22 }} checked={x.canCreateCoupons} onChange={async (e) => { await a.run(() => api.patch('/api/members/' + x.id, { canCreateCoupons: e.target.checked })); m.reload(); }} />{t('family.coupons')}</label>
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" style={{ width: 22, height: 22 }} checked={x.canDm} onChange={async (e) => { await a.run(() => api.patch('/api/members/' + x.id, { canDm: e.target.checked })); m.reload(); }} />{t('family.dm')}</label></>}</Card>)}</div>}</Async>
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
      <h2>{t('family.invitations')}</h2>
      <Async q={inv} rows={1}>{(d) => <div className="list">{d.invitations.slice(0, 6).map((i) => <Row key={i.id} icon="paper" title={t('role.' + i.role)} sub={i.used_at ? t('inv.used') : i.revoked_at ? t('inv.revoked') : t('inv.expires', { date: fmtDate('he', i.expires_at) })} right={!i.used_at && !i.revoked_at ? <Btn kind="sm" className="sm" onClick={async () => { await api.del('/api/invitations/' + i.id); inv.reload(); }}>{t('inv.revoke')}</Btn> : undefined} />)}</div>}</Async>
    </Screen>
  );
}
export function Invite() { // S45
  const { t, toast } = useApp(); const [role, setRole] = useState('teen'); const [hours, setHours] = useState('48'); const [res, setRes] = useState<any>(null); const a = useAction();
  const link = res ? `${location.origin}/#/join?invite=${res.token}` : '';
  return (
    <Screen title={t('invite.title')} backTo="/family" action={!res ? <Btn busy={a.busy} onClick={async () => { const r = await a.run(() => api.post('/api/invitations', { role, hours: Number(hours) })); if (r) setRes(r); }}>{t('invite.create')}</Btn> : <Btn onClick={async () => { try { if (navigator.share) await navigator.share({ title: 'Homi', text: link }); else { await navigator.clipboard.writeText(link); toast(t('invite.copied')); } } catch { /* cancelled */ } }}>{t('invite.share')}</Btn>}>
      {!res ? <>
        <Field label={t('invite.role')}>{(id) => <select id={id} className="input" value={role} onChange={(e) => setRole(e.target.value)}><option value="guardian">{t('role.guardian')}</option><option value="teen">{t('role.teen')}</option><option value="child">{t('role.child')}</option></select>}</Field>
        <Field label={t('invite.expiry')}>{(id) => <select id={id} className="input" value={hours} onChange={(e) => setHours(e.target.value)}><option value="24">24</option><option value="48">48</option><option value="168">168</option></select>}</Field>
        <Card tone="blue"><p>{t('invite.consent')}</p></Card>{a.error && <div className="banner err" role="alert">{a.error}</div>}</> :
        <><Card tone="mint"><h2>{t('invite.ready')}</h2><p className="sec">{t('invite.once')}</p><p dir="ltr" style={{ overflowWrap: 'anywhere', fontFamily: 'monospace' }}>{res.token}</p></Card><Card><p className="sec">{t('invite.qrNote')}</p></Card></>}
    </Screen>
  );
}

export function Privacy() { // S46
  const { t, hh } = useApp(); const [doc, setDoc] = useState<'terms' | 'privacy' | null>(null); const [data, setData] = useState<any>(null); const a = useAction();
  const legal = useData<{ text: string; status: string }>(doc ? '/api/legal/' + doc : null, [doc]);
  return (
    <Screen title={t('privacy.title')} backTo={hh?.entitlement === 'active' ? '/more' : '/home'} tabs={hh?.entitlement === 'active'}>
      <Card tone="mint"><h2>{t('privacy.use')}</h2><p>{t('privacy.useText')}</p></Card>
      <Card><h2>{t('privacy.retention')}</h2><p className="sec">{t('privacy.retentionText')}</p></Card>
      <Btn kind="secondary" busy={a.busy} onClick={async () => { const d = await a.run(() => api.get('/api/privacy/export')); if (d) { setData(d); const b = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }); const u = URL.createObjectURL(b); const el = document.createElement('a'); el.href = u; el.download = 'homi-export.json'; el.click(); URL.revokeObjectURL(u); } }}>{t('privacy.export')}</Btn>
      {data && <p className="hint" role="status">{t('privacy.exported')}</p>}
      <div className="list"><Row icon="paper" title={t('legal.terms')} onClick={() => setDoc('terms')} /><Row icon="paper" title={t('legal.privacy')} onClick={() => setDoc('privacy')} /><Row icon="help" title={t('support.title')} onClick={() => go('/support')} /></div>
      <Btn kind="danger" onClick={() => go('/delete-account')}>{t('privacy.delete')}</Btn>
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
      {doc && <Sheet title={t('legal.' + doc)} onClose={() => setDoc(null)}><div className="banner">{t('legal.draft')}</div>{legal.data ? <p>{legal.data.text}</p> : <p>…</p>}</Sheet>}
    </Screen>
  );
}
export function DeleteAccount() { // S47
  const { t, signOut } = useApp(); const [pw, setPw] = useState(''); const a = useAction();
  return (
    <Screen title={t('del.title')} backTo="/privacy" action={<><Btn kind="danger" busy={a.busy} disabled={!pw} onClick={async () => { if (confirm(t('del.confirm')) && (await a.run(() => api.post('/api/privacy/delete-account', { password: pw })))) signOut(); }}>{t('del.submit')}</Btn><Btn kind="quiet" onClick={() => go('/privacy')}>{t('common.cancel')}</Btn></>}>
      <Card tone="coral"><h2>{t('del.consequences')}</h2><p>{t('del.consequencesText')}</p></Card>
      <Card><h2>{t('del.shared')}</h2><p className="sec">{t('del.sharedText')}</p></Card>
      <TextField label={t('del.password')} type="password" value={pw} onChange={setPw} autoComplete="current-password" error={a.code === 'reauth_required' ? t('code.reauth_required') : a.code === 'owner_has_members' ? t('code.owner_has_members') : null} />
    </Screen>
  );
}
export function Support() { // S48
  const { t, toast } = useApp(); const [cat, setCat] = useState('other'); const [d, setD] = useState(''); const [diag, setDiag] = useState(''); const a = useAction();
  return (
    <Screen title={t('support.title')} backTo action={<Btn busy={a.busy} disabled={d.trim().length < 5} onClick={async () => { if (await a.run(() => api.post('/api/support', { category: cat, description: d, diagnosticId: diag || undefined }))) { toast(t('support.sent')); history.back(); } }}>{t('support.send')}</Btn>}>
      <Field label={t('support.category')}>{(id) => <select id={id} className="input" value={cat} onChange={(e) => setCat(e.target.value)}>{['account', 'billing', 'safety', 'bug', 'other'].map((c) => <option key={c} value={c}>{t('support.c.' + c)}</option>)}</select>}</Field>
      <TextField label={t('support.desc')} value={d} onChange={setD} multiline maxLength={2000} /><TextField label={t('support.diag')} value={diag} onChange={setDiag} dirAuto maxLength={40} />
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
    </Screen>
  );
}
