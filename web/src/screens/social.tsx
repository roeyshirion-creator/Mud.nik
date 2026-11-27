import { useEffect, useRef, useState } from 'react';
import { Screen, Btn, TextField, Card, Row, Async, Status, Empty, useAction, Field, Sheet } from '../ui';
import { EmptyChat, EmptyCalendar, EmptyTasks } from '../art';
import { Icon } from '../icons';
import { useApp, go, useData, useRoute } from '../store';
import { api, command, queue, uuid, bus } from '../api';
import { fmtDate, fmtTime } from '../i18n';

// ===== Chat S31-S33
export function ChatInbox() { // S31
  const { t, me } = useApp(); const q = useData<{ conversations: { id: string; kind: string; withUser: { id: string; name: string } | null; unread: number }[] }>('/api/conversations'); const [pick, setPick] = useState(false);
  const m = useData<{ members: { id: string; displayName: string; canDm: boolean }[] }>('/api/members'); const a = useAction();
  return (
    <Screen title={t('tab.chat')} tabs right={<button className="iconbtn" aria-label={t('chat.new')} onClick={() => setPick(true)}><Icon name="plus" /></button>}>
      <Async q={q}>{(d) => <div className="list">{d.conversations.map((c) => <Row key={c.id} icon={c.kind === 'family' ? 'home' : 'chat'} title={c.kind === 'family' ? t('chat.family') : c.withUser?.name} sub={c.kind === 'family' ? t('chat.pinned') : t('chat.private')} right={c.unread > 0 ? <Status tone="wait">{t('chat.unread', { n: c.unread })}</Status> : undefined} onClick={() => go('/thread/' + c.id)} />)}</div>}</Async>
      {pick && <Sheet title={t('chat.pick')} onClose={() => setPick(false)}><div className="list">{m.data?.members.filter((x) => x.id !== me?.user.id).map((x) => <Row key={x.id} icon="users" title={x.displayName} onClick={async () => { const r = await a.run(() => api.post('/api/conversations/direct', { userId: x.id })); if (r) go('/thread/' + r.id); }} />)}</div>{a.error && <div className="banner err" role="alert">{a.error}</div>}</Sheet>}
    </Screen>
  );
}
interface Msg { id: number; senderId: string; sender: string; body: string; at: number }
export function Thread() { // S32
  const { t, lang, me } = useApp(); const id = useRoute().parts[1]; const q = useData<{ messages: Msg[] }>('/api/messages?conversationId=' + id);
  const [text, setText] = useState(''); const [pending, setPending] = useState<{ clientId: string; body: string; state: 'sending' | 'queued' | 'failed' }[]>([]); const [report, setReport] = useState<Msg | null>(null); const end = useRef<HTMLDivElement>(null);
  useEffect(() => { const i = setInterval(q.reload, 5000); const f = () => { q.reload(); }; bus.addEventListener('queue', f); return () => { clearInterval(i); bus.removeEventListener('queue', f); }; }, [q.reload]); // eslint-disable-line
  useEffect(() => { void api.post(`/api/conversations/${id}/read`).catch(() => {}); end.current?.scrollIntoView({ block: 'end' }); }, [q.data?.messages.length, id]);
  async function send(clientId: string, body: string) {
    setPending((p) => p.some((x) => x.clientId === clientId) ? p.map((x) => x.clientId === clientId ? { ...x, state: 'sending' } : x) : [...p, { clientId, body, state: 'sending' }]);
    try { const r = await command('/api/messages', { conversationId: id, body, clientId });
      if (r === 'queued') setPending((p) => p.map((x) => x.clientId === clientId ? { ...x, state: 'queued' } : x)); else { setPending((p) => p.filter((x) => x.clientId !== clientId)); q.reload(); } }
    catch { setPending((p) => p.map((x) => x.clientId === clientId ? { ...x, state: 'failed' } : x)); }
  }
  const real = new Set(queue.all().map((x) => x.id));
  void real;
  return (
    <Screen title={t('chat.thread')} backTo="/chat" tabs>
      <Async q={q}>{(d) => d.messages.length === 0 && pending.length === 0 ? <Empty art={<EmptyChat label={t('art.chat')} />} title={t('chat.empty')} /> :
        <div className="msgs" role="log" aria-live="polite">{d.messages.map((m) => <div key={m.id} className={'bubble' + (m.senderId === me?.user.id ? ' me' : '')}><div className="who">{m.senderId === me?.user.id ? t('chat.you') : m.sender} · {fmtTime(lang, m.at)}</div>{m.body}
          {m.senderId !== me?.user.id && <button className="linkbtn" onClick={() => setReport(m)}>{t('chat.report')}</button>}</div>)}
          {pending.map((p) => <div key={p.clientId} className="bubble me" style={{ opacity: .75 }}>{p.body}<div className="who">{p.state === 'sending' ? t('chat.sending') : p.state === 'queued' ? t('chat.queued') : t('chat.failed')}{p.state === 'failed' && <button className="chip" onClick={() => send(p.clientId, p.body)}>{t('common.retry')}</button>}</div></div>)}</div>}</Async>
      <div ref={end} />
      <form className="composer" style={{ position: 'sticky', bottom: 'calc(60px + var(--safe-bottom))', background: 'var(--canvas)', paddingBlock: 8, marginTop: 'auto' }} onSubmit={(e) => { e.preventDefault(); const b = text.trim(); if (!b) return; setText(''); void send(uuid(), b); }}>
        <input className="input" aria-label={t('chat.message')} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder={t('chat.message')} />
        <button className="iconbtn" style={{ background: 'var(--primary)', color: 'var(--on-primary)' }} aria-label={t('chat.send')} type="submit"><Icon name="send" /></button>
      </form>
      {report && <ReportSheet m={report} onClose={() => setReport(null)} />}
    </Screen>
  );
}
function ReportSheet({ m, onClose }: { m: Msg; onClose(): void }) { // S33
  const { t, toast } = useApp(); const [reason, setR] = useState(''); const a = useAction();
  return <Sheet title={t('report.title')} onClose={onClose}><Card><p className="sec">{t('report.about', { name: m.sender })}</p></Card><TextField label={t('report.reason')} value={reason} onChange={setR} multiline maxLength={300} /><p className="hint">{t('report.notice')}</p>{a.error && <div className="banner err" role="alert">{a.error}</div>}<Btn busy={a.busy} disabled={reason.length < 2} onClick={async () => { if (await a.run(() => api.post(`/api/messages/${m.id}/report`, { reason }))) { toast(t('report.sent')); onClose(); } }}>{t('report.submit')}</Btn></Sheet>;
}

// ===== Calendar S35-S38
interface Ev { id: string; title: string; startsAt: number; endsAt: number; allDay: boolean; location: string | null; notes: string | null; myRsvp: string | null }
const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export function Calendar() { // S35 + S36
  const { t, lang } = useApp(); const [cur, setCur] = useState(() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; }); const [sel, setSel] = useState(new Date());
  const from = cur.getTime(), to = new Date(cur.getFullYear(), cur.getMonth() + 1, 1).getTime();
  const q = useData<{ events: Ev[] }>(`/api/events?from=${from}&to=${to}`);
  const first = cur.getDay(); const dim = new Date(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
  const wd = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en', { weekday: 'narrow' }).format(new Date(2026, 10, 22 + i)));
  const cells = [...Array(first).fill(null), ...Array.from({ length: dim }, (_, i) => i + 1)];
  const day = (n: number) => new Date(cur.getFullYear(), cur.getMonth(), n);
  const evs = q.data?.events ?? []; const has = (n: number) => evs.some((e) => same(new Date(e.startsAt), day(n)));
  const agenda = evs.filter((e) => same(new Date(e.startsAt), sel));
  return (
    <Screen title={t('tab.calendar')} tabs action={<Btn onClick={() => go('/event-new?d=' + sel.getTime())}>{t('cal.add')}</Btn>}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <button className="iconbtn" aria-label={t('cal.prev')} onClick={() => setCur(new Date(cur.getFullYear(), cur.getMonth() - 1, 1))}><Icon name="back" /></button>
        <h2 className="grow1 center" style={{ textAlign: 'center' }} aria-live="polite">{new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en', { month: 'long', year: 'numeric' }).format(cur)}</h2>
        <button className="iconbtn" aria-label={t('cal.next')} onClick={() => setCur(new Date(cur.getFullYear(), cur.getMonth() + 1, 1))}><Icon name="chevron" /></button>
      </div>
      <div className="cal" role="grid" aria-label={t('tab.calendar')}>{wd.map((w, i) => <div key={i} className="wd" role="columnheader">{w}</div>)}
        {cells.map((n, i) => n == null ? <div key={i} /> : <button key={i} role="gridcell" className={'d' + (same(day(n), new Date()) ? ' today' : '')} aria-pressed={same(day(n), sel)} aria-label={fmtDate(lang, day(n).getTime(), { weekday: 'long', day: 'numeric', month: 'long' }) + (has(n) ? ' — ' + t('cal.hasEvents') : '')} onClick={() => setSel(day(n))}>{n}{has(n) ? <span className="dot" /> : <span style={{ height: 5 }} />}</button>)}</div>
      <h2>{fmtDate(lang, sel.getTime(), { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      <Async q={q} rows={2}>{() => agenda.length === 0 ? <Empty art={<EmptyCalendar label={t('art.calendar')} />} title={t('cal.none')} /> :
        <div className="list">{agenda.map((e) => <Row key={e.id} icon="calendar" title={e.title} sub={e.allDay ? t('cal.allDay') : `${fmtTime(lang, e.startsAt)}–${fmtTime(lang, e.endsAt)}`} onClick={() => go('/event/' + e.id)} />)}</div>}</Async>
    </Screen>
  );
}
export function EventEditor() { // S37
  const { t, toast } = useApp(); const d0 = Number(useRoute().query.get('d')) || Date.now(); const iso = new Date(d0 - new Date(d0).getTimezoneOffset() * 60000).toISOString();
  const [title, setT] = useState(''); const [date, setDate] = useState(iso.slice(0, 10)); const [st, setSt] = useState('18:00'); const [en, setEn] = useState('19:00'); const [allDay, setAll] = useState(false); const [loc, setLoc] = useState(''); const a = useAction();
  async function save() {
    const s = allDay ? new Date(date + 'T00:00').getTime() : new Date(`${date}T${st}`).getTime(), e = allDay ? s + 86399000 : new Date(`${date}T${en}`).getTime();
    if (await a.run(() => api.post('/api/events', { title, startsAt: s, endsAt: e, allDay, location: loc || undefined }))) { toast(t('cal.saved')); go('/calendar'); }
  }
  return (
    <Screen title={t('cal.new')} backTo="/calendar" action={<Btn busy={a.busy} disabled={!title} onClick={save}>{t('cal.save')}</Btn>}>
      <TextField label={t('editor.name')} value={title} onChange={setT} maxLength={120} />
      <Field label={t('cal.date')}>{(id) => <input id={id} className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={allDay} onChange={(e) => setAll(e.target.checked)} style={{ width: 22, height: 22 }} />{t('cal.allDay')}</label>
      {!allDay && <div style={{ display: 'flex', gap: 12 }}><Field label={t('cal.start')}>{(id) => <input id={id} className="input" type="time" value={st} onChange={(e) => setSt(e.target.value)} />}</Field><Field label={t('cal.end')}>{(id) => <input id={id} className="input" type="time" value={en} onChange={(e) => setEn(e.target.value)} />}</Field></div>}
      <TextField label={t('cal.location')} value={loc} onChange={setLoc} hint={t('cal.locationHint')} maxLength={120} />
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
    </Screen>
  );
}
export function EventDetail() { // S38
  const { t, lang, toast } = useApp(); const id = useRoute().parts[1]; const q = useData<{ events: Ev[] }>('/api/events'); const a = useAction();
  return (
    <Screen title={t('cal.detail')} backTo="/calendar" tabs>
      <Async q={q}>{(d) => { const e = d.events.find((x) => x.id === id); if (!e) return <div className="empty"><h2>{t('err.denied')}</h2><Btn kind="secondary" onClick={() => go('/calendar')}>{t('err.safeReturn')}</Btn></div>; return <>
        <Card tone="blue"><h2>{e.title}</h2><p>{fmtDate(lang, e.startsAt, { weekday: 'long', day: 'numeric', month: 'long' })}{e.allDay ? '' : ' · ' + fmtTime(lang, e.startsAt)}</p>{e.location && <p className="sec">{e.location}</p>}</Card>
        <h2>{t('cal.rsvp')}</h2><div className="chips" role="group" aria-label={t('cal.rsvp')}>{(['going', 'maybe', 'no'] as const).map((s) => <button key={s} className="chip" aria-pressed={e.myRsvp === s} onClick={async () => { if (await a.run(() => api.post(`/api/events/${id}/rsvp`, { status: s }))) { toast(t('cal.rsvpSaved')); q.reload(); } }}>{t('rsvp.' + s)}</button>)}</div>
        {a.error && <div className="banner err" role="alert">{a.error}</div>}
      </>; }}</Async>
    </Screen>
  );
}

// ===== Notifications S40/S41
const DEEP = (target: string | null, guardian: boolean): string => {
  if (!target) return '/home'; const [k, v] = target.split(':');
  return k === 'task' ? '/task/' + v : k === 'chat' ? '/thread/' + v : k === 'coupon' ? '/coupon/' + v : k === 'event' ? '/event/' + v : k === 'reward' || k === 'redemption' ? '/rewards' : k === 'billing' ? '/billing' : guardian ? '/approvals' : '/home';
};
export function Notifications() {
  const { t, lang, guardian } = useApp(); const q = useData<{ notifications: { id: number; title: string; target: string | null; at: number; read: boolean }[]; unread: number }>('/api/notifications');
  return (
    <Screen title={t('notif.title')} backTo="/more" tabs right={<button className="iconbtn" aria-label={t('notif.markAll')} onClick={async () => { await api.post('/api/notifications/read-all'); q.reload(); }}><Icon name="check" /></button>}>
      <Async q={q}>{(d) => d.notifications.length === 0 ? <Empty art={<EmptyTasks label={t('art.tasks')} />} title={t('notif.empty')} /> :
        <div className="list">{d.notifications.map((n) => <Row key={n.id} icon="bell" title={<span style={{ fontWeight: n.read ? 500 : 700 }}>{t('n.' + n.title)}</span>} sub={fmtDate(lang, n.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} right={n.read ? undefined : <Status tone="wait">{t('notif.new')}</Status>} onClick={() => go(DEEP(n.target, guardian))} />)}</div>}</Async>
    </Screen>
  );
}
export function NotifSettings() {
  const { t, hh, refresh } = useApp();
  return (
    <Screen title={t('notifset.title')} backTo="/more" tabs>
      <Card><label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44 }}><input type="checkbox" checked={!!hh?.competition} onChange={async (e) => { await api.put('/api/prefs', { competition: e.target.checked }); await refresh(); }} style={{ width: 22, height: 22 }} />{t('notifset.competition')}</label><p className="hint">{t('notifset.competitionText')}</p></Card>
      <Card tone="yellow"><p>{t('notifset.push')}</p></Card>
    </Screen>
  );
}

// ===== Shopping S42
export function Shopping() {
  const { t } = useApp(); const q = useData<{ items: { id: string; text: string; qty: number; checked: boolean }[] }>('/api/shopping'); const [text, setText] = useState(''); const a = useAction();
  return (
    <Screen title={t('shop.title')} backTo="/more" tabs>
      <form style={{ display: 'flex', gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await a.run(() => api.post('/api/shopping', { text })))) { setText(''); q.reload(); } }}>
        <input className="input" aria-label={t('shop.add')} placeholder={t('shop.add')} value={text} onChange={(e) => setText(e.target.value)} maxLength={120} /><Btn kind="sm" disabled={!text.trim()}>{t('common.add')}</Btn></form>
      {a.error && <div className="banner err" role="alert">{a.error}</div>}
      <Async q={q}>{(d) => d.items.length === 0 ? <Empty art={<EmptyTasks label={t('art.tasks')} />} title={t('shop.empty')} /> : <div className="list">{d.items.map((i) => <label key={i.id} className="row" style={{ cursor: 'pointer' }}><input type="checkbox" style={{ width: 24, height: 24 }} checked={i.checked} onChange={async (e) => { await api.post(`/api/shopping/${i.id}/check`, { checked: e.target.checked }); q.reload(); }} /><span className="grow"><span className="t" style={{ textDecoration: i.checked ? 'line-through' : 'none' }}>{i.text}</span></span><span className="tag">×{i.qty}</span></label>)}</div>}</Async>
    </Screen>
  );
}
