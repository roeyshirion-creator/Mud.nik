import { useState } from 'react';
import { Screen, Btn, TextField, Card, Row, Async, Status, Seg, Sheet, Empty, useAction, Field } from '../ui';
import { EmptyTasks, Success } from '../art';
import { Icon } from '../icons';
import { useApp, go, useData, useRoute } from '../store';
import { api, ApiError } from '../api';
import { fmtDate, fmtTime } from '../i18n';

export interface Task { id: string; title: string; description: string | null; category: string; assigneeId: string | null; assigneeName?: string | null; completedBy: string | null; completedByName?: string | null; points: number; dueAt: number | null; status: string; requiresApproval: boolean; proofRequired: boolean; recurrence: any; approvedAt?: number | null }
const TONE: Record<string, 'ok' | 'wait' | 'bad' | undefined> = { approved: 'ok', submitted: 'wait', rejected: 'bad', assigned: undefined, open: undefined };

export function StatusPill({ s }: { s: string }) { const { t } = useApp(); return <Status tone={TONE[s]}>{t('status.' + s)}</Status>; }
export function dueLabel(t: any, lang: any, ms: number | null) { return ms ? t('task.due', { when: `${fmtDate(lang, ms)} ${fmtTime(lang, ms)}` }) : t('task.noDue'); }

export function TaskCard({ task, onChanged }: { task: Task; onChanged(): void }) {
  const { t, lang, hh, me } = useApp(); const a = useAction(); const [sheet, setSheet] = useState(false);
  const mine = task.assigneeId === me?.user.id;
  const canComplete = (mine && (task.status === 'assigned' || task.status === 'rejected')) || task.status === 'open';
  return (
    <div className="card">
      <button className="row" style={{ border: 0, padding: 0, minHeight: 44, background: 'transparent' }} onClick={() => go('/task/' + task.id)} aria-label={task.title}>
        <span className="grow"><span className="t">{task.title}</span><span className="sec">{dueLabel(t, lang, task.dueAt)}{task.assigneeName ? ' · ' + task.assigneeName : ''}</span></span>
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}><StatusPill s={task.status} /><span className="tag"><Icon name="star" size={14} /> {t('pts', { n: task.points })}</span></span>
      </button>
      {a.error && <div className="err" role="alert">{a.error}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {task.status === 'open' && <Btn kind="sm" busy={a.busy} onClick={async () => { if (await a.run(() => api.post(`/api/tasks/${task.id}/claim`))) onChanged(); else onChanged(); }}>{t('task.claim')}</Btn>}
        {canComplete && <Btn kind={task.status === 'open' ? 'secondary' : 'sm'} className="sm" onClick={() => setSheet(true)}>{task.status === 'open' ? t('task.alreadyDone') : t('task.complete')}</Btn>}
        {hh && task.status === 'submitted' && !mine && (hh.role === 'owner' || hh.role === 'guardian') && <Btn kind="sm" onClick={() => go('/approval/' + task.id)}>{t('approvals.review')}</Btn>}
      </div>
      {sheet && <CompletionSheet task={task} onClose={() => setSheet(false)} onDone={() => { setSheet(false); onChanged(); }} />}
    </div>
  );
}

export function CompletionSheet({ task, onClose, onDone }: { task: Task; onClose(): void; onDone(): void }) { // S17
  const { t, toast } = useApp(); const [note, setNote] = useState(''); const [proof, setProof] = useState(''); const a = useAction();
  async function submit() {
    const r = await a.run(() => api.post(`/api/tasks/${task.id}/complete`, { note: note || undefined, proofRef: proof ? 'text:' + proof : undefined }));
    if (r) { toast(t(r.status === 'approved' ? 'task.approvedNow' : 'task.sentForApproval')); onDone(); }
  }
  return (
    <Sheet title={t('complete.title')} onClose={onClose}>
      <Card tone="mint"><strong>{task.title}</strong><span className="sec">{t('complete.expected', { n: task.points })}</span></Card>
      <TextField label={t('complete.note')} value={note} onChange={setNote} multiline maxLength={500} />
      {task.proofRequired && <TextField label={t('complete.proof')} value={proof} onChange={setProof} multiline hint={t('complete.proofHint')} error={a.code === 'proof_required' ? t('code.proof_required') : null} />}
      {a.error && a.code !== 'proof_required' && <div className="banner err" role="alert">{a.error}</div>}
      <Btn busy={a.busy} onClick={submit}>{t('complete.submit')}</Btn><Btn kind="quiet" onClick={onClose}>{t('common.cancel')}</Btn>
    </Sheet>
  );
}

export function Tasks() { // S12 / S13 / household
  const { t, guardian, lang } = useApp(); const r = useRoute();
  const [scope, setScope] = useState<'mine' | 'open' | 'household' | 'history'>((r.query.get('s') as any) || 'mine');
  const q = useData<{ tasks: Task[] }>('/api/tasks?scope=' + scope);
  return (
    <Screen title={t('tab.tasks')} tabs right={guardian ? <button className="iconbtn" aria-label={t('home.createTask')} onClick={() => go('/task-new')}><Icon name="plus" /></button> : undefined}>
      <Seg label={t('tasks.filters')} value={scope} onChange={(v) => setScope(v as typeof scope)} items={[{ v: 'mine', label: t('tasks.mine') }, { v: 'open', label: t('tasks.open') }, { v: 'household', label: t('tasks.household') }, { v: 'history', label: t('tasks.done') }]} />
      <Async q={q}>{(d) => d.tasks.length === 0
        ? <Empty art={<EmptyTasks label={t('art.tasks')} />} title={t('tasks.empty.' + scope)} text={t('tasks.emptyText')} action={guardian ? <Btn kind="secondary" onClick={() => go('/task-new')}>{t('home.createTask')}</Btn> : undefined} />
        : <div className="list">{d.tasks.map((x) => <TaskCard key={x.id} task={x} onChanged={q.reload} />)}</div>}</Async>
      {scope === 'open' && <p className="hint">{t('tasks.openHint')}</p>}
      <span className="sr">{lang}</span>
    </Screen>
  );
}

export function TaskDetail() { // S14
  const { t, lang, guardian, me } = useApp(); const { parts } = useRoute(); const id = parts[1];
  const q = useData<{ task: Task; events: { kind: string; note: string | null; at: number; actor: string | null }[] }>('/api/tasks/' + id);
  const [help, setHelp] = useState(false); const [done, setDone] = useState(false); const a = useAction();
  return (
    <Screen title={t('task.detail')} backTo="/tasks" tabs>
      <Async q={q}>{({ task, events }) => <>
        <Card><h2>{task.title}</h2><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><StatusPill s={task.status} /><span className="tag">{t('pts', { n: task.points })}</span></div>
          <div className="kv"><span>{t('task.assignee')}</span><strong>{task.assigneeName ?? t('task.openToAll')}</strong></div>
          <div className="kv"><span>{t('task.dueLabel')}</span><strong>{dueLabel(t, lang, task.dueAt)}</strong></div></Card>
        {task.description && <Card><h2>{t('task.instructions')}</h2><p>{task.description}</p></Card>}
        <h2>{t('task.history')}</h2>
        <div className="list">{events.map((e, i) => <Row key={i} icon="clock" title={t('ev.' + e.kind)} sub={`${e.actor ?? t('task.system')} · ${fmtDate(lang, e.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${e.note ? ' — ' + e.note : ''}`} />)}</div>
        {a.error && <div className="banner err" role="alert">{a.error}</div>}
        <div className="list">
          {task.status === 'open' && <Btn busy={a.busy} onClick={async () => { await a.run(() => api.post(`/api/tasks/${id}/claim`)); q.reload(); }}>{t('task.claim')}</Btn>}
          {(task.status === 'open' || (task.assigneeId === me?.user.id && (task.status === 'assigned' || task.status === 'rejected'))) && <Btn onClick={() => setDone(true)}>{task.status === 'open' ? t('task.alreadyDone') : t('task.complete')}</Btn>}
          {task.assigneeId === me?.user.id && task.status === 'assigned' && <Btn kind="secondary" onClick={() => setHelp(true)}>{t('task.needHelp')}</Btn>}
          {guardian && task.status === 'submitted' && <Btn onClick={() => go('/approval/' + id)}>{t('approvals.review')}</Btn>}
          {guardian && ['open', 'assigned', 'rejected'].includes(task.status) && <Btn kind="danger" onClick={async () => { if (confirm(t('task.cancelConfirm')) && (await a.run(() => api.post(`/api/tasks/${id}/cancel`)))) go('/tasks'); }}>{t('task.cancel')}</Btn>}
        </div>
        {done && <CompletionSheet task={task} onClose={() => setDone(false)} onDone={() => { setDone(false); q.reload(); }} />}
        {help && <HelpSheet id={id} onClose={() => setHelp(false)} />}
      </>}</Async>
    </Screen>
  );
}

function HelpSheet({ id, onClose }: { id: string; onClose(): void }) { // S18
  const { t, toast } = useApp(); const [reason, setR] = useState(''); const a = useAction();
  return (
    <Sheet title={t('help.title')} onClose={onClose}>
      <TextField label={t('help.reason')} value={reason} onChange={setR} multiline maxLength={300} />
      <p className="hint">{t('help.notice')}</p>
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
      <Btn busy={a.busy} onClick={async () => { if (await a.run(() => api.post(`/api/tasks/${id}/help`, { reason: reason || undefined }))) { toast(t('help.sent')); onClose(); } }}>{t('help.send')}</Btn>
    </Sheet>
  );
}

const WD = [0, 1, 2, 3, 4, 5, 6];
export function TaskEditor() { // S15 (+ S16 recurrence sheet)
  const { t, lang } = useApp(); const members = useData<{ members: { id: string; displayName: string }[] }>('/api/members');
  const [title, setTitle] = useState(''); const [desc, setDesc] = useState(''); const [assignee, setAssignee] = useState(''); const [points, setPoints] = useState('10'); const [due, setDue] = useState('');
  const [approval, setApproval] = useState(true); const [proof, setProof] = useState(false); const [rec, setRec] = useState<any>(null); const [recSheet, setRecSheet] = useState(false); const a = useAction();
  async function save() {
    const body: any = { title, description: desc || undefined, assigneeId: assignee || undefined, points: Number(points), requiresApproval: approval, proofRequired: proof, recurrence: rec ?? undefined, dueAt: due ? new Date(due).getTime() : undefined };
    if (await a.run(() => api.post('/api/tasks', body))) go('/tasks?s=household');
  }
  return (
    <Screen title={t('editor.title')} backTo="/tasks" action={<><Btn onClick={save} busy={a.busy} disabled={!title.trim()}>{t('editor.save')}</Btn></>}>
      <TextField label={t('editor.name')} value={title} onChange={setTitle} maxLength={120} error={a.code === 'invalid_title' ? t('code.invalid_title') : null} />
      <TextField label={t('editor.desc')} value={desc} onChange={setDesc} multiline maxLength={2000} />
      <Field label={t('editor.assignee')}>{(id) => <select id={id} className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">{t('task.openToAll')}</option>{members.data?.members.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}</select>}</Field>
      <Field label={t('editor.deadline')}>{(id) => <input id={id} className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
      <TextField label={t('editor.points')} value={points} onChange={(v) => setPoints(v.replace(/\D/g, ''))} inputMode="numeric" hint={t('editor.pointsHint')} />
      <Row icon="clock" title={t('editor.recurrence')} sub={rec ? t('rec.' + rec.freq) + ' · ' + rec.time : t('rec.none')} onClick={() => setRecSheet(true)} />
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={approval} onChange={(e) => setApproval(e.target.checked)} style={{ width: 22, height: 22 }} />{t('editor.approval')}</label>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={proof} onChange={(e) => setProof(e.target.checked)} style={{ width: 22, height: 22 }} />{t('editor.proof')}</label>
      <p className="hint">{t('editor.basicCare')}</p>
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
      {recSheet && <RecurrenceSheet value={rec} onClose={() => setRecSheet(false)} onApply={(v) => { setRec(v); setRecSheet(false); }} lang={lang} />}
    </Screen>
  );
}
function RecurrenceSheet({ value, onClose, onApply, lang }: { value: any; onClose(): void; onApply(v: any): void; lang: any }) { // S16
  const { t } = useApp();
  const [freq, setFreq] = useState<string>(value?.freq ?? 'daily'); const [time, setTime] = useState(value?.time ?? '08:00'); const [days, setDays] = useState<number[]>(value?.byWeekday ?? [0]);
  const rule = { freq, time, byWeekday: freq === 'weekly' ? days : undefined, dayOfMonth: freq === 'monthly' ? new Date().getDate() : undefined };
  const pv = useData<{ next: number[]; timezone: string }>(null);
  const [next, setNext] = useState<number[]>([]); const [tz, setTz] = useState('');
  useState(() => { void 0; });
  async function preview() { try { const r = await api.post('/api/recurrence/preview', { recurrence: rule }); setNext(r.next); setTz(r.timezone); } catch (e) { setNext([]); if (e instanceof ApiError) setTz(''); } }
  void pv;
  return (
    <Sheet title={t('rec.title')} onClose={onClose}>
      <Field label={t('rec.freq')}>{(id) => <select id={id} className="input" value={freq} onChange={(e) => { setFreq(e.target.value); setNext([]); }}>{['daily', 'weekdays', 'weekly', 'monthly'].map((f) => <option key={f} value={f}>{t('rec.' + f)}</option>)}</select>}</Field>
      {freq === 'weekly' && <div className="chips" role="group" aria-label={t('rec.weekdays')}>{WD.map((d) => <button key={d} className="chip" aria-pressed={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en', { weekday: 'short' }).format(new Date(2026, 10, 22 + d))}</button>)}</div>}
      <Field label={t('rec.time')}>{(id) => <input id={id} className="input" type="time" value={time} onChange={(e) => { setTime(e.target.value); setNext([]); }} />}</Field>
      <p className="hint">{t('rec.tz', { tz: 'Asia/Jerusalem' })}</p>
      <Btn kind="secondary" onClick={preview}>{t('rec.preview')}</Btn>
      {next.length > 0 && <div className="list" aria-live="polite"><h2>{t('rec.next')}</h2>{next.map((n) => <Row key={n} icon="calendar" title={fmtDate(lang, n, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + fmtTime(lang, n)} />)}<span className="sr">{tz}</span></div>}
      <Btn onClick={() => onApply(rule)}>{t('rec.apply')}</Btn>{value && <Btn kind="quiet" onClick={() => onApply(null)}>{t('rec.remove')}</Btn>}
    </Sheet>
  );
}

export function Approvals() { // S19
  const { t, lang } = useApp(); const q = useData<{ tasks: Task[] }>('/api/tasks?scope=approvals');
  return (
    <Screen title={t('approvals.title')} backTo="/home" tabs>
      <Async q={q}>{(d) => d.tasks.length === 0 ? <Empty art={<Success label={t('art.success')} />} title={t('approvals.empty')} /> : <>
        <p className="sec" role="status">{t('approvals.count', { n: d.tasks.length })}</p>
        <div className="list">{d.tasks.map((x) => <Row key={x.id} icon="paper" title={x.title} sub={`${x.completedByName ?? ''} · ${fmtDate(lang, x.dueAt ?? Date.now())}`} right={<Status tone="wait">{t('approvals.review')}</Status>} onClick={() => go('/approval/' + x.id)} />)}</div></>}</Async>
    </Screen>
  );
}
export function ApprovalDetail() { // S20
  const { t, toast } = useApp(); const { parts } = useRoute(); const id = parts[1];
  const q = useData<{ task: Task; events: { kind: string; note: string | null; at: number; actor: string | null }[] }>('/api/tasks/' + id);
  const [points, setPoints] = useState<string | null>(null); const [rej, setRej] = useState(false); const [reason, setReason] = useState(''); const a = useAction();
  return (
    <Screen title={t('approvals.detail')} backTo="/approvals" action={q.data?.task.status === 'submitted' ? <><Btn busy={a.busy} onClick={async () => { const r = await a.run(() => api.post(`/api/tasks/${id}/approve`, points != null ? { points: Number(points) } : {})); if (r) { toast(t('approvals.done')); go('/approvals'); } }}>{t('approvals.approve')}</Btn><Btn kind="secondary" onClick={() => setRej(true)}>{t('approvals.changes')}</Btn></> : undefined}>
      <Async q={q}>{({ task, events }) => { const sub = [...events].reverse().find((e) => e.kind === 'submitted'); return <>
        <Card><h2>{task.title}</h2>{task.description && <p>{task.description}</p>}</Card>
        <Card tone="blue"><h2>{t('approvals.evidence')}</h2><p>{sub?.note || t('approvals.noNote')}</p>{task.proofRequired && <p className="sec">{t('approvals.proofRequired')}</p>}</Card>
        <TextField label={t('approvals.points')} value={points ?? String(task.points)} onChange={(v) => setPoints(v.replace(/\D/g, ''))} inputMode="numeric" />
        {task.status !== 'submitted' && <div className="banner">{t('approvals.alreadyHandled')}</div>}
        {a.error && <div className="banner err" role="alert">{a.error}</div>}
        {rej && <Sheet title={t('approvals.changes')} onClose={() => setRej(false)}><TextField label={t('approvals.reason')} value={reason} onChange={setReason} multiline hint={t('approvals.reasonHint')} /><Btn busy={a.busy} disabled={reason.trim().length < 3} onClick={async () => { if (await a.run(() => api.post(`/api/tasks/${id}/reject`, { reason }))) { toast(t('approvals.sentBack')); go('/approvals'); } }}>{t('approvals.send')}</Btn></Sheet>}
      </>; }}</Async>
    </Screen>
  );
}
