import { useState } from 'react';
import { Screen, Btn, TextField, Card, Async, Status, useAction, Row } from '../ui';
import { Locked, Success } from '../art';
import { useApp, go, useData } from '../store';
import { api } from '../api';
import { fmtDate, fmtMoney } from '../i18n';

interface BS { priceAgorot: number; entitlement: string; paidThrough: number | null; pendingRequest: { reference: string; created_at: number } | null; guardianOnlyRenewal?: boolean; payments?: { kind: string; amount_agorot: number; received_at: number }[] }

/** S07/S08/S09 - shown whenever the household has no paid entitlement. Billing/privacy/support remain reachable. */
export function EntitlementGate() {
  const { t, lang, guardian, hh, signOut } = useApp();
  const b = useData<BS>('/api/billing/status');
  const [ref, setRef] = useState(''); const a = useAction();
  return (
    <Screen title={t(hh?.entitlement === 'expired' ? 'expired.title' : hh?.entitlement === 'suspended' ? 'suspended.title' : 'pay.title')}
      right={<button className="iconbtn" aria-label={t('more.signout')} onClick={signOut}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10 5H5v14h5M15 8l4 4-4 4M19 12H9" /></svg></button>}>
      <Async q={b}>{(s) => {
        const pending = s.pendingRequest;
        if (!guardian) return (
          <div className="empty"><Locked label={t('art.locked')} /><h2>{t(s.entitlement === 'expired' ? 'expired.paidEnded' : 'pay.waitingGuardian')}</h2>
            {s.paidThrough && <p className="sec">{t('expired.retention')}</p>}<p className="sec">{t('expired.guardianOnly')}</p>
            <Btn kind="secondary" onClick={() => go('/privacy')}>{t('expired.account')}</Btn></div>);
        if (hh?.entitlement === 'suspended') return <div className="empty"><Locked /><h2>{t('suspended.title')}</h2><p className="sec">{t('suspended.text')}</p><Btn kind="secondary" onClick={() => go('/support')}>{t('pay.contact')}</Btn></div>;
        return <>
          <Card tone="mint"><h2>{t('pay.price', { price: fmtMoney(lang, s.priceAgorot) })}</h2>
            {s.paidThrough && <p className="sec">{t('expired.until', { date: fmtDate(lang, s.paidThrough, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>}</Card>
          {pending ? <Card><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Status tone="wait">{t('pending.awaiting')}</Status></div>
              <div className="kv"><span>{t('pending.reference')}</span><strong dir="ltr">{pending.reference}</strong></div><p className="sec">{t('pending.noAccess')}</p></Card>
            : <Card><h2>{t('pay.how')}</h2><ol style={{ margin: 0, paddingInlineStart: 20 }}><li>{t('pay.step1')}</li><li>{t('pay.step2')}</li><li>{t('pay.step3')}</li></ol>
              <p className="hint">{t('pay.eligibility')}</p></Card>}
          {!pending && <TextField label={t('pay.reference')} value={ref} onChange={setRef} dirAuto hint={t('pay.referenceHint')} error={a.error} />}
          {pending ? <Btn onClick={() => window.location.reload()}>{t('pending.refresh')}</Btn>
            : <Btn busy={a.busy} disabled={ref.trim().length < 4} onClick={async () => { if (await a.run(() => api.post('/api/billing/request', { reference: ref.trim() }))) { b.reload(); } }}>{t('pay.submit')}</Btn>}
          <Btn kind="quiet" onClick={() => go('/support')}>{t('pay.contact')}</Btn>
          <Row icon="shield" title={t('privacy.title')} onClick={() => go('/privacy')} />
        </>;
      }}</Async>
    </Screen>
  );
}
export function PaidOk() { return <div className="empty"><Success /></div>; }
export function Billing() { // reachable from More for guardians
  const { t, lang } = useApp(); const b = useData<BS>('/api/billing/status');
  return (
    <Screen title={t('billing.title')} backTo="/more" tabs>
      <Async q={b}>{(s) => <>
        <Card tone="mint"><h2>{fmtMoney(lang, s.priceAgorot)} / {t('pay.perMonth')}</h2><Status tone={s.entitlement === 'active' ? 'ok' : 'wait'}>{t('ent.' + s.entitlement)}</Status>
          {s.paidThrough && <p>{t('expired.until', { date: fmtDate(lang, s.paidThrough, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>}</Card>
        {s.guardianOnlyRenewal ? <p className="sec">{t('expired.guardianOnly')}</p> : <>
          <h2>{t('billing.history')}</h2>
          <div className="list">{(s.payments ?? []).map((p, i) => <Row key={i} icon="card" title={fmtMoney(lang, p.amount_agorot)} sub={fmtDate(lang, p.received_at)} />)}</div>
          <Btn kind="secondary" onClick={() => go('/billing-request')}>{t('billing.renew')}</Btn></>}
      </>}</Async>
    </Screen>
  );
}
