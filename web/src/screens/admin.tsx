import { useState } from 'react';
import { Screen, Btn, TextField, Card, Row, Status, useAction, Sheet, Skeleton, Field } from '../ui';
import { useApp, go, useRoute } from '../store';
import { adminApi, session, ApiError, bus } from '../api';
import { fmtDate, fmtMoney } from '../i18n';
import { useEffect, useState as useS, useCallback } from 'react';

function useAdmin<T>(path: string) {
  const [data, setData] = useS<T | null>(null); const [error, setError] = useS<ApiError | null>(null);
  const load = useCallback(async () => { setError(null); try { setData(await adminApi.get<T>(path)); } catch (e) { setError(e as ApiError); } }, [path]);
  useEffect(() => { void load(); const f = () => go('/admin'); bus.addEventListener('admin-unauth', f); return () => bus.removeEventListener('admin-unauth', f); }, [load]);
  return { data, error, reload: load };
}
const out = () => { session.admin = null; go('/admin'); };
function AErr({ e, retry }: { e: ApiError; retry(): void }) { const { t } = useApp(); return <div className="empty" role="alert"><h2>{e.status === 0 ? t('err.offline') : t('err.denied')}</h2><Btn kind="secondary" onClick={retry}>{t('common.retry')}</Btn></div>; }

export function AdminSignIn() { // S49
  const { t } = useApp(); const [email, setE] = useState(''); const [pw, setP] = useState(''); const [mfa, setMfa] = useState<string | null>(null); const [code, setC] = useState(''); const a = useAction();
  async function submit() {
    if (!mfa) { const r = await a.run(() => adminApi.post('/admin-api/login', { email, password: pw })); if (r) setMfa(r.mfaToken); }
    else { const r = await a.run(() => adminApi.post('/admin-api/mfa', { mfaToken: mfa, code })); if (r) { session.admin = r.token; go('/admin/overview'); } }
  }
  return (
    <Screen title={t('admin.signin')} backTo="/" action={<Btn busy={a.busy} onClick={submit} disabled={mfa ? code.length !== 6 : !email || !pw}>{mfa ? t('admin.verify') : t('login.submit')}</Btn>}>
      {!mfa ? <><TextField label={t('admin.identity')} type="email" value={email} onChange={setE} autoComplete="username" /><TextField label={t('login.password')} type="password" value={pw} onChange={setP} autoComplete="current-password" /></>
        : <TextField label={t('admin.mfa')} value={code} onChange={(v) => setC(v.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" hint={t('admin.mfaHint')} />}
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
    </Screen>
  );
}
export function AdminOverview() { // S50
  const { t, lang } = useApp(); const q = useAdmin<any>('/admin-api/overview');
  return (
    <Screen title={t('admin.overview')} right={<Btn kind="quiet" className="sm" onClick={out}>{t('more.signout')}</Btn>} action={<><Btn onClick={() => go('/admin/create')}>{t('admin.createHousehold')}</Btn><Btn kind="secondary" onClick={() => go('/admin/directory')}>{t('admin.search')}</Btn></>}>
      {q.error ? <AErr e={q.error} retry={q.reload} /> : !q.data ? <Skeleton /> : <>
        <Card tone="mint"><span className="label">{t('admin.active')}</span><h2>{q.data.active}</h2></Card>
        <Row title={t('admin.expiring')} right={<Status tone="wait">{q.data.expiring}</Status>} /><Row title={t('admin.pendingRequests')} right={<Status tone="wait">{q.data.pendingRequests}</Status>} />
        <Row title={t('admin.revenue')} sub={t('admin.last30')} right={<strong>{fmtMoney(lang, q.data.verifiedRevenueAgorot)}</strong>} onClick={() => go('/admin/revenue')} />
        <Row icon="alert" title={t('admin.alerts')} sub={t('admin.alertsText', { n: q.data.alerts })} /><Row icon="list" title={t('admin.audit')} onClick={() => go('/admin/audit')} /></>}
    </Screen>
  );
}
export function AdminDirectory() { // S51
  const { t, lang } = useApp(); const [qs, setQ] = useState(''); const [st, setSt] = useState(''); const q = useAdmin<{ households: any[] }>(`/admin-api/households?q=${encodeURIComponent(qs)}${st ? '&status=' + st : ''}`);
  return (
    <Screen title={t('admin.directory')} backTo="/admin/overview">
      <TextField label={t('admin.searchLabel')} value={qs} onChange={setQ} dirAuto />
      <div className="chips" role="group" aria-label={t('admin.status')}>{['', 'active', 'pending', 'suspended'].map((s) => <button key={s} className="chip" aria-pressed={st === s} onClick={() => setSt(s)}>{s ? t('admin.st.' + s) : t('admin.all')}</button>)}</div>
      {q.error ? <AErr e={q.error} retry={q.reload} /> : !q.data ? <Skeleton /> : <div className="list">{q.data.households.map((h) => <Row key={h.id} icon="home" title={<span dir="ltr">{h.username}</span>} sub={`${t('admin.members', { n: h.memberCount })} · ${h.paidThrough ? fmtDate(lang, h.paidThrough, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}`} right={<Status tone={h.status === 'active' ? 'ok' : h.status === 'suspended' ? 'bad' : 'wait'}>{t('admin.st.' + h.status)}</Status>} onClick={() => go('/admin/h/' + h.id)} />)}</div>}
    </Screen>
  );
}
export function AdminCreate() { // S52
  const { t } = useApp(); const [u, setU] = useState(''); const [c, setC] = useState(''); const [res, setRes] = useState<any>(null); const a = useAction();
  return (
    <Screen title={t('admin.create')} backTo="/admin/overview" action={!res ? <Btn busy={a.busy} disabled={u.length < 3 || !c} onClick={async () => { const r = await a.run(() => adminApi.post('/admin-api/households', { username: u, guardianContact: c })); if (r) setRes(r); }}>{t('admin.createPending')}</Btn> : <Btn onClick={() => go('/admin/h/' + res.id)}>{t('admin.open')}</Btn>}>
      {!res ? <><TextField label={t('admin.username')} value={u} onChange={setU} dirAuto error={a.code === 'username_taken' ? t('code.username_taken') : a.code === 'invalid_username' ? t('code.invalid_username') : null} hint={t('admin.usernameHint')} />
        <TextField label={t('admin.contact')} value={c} onChange={setC} dirAuto /><Card tone="blue"><p>{t('admin.retention')}</p></Card></> :
        <Card tone="mint"><h2>{t('admin.created')}</h2><p className="sec">{t('admin.inviteOnce')}</p><p dir="ltr" style={{ overflowWrap: 'anywhere', fontFamily: 'monospace' }}>{res.ownerInvitation}</p></Card>}
    </Screen>
  );
}
export function AdminDetail() { // S53-S57
  const { t, lang, toast } = useApp(); const id = useRoute().parts[2]; const q = useAdmin<any>('/admin-api/households/' + id);
  const [sheet, setSheet] = useState<null | 'pay' | 'suspend' | 'rename' | 'delete'>(null);
  return (
    <Screen title={t('admin.detail')} backTo="/admin/directory" action={q.data ? <Btn onClick={() => setSheet('pay')}>{t('admin.recordPayment')}</Btn> : undefined}>
      {q.error ? <AErr e={q.error} retry={q.reload} /> : !q.data ? <Skeleton /> : <>
        <Card><div className="kv"><span>ID</span><strong dir="ltr" style={{ fontSize: 12 }}>{q.data.id}</strong></div><div className="kv"><span>{t('admin.username')}</span><strong dir="ltr">{q.data.username}</strong></div>
          <div className="kv"><span>{t('admin.status')}</span><Status tone={q.data.status === 'active' ? 'ok' : q.data.status === 'suspended' ? 'bad' : 'wait'}>{t('admin.st.' + q.data.status)}</Status></div>
          <div className="kv"><span>{t('admin.paidThrough')}</span><strong>{q.data.paidThrough ? fmtDate(lang, q.data.paidThrough, { day: 'numeric', month: 'long', year: 'numeric' }) : '—'}</strong></div>
          <div className="kv"><span>{t('admin.membersLabel')}</span><strong>{q.data.memberCount}</strong></div></Card>
        <h2>{t('admin.paymentHistory')}</h2><div className="list">{q.data.payments.map((p: any, i: number) => <Row key={i} icon="card" title={fmtMoney(lang, p.amount_agorot)} sub={`${p.provider_ref} · ${fmtDate(lang, p.received_at)}`} />)}{q.data.requests.filter((r: any) => r.status === 'pending').map((r: any) => <Row key={r.id} icon="clock" title={t('admin.pendingRef')} sub={r.reference} right={<Status tone="wait">{t('pending.awaiting')}</Status>} />)}</div>
        <h2>{t('admin.auditEvents')}</h2><div className="list">{q.data.audit.slice(0, 6).map((e: any, i: number) => <Row key={i} icon="list" title={e.action} sub={fmtDate(lang, e.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} />)}</div>
        <Btn kind="secondary" onClick={() => setSheet('rename')}>{t('admin.rename')}</Btn>
        <Btn kind="secondary" onClick={() => setSheet('suspend')}>{q.data.status === 'suspended' ? t('admin.restore') : t('admin.suspend')}</Btn>
        <Btn kind="danger" onClick={() => setSheet('delete')}>{t('admin.delete')}</Btn>
        {sheet && <AdminSheet kind={sheet} h={q.data} onClose={() => setSheet(null)} onDone={() => { setSheet(null); toast(t('common.saved')); q.reload(); }} />}</>}
    </Screen>
  );
}
function AdminSheet({ kind, h, onClose, onDone }: { kind: 'pay' | 'suspend' | 'rename' | 'delete'; h: any; onClose(): void; onDone(): void }) {
  const { t, lang } = useApp(); const a = useAction(); const [ref, setRef] = useState(''); const [reason, setReason] = useState(''); const [name, setName] = useState(''); const [pw, setPw] = useState(''); const [conf, setConf] = useState('');
  const suspended = h.status === 'suspended';
  const [received, setReceived] = useState(new Date().toISOString().slice(0, 10));
  async function go2() {
    const base = '/admin-api/households/' + h.id;
    const r = await a.run(() => kind === 'pay' ? adminApi.post(base + '/payments', { amountAgorot: 1000, currency: 'ILS', reference: ref, receivedAt: new Date(received).getTime() })
      : kind === 'suspend' ? adminApi.post(base + (suspended ? '/restore' : '/suspend'), { reason }) : kind === 'rename' ? adminApi.post(base + '/rename', { username: name }) : adminApi.post(base + '/deletion', { password: pw, confirmUsername: conf }));
    if (r) onDone();
  }
  return (
    <Sheet title={t('admin.sheet.' + kind)} onClose={onClose}>
      {kind === 'pay' && <><Card tone="blue"><div className="kv"><span>{t('admin.amount')}</span><strong>{fmtMoney(lang, 1000)}</strong></div><div className="kv"><span>{t('admin.currency')}</span><strong>ILS</strong></div></Card>
        <TextField label={t('admin.extRef')} value={ref} onChange={setRef} dirAuto /><Field label={t('admin.received')}>{(id) => <input id={id} className="input" type="date" value={received} onChange={(e) => setReceived(e.target.value)} />}</Field>
        <p className="hint">{t('admin.periodPreview')}</p></>}
      {kind === 'suspend' && <><TextField label={t('admin.reason')} value={reason} onChange={setReason} multiline /><p className="hint">{t('admin.suspendNote')}</p></>}
      {kind === 'rename' && <><TextField label={t('admin.newUsername')} value={name} onChange={setName} dirAuto error={a.code === 'username_taken' ? t('code.username_taken') : null} /><Card tone="yellow"><p>{t('admin.aliasWarning')}</p></Card></>}
      {kind === 'delete' && <><Card tone="coral"><p>{t('admin.deleteWarning')}</p></Card><TextField label={t('admin.typeUsername', { u: h.username })} value={conf} onChange={setConf} dirAuto /><TextField label={t('del.password')} type="password" value={pw} onChange={setPw} /></>}
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
      <Btn kind={kind === 'delete' ? 'danger' : undefined} busy={a.busy} onClick={go2}>{t('admin.do.' + kind + (kind === 'suspend' && suspended ? '2' : ''))}</Btn>
    </Sheet>
  );
}
export function AdminRevenue() { // S59
  const { t, lang } = useApp(); const q = useAdmin<any>('/admin-api/revenue');
  return (
    <Screen title={t('admin.revenue')} backTo="/admin/overview">
      {q.error ? <AErr e={q.error} retry={q.reload} /> : !q.data ? <Skeleton /> : <><Card tone="mint"><span className="label">{t('admin.net')}</span><h2>{fmtMoney(lang, q.data.netAgorot)}</h2></Card>
        <Card><div className="kv"><span>{t('admin.receipts')}</span><strong>{fmtMoney(lang, q.data.receiptsAgorot)}</strong></div><div className="kv"><span>{t('admin.refunds')}</span><strong>{fmtMoney(lang, q.data.refundsAgorot)}</strong></div><div className="kv"><span>{t('admin.outstanding')}</span><strong>{q.data.outstandingRenewals}</strong></div></Card></>}
    </Screen>
  );
}
export function AdminAudit() { // S58
  const { t, lang } = useApp(); const q = useAdmin<{ events: any[] }>('/admin-api/audit');
  return (
    <Screen title={t('admin.audit')} backTo="/admin/overview">
      {q.error ? <AErr e={q.error} retry={q.reload} /> : !q.data ? <Skeleton /> : <div className="list">{q.data.events.map((e) => <Row key={e.id} icon="list" title={e.action} sub={`${e.actor_type} · ${e.outcome} · ${fmtDate(lang, e.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`} />)}</div>}
    </Screen>
  );
}
