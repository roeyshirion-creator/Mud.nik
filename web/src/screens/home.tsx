import { useState } from 'react';
import { Screen, Btn, Card, Row, Async, Ring, Status, Empty } from '../ui';
import { Icon } from '../icons';
import { useApp, go, useData } from '../store';
import { fmtDate, fmtTime } from '../i18n';
import type { Task } from './tasks';
import { EmptyTasks } from '../art';

interface Ev { id: string; title: string; startsAt: number }
const sod = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

function Avatar({ name }: { name: string }) { return <span aria-hidden style={{ width: 44, height: 44, borderRadius: 22, background: 'var(--yellow)', color: '#202C2B', display: 'grid', placeItems: 'center', fontWeight: 700 }}>{name.slice(0, 1).toUpperCase()}</span>; }
function Greeting() {
  const { t, me, hh } = useApp(); const n = useData<{ unread: number }>('/api/notifications'); const h = new Date().getHours();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <Avatar name={me?.user.displayName ?? '?'} />
      <div className="grow1"><h1 style={{ fontSize: 24 }}>{t(h < 12 ? 'home.morning' : h < 18 ? 'home.afternoon' : 'home.evening', { name: me?.user.displayName ?? '' })}</h1><span className="sec">{hh?.username}</span></div>
      <button className="iconbtn" aria-label={t('notif.title') + (n.data?.unread ? ' — ' + t('notif.unread', { n: n.data.unread }) : '')} onClick={() => go('/notifications')}><Icon name="bell" />{(n.data?.unread ?? 0) > 0 && <span className="badge">{n.data!.unread}</span>}</button>
    </div>
  );
}

export function Home() { const { guardian } = useApp(); return guardian ? <ParentHome /> : <ChildHome />; }

function ChildHome() { // S10
  const { t, lang, hh, me } = useApp();
  const mine = useData<{ tasks: Task[] }>('/api/tasks?scope=mine'); const hist = useData<{ tasks: Task[] }>('/api/tasks?scope=history');
  const open = useData<{ tasks: Task[] }>('/api/tasks?scope=open'); const [from] = useState(() => Math.floor(Date.now() / 60000) * 60000); const ev = useData<{ events: Ev[] }>(`/api/events?from=${from}`);
  const pts = useData<{ weekly: number; spendable: number }>('/api/points'); const lb = useData<{ optedIn: boolean; ranking?: { userId: string; rank: number; name: string; points: number }[] }>('/api/leaderboard');
  const loading = mine.loading || hist.loading;
  const today = sod(Date.now());
  const approvedToday = (hist.data?.tasks ?? []).filter((x) => (x.approvedAt ?? 0) >= today && x.assigneeId === me?.user.id).length;
  const waiting = (mine.data?.tasks ?? []).filter((x) => x.status === 'submitted').length;
  const todo = (mine.data?.tasks ?? []).filter((x) => x.status === 'assigned' || x.status === 'rejected').sort((a, b) => (a.dueAt ?? 9e15) - (b.dueAt ?? 9e15));
  const total = approvedToday + waiting + todo.length;
  const next = todo[0]; const overdue = next?.dueAt && next.dueAt < Date.now();
  return (
    <Screen noHeader tabs action={<Btn onClick={() => go('/tasks')}>{t('home.viewTasks')}</Btn>}>
      <div style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}><Greeting /></div>
      {loading ? <div className="skel" style={{ height: 110 }} aria-busy="true" /> :
        <Card tone="mint" aria-label={t('home.progress')}><div style={{ display: 'flex', gap: 16, alignItems: 'center' }}><Ring done={approvedToday} total={total} label={t('home.progressLabel', { done: approvedToday, total })} />
          <div><h2>{t('home.progress')}</h2>{waiting > 0 && <Status tone="wait">{t('home.waiting', { n: waiting })}</Status>}{total === 0 && <p>{t('home.nothingToday')}</p>}</div></div></Card>}
      {next ? <Card><span className="label">{t('home.next')}</span><h2>{next.title}</h2>
        <span className="sec">{next.dueAt ? t('task.due', { when: fmtDate(lang, next.dueAt) + ' ' + fmtTime(lang, next.dueAt) }) : t('task.noDue')}{overdue ? ' · ' + t('home.overdueGentle') : ''}</span><Btn kind="secondary" onClick={() => go('/task/' + next.id)}>{t('home.openTask')}</Btn></Card>
        : !loading && <Empty art={<EmptyTasks label={t('art.tasks')} />} title={t('home.allClear')} />}
      <Row icon="list" title={t('home.openTasks')} sub={t('home.openCount', { n: open.data?.tasks.length ?? 0 })} onClick={() => go('/tasks?s=open')} />
      <Row icon="star" title={t('pts.balance')} sub={t('pts.week', { n: pts.data?.weekly ?? 0 }) + ' · ' + t('pts.spend', { n: pts.data?.spendable ?? 0 })} onClick={() => go('/rewards')} />
      {lb.data?.optedIn && lb.data.ranking && <Row icon="trophy" title={t('home.standings')} sub={(() => { const m = lb.data!.ranking!.find((r) => r.userId === me?.user.id); return m ? t('lb.yourRank', { rank: m.rank }) : ''; })()} onClick={() => go('/leaderboard')} />}
      {ev.data?.events[0] && <Row icon="calendar" title={ev.data.events[0].title} sub={fmtDate(lang, ev.data.events[0].startsAt) + ' ' + fmtTime(lang, ev.data.events[0].startsAt)} onClick={() => go('/calendar')} />}
      <span className="sr">{hh?.id}</span>
    </Screen>
  );
}

function ParentHome() { // S11
  const { t, lang } = useApp();
  const hh = useData<{ tasks: Task[] }>('/api/tasks?scope=household'); const ap = useData<{ tasks: Task[] }>('/api/tasks?scope=approvals');
  const [from] = useState(() => Math.floor(Date.now() / 60000) * 60000); const ev = useData<{ events: Ev[] }>(`/api/events?from=${from}`);
  const all = hh.data?.tasks ?? []; const unassigned = all.filter((x) => x.status === 'open');
  const byMember = new Map<string, number>(); all.filter((x) => x.assigneeName && x.status !== 'submitted').forEach((x) => byMember.set(x.assigneeName!, (byMember.get(x.assigneeName!) ?? 0) + 1));
  const overdue = all.filter((x) => x.dueAt && x.dueAt < Date.now() && x.status !== 'submitted').length;
  return (
    <Screen noHeader tabs action={<><Btn onClick={() => go('/task-new')}>{t('home.createTask')}</Btn>{(ap.data?.tasks.length ?? 0) > 0 && <Btn kind="secondary" onClick={() => go('/approvals')}>{t('home.reviewApprovals')}</Btn>}</>}>
      <div style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}><Greeting /></div>
      <Async q={hh} rows={2}>{() => <>
        <Card tone="mint"><h2>{t('home.overview')}</h2><p>{t('home.overviewText', { a: all.length, b: ap.data?.tasks.length ?? 0 })}</p>{overdue > 0 && <span className="sec">{t('home.overdueCount', { n: overdue })}</span>}</Card>
        <Row icon="paper" title={t('home.pending')} sub={t('approvals.count', { n: ap.data?.tasks.length ?? 0 })} onClick={() => go('/approvals')} right={(ap.data?.tasks.length ?? 0) > 0 ? <Status tone="wait">{ap.data!.tasks.length}</Status> : undefined} />
        <Row icon="list" title={t('home.unassigned')} sub={t('home.openCount', { n: unassigned.length })} onClick={() => go('/tasks?s=open')} />
        {ev.data?.events[0] ? <Row icon="calendar" title={ev.data.events[0].title} sub={fmtDate(lang, ev.data.events[0].startsAt) + ' ' + fmtTime(lang, ev.data.events[0].startsAt)} onClick={() => go('/calendar')} /> : <Row icon="calendar" title={t('home.upcoming')} sub={t('cal.none')} onClick={() => go('/calendar')} />}
        <Card tone="blue"><h2>{t('home.workload')}</h2>{[...byMember].length === 0 ? <p className="sec">{t('home.workloadNone')}</p> : [...byMember].map(([n, c]) => <div className="kv" key={n}><span>{n}</span><strong>{t('home.openCount', { n: c })}</strong></div>)}<p className="hint">{t('home.workloadHint')}</p></Card>
      </>}</Async>
    </Screen>
  );
}
