import { useState } from 'react';
import { Screen, Btn, TextField, Card, Row, Async, Status, Seg, Sheet, Empty, useAction, Field } from '../ui';
import { EmptyGifts, Success } from '../art';
import { Icon } from '../icons';
import { useApp, go, useData, useRoute } from '../store';
import { api, uuid } from '../api';
import { fmtDate } from '../i18n';

export function Leaderboard() { // S21
  const { t, lang, me, refresh } = useApp(); const q = useData<any>('/api/leaderboard');
  return (
    <Screen title={t('lb.title')} backTo="/more" tabs>
      <Async q={q}>{(d) => <>
        <Card tone="mint"><span className="label">{t('lb.week')}</span><h2>{fmtDate(lang, d.weekStart, { day: 'numeric', month: 'short' })} – {fmtDate(lang, d.weekEnd - 1, { day: 'numeric', month: 'short' })}</h2>
          <p>{t('lb.personal', { n: d.personal.weekly })}</p></Card>
        {!d.optedIn ? <Card><h2>{t('lb.optIn')}</h2><p className="sec">{t('lb.optInText')}</p>
          <Btn onClick={async () => { await api.put('/api/prefs', { competition: true }); await refresh(); q.reload(); }}>{t('lb.join')}</Btn></Card> : <>
          <div className="list" role="list" aria-label={t('lb.title')}>{d.ranking.map((r: any) => <div role="listitem" key={r.userId}><Row icon={r.rank === 1 ? 'trophy' : 'star'} title={<span><span className="tag" style={{ marginInlineEnd: 8 }}>{r.rank}</span><bdi>{r.name}</bdi>{r.userId === me?.user.id ? ' ' + t('lb.you') : ''}</span>} sub={t('pts', { n: r.points })} /></div>)}</div>
          {d.nudge && <Card tone="yellow"><p>{t('lb.nudge')}</p><Btn kind="secondary" onClick={() => go('/task/' + d.nudge.taskId)}>{t('lb.nudgeCta')}</Btn></Card>}
          <Btn kind="quiet" onClick={async () => { await api.put('/api/prefs', { competition: false }); await refresh(); q.reload(); }}>{t('lb.optOut')}</Btn></>}
        <Card><span className="label">{t('lb.team')}</span><h2>{t('lb.teamGoal', { done: d.team.done, goal: d.team.goal })}</h2><div className="bar" aria-hidden><i style={{ width: Math.min(100, (d.team.done / d.team.goal) * 100) + '%' }} /></div></Card>
        <Btn kind="secondary" onClick={() => go('/archive')}>{t('lb.history')}</Btn>
      </>}</Async>
    </Screen>
  );
}
export function Archive() { // S22
  const { t, lang } = useApp(); const q = useData<{ weeks: any[] }>('/api/competition/archive');
  return (
    <Screen title={t('archive.title')} backTo="/leaderboard" tabs>
      <Async q={q}>{(d) => d.weeks.length === 0 ? <Empty art={<EmptyGifts label={t('art.gifts')} />} title={t('archive.empty')} /> :
        <div className="list">{d.weeks.map((w) => <Row key={w.weekStart} icon="trophy" title={fmtDate(lang, w.weekStart, { day: 'numeric', month: 'long' })} sub={t('archive.winners', { n: w.results.winners.length })} />)}</div>}</Async>
    </Screen>
  );
}

interface Reward { id: string; title: string; description: string | null; cost: number }
export function Rewards() { // S23
  const { t, guardian } = useApp(); const q = useData<{ catalog: Reward[]; proposals: any[]; spendable: number }>('/api/rewards'); const [sel, setSel] = useState<Reward | null>(null); const [add, setAdd] = useState(false);
  const red = useData<{ redemptions: any[] }>('/api/redemptions');
  return (
    <Screen title={t('rewards.title')} backTo="/more" tabs right={guardian ? <button className="iconbtn" aria-label={t('rewards.add')} onClick={() => setAdd(true)}><Icon name="plus" /></button> : undefined}>
      <Async q={q}>{(d) => <>
        <Card tone="mint"><span className="label">{t('pts.spendable')}</span><h2>{t('pts', { n: d.spendable })}</h2><p className="sec">{t('rewards.never')}</p></Card>
        {d.catalog.length === 0 ? <Empty art={<EmptyGifts label={t('art.gifts')} />} title={t('rewards.empty')} text={t('rewards.emptyText')} /> :
          <div className="list">{d.catalog.map((r) => <Row key={r.id} icon="gift" title={r.title} sub={r.description ?? undefined} right={<Status tone={d.spendable >= r.cost ? 'ok' : undefined}>{t('pts', { n: r.cost })}</Status>} onClick={() => setSel(r)} />)}</div>}
        {!guardian && <Btn kind="secondary" onClick={() => go('/reward-propose')}>{t('rewards.propose')}</Btn>}
        {d.proposals.length > 0 && <><h2>{t('rewards.proposals')}</h2><div className="list">{d.proposals.map((p) => <Row key={p.id} icon="paper" title={p.title} sub={t('rewards.st.' + p.status)} onClick={guardian && p.status === 'proposed' ? () => go('/reward-review/' + p.id) : undefined} />)}</div></>}
        {(red.data?.redemptions.length ?? 0) > 0 && <><h2>{t('rewards.redemptions')}</h2><div className="list">{red.data!.redemptions.map((r) => <Row key={r.id} icon="check" title={r.title} sub={t('pts', { n: r.cost }) + ' · ' + t('red.' + r.status)} onClick={guardian && r.status === 'pending' ? () => go('/redemption/' + r.id) : undefined} />)}</div></>}
        {sel && <RedeemSheet reward={sel} spendable={d.spendable} onClose={() => setSel(null)} onDone={() => { setSel(null); q.reload(); red.reload(); }} />}
        {add && <AddReward onClose={() => setAdd(false)} onDone={() => { setAdd(false); q.reload(); }} />}
      </>}</Async>
    </Screen>
  );
}
function RedeemSheet({ reward, spendable, onClose, onDone }: { reward: Reward; spendable: number; onClose(): void; onDone(): void }) { // S26
  const { t, toast } = useApp(); const a = useAction(); const [key] = useState(uuid);
  const enough = spendable >= reward.cost;
  return (
    <Sheet title={t('redeem.title')} onClose={onClose}>
      <Card><strong>{reward.title}</strong><div className="kv"><span>{t('redeem.cost')}</span><strong>{t('pts', { n: reward.cost })}</strong></div><div className="kv"><span>{t('redeem.current')}</span><strong>{t('pts', { n: spendable })}</strong></div><div className="kv"><span>{t('redeem.remaining')}</span><strong>{t('pts', { n: spendable - reward.cost })}</strong></div></Card>
      <p className="hint">{t('redeem.approval')}</p>
      {!enough && <div className="banner">{t('code.insufficient_points')}</div>}
      {a.error && enough && <div className="banner err" role="alert">{a.error}</div>}
      <Btn disabled={!enough} busy={a.busy} onClick={async () => { const r = await a.run(() => api.post(`/api/rewards/${reward.id}/redeem`, {}, { 'idempotency-key': key })); if (r) { toast(t('redeem.done')); onDone(); } }}>{t('redeem.confirm')}</Btn>
    </Sheet>
  );
}
function AddReward({ onClose, onDone }: { onClose(): void; onDone(): void }) {
  const { t } = useApp(); const [title, setT] = useState(''); const [cost, setC] = useState('50'); const a = useAction();
  return <Sheet title={t('rewards.add')} onClose={onClose}><TextField label={t('rewards.name')} value={title} onChange={setT} maxLength={80} /><TextField label={t('editor.points')} value={cost} onChange={(v) => setC(v.replace(/\D/g, ''))} inputMode="numeric" />{a.error && <div className="banner err" role="alert">{a.error}</div>}<Btn busy={a.busy} disabled={!title} onClick={async () => { if (await a.run(() => api.post('/api/rewards', { title, cost: Number(cost) }))) onDone(); }}>{t('common.save')}</Btn></Sheet>;
}
export function RewardProposal() { // S24
  const { t, toast } = useApp(); const [title, setT] = useState(''); const [desc, setD] = useState(''); const [cost, setC] = useState(''); const a = useAction();
  return (
    <Screen title={t('prop.title')} backTo="/rewards" action={<><Btn busy={a.busy} disabled={!title} onClick={async () => { if (await a.run(() => api.post('/api/rewards/propose', { title, description: desc || undefined, suggestedCost: cost ? Number(cost) : undefined }))) { toast(t('prop.sent')); go('/rewards'); } }}>{t('prop.send')}</Btn></>}>
      <TextField label={t('rewards.name')} value={title} onChange={setT} maxLength={80} /><TextField label={t('prop.desc')} value={desc} onChange={setD} multiline maxLength={300} />
      <TextField label={t('prop.cost')} value={cost} onChange={(v) => setC(v.replace(/\D/g, ''))} inputMode="numeric" /><Card tone="blue"><p>{t('prop.notice')}</p></Card>{a.error && <div className="banner err" role="alert">{a.error}</div>}
    </Screen>
  );
}
export function RewardReview() { // S25
  const { t, toast } = useApp(); const id = useRoute().parts[1]; const q = useData<{ proposals: any[] }>('/api/rewards'); const [cost, setC] = useState<string | null>(null); const a = useAction();
  return (
    <Screen title={t('review.title')} backTo="/rewards">
      <Async q={q}>{(d) => { const p = d.proposals.find((x) => x.id === id); if (!p) return <p>{t('err.denied')}</p>; return <>
        <Card><h2>{p.title}</h2><p>{p.description}</p></Card><TextField label={t('review.price')} value={cost ?? String(p.cost ?? 50)} onChange={(v) => setC(v.replace(/\D/g, ''))} inputMode="numeric" />
        {a.error && <div className="banner err" role="alert">{a.error}</div>}
        <Btn busy={a.busy} onClick={async () => { if (await a.run(() => api.post(`/api/rewards/${id}/review`, { decision: 'approve', cost: Number(cost ?? p.cost ?? 50) }))) { toast(t('review.added')); go('/rewards'); } }}>{t('review.approve')}</Btn>
        <Btn kind="secondary" onClick={async () => { if (await a.run(() => api.post(`/api/rewards/${id}/review`, { decision: 'decline' }))) go('/rewards'); }}>{t('review.decline')}</Btn></>; }}</Async>
    </Screen>
  );
}
export function Redemption() {
  const { t, toast } = useApp(); const id = useRoute().parts[1]; const a = useAction();
  return (
    <Screen title={t('red.review')} backTo="/rewards"><Card><p>{t('red.text')}</p></Card>{a.error && <div className="banner err" role="alert">{a.error}</div>}
      <Btn busy={a.busy} onClick={async () => { if (await a.run(() => api.post(`/api/redemptions/${id}/fulfill`, { status: 'delivered' }))) { toast(t('red.delivered')); go('/rewards'); } }}>{t('red.deliver')}</Btn>
      <Btn kind="secondary" onClick={async () => { if (await a.run(() => api.post(`/api/redemptions/${id}/fulfill`, { status: 'cancelled' }))) { toast(t('red.refunded')); go('/rewards'); } }}>{t('red.cancel')}</Btn></Screen>
  );
}

// ===== Coupons S27-S30
interface Coupon { id: string; issuerId: string; ownerId: string; kind: string; title: string; terms: string | null; status: string; expiresAt: number }
export function Coupons() { // S27
  const { t, lang, me } = useApp(); const q = useData<{ coupons: Coupon[] }>('/api/coupons'); const [tab, setTab] = useState<'available' | 'received' | 'used' | 'expired'>('available');
  const my = me?.user.id; const now = Date.now();
  const filt = (c: Coupon) => tab === 'available' ? c.ownerId === my && c.status === 'accepted' : tab === 'received' ? c.ownerId === my && c.status === 'offered' : tab === 'used' ? c.status === 'redeemed' : c.status === 'expired' || c.status === 'declined' || (c.status === 'accepted' && c.expiresAt < now);
  return (
    <Screen title={t('coupons.title')} backTo="/more" tabs right={<button className="iconbtn" aria-label={t('coupons.create')} onClick={() => go('/coupon-new')}><Icon name="plus" /></button>}>
      <Seg label={t('coupons.title')} value={tab} onChange={(v) => setTab(v as typeof tab)} items={(['available', 'received', 'used', 'expired'] as const).map((v) => ({ v, label: t('coupons.' + v) }))} />
      <Async q={q}>{(d) => { const list = d.coupons.filter(filt); return list.length === 0 ? <Empty art={<EmptyGifts label={t('art.gifts')} />} title={t('coupons.empty')} action={<Btn kind="secondary" onClick={() => go('/coupon-new')}>{t('coupons.create')}</Btn>} /> :
        <div className="list">{list.map((c) => <Row key={c.id} icon="ticket" title={c.title} sub={t('coupons.expires', { date: fmtDate(lang, c.expiresAt) })} onClick={() => go('/coupon/' + c.id)} />)}</div>; }}</Async>
    </Screen>
  );
}
export function CouponEditor() { // S28
  const { t, toast, me } = useApp(); const m = useData<{ members: { id: string; displayName: string }[] }>('/api/members');
  const [to, setTo] = useState(''); const [kind, setKind] = useState('task_transfer'); const [title, setTi] = useState(''); const [terms, setTe] = useState(''); const [days, setDays] = useState('14'); const a = useAction();
  return (
    <Screen title={t('coupons.new')} backTo="/coupons" action={<Btn busy={a.busy} disabled={!to || !title} onClick={async () => { if (await a.run(() => api.post('/api/coupons', { recipientId: to, kind, title, terms: terms || undefined, expiresAt: Date.now() + Number(days) * 86400000 }))) { toast(t('coupons.sent')); go('/coupons'); } }}>{t('coupons.send')}</Btn>}>
      <Field label={t('coupons.to')}>{(id) => <select id={id} className="input" value={to} onChange={(e) => setTo(e.target.value)}><option value="">—</option>{m.data?.members.filter((x) => x.id !== me?.user.id).map((x) => <option key={x.id} value={x.id}>{x.displayName}</option>)}</select>}</Field>
      <Field label={t('coupons.type')}>{(id) => <select id={id} className="input" value={kind} onChange={(e) => setKind(e.target.value)}><option value="task_transfer">{t('coupons.k.task_transfer')}</option><option value="custom">{t('coupons.k.custom')}</option></select>}</Field>
      <TextField label={t('coupons.name')} value={title} onChange={setTi} maxLength={80} /><TextField label={t('coupons.terms')} value={terms} onChange={setTe} multiline maxLength={300} />
      <TextField label={t('coupons.days')} value={days} onChange={(v) => setDays(v.replace(/\D/g, ''))} inputMode="numeric" />
      <Card tone="blue"><p>{t('coupons.consent')}</p></Card>{a.error && <div className="banner err" role="alert">{a.error}</div>}
    </Screen>
  );
}
export function CouponDetail() { // S29 + S30
  const { t, lang, me, toast } = useApp(); const id = useRoute().parts[1]; const q = useData<{ coupon: Coupon; chain: any[] }>('/api/coupons/' + id); const tasks = useData<{ tasks: any[] }>('/api/tasks?scope=mine'); const [redeem, setRedeem] = useState(false); const [taskId, setTask] = useState(''); const a = useAction();
  return (
    <Screen title={t('coupons.detail')} backTo="/coupons" tabs>
      <Async q={q}>{({ coupon: c, chain }) => { const owner = c.ownerId === me?.user.id; return <>
        <Card tone="yellow"><h2>{c.title}</h2><Status tone={c.status === 'accepted' ? 'ok' : undefined}>{t('coupon.st.' + c.status)}</Status></Card>
        <Card><div className="kv"><span>{t('coupons.terms')}</span><strong>{c.terms || '—'}</strong></div><div className="kv"><span>{t('coupons.expiry')}</span><strong>{fmtDate(lang, c.expiresAt, { day: 'numeric', month: 'long', year: 'numeric' })}</strong></div></Card>
        <h2>{t('coupons.chain')}</h2><div className="list">{chain.map((e, i) => <Row key={i} icon="clock" title={t('chain.' + e.action)} sub={fmtDate(lang, e.at)} />)}</div>
        {a.error && <div className="banner err" role="alert">{a.error}</div>}
        {owner && c.status === 'offered' && <><Btn busy={a.busy} onClick={async () => { await a.run(() => api.post(`/api/coupons/${id}/accept`)); q.reload(); }}>{t('coupons.accept')}</Btn><Btn kind="quiet" onClick={async () => { await a.run(() => api.post(`/api/coupons/${id}/decline`)); q.reload(); }}>{t('coupons.decline')}</Btn><p className="hint">{t('coupons.noPenalty')}</p></>}
        {owner && c.status === 'accepted' && c.kind === 'task_transfer' && <Btn onClick={() => setRedeem(true)}>{t('coupons.use')}</Btn>}
        {owner && c.status === 'accepted' && c.kind === 'custom' && <Btn busy={a.busy} onClick={async () => { if (await a.run(() => api.post(`/api/coupons/${id}/redeem`))) { toast(t('coupons.used')); q.reload(); } }}>{t('coupons.use')}</Btn>}
        {redeem && <Sheet title={t('coupons.redeemTitle')} onClose={() => setRedeem(false)}>
          <Field label={t('coupons.pickTask')}>{(fid) => <select id={fid} className="input" value={taskId} onChange={(e) => setTask(e.target.value)}><option value="">—</option>{tasks.data?.tasks.filter((x) => x.status === 'assigned').map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>}</Field>
          <p className="hint">{t('coupons.redeemNote')}</p>
          <Btn busy={a.busy} disabled={!taskId} onClick={async () => { if (await a.run(() => api.post(`/api/coupons/${id}/redeem`, { taskId }))) { toast(t('coupons.transferred')); setRedeem(false); q.reload(); } }}>{t('coupons.confirmTransfer')}</Btn></Sheet>}
      </>; }}</Async>
    </Screen>
  );
}
void Success;
