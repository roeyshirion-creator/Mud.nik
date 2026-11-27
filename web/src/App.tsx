import { useEffect } from 'react';
import { Provider, useApp, useRoute, go } from './store';
import { Skeleton, Screen } from './ui';
import { Welcome, AgeGate, GuardianConsent, Login, Recovery, Join } from './screens/entry';
import { EntitlementGate, Billing } from './screens/billing';
import { Home } from './screens/home';
import { Tasks, TaskDetail, TaskEditor, Approvals, ApprovalDetail } from './screens/tasks';
import { Leaderboard, Archive, Rewards, RewardProposal, RewardReview, Redemption, Coupons, CouponEditor, CouponDetail } from './screens/rewards';
import { ChatInbox, Thread, Calendar, EventEditor, EventDetail, Notifications, NotifSettings, Shopping } from './screens/social';
import { More, Family, Invite, Privacy, DeleteAccount, Support } from './screens/more';
import { AdminSignIn, AdminOverview, AdminDirectory, AdminCreate, AdminDetail, AdminRevenue, AdminAudit } from './screens/admin';
import { session, queue } from './api';

function Router() {
  const { me, hh, loadingMe, guardian } = useApp();
  const { path, parts } = useRoute();
  useEffect(() => { void queue.flush(); }, [me]);
  const head = parts[0] ?? '';
  // operator area: separate audience/session, no household context
  if (head === 'admin') {
    if (!session.admin && parts[1]) { setTimeout(() => go('/admin'), 0); return null; }
    const p = parts[1];
    return p === 'overview' ? <AdminOverview /> : p === 'directory' ? <AdminDirectory /> : p === 'create' ? <AdminCreate /> : p === 'h' ? <AdminDetail /> : p === 'revenue' ? <AdminRevenue /> : p === 'audit' ? <AdminAudit /> : <AdminSignIn />;
  }
  if (head === 'legal-privacy') return <Privacy />;
  if (!session.token) {
    if (head === 'age') return <AgeGate />; if (head === 'consent') return <GuardianConsent />; if (head === 'login') return <Login />; if (head === 'recover') return <Recovery />; if (head === 'join') return <Join />;
    return <Welcome />;
  }
  if (loadingMe) return <Screen noHeader><div style={{ paddingTop: 'calc(var(--safe-top) + 24px)' }}><Skeleton rows={4} /></div></Screen>;
  if (!me) return <Welcome />;
  if (!hh) return <Join />; // signed in, no household yet (S06)
  if (head === 'join') return <Join />;
  const ent = hh.entitlement === 'active';
  // Always reachable even without paid entitlement: billing, privacy, support, legal
  if (head === 'privacy') return <Privacy />; if (head === 'support') return <Support />; if (head === 'delete-account') return <DeleteAccount />;
  if (!ent) return <EntitlementGate />;
  if (path === '/' || path === '' || head === 'login' || head === 'age') { setTimeout(() => go('/home'), 0); return null; }
  switch (head) {
    case 'home': return <Home />;
    case 'tasks': return <Tasks />; case 'task': return <TaskDetail />; case 'task-new': return guardian ? <TaskEditor /> : <Home />;
    case 'approvals': return guardian ? <Approvals /> : <Home />; case 'approval': return guardian ? <ApprovalDetail /> : <Home />;
    case 'chat': return <ChatInbox />; case 'thread': return <Thread />;
    case 'calendar': return <Calendar />; case 'event-new': return <EventEditor />; case 'event': return <EventDetail />;
    case 'more': return <More />; case 'leaderboard': return <Leaderboard />; case 'archive': return <Archive />;
    case 'rewards': return <Rewards />; case 'reward-propose': return <RewardProposal />; case 'reward-review': return guardian ? <RewardReview /> : <Home />; case 'redemption': return guardian ? <Redemption /> : <Home />;
    case 'coupons': return <Coupons />; case 'coupon-new': return <CouponEditor />; case 'coupon': return <CouponDetail />;
    case 'shopping': return <Shopping />; case 'notifications': return <Notifications />; case 'notif-settings': return <NotifSettings />;
    case 'family': return guardian ? <Family /> : <Home />; case 'invite': return guardian ? <Invite /> : <Home />;
    case 'billing': return <Billing />; case 'billing-request': return <EntitlementGate />;
    default: return <Home />;
  }
}
export default function App() { return <Provider><Router /></Provider>; }
