import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Check,
  CheckCheck, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, Cloud, Flame,
  Gauge, GraduationCap, Handshake, House, ListChecks, LogIn, LogOut, Menu, Moon, MoreHorizontal,
  Pause, Play, Plus, RefreshCw, Search, Settings, ShieldCheck, Sparkles, Sun, Target,
  Timer, Users, X, Zap, ChartNoAxesCombined, LockKeyhole, UserRoundPlus, CircleDot, Trash2,
} from 'lucide-react';
import { useAppStore, todayKey, addDays, dateFromKey, makeId, activeDuration, completeActiveSession } from './store';
import type { AppData, ActiveSession, DailyTask, StudyGroup, Subject, TimerMode, FriendProfile } from './types';
import './styles.css';
import { isAccountDeletionPending } from './firebase';

function cx(...values: Array<string | false | undefined | null>) { return values.filter(Boolean).join(' '); }
function formatDuration(ms: number, seconds = false) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return seconds ? `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}m`;
}
function formatClock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function dateLabel(key: string, options: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return dateFromKey(key).toLocaleDateString(undefined, options);
}
function tasksForDate(data: AppData, date: string) {
  return data.tasks.filter((task) => task.createdOn <= date && (!task.archivedOn || date < task.archivedOn)).sort((a, b) => a.createdOn.localeCompare(b.createdOn));
}
function isTaskDone(data: AppData, date: string, taskId: string) { return Boolean(data.checkpoints[date]?.[taskId]?.done); }
function checkpoint(data: AppData, date: string) {
  const tasks = tasksForDate(data, date);
  const done = tasks.filter((task) => isTaskDone(data, date, task.id)).length;
  return { tasks, done, total: tasks.length, complete: tasks.length > 0 && done === tasks.length };
}
function streakStats(data: AppData) {
  const first = data.tasks.map((task) => task.createdOn).sort()[0];
  if (!first) return { current: 0, best: 0 };
  let best = 0, run = 0;
  for (let day = first; day <= todayKey(); day = addDays(day, 1)) {
    if (checkpoint(data, day).complete) { run += 1; best = Math.max(best, run); } else run = 0;
  }
  let current = 0;
  if (checkpoint(data, todayKey()).complete) {
    let day = todayKey();
    while (day >= first && checkpoint(data, day).complete) { current += 1; day = addDays(day, -1); }
  }
  return { current, best };
}
function studyStreakStats(data: AppData, now = Date.now()) {
  const dates = new Set(data.sessions.filter((session) => session.status === 'completed' && session.phase === 'focus' && session.durationMs >= 60_000).map((session) => todayKey(new Date(session.startedAt))));
  if (data.activeSession?.phase === 'focus' && activeDuration(data.activeSession, now) >= 60_000) dates.add(todayKey(new Date(data.activeSession.startedAt)));
  if (!dates.size) return { current: 0, best: 0 };
  const first = [...dates].sort()[0];
  let best = 0, run = 0;
  for (let day = first; day <= todayKey(); day = addDays(day, 1)) {
    if (dates.has(day)) { run += 1; best = Math.max(best, run); } else run = 0;
  }
  let current = 0;
  if (dates.has(todayKey())) {
    let day = todayKey();
    while (day >= first && dates.has(day)) { current += 1; day = addDays(day, -1); }
  }
  return { current, best };
}
function sessionsForDate(data: AppData, date: string) {
  return data.sessions.filter((session) => todayKey(new Date(session.startedAt)) === date && session.status === 'completed' && session.phase === 'focus');
}
function studyMsForDate(data: AppData, date: string) { return sessionsForDate(data, date).reduce((sum, session) => sum + session.durationMs, 0); }
function weekdayStart(date: Date) { const d = new Date(date); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); d.setHours(12, 0, 0, 0); return d; }
function dayKey(date: Date) { return todayKey(date); }
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, []);
  return now;
}

const navItems = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'study', label: 'Study Room', icon: Timer },
  { id: 'community', label: 'Community', icon: Users },
  { id: 'plan', label: 'Productivity', icon: CalendarDays },
  { id: 'stats', label: 'Analytics', icon: ChartNoAxesCombined },
] as const;
type PageId = typeof navItems[number]['id'] | 'settings';

function BrandMark({ compact = false }: { compact?: boolean }) {
  return <div className={cx('brand-lockup', compact && 'brand-lockup-compact')}>
    <div className="brand-symbol"><span>D</span><i /></div>
    {!compact && <div className="brand-copy"><strong>DAYROVIA</strong><small>PLAN · FOCUS · GROW</small></div>}
  </div>;
}

function AppShell() {
  const store = useAppStore();
  const now = useNow();
  const [page, setPage] = useState<PageId>('home');
  const [authOpen, setAuthOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const lastObservedDay = useRef(todayKey());
  const active = store.data.activeSession;
  const activeToday = active?.phase === 'focus' && todayKey(new Date(active.startedAt)) === todayKey(new Date(now));
  const todayStudyMs = studyMsForDate(store.data, todayKey(new Date(now))) + (activeToday ? activeDuration(active, now) : 0);
  const currentItem = navItems.find((item) => item.id === page);

  useEffect(() => {
    document.documentElement.dataset.theme = store.themeResolved;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', store.themeResolved === 'dark' ? '#111318' : '#f7f7fb');
  }, [store.themeResolved]);
  useEffect(() => {
    const currentDay = todayKey(new Date(now));
    if (currentDay !== lastObservedDay.current) {
      if (store.selectedDate === lastObservedDay.current) store.setSelectedDate(currentDay);
      lastObservedDay.current = currentDay;
    }
  }, [now, store.selectedDate, store.setSelectedDate]);
  useEffect(() => {
    const listener = (event: Event) => { event.preventDefault(); setInstallEvent(event as BeforeInstallPromptEvent); };
    window.addEventListener('beforeinstallprompt', listener);
    return () => window.removeEventListener('beforeinstallprompt', listener);
  }, []);
  useEffect(() => {
    const activeSession = store.data.activeSession;
    if (!activeSession || activeSession.mode !== 'pomodoro' || !activeSession.plannedDurationMs) return;
    const elapsed = activeDuration(activeSession, now);
    if (elapsed < activeSession.plannedDurationMs) return;
    store.update((current) => {
      if (current.activeSession?.id !== activeSession.id) return current;
      const finished = completeActiveSession(current, now);
      if (activeSession.phase === 'focus' && current.autoStartBreak) {
        const focusEndAt = activeSession.resumedAt !== null
          ? activeSession.resumedAt + Math.max(0, activeSession.plannedDurationMs - activeSession.elapsedBeforeResumeMs)
          : now;
        const pause: ActiveSession = {
          id: makeId(), subjectId: activeSession.subjectId, mode: 'pomodoro', phase: 'break',
          startedAt: focusEndAt, elapsedBeforeResumeMs: 0, resumedAt: focusEndAt,
          plannedDurationMs: current.pomodoroBreakMinutes * 60_000, updatedAt: now,
        };
        return { ...finished, activeSession: pause };
      }
      return finished;
    });
    store.toast(activeSession.phase === 'focus' ? 'Focus session complete. Great work!' : 'Break complete. Ready for another session?');
  }, [now, store.data.activeSession?.id]);

  async function installApp() {
    if (!installEvent) { store.toast('Open the browser menu and choose Install app or Add to Home screen.'); return; }
    await installEvent.prompt();
    setInstallEvent(null);
  }

  return <div className="app-shell">
    <aside className={cx('sidebar', mobileMenu && 'sidebar-open')}>
      <div className="sidebar-brand"><BrandMark /></div>
      <div className="sidebar-label">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return <button key={item.id} className={cx('nav-item', page === item.id && 'active')} onClick={() => { setPage(item.id); setMobileMenu(false); }}>
            <Icon size={18} strokeWidth={2.1} /><span>{item.label}</span>{item.id === 'study' && active && <i className="nav-live-dot" />}
          </button>;
        })}
      </nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-promo">
        <div className="promo-orbit"><Sparkles size={18} /></div>
        <strong>Small steps. Big progress.</strong>
        <p>Your consistency is building something bigger.</p>
      </div>
      <button className={cx('nav-item', page === 'settings' && 'active')} onClick={() => { setPage('settings'); setMobileMenu(false); }}><Settings size={18}/><span>Settings</span></button>
      <div className="sidebar-profile">
        <div className="avatar">{(store.data.displayName || store.user?.displayName || 'D').slice(0, 1).toUpperCase()}</div>
        <div className="profile-info"><strong>{store.data.displayName || store.user?.displayName || (store.isRegistered ? 'DAYROVIA member' : 'Guest mode')}</strong><small>{store.isRegistered ? 'Account connected' : 'Saved on this device'}</small></div>
        <button className="icon-button tiny" aria-label="Open settings" onClick={() => setPage('settings')}><MoreHorizontal size={18}/></button>
      </div>
    </aside>
    {mobileMenu && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
    <main className="main-area">
      <header className="topbar">
        <button className="mobile-menu-button icon-button" aria-label="Open navigation" onClick={() => setMobileMenu(true)}><Menu size={20}/></button>
        <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14}/><strong>{page === 'settings' ? 'Settings' : currentItem?.label}</strong></div>
        <div className="topbar-actions">
          <div className={cx('sync-indicator', store.syncState)} title={store.syncState === 'synced' ? 'Cloud changes saved' : store.syncState === 'local' ? 'Saved on this device' : store.syncState === 'error' ? 'Cloud sync issue; local copy is safe' : 'Saving changes'}>
            {store.syncState === 'synced' ? <Cloud size={14}/> : store.syncState === 'error' ? <ShieldCheck size={14}/> : <CircleDot size={12}/>}
            <span>{store.syncState === 'synced' ? 'Synced' : store.syncState === 'local' ? 'Local save' : store.syncState === 'error' ? 'Offline safe' : 'Saving'}</span>
          </div>
          <button
            className="icon-button theme-toggle"
            aria-label={store.themeResolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={store.themeResolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => store.update((current) => ({ ...current, theme: store.themeResolved === 'dark' ? 'light' : 'dark' }))}
          >{store.themeResolved === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button>
          <button className="icon-button install-button" aria-label="Install DAYROVIA" onClick={installApp}><ArrowDownRight size={18}/></button>
          {store.isRegistered ? <button className="profile-button" onClick={() => setPage('settings')}><span className="avatar small-avatar">{(store.data.displayName || store.user?.displayName || 'D').slice(0,1).toUpperCase()}</span></button> : <button className="button button-primary button-sm" onClick={() => setAuthOpen(true)} disabled={!store.firebaseReady} title={!store.firebaseReady ? 'Add your new DAYROVIA Firebase config to enable accounts' : 'Sign in'}><LogIn size={15}/> Sign in</button>}
        </div>
      </header>
      <div className="page-wrap">
        {page === 'home' && <HomePage now={now} onNavigate={setPage} onAuth={() => setAuthOpen(true)} />}
        {page === 'study' && <StudyPage now={now} />}
        {page === 'community' && <CommunityPage onAuth={() => setAuthOpen(true)} />}
        {page === 'plan' && <PlanPage now={now} />}
        {page === 'stats' && <StatsPage now={now} onNavigate={setPage} />}
        {page === 'settings' && <SettingsPage onAuth={() => setAuthOpen(true)} />}
      </div>
      <footer className="footer"><span>© {new Date().getFullYear()} DAYROVIA</span><span>Your day. Your focus. Your journey.</span></footer>
    </main>
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      {navItems.map((item) => { const Icon = item.icon; return <button key={item.id} className={cx(page === item.id && 'active')} onClick={() => setPage(item.id)}><Icon size={19}/><span>{item.id === 'community' ? 'Groups' : item.id === 'plan' ? 'Plan' : item.id === 'stats' ? 'Stats' : item.id === 'study' ? 'Study' : 'Home'}</span>{item.id === 'study' && active && <i className="bottom-live-dot"/>}</button>; })}
    </nav>
    {authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}
    {store.pendingGoogleName && <GoogleNameChoiceModal suggestedName={store.pendingGoogleName} onSave={store.completeGoogleNameChoice} />}
    {store.toastMessage && <div className="toast-message"><Check size={16}/>{store.toastMessage}</div>}
  </div>;
}

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> }

function PageHeader({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return <div className="page-header"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action && <div className="page-header-action">{action}</div>}</div>;
}
function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) { return <section className={cx('card', className)}>{children}</section>; }
function CardHead({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) { return <div className="card-head"><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action}</div>; }
function MetricCard({ icon: Icon, label, value, caption, tone = 'violet' }: { icon: React.ElementType; label: string; value: string; caption: string; tone?: string }) {
  return <div className="metric-card"><div className={cx('metric-icon', tone)}><Icon size={18}/></div><div className="metric-label">{label}</div><div className="metric-value">{value}</div><div className="metric-caption">{caption}</div></div>;
}
function Avatar({ name, small = false }: { name: string; small?: boolean }) { return <div className={cx('avatar', small && 'avatar-small')}>{name.slice(0, 1).toUpperCase()}</div>; }

function HomePage({ now, onNavigate, onAuth }: { now: number; onNavigate: (page: PageId) => void; onAuth: () => void }) {
  const { data, update, isRegistered, friends, toast } = useAppStore();
  const today = todayKey(new Date(now));
  const cp = checkpoint(data, today);
  const streaks = streakStats(data);
  const activeBelongsToToday = data.activeSession?.phase === 'focus' && todayKey(new Date(data.activeSession.startedAt)) === today;
  const todayMs = studyMsForDate(data, today) + (activeBelongsToToday ? activeDuration(data.activeSession!, now) : 0);
  const goalPercent = Math.min(100, Math.round(todayMs / (data.dailyGoalMinutes * 60_000) * 100));
  const weekStart = weekdayStart(new Date(now));
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart); date.setDate(date.getDate() + index);
    const key = dayKey(date);
    return { key, label: date.toLocaleDateString(undefined, { weekday: 'short' }), ms: studyMsForDate(data, key) + (activeBelongsToToday && key === today ? activeDuration(data.activeSession!, now) : 0) };
  });
  const max = Math.max(1, ...week.map((day) => day.ms));
  const topSubjects = data.subjects.map((subject) => ({ subject, ms: sessionsForDate(data, today).filter((session) => session.subjectId === subject.id).reduce((sum, session) => sum + session.durationMs, 0) + (activeBelongsToToday && data.activeSession?.subjectId === subject.id ? activeDuration(data.activeSession, now) : 0) })).sort((a, b) => b.ms - a.ms).slice(0, 4);
  const currentSubject = data.subjects.find((subject) => subject.id === data.activeSession?.subjectId);
  const targetDays = data.targetDate ? Math.ceil((dateFromKey(data.targetDate).getTime() - dateFromKey(today).getTime()) / 86_400_000) : null;
  const timeGreeting = new Date(now).getHours() < 12 ? 'Good morning' : new Date(now).getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return <>
    <PageHeader eyebrow="YOUR PERSONAL WORKSPACE" title={`${timeGreeting}${data.displayName ? `, ${data.displayName.split(' ')[0]}` : ''}.`} description={dateLabel(today, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} action={<button className="button button-secondary" onClick={() => onNavigate('plan')}><CalendarDays size={16}/> Open planner</button>} />
    <div className="metrics-grid">
      <MetricCard icon={Timer} label="Study time today" value={formatDuration(todayMs)} caption="Focused time recorded" />
      <MetricCard icon={ListChecks} label="Tasks completed" value={`${cp.done}/${cp.total}`} caption={cp.total ? `${Math.round(cp.done / cp.total * 100)}% of today's checklist` : 'Add your first daily task'} tone="blue" />
      <MetricCard icon={Flame} label="Current streak" value={`${streaks.current} days`} caption={`Best: ${streaks.best} days`} tone="orange" />
      <MetricCard icon={Target} label="Daily study goal" value={`${goalPercent}%`} caption={`${formatDuration(Math.max(0, data.dailyGoalMinutes * 60_000 - todayMs))} remaining`} tone="green" />
    </div>
    <div className="dashboard-grid dashboard-grid-main">
      <Card className="focus-card">
        <CardHead title={data.activeSession ? 'Your focus session' : 'Ready when you are'} subtitle={data.activeSession ? `${currentSubject?.name || 'Study session'} · ${data.activeSession.mode === 'pomodoro' ? (data.activeSession.phase === 'break' ? 'Break' : 'Pomodoro') : 'Stopwatch'}` : 'Start a study session and make this block count.'} action={<span className={cx('live-pill', data.activeSession && data.activeSession.resumedAt ? 'live' : '')}><i/>{data.activeSession ? (data.activeSession.resumedAt ? (data.activeSession.phase === 'break' ? 'ON BREAK' : 'IN FOCUS') : 'PAUSED') : 'READY'}</span>} />
        <div className="focus-center">
          <div className="timer-orbit" style={{ '--progress': data.activeSession?.mode === 'pomodoro' ? `${Math.min(100, activeDuration(data.activeSession, now) / Math.max(1, data.activeSession.plannedDurationMs) * 100)}%` : '0%' } as React.CSSProperties}>
            <div className="timer-orbit-inner"><span>{data.activeSession ? formatClock(data.activeSession.mode === 'pomodoro' ? Math.max(0, data.activeSession.plannedDurationMs - activeDuration(data.activeSession, now)) : activeDuration(data.activeSession, now)) : '00:00:00'}</span><small>{data.activeSession?.mode === 'pomodoro' ? 'TIME LEFT' : 'FOCUS TIME'}</small></div>
          </div>
          <div className="focus-side-copy"><span className="mini-label">TODAY'S PROGRESS</span><strong>{formatDuration(todayMs)}</strong><span>of {data.dailyGoalMinutes / 60}h daily target</span><div className="progress-track"><i style={{ width: `${goalPercent}%` }}/></div><button className="text-link" onClick={() => onNavigate('study')}>{data.activeSession ? 'Open study room' : 'Choose a subject and start'} <ArrowRight size={14}/></button></div>
        </div>
        <div className="focus-bottom"><div className="subject-chip"><span className="subject-dot" style={{ background: currentSubject?.color || '#8967ef' }}/>{currentSubject?.name || 'No active subject'}</div><button className="button button-primary" onClick={() => onNavigate('study')}>{data.activeSession ? 'Return to timer' : <><Play size={16} fill="currentColor"/> Start studying</>}</button></div>
      </Card>
      <Card className="goal-card">
        <CardHead title="Your next milestone" subtitle="Keep your bigger goal in sight" action={<button className="icon-button" onClick={() => onNavigate('plan')}><ArrowUpRight size={17}/></button>} />
        {data.targetDate ? <><div className="goal-date"><span className="goal-number">{Math.max(0, targetDays ?? 0)}</span><span className="goal-unit">days<br/>to go</span></div><h4>{data.targetTitle || 'My next milestone'}</h4><p className="muted">{dateLabel(data.targetDate, { day: 'numeric', month: 'long', year: 'numeric' })}</p></> : <div className="empty-goal"><div className="empty-icon"><Target size={22}/></div><h4>Set a meaningful target</h4><p>Give your daily effort a clear destination.</p><button className="button button-secondary button-sm" onClick={() => onNavigate('plan')}>Set target date <ArrowRight size={14}/></button></div>}
      </Card>
    </div>
    <div className="dashboard-grid dashboard-grid-secondary">
      <Card>
        <CardHead title="Weekly study rhythm" subtitle="Your focused hours this week" action={<button className="text-link" onClick={() => onNavigate('stats')}>Full analytics <ArrowRight size={14}/></button>} />
        <div className="weekly-chart">
          {week.map((day) => <div className="chart-day" key={day.key}><div className="chart-bar-wrap"><div className={cx('chart-bar', day.key === today && 'today')} style={{ height: `${day.ms / max * 100}%` }} title={`${formatDuration(day.ms)} studied`}/></div><span>{day.label}</span></div>)}
        </div>
        <div className="chart-foot"><span><i className="legend-dot"/> Study time</span><strong>{formatDuration(week.reduce((sum, day) => sum + day.ms, 0))} total</strong></div>
      </Card>
      <Card>
        <CardHead title="Today's checklist" subtitle={cp.total ? `${cp.done} of ${cp.total} tasks completed` : 'Build a small plan for today'} action={<button className="text-link" onClick={() => onNavigate('plan')}>View all <ArrowRight size={14}/></button>} />
        {cp.tasks.length ? <div className="task-preview-list">{cp.tasks.slice(0, 4).map((task) => <TaskPreview key={task.id} task={task} done={isTaskDone(data, today, task.id)} onToggle={() => update((current) => ({ ...current, checkpoints: { ...current.checkpoints, [today]: { ...(current.checkpoints[today] || {}), [task.id]: { done: !isTaskDone(current, today, task.id), updatedAt: Date.now() } } } }))} />)}</div> : <EmptyInline icon={ListChecks} title="Your day is a blank canvas" action="Add your first task" onClick={() => onNavigate('plan')} />}
        {cp.total > 0 && <div className="task-progress-footer"><div className="progress-track"><i style={{ width: `${cp.done / cp.total * 100}%` }}/></div><span>{cp.complete ? 'Checkpoint complete' : `${cp.total - cp.done} tasks left`}</span></div>}
      </Card>
    </div>
    <div className="dashboard-grid dashboard-grid-bottom">
      <Card>
        <CardHead title="Subject breakdown" subtitle="Where your focus went today" action={<button className="icon-button" onClick={() => onNavigate('stats')}><ArrowUpRight size={17}/></button>} />
        {topSubjects.some((item) => item.ms > 0) ? <div className="subject-breakdown">{topSubjects.filter((item) => item.ms > 0).map(({ subject, ms }) => <div className="subject-break-row" key={subject.id}><div className="subject-break-name"><i style={{ background: subject.color }}/><span>{subject.name}</span><strong>{formatDuration(ms)}</strong></div><div className="progress-track"><i style={{ width: `${todayMs ? ms / todayMs * 100 : 0}%`, background: subject.color }}/></div></div>)}</div> : <EmptyInline icon={BookOpen} title="Your subjects will appear here" action="Start a study session" onClick={() => onNavigate('study')} />}
      </Card>
      <Card>
        <CardHead title="Friends' focus" subtitle="A little motivation goes a long way" action={<button className="text-link" onClick={() => onNavigate('community')}>Community <ArrowRight size={14}/></button>} />
        {isRegistered && friends.length ? <div className="friend-mini-list">{friends.slice(0, 3).map((friend) => <div className="friend-mini" key={friend.uid}><Avatar name={friend.displayName} small/><div className="friend-mini-info"><strong>{friend.displayName}</strong><span>{friend.activityPrivate ? 'Activity hidden' : friend.isStudying ? friend.currentSubject || 'Studying now' : 'Not studying'}</span></div><div className={cx('presence-indicator', friend.isStudying && 'online')}/></div>)}</div> : <div className="empty-friends"><div className="avatar-stack"><span>A</span><span>R</span><span>S</span></div><h4>Study better together</h4><p>Add friends to see their shared study activity and cheer each other on.</p><button className="button button-secondary button-sm" onClick={() => isRegistered ? onNavigate('community') : onAuth()}>{isRegistered ? 'Find friends' : 'Create a free account'} <ArrowRight size={14}/></button></div>}
      </Card>
    </div>
  </>;
}

function TaskPreview({ task, done, onToggle }: { task: DailyTask; done: boolean; onToggle: () => void }) {
  return <div className={cx('task-preview', done && 'done')}><button className="check-button" aria-label={done ? 'Mark task incomplete' : 'Mark task complete'} onClick={onToggle}>{done && <Check size={13}/>}</button><span>{task.title}</span></div>;
}
function EmptyInline({ icon: Icon, title, action, onClick }: { icon: React.ElementType; title: string; action: string; onClick: () => void }) {
  return <div className="empty-inline"><Icon size={21}/><strong>{title}</strong><button className="text-link" onClick={onClick}>{action} <ArrowRight size={13}/></button></div>;
}

function StudyPage({ now }: { now: number }) {
  const { data, update, toast, saveNow, isRegistered } = useAppStore();
  const [mode, setMode] = useState<TimerMode>(data.activeSession?.mode || 'stopwatch');
  const [subjectId, setSubjectId] = useState(data.activeSession?.subjectId || '');
  const [newSubject, setNewSubject] = useState('');
  const [addingSubject, setAddingSubject] = useState(false);
  const [managingSubjects, setManagingSubjects] = useState(false);
  const [preset, setPreset] = useState(data.pomodoroFocusMinutes);
  const active = data.activeSession;
  const availableSubjects = data.subjects.filter((subject) => !subject.archivedAt);
  const activeMs = activeDuration(active, now);
  const remaining = active?.mode === 'pomodoro' ? Math.max(0, active.plannedDurationMs - activeMs) : 0;
  const todays = sessionsForDate(data, todayKey());
  const todaysMs = todays.reduce((sum, item) => sum + item.durationMs, 0) + (active?.phase === 'focus' && todayKey(new Date(active.startedAt)) === todayKey(new Date(now)) ? activeMs : 0);
  const recent = [...data.sessions].filter((session) => session.status === 'completed' && session.phase === 'focus').sort((a, b) => b.endedAt - a.endedAt).slice(0, 6);
  const subjectTime = availableSubjects.map((subject) => ({ subject, ms: todays.filter((session) => session.subjectId === subject.id).reduce((sum, session) => sum + session.durationMs, 0) + (active?.subjectId === subject.id && active.phase === 'focus' && todayKey(new Date(active.startedAt)) === todayKey(new Date(now)) ? activeMs : 0) })).sort((a, b) => b.ms - a.ms);

  function startSession(phase: 'focus' | 'break' = 'focus') {
    if (active) return;
    if (phase === 'focus' && (!subjectId || !availableSubjects.some((subject) => subject.id === subjectId))) { toast('Add and choose a subject before starting.'); return; }
    const startAt = Date.now();
    const duration = phase === 'break' ? data.pomodoroBreakMinutes : preset;
    const next: ActiveSession = { id: makeId(), subjectId, mode, phase, startedAt: startAt, elapsedBeforeResumeMs: 0, resumedAt: startAt, plannedDurationMs: mode === 'pomodoro' ? duration * 60_000 : 0, updatedAt: startAt };
    update((current) => ({ ...current, activeSession: next }));
    toast(phase === 'break' ? 'Break started. Recharge.' : 'Focus session started. You got this.');
  }
  function pauseSession() {
    if (!active) return;
    const elapsed = activeDuration(active, Date.now());
    update((current) => current.activeSession?.id === active.id ? ({ ...current, activeSession: { ...active, elapsedBeforeResumeMs: elapsed, resumedAt: null, updatedAt: Date.now() } }) : current);
  }
  function resumeSession() {
    if (!active) return;
    update((current) => current.activeSession?.id === active.id ? ({ ...current, activeSession: { ...active, resumedAt: Date.now(), updatedAt: Date.now() } }) : current);
  }
  async function finishSession() {
    if (!active) return;
    const finishedAt = Date.now();
    const result = completeActiveSession(data, finishedAt);
    const elapsed = activeDuration(active, finishedAt);
    try {
      await saveNow({ ...result, updatedAt: finishedAt, activeSessionUpdatedAt: finishedAt });
      toast(!isRegistered ? (active.phase === 'break' ? 'Break finished on this device.' : 'Session saved on this device. Sign in to sync across devices.') : active.phase === 'break' ? 'Break finished and synced.' : elapsed >= 60_000 ? 'Session saved and synced to your other devices.' : 'Short session cleared and synced. Sessions over one minute are kept in history.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Session saved locally; cloud sync failed. Retry cloud sync in Settings.');
    }
  }
  function saveSubject() {
    const name = newSubject.trim();
    if (!name) return;
    if (availableSubjects.some((item) => item.name.toLowerCase() === name.toLowerCase())) { toast('That subject already exists.'); return; }
    const subject: Subject = { id: makeId(), name, color: ['#8B6AF5', '#4DA7DB', '#E59A57', '#35B99B', '#DE77A9'][data.subjects.length % 5], createdAt: Date.now() };
    update((current) => ({ ...current, subjects: [...current.subjects, subject] }));
    setSubjectId(subject.id); setNewSubject(''); setAddingSubject(false); setManagingSubjects(false); toast('Subject added.');
  }
  function removeSubject(subjectIdToRemove: string) {
    const subject = availableSubjects.find((item) => item.id === subjectIdToRemove);
    if (!subject) return;
    if (active?.subjectId === subjectIdToRemove) {
      toast('Finish the active session before removing this subject.');
      return;
    }
    const removedAt = Date.now();
    update((current) => ({
      ...current,
      // Archive instead of deleting: completed session history keeps its
      // subject association and duration records.
      subjects: current.subjects.map((item) => item.id === subjectIdToRemove ? { ...item, archivedAt: removedAt } : item),
    }));
    setSubjectId((current) => current === subjectIdToRemove ? '' : current);
    toast(`${subject.name} removed. Past sessions are preserved.`);
  }

  useEffect(() => {
    if (active) return;
    if (subjectId && !availableSubjects.some((subject) => subject.id === subjectId)) setSubjectId('');
  }, [data.subjects, active?.id, subjectId]);

  const canSwitch = !active;

  return <>
    <PageHeader eyebrow="MAKE TIME FOR WHAT MATTERS" title="Study Room" description="One focused session at a time. Your progress adds up." action={<div className="today-total-pill"><Timer size={16}/><span>Today</span><strong>{formatDuration(todaysMs)}</strong></div>} />
    <div className="study-layout">
      <Card className="study-timer-card">
        <div className="timer-card-top"><div><div className="eyebrow">FOCUS SESSION</div><h2>{active?.phase === 'break' ? 'Take a breather.' : active ? 'Stay in your zone.' : 'Ready to focus?'}</h2><p>{active?.phase === 'break' ? 'Give your mind a moment to reset.' : 'Choose your mode and subject, then begin.'}</p></div><span className={cx('live-pill', Boolean(active?.resumedAt) && 'live')}><i/>{active ? active.resumedAt ? 'ACTIVE' : 'PAUSED' : 'NOT STARTED'}</span></div>
        <div className="timer-mode-switch"><button disabled={!canSwitch} className={mode === 'stopwatch' ? 'selected' : ''} onClick={() => setMode('stopwatch')}><Clock3 size={16}/> Stopwatch</button><button disabled={!canSwitch} className={mode === 'pomodoro' ? 'selected' : ''} onClick={() => setMode('pomodoro')}><Timer size={16}/> Pomodoro</button></div>
        {mode === 'pomodoro' && !active && <div className="preset-row"><span>FOCUS LENGTH</span>{[25, 50, 90].map((minutes) => <button key={minutes} className={preset === minutes ? 'selected' : ''} onClick={() => setPreset(minutes)}>{minutes} min</button>)}<input type="number" min={1} max={180} value={preset} aria-label="Custom focus minutes" onChange={(event) => setPreset(Math.max(1, Math.min(180, Number(event.target.value) || 1)))} /></div>}
        <div className="timer-display-wrap">
          <div className="timer-ring" style={{ '--timer-progress': active?.mode === 'pomodoro' ? `${Math.max(0, Math.min(100, activeMs / Math.max(1, active.plannedDurationMs) * 100))}%` : '0%' } as React.CSSProperties}>
            <div className="timer-ring-inner"><div className="timer-mode-caption">{active ? active.phase === 'break' ? 'BREAK TIME' : mode === 'pomodoro' ? 'FOCUS COUNTDOWN' : 'STOPWATCH' : mode === 'pomodoro' ? 'FOCUS COUNTDOWN' : 'STOPWATCH'}</div><div className="timer-digits">{active ? formatClock(mode === 'pomodoro' ? remaining : activeMs) : mode === 'pomodoro' ? formatClock(preset * 60_000) : '00:00:00'}</div><div className="timer-sub-caption">{active ? active.resumedAt ? active.phase === 'break' ? 'Rest and recharge' : 'You are doing great' : 'Paused · resume when ready' : 'Your next focused block starts here'}</div></div>
          </div>
        </div>
        <div className="timer-controls">
          {!active ? <button className="button button-primary button-large" onClick={() => startSession()}><Play size={18} fill="currentColor"/> Start focus</button> : <><button className="button button-primary button-large" onClick={active.resumedAt ? pauseSession : resumeSession}>{active.resumedAt ? <><Pause size={18}/> Pause</> : <><Play size={18} fill="currentColor"/> Resume</>}</button><button className="button button-secondary button-large" onClick={finishSession}><Check size={18}/> Finish</button></>}
          {!active && mode === 'pomodoro' && <button className="button button-quiet" onClick={() => startSession('break')}>Start a break</button>}
        </div>
        <div className="subject-picker-row"><div><span className="field-label">STUDYING</span><strong>{active ? data.subjects.find((subject) => subject.id === active.subjectId)?.name || 'Unassigned session' : subjectId ? availableSubjects.find((subject) => subject.id === subjectId)?.name || 'Choose a subject' : 'No subject selected'}</strong></div><div className="subject-picker-actions"><select aria-label="Choose subject" value={active?.subjectId || subjectId} disabled={Boolean(active) || availableSubjects.length === 0} onChange={(event) => setSubjectId(event.target.value)}><option value="">Choose a subject</option>{availableSubjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.name}</option>)}</select><button className="icon-button" aria-label="Add subject" title="Add subject" disabled={Boolean(active)} onClick={() => { setAddingSubject(!addingSubject); setManagingSubjects(false); }}><Plus size={18}/></button><button className="button button-secondary button-sm subject-manage-toggle" disabled={Boolean(active) || availableSubjects.length === 0} onClick={() => { setManagingSubjects(!managingSubjects); setAddingSubject(false); }}>{managingSubjects ? 'Done' : 'Manage'}</button></div></div>
        {addingSubject && <div className="inline-add"><input autoFocus placeholder="New subject name" value={newSubject} onChange={(event) => setNewSubject(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && saveSubject()}/><button className="button button-primary button-sm" onClick={saveSubject}>Add</button><button className="icon-button" aria-label="Cancel adding subject" onClick={() => setAddingSubject(false)}><X size={17}/></button></div>}
        {managingSubjects && <div className="subject-manage-list">{availableSubjects.map((subject) => <div className="subject-manage-row" key={subject.id}><span className="subject-dot" style={{ background: subject.color }}/><span>{subject.name}</span><button className="icon-button tiny subject-remove" aria-label={`Remove ${subject.name}`} title={`Remove ${subject.name}`} disabled={active?.subjectId === subject.id} onClick={() => removeSubject(subject.id)}><Trash2 size={14}/></button></div>)}</div>}
        {!availableSubjects.length && !addingSubject && <p className="subject-empty-note">No subjects yet. Add your own subject to start tracking study time.</p>}
        <div className="timer-note"><ShieldCheck size={16}/><span>Timer uses real timestamps, so switching apps or locking your screen won't lose elapsed time.</span></div>
      </Card>
      <div className="study-side-column">
        <Card><CardHead title="Today's subjects" subtitle="Your focus, broken down" />
          {subjectTime.filter((item) => item.ms > 0).length ? <div className="subject-time-list">{subjectTime.filter((item) => item.ms > 0).slice(0, 6).map(({ subject, ms }) => <div className="subject-time-row" key={subject.id}><span className="subject-dot" style={{ background: subject.color }}/><span>{subject.name}</span><strong>{formatDuration(ms)}</strong></div>)}</div> : <EmptyInline icon={BookOpen} title="No study time yet today" action="Start your first session" onClick={() => startSession()}/>}</Card>
        <Card><CardHead title="Focus settings" subtitle="Make your timer work for you"/><div className="setting-line"><div><strong>Focus duration</strong><span>Pomodoro session length</span></div><strong>{data.pomodoroFocusMinutes} min</strong></div><div className="setting-line"><div><strong>Break duration</strong><span>Time to recharge</span></div><strong>{data.pomodoroBreakMinutes} min</strong></div><div className="setting-line"><div><strong>Auto-start break</strong><span>Begin a break after focus ends</span></div><button className={cx('toggle', data.autoStartBreak && 'on')} role="switch" aria-checked={data.autoStartBreak} onClick={() => update((current) => ({ ...current, autoStartBreak: !current.autoStartBreak }))}><i/></button></div></Card>
      </div>
    </div>
    <Card className="session-history-card"><CardHead title="Recent sessions" subtitle="Your latest completed focus blocks" action={<span className="subtle-count">{data.sessions.filter((session) => session.status === 'completed' && session.phase === 'focus').length} total sessions</span>}/>
      {recent.length ? <div className="session-table"><div className="session-row session-head"><span>SUBJECT</span><span>DATE</span><span>MODE</span><span>DURATION</span></div>{recent.map((session) => <div className="session-row" key={session.id}><div className="session-subject"><i style={{ background: data.subjects.find((subject) => subject.id === session.subjectId)?.color || '#8B6AF5' }}/><strong>{session.subjectName}</strong></div><span>{dateLabel(todayKey(new Date(session.startedAt)), { day: 'numeric', month: 'short' })}</span><span>{session.mode === 'pomodoro' ? 'Pomodoro' : 'Stopwatch'}</span><div className="session-row-actions"><strong>{formatDuration(session.durationMs)}</strong></div></div>)}</div> : <EmptyInline icon={Clock3} title="Your session history will appear here" action="Start a focus session" onClick={() => startSession()}/>}</Card>
  </>;
}

function PlanPage({ now }: { now: number }) {
  const { data, update, selectedDate, setSelectedDate, toast } = useAppStore();
  const [newTask, setNewTask] = useState('');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const lastPlanDay = useRef(todayKey());
  useEffect(() => {
    const currentDay = todayKey(new Date(now));
    if (currentDay !== lastPlanDay.current) {
      setMonth(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1));
      lastPlanDay.current = currentDay;
    }
  }, [now]);
  const [targetOpen, setTargetOpen] = useState(false);
  const [targetDate, setTargetDate] = useState(data.targetDate);
  const [targetTitle, setTargetTitle] = useState(data.targetTitle);
  const currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const isToday = selectedDate === todayKey();
  const selected = checkpoint(data, selectedDate);
  const streaks = streakStats(data);
  const weekdayOffset = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
  const monthDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(weekdayOffset).fill(null), ...Array.from({ length: monthDays }, (_, index) => index + 1)];
  const addTask = (event: React.FormEvent) => {
    event.preventDefault();
    const title = newTask.trim();
    if (!title) return;
    const task: DailyTask = { id: makeId(), title, createdOn: todayKey(), archivedOn: null, updatedAt: Date.now() };
    update((current) => ({ ...current, tasks: [...current.tasks, task] }));
    setNewTask(''); toast('Daily task added. It starts from today.');
  };
  const toggleTask = (taskId: string) => {
    if (!isToday) return;
    const done = !isTaskDone(data, selectedDate, taskId);
    update((current) => ({ ...current, checkpoints: { ...current.checkpoints, [selectedDate]: { ...(current.checkpoints[selectedDate] || {}), [taskId]: { done, updatedAt: Date.now() } } } }));
  };
  const archiveTask = (taskId: string) => {
    update((current) => ({ ...current, tasks: current.tasks.map((task) => task.id === taskId ? { ...task, archivedOn: todayKey(), updatedAt: Date.now() } : task) }));
    toast('Task removed from today onward. Past checkpoints stay unchanged.');
  };
  const saveTarget = (event: React.FormEvent) => { event.preventDefault(); update((current) => ({ ...current, targetDate, targetTitle: targetTitle.trim() || 'My next milestone' })); setTargetOpen(false); toast('Milestone updated.'); };
  const changeMonth = (direction: number) => { const next = new Date(month.getFullYear(), month.getMonth() + direction, 1); if (next <= currentMonth) setMonth(next); };

  return <>
    <PageHeader eyebrow="MAKE YOUR DAY COUNT" title="Productivity" description="A thoughtful plan makes room for meaningful progress." action={<button className="button button-secondary" onClick={() => setTargetOpen(true)}><Target size={16}/> Edit milestone</button>} />
    <div className="plan-overview-grid"><MetricCard icon={CheckCheck} label="Today's checkpoint" value={`${checkpoint(data, todayKey()).done}/${checkpoint(data, todayKey()).total}`} caption="Daily task completion" tone="blue"/><MetricCard icon={Flame} label="Current streak" value={`${streaks.current} days`} caption={`Personal best: ${streaks.best} days`} tone="orange"/><MetricCard icon={Target} label="Daily study target" value={`${data.dailyGoalMinutes} min`} caption={`${(data.dailyGoalMinutes / 60).toFixed(1)} focused hours`} tone="green"/></div>
    <div className="plan-layout">
      <Card className="planner-card"><CardHead title={dateLabel(selectedDate)} subtitle={isToday ? 'Your active daily checkpoint' : selectedDate < todayKey() ? 'Historical checkpoint · read only' : 'Future dates are not available'} action={<span className={cx('date-mode-pill', isToday && 'editable')}>{isToday ? 'EDITABLE TODAY' : selectedDate < todayKey() ? 'HISTORY' : 'FUTURE'}</span>}/>
        {selected.total ? <><div className="checkpoint-summary"><div className="checkpoint-ring" style={{ '--progress': `${selected.done / selected.total * 100}%` } as React.CSSProperties}><strong>{Math.round(selected.done / selected.total * 100)}%</strong></div><div><strong>{selected.done === selected.total ? 'Checkpoint complete' : `${selected.total - selected.done} tasks to go`}</strong><span>{selected.done} of {selected.total} tasks completed</span></div></div><div className="planner-task-list">{selected.tasks.map((task) => <div className={cx('planner-task', isTaskDone(data, selectedDate, task.id) && 'done')} key={task.id}>
          <button
            type="button"
            className="planner-task-toggle"
            role="checkbox"
            aria-checked={isTaskDone(data, selectedDate, task.id)}
            aria-label={`${task.title}${isToday ? '. Toggle task completion' : '. Historical task, read only'}`}
            disabled={!isToday}
            onClick={() => toggleTask(task.id)}
          ><span className="check-button" aria-hidden="true">{isTaskDone(data, selectedDate, task.id) && <Check size={13}/>}</span><span className="planner-task-title">{task.title}</span></button>
          {isToday && <button className="icon-button tiny danger-on-hover" aria-label={`Remove ${task.title}`} onClick={() => archiveTask(task.id)}><X size={15}/></button>}
        </div>)}</div></> : <EmptyInline icon={ListChecks} title="No tasks for this date" action={isToday ? 'Add a daily task below' : 'Nothing to review'} onClick={() => document.getElementById('new-day-task')?.focus()}/ >}
        {isToday && <form className="add-task-row" onSubmit={addTask}><Plus size={17}/><input id="new-day-task" value={newTask} onChange={(event) => setNewTask(event.target.value)} placeholder="Add a daily task…" maxLength={100}/><button className="button button-primary button-sm" disabled={!newTask.trim()}>Add task</button></form>}
        <p className="helper-note"><ShieldCheck size={14}/> Daily tasks apply from the day you add them onward. Past checkpoints are preserved.</p>
      </Card>
      <Card className="calendar-card"><CardHead title="Your calendar" subtitle="Review your daily consistency"/><div className="calendar-nav"><button className="icon-button" disabled={month <= new Date(new Date().getFullYear() - 2, 0, 1)} onClick={() => changeMonth(-1)}><ChevronLeft size={17}/></button><strong>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong><button className="icon-button" disabled={new Date(month.getFullYear(), month.getMonth() + 1, 1) > currentMonth} onClick={() => changeMonth(1)}><ChevronRight size={17}/></button></div><div className="calendar-grid"><div className="calendar-weekdays">{['M','T','W','T','F','S','S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div><div className="calendar-days">{cells.map((day, index) => { if (!day) return <span key={`empty-${index}`} className="calendar-blank"/>; const date = todayKey(new Date(month.getFullYear(), month.getMonth(), day)); const future = date > todayKey(); const cp = checkpoint(data, date); const hasRecords = cp.total > 0; const isSelected = date === selectedDate; return <button key={date} className={cx('calendar-day', isSelected && 'selected', future && 'future', !future && hasRecords && cp.complete && 'complete', !future && hasRecords && cp.done < cp.total && 'incomplete', date === todayKey() && 'today')} disabled={future} onClick={() => setSelectedDate(date)}><span>{day}</span>{!future && hasRecords && <i>{cp.done}/{cp.total}</i>}</button>; })}</div></div><div className="calendar-legend"><span><i className="legend-complete"/> Complete</span><span><i className="legend-progress"/> In progress</span><span><i className="legend-empty"/> No tasks</span></div></Card>
    </div>
    <div className="plan-bottom-grid"><Card><CardHead title="Daily study goal" subtitle="Set a target that feels achievable"/><div className="goal-control"><strong>{(data.dailyGoalMinutes / 60).toFixed(1)} <small>hours / day</small></strong><input type="range" min="30" max="720" step="15" value={data.dailyGoalMinutes} onChange={(event) => update((current) => ({ ...current, dailyGoalMinutes: Number(event.target.value) }))}/><div className="range-labels"><span>30 min</span><span>12 hours</span></div></div></Card><Card><CardHead title="Next milestone" subtitle="A date to keep working towards"/><div className="milestone-line"><div className="milestone-icon"><Target size={19}/></div><div><strong>{data.targetTitle || 'No milestone set'}</strong><span>{data.targetDate ? dateLabel(data.targetDate, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Choose your next goal date'}</span></div><button className="icon-button" onClick={() => setTargetOpen(true)}><ArrowUpRight size={18}/></button></div></Card></div>
    {targetOpen && <Modal title="Edit your milestone" onClose={() => setTargetOpen(false)}><form className="modal-form" onSubmit={saveTarget}><label>Milestone name<input value={targetTitle} onChange={(event) => setTargetTitle(event.target.value)} placeholder="e.g. GATE 2028" maxLength={80}/></label><label>Target date<input type="date" min={todayKey()} value={targetDate} onChange={(event) => setTargetDate(event.target.value)}/></label><div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setTargetOpen(false)}>Cancel</button><button className="button button-primary">Save milestone</button></div></form></Modal>}
  </>;
}

function StatsPage({ now, onNavigate }: { now: number; onNavigate: (page: PageId) => void }) {
  const { data } = useAppStore();
  const today = todayKey(new Date(now));
  const activeFocusMs = data.activeSession?.phase === 'focus' ? activeDuration(data.activeSession, now) : 0;
  const activeStartDay = data.activeSession ? todayKey(new Date(data.activeSession.startedAt)) : '';
  const todayMs = studyMsForDate(data, today) + (activeStartDay === today ? activeFocusMs : 0);
  const weekStart = weekdayStart(new Date(now));
  const week = Array.from({ length: 7 }, (_, index) => { const date = new Date(weekStart); date.setDate(date.getDate() + index); const key = dayKey(date); return { key, label: date.toLocaleDateString(undefined, { weekday: 'short' }), ms: studyMsForDate(data, key) + (key === activeStartDay ? activeFocusMs : 0) }; });
  const weeklyMs = week.reduce((sum, item) => sum + item.ms, 0);
  const prevWeek = Array.from({ length: 7 }, (_, index) => { const date = new Date(weekStart); date.setDate(date.getDate() - 7 + index); return studyMsForDate(data, dayKey(date)); }).reduce((sum, item) => sum + item, 0);
  const monthStart = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
  const monthMs = data.sessions.filter((session) => session.startedAt >= monthStart && session.status === 'completed' && session.phase === 'focus').reduce((sum, session) => sum + session.durationMs, 0) + (activeStartDay && data.activeSession!.startedAt >= monthStart ? activeFocusMs : 0);
  const totalMs = data.sessions.filter((session) => session.status === 'completed' && session.phase === 'focus').reduce((sum, session) => sum + session.durationMs, 0) + activeFocusMs;
  const subjectStats = data.subjects.map((subject) => ({ subject, ms: data.sessions.filter((session) => session.subjectId === subject.id && session.status === 'completed' && session.phase === 'focus').reduce((sum, session) => sum + session.durationMs, 0) + (data.activeSession?.subjectId === subject.id ? activeFocusMs : 0) })).sort((a, b) => b.ms - a.ms);
  const max = Math.max(3_600_000, Math.ceil(Math.max(0, ...week.map((item) => item.ms)) / 3_600_000) * 3_600_000);
  const chartTicks = [3, 2, 1, 0].map((step) => Math.round(max * step / 3));
  const streaks = streakStats(data);
  const studyStreaks = studyStreakStats(data);
  const days = Array.from({ length: 84 }, (_, index) => { const date = new Date(now); date.setDate(date.getDate() - (83 - index)); const key = dayKey(date); return { key, ms: studyMsForDate(data, key) + (key === activeStartDay ? activeFocusMs : 0), cp: checkpoint(data, key) }; });
  const completedDays = days.filter((day) => day.cp.complete).length;
  const studiedDays = new Set(data.sessions.map((session) => todayKey(new Date(session.startedAt))));
  if (activeFocusMs > 0 && activeStartDay) studiedDays.add(activeStartDay);
  const avg = studiedDays.size ? totalMs / studiedDays.size : 0;
  const longest = Math.max(activeFocusMs, 0, ...data.sessions.map((session) => session.durationMs));
  const totalTasks = data.tasks.length;
  const doneTasks = Object.values(data.checkpoints).reduce((sum, day) => sum + Object.values(day).filter((item) => item.done).length, 0);

  return <>
    <PageHeader eyebrow="THE BIGGER PICTURE" title="Analytics" description="Look back at the effort you've put in. Then keep going." action={<span className="date-mode-pill editable">ALL TIME + THIS WEEK</span>} />
    <div className="metrics-grid stats-metrics"><MetricCard icon={Timer} label="Today" value={formatDuration(todayMs)} caption="Focused time today"/><MetricCard icon={ChartNoAxesCombined} label="This week" value={formatDuration(weeklyMs)} caption="Monday to Sunday" tone="blue"/><MetricCard icon={CalendarDays} label="This month" value={formatDuration(monthMs)} caption="Month-to-date focus" tone="green"/><MetricCard icon={Clock3} label="All time" value={formatDuration(totalMs)} caption="Total focused time" tone="violet"/><MetricCard icon={Flame} label="Best task streak" value={`${streaks.best} days`} caption={`${streaks.current} days currently active`} tone="orange"/><MetricCard icon={Gauge} label="Average per day" value={formatDuration(avg)} caption="Across days with sessions" tone="blue"/><MetricCard icon={Zap} label="Longest session" value={formatDuration(longest)} caption={`${data.sessions.length} saved sessions`} tone="green"/><MetricCard icon={Flame} label="Study-day streak" value={`${studyStreaks.current} days`} caption={`Best: ${studyStreaks.best} days`} tone="orange"/></div>
    <div className="stats-layout"><Card><CardHead title="Study hours this week" subtitle="Daily focused time · true linear scale" action={<strong className="card-total">{formatDuration(weeklyMs)}</strong>}/><div className="weekly-chart-frame"><div className="chart-y-axis">{chartTicks.map((tick) => <span key={tick}>{(tick / 3_600_000).toFixed(tick % 3_600_000 ? 1 : 0)}h</span>)}</div><div className="weekly-chart large-chart">{week.map((day) => <div className="chart-day" key={day.key}><div className="chart-value">{day.ms ? formatDuration(day.ms) : '—'}</div><div className="chart-bar-wrap"><div className={cx('chart-bar', day.key === today && 'today')} style={{ height: `${day.ms / max * 100}%` }}/></div><span>{day.label}</span></div>)}</div></div><div className="comparison-line"><span>{weeklyMs >= prevWeek ? <ArrowUpRight size={15}/> : <ArrowDownRight size={15}/>} {prevWeek ? `${Math.round(Math.abs(weeklyMs - prevWeek) / prevWeek * 100)}%` : '—'} vs last week</span><strong>{formatDuration(weeklyMs - prevWeek)} {weeklyMs >= prevWeek ? 'more' : 'less'}</strong></div></Card>
      <Card><CardHead title="Subject distribution" subtitle="Your most studied subjects"/>{subjectStats.some((item) => item.ms > 0) ? <div className="distribution-list">{subjectStats.filter((item) => item.ms > 0).slice(0, 7).map(({ subject, ms }) => <div className="distribution-row" key={subject.id}><div className="distribution-name"><i style={{ background: subject.color }}/><span>{subject.name}</span></div><div className="distribution-track"><i style={{ width: `${totalMs ? ms / totalMs * 100 : 0}%`, background: subject.color }}/></div><strong>{formatDuration(ms)}</strong></div>)}</div> : <EmptyInline icon={BookOpen} title="No subject data yet" action="Start tracking time" onClick={() => onNavigate('study')}/>}</Card></div>
    <Card className="heatmap-card"><CardHead title="Consistency map" subtitle="Your last 12 weeks of focused study" action={<span className="heatmap-legend"><i className="heat-0"/><i className="heat-1"/><i className="heat-2"/><i className="heat-3"/> More</span>}/><div className="heatmap-grid">{days.map((day) => <div key={day.key} className={cx('heat-cell', day.ms > 0 && day.ms < 3600_000 && 'heat-1', day.ms >= 3600_000 && day.ms < 7200_000 && 'heat-2', day.ms >= 7200_000 && 'heat-3')} title={`${day.key}: ${formatDuration(day.ms)} study time${day.cp.total ? ` · ${day.cp.done}/${day.cp.total} tasks` : ''}`}/>)}</div><div className="heatmap-foot"><span>{completedDays} complete checkpoints in the last 12 weeks</span><span>{totalTasks} recurring tasks created</span></div></Card>
    <div className="stats-layout"><Card><CardHead title="Productivity snapshot" subtitle="Your Dayrovia planning activity"/><div className="productivity-stats"><div><strong>{doneTasks}</strong><span>Task completions</span></div><div><strong>{streaks.best}</strong><span>Best streak days</span></div><div><strong>{totalTasks}</strong><span>Recurring tasks</span></div></div></Card><Card><CardHead title="Your next step" subtitle="Turn insight into action"/><div className="next-step"><div className="next-step-icon"><Sparkles size={20}/></div><div><strong>{weeklyMs ? 'Keep your rhythm consistent' : 'Start with one focused session'}</strong><p>{weeklyMs ? 'A little progress each day compounds into meaningful results.' : 'Choose a subject, start the timer and record your first study block.'}</p></div></div></Card></div>
  </>;
}

function CommunityPage({ onAuth }: { onAuth: () => void }) {
  const store = useAppStore();
  const [tab, setTab] = useState<'friends' | 'groups'>('groups');
  const [groupModal, setGroupModal] = useState<'create' | 'join' | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('private');
  const [groupGoalHours, setGroupGoalHours] = useState('10');
  const [inviteCode, setInviteCode] = useState('');
  const [friendHandle, setFriendHandle] = useState('');
  const [friendResults, setFriendResults] = useState<Array<{ uid: string; displayName: string; handle: string }>>([]);
  const [searching, setSearching] = useState(false);
  const [communityError, setCommunityError] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<StudyGroup | null>(null);

  async function handleCreateGroup(event: React.FormEvent) {
    event.preventDefault(); setCommunityError('');
    try { await store.createGroup(groupName.trim(), groupDescription.trim(), visibility, Number(groupGoalHours) * 60); setGroupModal(null); setGroupName(''); setGroupDescription(''); setGroupGoalHours('10'); }
    catch (error) { setCommunityError(error instanceof Error ? error.message : 'Could not create group.'); }
  }
  async function handleJoinGroup(event: React.FormEvent) {
    event.preventDefault(); setCommunityError('');
    try { await store.joinGroup(inviteCode); setGroupModal(null); setInviteCode(''); }
    catch (error) { setCommunityError(error instanceof Error ? error.message : 'Could not join group.'); }
  }
  async function searchFriend(event: React.FormEvent) {
    event.preventDefault(); setSearching(true); setCommunityError('');
    try { setFriendResults((await store.findFriend(friendHandle)).filter((person) => person.uid !== store.user?.uid && !store.friends.some((friend) => friend.uid === person.uid))); if (!friendHandle.trim()) setFriendResults([]); }
    catch (error) { setCommunityError(error instanceof Error ? error.message : 'Search failed.'); }
    finally { setSearching(false); }
  }
  async function addFriend(uid: string) { try { await store.requestFriend(uid); setFriendResults((current) => current.filter((item) => item.uid !== uid)); } catch (error) { setCommunityError(error instanceof Error ? error.message : 'Could not send request.'); } }
  async function accept(uid: string) { try { await store.acceptRequest(uid); } catch (error) { setCommunityError(error instanceof Error ? error.message : 'Could not accept request.'); } }

  return <>
    <PageHeader eyebrow="GROW TOGETHER" title="Community" description="Build a study circle that keeps everyone moving forward." action={<button className="button button-primary" onClick={() => store.isRegistered ? setGroupModal('create') : onAuth()}><Plus size={16}/> Create a group</button>} />
    {!store.isRegistered && <div className="account-banner"><div className="banner-icon"><Users size={19}/></div><div><strong>Make progress with your people</strong><span>Sign in to add friends, join groups and share your live study status. You can keep using personal features as a guest.</span></div><button className="button button-primary button-sm" onClick={onAuth}>Create free account</button></div>}
    <div className="community-tabs"><button className={tab === 'groups' ? 'active' : ''} onClick={() => setTab('groups')}><Users size={16}/> Study groups <span>{store.groups.length}</span></button><button className={tab === 'friends' ? 'active' : ''} onClick={() => setTab('friends')}><Handshake size={16}/> Friends <span>{store.friends.length}</span></button></div>
    {tab === 'groups' ? <>
      <div className="community-actions"><div><h2>Your study circles</h2><p>Public discovery and private groups, all in one place.</p></div><div className="action-row"><button className="button button-secondary" onClick={() => store.isRegistered ? setGroupModal('join') : onAuth()}><LogIn size={15}/> Join with code</button><button className="button button-primary" onClick={() => store.isRegistered ? setGroupModal('create') : onAuth()}><Plus size={15}/> New group</button></div></div>
      {store.groups.length ? <div className="group-grid">{store.groups.map((group) => <GroupCard key={group.id} group={group} mine onOpen={() => setSelectedGroup(group)}/> )}</div> : <Card className="empty-community"><div className="community-empty-icon"><Users size={25}/></div><h3>Your first study room is waiting</h3><p>Create a private group for your friends or discover a public community with similar goals.</p><div className="action-row"><button className="button button-primary" onClick={() => store.isRegistered ? setGroupModal('create') : onAuth()}><Plus size={15}/> Create group</button><button className="button button-secondary" onClick={() => store.isRegistered ? setGroupModal('join') : onAuth()}>Join with code</button></div></Card>}
      <div className="community-actions public-groups-heading"><div><h2>Discover public groups</h2><p>Find a community that matches your study goals.</p></div><button className="button button-quiet button-sm" onClick={() => store.refreshCommunity() }><RefreshCw size={15}/> Refresh</button></div>
      {store.publicGroups.length ? <div className="group-grid">{store.publicGroups.filter((group) => !store.groups.some((mine) => mine.id === group.id)).map((group) => <GroupCard key={group.id} group={group} onJoin={onAuth} onOpen={() => setSelectedGroup(group)}/>)}</div> : <div className="empty-public"><Search size={18}/><span>Public groups will appear here once available.</span></div>}
    </> : <>
      <div className="community-actions"><div><h2>Your friends</h2><p>See who's focused and send a little encouragement.</p></div></div>
      {store.isRegistered && <Card className="friend-search-card"><form className="friend-search-form" onSubmit={searchFriend}><Search size={18}/><input placeholder="Find a friend by their @handle" value={friendHandle} onChange={(event) => setFriendHandle(event.target.value)}/><button className="button button-primary button-sm" disabled={searching || !friendHandle.trim()}>{searching ? 'Searching…' : 'Search'}</button></form>{friendResults.length > 0 && <div className="search-results">{friendResults.map((person) => <div className="friend-row" key={person.uid}><Avatar name={person.displayName}/><div className="friend-row-info"><strong>{person.displayName}</strong><span>@{person.handle}</span></div><button className="button button-secondary button-sm" onClick={() => addFriend(person.uid)}><UserRoundPlus size={14}/> Add</button></div>)}</div>}</Card>}
      <Card className="friend-requests-card"><CardHead title="Friend requests" subtitle="Received requests appear here. Requests you send are tracked below." action={<span className="subtle-count">{store.incomingRequests.length} received · {store.outgoingRequests.length} sent</span>}/>
        <div className="request-columns"><div><strong className="request-column-title">Received</strong>{store.incomingRequests.length ? store.incomingRequests.map((request) => <div className="friend-row" key={request.fromUid}><Avatar name={request.fromName}/><div className="friend-row-info"><strong>{request.fromName}</strong><span>Sent you a friend request</span></div><button className="button button-primary button-sm" onClick={() => accept(request.fromUid)}><Check size={14}/> Accept</button></div>) : <p className="muted">No incoming requests right now.</p>}</div>
        <div><strong className="request-column-title">Sent · awaiting response</strong>{store.outgoingRequests.length ? store.outgoingRequests.map((request) => <div className="friend-row" key={request.toUid}><Avatar name={request.toName}/><div className="friend-row-info"><strong>{request.toName}</strong><span>Request sent · waiting for approval</span></div><span className="pending-request-pill">Pending</span></div>) : <p className="muted">You haven't sent any pending requests.</p>}</div></div>
      </Card>
      {store.friends.length ? <Card><CardHead title="Your study circle" subtitle={`${store.friends.length} connected friends · daily activity is shown when shared`}/>{store.friends.map((friend) => <FriendStudyRow friend={friend} key={friend.uid}/>)}</Card> : <Card className="empty-community"><div className="community-empty-icon"><Handshake size={25}/></div><h3>Your study circle starts here</h3><p>Search for friends by their DAYROVIA handle. Friend activity is only shared according to each person's privacy setting.</p></Card>}
    </>}
    {communityError && <div className="inline-error">{communityError}</div>}
    {groupModal === 'create' && <Modal title="Create a study group" onClose={() => { setGroupModal(null); setCommunityError(''); }}><form className="modal-form" onSubmit={handleCreateGroup}><label>Group name<input autoFocus value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="e.g. GATE 2028 Warriors" maxLength={50} required/></label><label>Description<input value={groupDescription} onChange={(event) => setGroupDescription(event.target.value)} placeholder="What is this group working towards?" maxLength={120}/></label><label>Group visibility<select value={visibility} onChange={(event) => setVisibility(event.target.value as 'public' | 'private')}><option value="private">Private · invite code required</option><option value="public">Public · discoverable by everyone</option></select></label><label>Shared daily study goal (hours)<input type="number" min="1" max="24" step="0.5" value={groupGoalHours} onChange={(event) => setGroupGoalHours(event.target.value)} required/></label><p className="helper-note"><ShieldCheck size={14}/> Group membership doesn't automatically expose your live study activity.</p>{communityError && <div className="inline-error">{communityError}</div>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setGroupModal(null)}>Cancel</button><button className="button button-primary" disabled={!groupName.trim()}>Create group</button></div></form></Modal>}
    {selectedGroup && <GroupDetailModal group={selectedGroup} onClose={() => setSelectedGroup(null)}/>}
    {groupModal === 'join' && <Modal title="Join a study group" onClose={() => { setGroupModal(null); setCommunityError(''); }}><form className="modal-form" onSubmit={handleJoinGroup}><label>Invitation code<input autoFocus value={inviteCode} onChange={(event) => setInviteCode(event.target.value.toUpperCase())} placeholder="e.g. A7K9P2Q" maxLength={12} required/></label><p className="helper-note"><LockKeyhole size={14}/> Ask a group member to share their invitation code with you.</p>{communityError && <div className="inline-error">{communityError}</div>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setGroupModal(null)}>Cancel</button><button className="button button-primary" disabled={!inviteCode.trim()}>Join group</button></div></form></Modal>}
  </>;
}
function GroupCard({ group, mine, onJoin, onOpen }: { group: StudyGroup; mine?: boolean; onJoin?: () => void; onOpen?: () => void }) {
  const { user, isRegistered, joinGroup } = useAppStore();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const joined = group.memberUids?.includes(user?.uid || '');
  return <Card className="group-card"><div className="group-card-top"><div className="group-icon"><GraduationCap size={21}/></div><span className={cx('visibility-badge', group.visibility)}>{group.visibility === 'public' ? 'PUBLIC' : 'PRIVATE'}</span></div><h3>{group.name}</h3><p>{group.description || 'A focused space to learn and grow together.'}</p><div className="group-meta"><span><Users size={14}/>{group.memberUids?.length || 1} members</span><span><ShieldCheck size={14}/>{group.visibility === 'private' ? 'Invite only' : 'Open community'}</span></div>{mine ? <div className="group-card-foot"><span className="member-avatar-stack"><i>Y</i><i>D</i><i>+</i></span><button className="text-link" onClick={onOpen}>View group <ArrowRight size={13}/></button></div> : <div className="group-card-foot">{joined ? <button className="text-link" onClick={onOpen}>View group <ArrowRight size={13}/></button> : <button className="button button-secondary button-sm" onClick={async () => { if (!isRegistered) { onJoin?.(); return; } setJoining(true); setError(''); try { await joinGroup(group.inviteCode); onOpen?.(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not join.'); } finally { setJoining(false); } }}>{joining ? 'Joining…' : 'Join group'} <ArrowRight size={14}/></button>}</div>}{error && <span className="field-error">{error}</span>}</Card>;
}

function GroupDetailModal({ group, onClose }: { group: StudyGroup; onClose: () => void }) {
  const store = useAppStore();
  const [period, setPeriod] = useState<'todayMinutes' | 'weekMinutes' | 'monthMinutes'>('todayMinutes');
  const [memberFilter, setMemberFilter] = useState<'all' | 'studying' | 'sharing' | 'private'>('all');
  const [historyDays, setHistoryDays] = useState<7 | 30>(7);
  const [members, setMembers] = useState<Array<FriendProfile & { todayMinutes: number; weekMinutes: number; monthMinutes: number; dailyMinutes: Record<string, number>; statsShared: boolean }>>([]);
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let busy = false;
    const loadMembers = async (initial = false) => {
      if (busy) return;
      busy = true;
      if (initial && alive) setLoading(true);
      try {
        const rows = await store.loadGroupBoard(group.id, group.memberUids || []);
        if (alive) { setMembers(rows.sort((a, b) => b.todayMinutes - a.todayMinutes)); setError(''); }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load group members.');
      } finally {
        busy = false;
        if (alive && initial) setLoading(false);
      }
    };
    void loadMembers(true);
    const timer = window.setInterval(() => void loadMembers(false), 20_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [group.id, (group.memberUids || []).join(','), store.loadGroupBoard]);
  const total = members.reduce((sum, member) => sum + (member.statsShared ? member[period] || 0 : 0), 0);
  const todayGroupMinutes = members.reduce((sum, member) => sum + (member.statsShared ? member.todayMinutes || 0 : 0), 0);
  const dailyGoalMinutes = group.dailyGoalMinutes || 600;
  const groupGoalPercent = Math.min(100, Math.round(todayGroupMinutes / dailyGoalMinutes * 100));
  const periodLabel = period === 'todayMinutes' ? 'today' : period === 'weekMinutes' ? 'this week' : 'this month';
  const filteredMembers = members.filter((member) => {
    if (memberFilter === 'studying') return !member.activityPrivate && member.isStudying;
    if (memberFilter === 'sharing') return member.statsShared;
    if (memberFilter === 'private') return !member.statsShared;
    return true;
  });
  async function copyInvite() {
    try { await navigator.clipboard.writeText(group.inviteCode); store.toast('Invite code copied.'); }
    catch { store.toast(`Invite code: ${group.inviteCode}`); }
  }
  const recentDates = Array.from({ length: historyDays }, (_, index) => addDays(todayKey(), index - (historyDays - 1)));
  return <Modal title={group.name} subtitle={group.description || 'Your shared study space'} onClose={onClose}>
    <div className="group-detail-summary"><div><span className="field-label">MEMBERS</span><strong>{group.memberUids?.length || 1}</strong></div><div><span className="field-label">SHARED STUDY TIME</span><strong>{formatDuration(total * 60_000)}</strong><small>{periodLabel}</small></div><div><span className="field-label">VISIBILITY</span><strong className="visibility-badge">{group.visibility.toUpperCase()}</strong></div></div>
    <div className="group-invite-strip"><div><span>INVITATION CODE</span><strong>{group.inviteCode}</strong></div><button className="button button-secondary button-sm" onClick={copyInvite}>Copy code</button></div>
    <div className="group-goal-progress"><div><span>SHARED DAILY GOAL</span><strong>{formatDuration(todayGroupMinutes * 60_000)} / {formatDuration(dailyGoalMinutes * 60_000)}</strong></div><div className="progress-track"><i style={{ width: `${groupGoalPercent}%` }}/></div><small>{groupGoalPercent}% of the group's daily target · excluding members who keep stats private</small></div>
    <div className="leaderboard-tabs"><button className={period === 'todayMinutes' ? 'active' : ''} onClick={() => setPeriod('todayMinutes')}>Today</button><button className={period === 'weekMinutes' ? 'active' : ''} onClick={() => setPeriod('weekMinutes')}>This week</button><button className={period === 'monthMinutes' ? 'active' : ''} onClick={() => setPeriod('monthMinutes')}>This month</button></div>
    <div className="group-member-filters">
      <label>Member filter <select value={memberFilter} onChange={(event) => setMemberFilter(event.target.value as typeof memberFilter)}><option value="all">All members</option><option value="studying">Studying now</option><option value="sharing">Sharing stats</option><option value="private">Private stats</option></select></label>
      <div className="leaderboard-tabs chart-range-tabs"><button className={historyDays === 7 ? 'active' : ''} onClick={() => setHistoryDays(7)}>7 days</button><button className={historyDays === 30 ? 'active' : ''} onClick={() => setHistoryDays(30)}>30 days</button></div>
    </div>
    <div className="group-member-list-heading"><strong>Group members</strong><span>{filteredMembers.length} of {members.length} people</span></div>
    {loading ? <div className="community-loading"><RefreshCw size={17}/> Loading group members…</div> : error ? <div className="inline-error">{error}</div> : filteredMembers.length ? <div className="leaderboard-list">{[...filteredMembers].sort((a,b) => (b.statsShared ? b[period] : -1) - (a.statsShared ? a[period] : -1)).map((member,index) => <div className="leaderboard-member-wrap" key={member.uid}>
      <button className="leaderboard-row leaderboard-row-button" onClick={() => setExpandedUid((current) => current === member.uid ? null : member.uid)} aria-expanded={expandedUid === member.uid}>
        <span className="leaderboard-rank">{member.statsShared ? index+1 : '–'}</span><Avatar name={member.displayName || member.handle}/><div className="friend-row-info"><strong>{member.displayName || 'DAYROVIA member'}{member.uid === store.user?.uid ? ' · You' : ''}</strong><span>@{member.handle}{member.activityPrivate ? ' · Live activity hidden' : member.isStudying ? ` · Studying now${member.currentSubject ? ` · ${member.currentSubject}` : ''}` : member.lastStudiedAt ? ` · Last studied ${new Date(member.lastStudiedAt).toLocaleString()}` : ''}</span></div><div className="group-member-trailing">{member.statsShared ? <strong className="leaderboard-time">{formatDuration((member[period] || 0) * 60_000)}</strong> : <span className="private-stats-label">Not sharing stats</span>}<ChevronDown size={15}/></div>
      </button>
      {expandedUid === member.uid && <div className="member-daily-report">{member.statsShared ? <><div className="member-daily-heading"><strong>Daily study · last {historyDays} days</strong><span>{Math.round(member.todayMinutes)} min today</span></div><div className={cx('member-daily-bars', historyDays === 30 && 'member-daily-bars-month')}>{recentDates.map((date) => { const minutes = Number(member.dailyMinutes?.[date] || 0); const maxMinutes = Math.max(1, ...recentDates.map((key) => Number(member.dailyMinutes?.[key] || 0))); return <div className="member-daily-day" key={date}><strong>{minutes ? formatDuration(minutes * 60_000) : '—'}</strong><div><i style={{ height: `${minutes / maxMinutes * 100}%` }}/></div><span>{dateFromKey(date).toLocaleDateString(undefined, historyDays === 30 ? { day: 'numeric' } : { weekday: 'short' })}</span></div>; })}</div></> : <p className="helper-note"><ShieldCheck size={14}/> This member hasn't enabled group study-stat sharing. Their study totals and daily report stay private.</p>}
        <div className="member-live-line"><span className={cx('presence-indicator', member.isStudying && 'online')}/>{member.activityPrivate ? 'Live activity hidden' : member.isStudying ? `Studying now${member.currentSubject ? ` · ${member.currentSubject}` : ''}` : 'Not currently studying'}</div></div>}
      </div>)}</div> : <div className="community-loading"><Users size={19}/> {members.length ? 'No members match this filter.' : 'No member profiles are available yet.'}</div>}
    <p className="helper-note"><ShieldCheck size={14}/> Group members are listed even when they keep study totals private. Daily statistics and live study status are shown only when a member has enabled group sharing and friends visibility.</p>
  </Modal>;
}

function FriendStudyRow({ friend }: { friend: FriendProfile }) {
  const [expanded, setExpanded] = useState(false);
  const [removing, setRemoving] = useState(false);
  const store = useAppStore();
  async function remove() { if (!window.confirm(`Remove ${friend.displayName} from your friends?`)) return; setRemoving(true); try { await store.removeFriend(friend.uid); } catch (error) { store.toast(error instanceof Error ? error.message : 'Could not remove friend.'); } finally { setRemoving(false); } }
  const dates = Array.from({ length: 7 }, (_, index) => addDays(todayKey(), index - 6));
  const maxMinutes = Math.max(1, ...dates.map((date) => Number(friend.dailyMinutes?.[date] || 0)));
  return <div className="friend-study-row-wrap">
    <div className="friend-row"><Avatar name={friend.displayName}/><div className="friend-row-info"><strong>{friend.displayName}</strong><span>{friend.activityPrivate ? 'Live activity hidden' : friend.isStudying ? `Studying now${friend.currentSubject ? ` · ${friend.currentSubject}` : ''}` : friend.lastStudiedAt ? `Last studied ${new Date(friend.lastStudiedAt).toLocaleString()}` : 'No study session yet'}</span></div><div className={cx('presence-indicator', friend.isStudying && 'online')}/><strong className="friend-minutes">{friend.activityPrivate || friend.statsShared === false ? 'Private' : `${Math.round(friend.todayMinutes || 0)}m today`}</strong><button className="button button-quiet button-sm" onClick={() => setExpanded((value) => !value)}>{expanded ? 'Hide days' : 'Daily report'}</button><button className="button button-quiet button-sm" disabled={removing} onClick={remove}>{removing ? 'Removing…' : 'Remove friend'}</button></div>
    {expanded && <div className="friend-daily-report">{friend.activityPrivate || friend.statsShared === false ? <p className="helper-note"><ShieldCheck size={14}/> This friend has hidden study activity.</p> : <><div className="member-daily-heading"><strong>Daily study · last 7 days</strong><span>Today: {Math.round(friend.todayMinutes || 0)} min</span></div><div className="member-daily-bars">{dates.map((date) => { const minutes = Number(friend.dailyMinutes?.[date] || 0); return <div className="member-daily-day" key={date}><strong>{minutes ? formatDuration(minutes * 60_000) : '—'}</strong><div><i style={{ height: `${minutes / maxMinutes * 100}%` }}/></div><span>{dateFromKey(date).toLocaleDateString(undefined, { weekday: 'short' })}</span></div>; })}</div></>}</div>}
  </div>;
}

function GoogleNameChoiceModal({ suggestedName, onSave }: { suggestedName: string; onSave: (name: string) => void }) {
  const [editedName, setEditedName] = useState(suggestedName);
  return <Modal title="Choose your DAYROVIA name" subtitle="We found a name on your Google account. Use it or change how you appear to friends." onClose={() => onSave(suggestedName)}>
    <div className="modal-form"><div className="google-name-suggestion"><GoogleGlyph/><div><strong>{suggestedName}</strong><span>Google account name</span></div></div><label>Display name<input autoFocus value={editedName} onChange={(event) => setEditedName(event.target.value)} maxLength={40} placeholder="Your display name"/></label><div className="modal-actions"><button className="button button-secondary" onClick={() => onSave(suggestedName)}>Use Google name</button><button className="button button-primary" onClick={() => onSave(editedName)} disabled={!editedName.trim()}>Save edited name</button></div></div>
  </Modal>;
}

function SettingsPage({ onAuth }: { onAuth: () => void }) {
  const store = useAppStore();
  const [name, setName] = useState(store.data.displayName);
  const [focus, setFocus] = useState(String(store.data.pomodoroFocusMinutes));
  const [rest, setRest] = useState(String(store.data.pomodoroBreakMinutes));
  const [saved, setSaved] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const hasPasswordProvider = Boolean(store.user?.providerData.some((provider) => provider.providerId === 'password'));
  const hasGoogleProvider = Boolean(store.user?.providerData.some((provider) => provider.providerId === 'google.com'));
  const accountDeletionPending = Boolean(store.user && isAccountDeletionPending(store.user.uid));
  useEffect(() => { setName(store.data.displayName); setFocus(String(store.data.pomodoroFocusMinutes)); setRest(String(store.data.pomodoroBreakMinutes)); }, [store.data.displayName, store.data.pomodoroFocusMinutes, store.data.pomodoroBreakMinutes]);
  function save() { store.update((current) => ({ ...current, displayName: name.trim(), pomodoroFocusMinutes: Math.max(1, Math.min(180, Number(focus) || 25)), pomodoroBreakMinutes: Math.max(1, Math.min(60, Number(rest) || 5)) })); setSaved(true); store.toast('Settings saved.'); setTimeout(() => setSaved(false), 1800); }
  async function confirmReset() {
    if (resetPhrase.trim() !== 'RESET') return;
    setResetBusy(true); setResetError('');
    try { await store.resetWorkspace(); setResetOpen(false); setResetPhrase(''); }
    catch (error) { setResetError(error instanceof Error ? error.message : 'Could not reset your workspace.'); }
    finally { setResetBusy(false); }
  }
  async function confirmAccountDeletion() {
    if (deletePhrase.trim() !== 'DELETE MY ACCOUNT') return;
    setDeleteBusy(true); setDeleteError('');
    try {
      await store.deleteAccount(deletePassword);
      setDeleteOpen(false); setDeletePhrase(''); setDeletePassword('');
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete your account.');
    } finally { setDeleteBusy(false); }
  }
  return <>
    <PageHeader eyebrow="MAKE IT YOURS" title="Settings" description="Tune DAYROVIA to the way you work and study." />
    <div className="settings-layout"><div className="settings-main">
      <Card><CardHead title="Your profile" subtitle="How you appear across DAYROVIA"/><div className="profile-edit-row"><div className="avatar profile-avatar-large">{(name || store.user?.displayName || 'D').slice(0,1).toUpperCase()}</div><div className="profile-edit-fields"><label>Display name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" maxLength={40}/></label>{store.isRegistered && <div className="account-email"><span>Signed in as</span><strong>{store.user?.email || 'Google account'}</strong></div>}</div></div>{store.isRegistered && <div className="handle-note"><span>Your DAYROVIA handle</span><strong>@{store.user?.uid.slice(0,8).toLowerCase()}</strong><button className="text-link" onClick={() => { navigator.clipboard?.writeText(store.user?.uid.slice(0,8).toLowerCase() || '').then(() => store.toast('Handle copied.')).catch(() => store.toast(`Your handle is @${store.user?.uid.slice(0,8).toLowerCase()}`)); }}>Copy handle</button></div>}<div className="modal-actions"><button className="button button-primary" onClick={save}>Save profile</button></div></Card>
      <Card><CardHead title="Appearance" subtitle="By default, DAYROVIA follows your device setting"/><div className="theme-options">{(['system', 'light', 'dark'] as const).map((theme) => <button key={theme} className={cx('theme-option', store.data.theme === theme && 'selected')} onClick={() => store.update((current) => ({ ...current, theme }))}>{theme === 'system' ? <Settings size={18}/> : theme === 'light' ? <Sun size={18}/> : <Moon size={18}/>}<strong>{theme[0].toUpperCase() + theme.slice(1)}</strong><span>{theme === 'system' ? 'Use device appearance' : theme === 'light' ? 'Always use light mode' : 'Always use dark mode'}</span>{store.data.theme === theme && <Check size={16} className="theme-check"/>}</button>)}</div></Card>
      <Card><CardHead title="Study preferences" subtitle="Choose defaults for your focus sessions"/><div className="settings-input-grid"><label>Pomodoro focus (minutes)<input type="number" min="1" max="180" value={focus} onChange={(event) => setFocus(event.target.value)}/></label><label>Break duration (minutes)<input type="number" min="1" max="60" value={rest} onChange={(event) => setRest(event.target.value)}/></label></div><div className="setting-line"><div><strong>Auto-start breaks</strong><span>Automatically start your break after a focus block</span></div><button className={cx('toggle', store.data.autoStartBreak && 'on')} role="switch" aria-checked={store.data.autoStartBreak} onClick={() => store.update((current) => ({ ...current, autoStartBreak: !current.autoStartBreak }))}><i/></button></div><div className="modal-actions"><button className="button button-primary" onClick={save}>Save preferences</button>{saved && <span className="saved-inline"><Check size={14}/> Saved</span>}</div></Card>
      <Card><CardHead title="Group statistics" subtitle="Choose whether your study totals appear on group leaderboards"/><div className="setting-line"><div><strong>Share study totals with groups</strong><span>Requires Friends visibility and this separate opt-in. Members who do not share remain listed with private statistics.</span></div><button className={cx('toggle', store.data.shareStatsWithGroups && 'on')} role="switch" aria-checked={store.data.shareStatsWithGroups} onClick={() => store.update((current) => ({ ...current, shareStatsWithGroups: !current.shareStatsWithGroups }))}><i/></button></div></Card>
      <Card><CardHead title="Privacy" subtitle="Control who can see your live study activity"/><div className="privacy-options"><label className={cx(store.data.visibility === 'friends' && 'selected')}><input type="radio" name="visibility" checked={store.data.visibility === 'friends'} onChange={() => store.update((current) => ({ ...current, visibility: 'friends' }))}/><div><strong>Friends</strong><span>Only accepted friends can see when you're studying and your current subject.</span></div><Users size={18}/></label><label className={cx(store.data.visibility === 'private' && 'selected')}><input type="radio" name="visibility" checked={store.data.visibility === 'private'} onChange={() => store.update((current) => ({ ...current, visibility: 'private' }))}/><div><strong>Private</strong><span>Hide your live study activity from other users.</span></div><LockKeyhole size={18}/></label></div></Card>
    </div><div className="settings-side"><Card><div className="account-card-icon"><ShieldCheck size={22}/></div><h3>{store.isRegistered ? 'Your account is connected' : 'Using DAYROVIA as a guest'}</h3><p>{store.isRegistered ? 'Your progress is synced to your DAYROVIA account and can be accessed on other devices.' : store.firebaseReady ? 'Your personal progress is saved in this browser. Create a DAYROVIA account to back it up and unlock friends and groups.' : 'Guest mode is ready. Add credentials from your new DAYROVIA Firebase project to enable accounts and cloud sync.'}</p>{store.isRegistered ? <button className="button button-secondary full-width" onClick={store.signOutUser}><LogOut size={15}/> Sign out</button> : <button className="button button-primary full-width" onClick={onAuth}>{store.firebaseReady ? 'Create free account' : 'Firebase setup'} <ArrowRight size={15}/></button>}</Card><Card><CardHead title="Data & sync"/><div className="data-status"><div className={cx('status-dot', store.syncState)}/><div><strong>{store.syncState === 'synced' ? 'Cloud sync active' : store.syncState === 'syncing' ? 'Saving your changes' : store.syncState === 'error' ? 'Cloud sync unavailable' : 'Saved on this device'}</strong><span>{store.isRegistered ? 'Your latest changes are stored for your account.' : 'Guest data stays on this device until you create an account.'}</span></div></div>{store.isRegistered && store.syncState === 'error' && !accountDeletionPending && <button className="button button-secondary button-sm sync-retry" onClick={store.retrySync}><RefreshCw size={14}/> Retry cloud sync</button>}<div className="data-note"><ShieldCheck size={15}/> DAYROVIA uses its own Firebase project and data. It does not connect to another app's accounts or database.</div></Card><Card><CardHead title="Reset workspace" subtitle="Start fresh without creating a new account"/><p className="reset-description">Clear all tasks, subjects, daily checkpoints, completed study sessions, active timers, goals and app preferences. For signed-in accounts, the reset is also saved to Firebase so your other devices are cleared when they sync.</p><p className="reset-retained">Your login account, friends and group memberships will remain. This does not delete your DAYROVIA account.</p><button className="button button-danger full-width" disabled={accountDeletionPending} onClick={() => { setResetPhrase(''); setResetError(''); setResetOpen(true); }}><Trash2 size={15}/> Reset all workspace data</button></Card>{store.isRegistered && <Card><CardHead title="Delete account" subtitle="Permanently remove your DAYROVIA account"/>{accountDeletionPending && <div className="inline-error">A previous deletion attempt stopped part-way through. Workspace sync is paused in this browser. Verify again and retry deletion to finish.</div>}<p className="reset-description">Permanently delete your Firebase login, personal workspace, profile, study statistics, friend links, friend requests, created invitations and live-presence records. You will be signed out and cannot recover this account.</p><p className="reset-retained">Shared groups remain for other members. If you own a group, ownership transfers to a remaining member; if you are a member, only your own membership is removed. Other users’ accounts and personal data are not deleted.</p><p className="helper-note">This Spark-plan process runs in your browser. Keep this tab open and stay online until it finishes. A network or permissions error can stop cleanup part-way; your login is deleted last so you can verify and retry.</p><button className="button button-danger full-width" onClick={() => { setDeletePhrase(''); setDeletePassword(''); setDeleteError(''); setDeleteOpen(true); }}><Trash2 size={15}/> {accountDeletionPending ? 'Retry account deletion' : 'Permanently delete account'}</button></Card>}<Card><CardHead title="About DAYROVIA"/><div className="about-brand"><BrandMark compact/><div><strong>DAYROVIA</strong><span>Your day. Your focus. Your journey.</span></div></div><span className="version-label">EARLY ACCESS · VERSION 0.1.0</span></Card></div></div>
    {resetOpen && <Modal title="Reset all workspace data?" subtitle="This action cannot be undone." onClose={() => { if (!resetBusy) setResetOpen(false); }}>
      <div className="reset-warning"><strong>Everything in your DAYROVIA workspace will be cleared.</strong><p>Tasks, subjects, checkpoints, study history, active timer, daily goal, milestone and app preferences will return to their defaults.</p><p>Your sign-in account, friends and group memberships will remain. Account deletion is a separate action.</p></div>
      <div className="modal-form"><label>Type <strong>RESET</strong> below to confirm<input autoFocus value={resetPhrase} onChange={(event) => setResetPhrase(event.target.value)} placeholder="Type RESET" autoComplete="off" spellCheck={false}/></label>{resetError && <div className="inline-error">{resetError}</div>}<div className="modal-actions"><button className="button button-secondary" onClick={() => setResetOpen(false)} disabled={resetBusy}>Cancel</button><button className="button button-danger" onClick={() => void confirmReset()} disabled={resetBusy || resetPhrase.trim() !== 'RESET'}>{resetBusy ? 'Resetting…' : 'Permanently reset data'}</button></div></div>
    </Modal>}
    {deleteOpen && <Modal title="Permanently delete your account?" subtitle="This action cannot be undone." onClose={() => { if (!deleteBusy) setDeleteOpen(false); }}>
      <div className="reset-warning"><strong>This permanently deletes your DAYROVIA account.</strong><p>Your Firebase login, personal workspace, profile, public statistics, friend links, friend requests, invitations you created and live-presence records will be removed where your Firebase permissions allow.</p><p>Shared groups are preserved for their remaining members. Group ownership transfers to the first remaining member; if you are not the owner, only your own membership is removed. Groups with no members remaining are deleted.</p><p>This uses the Firebase Spark plan and does not deploy Cloud Functions. Keep this browser tab open and stay online. The login is deleted last, so you can re-verify and retry if a cloud cleanup step fails. A failed attempt may already have removed some records.</p><p>You will be signed out. This does not delete your Google account or email account.</p></div>
      {hasPasswordProvider && <div className="modal-form"><label>Current account password<input type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} placeholder="Enter your current password" autoComplete="current-password"/></label></div>}
      {hasGoogleProvider && !hasPasswordProvider && <p className="delete-account-note">Before deletion, DAYROVIA will ask Google to verify your identity again. On mobile, you will return to DAYROVIA after the verification redirect and deletion will continue automatically.</p>}
      {!hasPasswordProvider && !hasGoogleProvider && <p className="inline-error">This sign-in method cannot currently be re-verified for account deletion. Contact DAYROVIA support.</p>}
      <div className="modal-form"><label>Type <strong>DELETE MY ACCOUNT</strong> to confirm<input autoFocus value={deletePhrase} onChange={(event) => setDeletePhrase(event.target.value)} placeholder="DELETE MY ACCOUNT" autoComplete="off" spellCheck={false}/></label>{deleteError && <div className="inline-error">{deleteError}</div>}<div className="modal-actions"><button className="button button-secondary" onClick={() => setDeleteOpen(false)} disabled={deleteBusy}>Cancel</button><button className="button button-danger" onClick={() => void confirmAccountDeletion()} disabled={deleteBusy || deletePhrase.trim() !== 'DELETE MY ACCOUNT' || (!hasPasswordProvider && !hasGoogleProvider) || (hasPasswordProvider && !deletePassword)}>{deleteBusy ? 'Deleting account…' : 'Verify & permanently delete'}</button></div></div>
    </Modal>}
  </>;
}

function AuthModal({ onClose }: { onClose: () => void }) {
  const store = useAppStore();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [forgot, setForgot] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setLocalError('');
    try {
      if (forgot) { await store.sendReset(email); setLocalError('Password reset email sent. Check your inbox.'); }
      else if (mode === 'signup') { await store.signUpEmail(email, password, name); onClose(); }
      else { await store.signInEmail(email, password); onClose(); }
    } catch (error) { setLocalError(error instanceof Error ? error.message : 'Authentication failed. Please try again.'); }
    finally { setBusy(false); }
  }
  async function google() { setBusy(true); setLocalError(''); try { await store.signInGoogle(); onClose(); } catch (error) { setLocalError(error instanceof Error ? error.message : 'Google sign-in failed.'); } finally { setBusy(false); } }
  return <Modal title={forgot ? 'Reset your password' : mode === 'signup' ? 'Create your DAYROVIA account' : 'Welcome back'} subtitle={forgot ? "We'll send a reset link to your email." : 'Your study progress, wherever you go.'} onClose={onClose}>
    {!store.firebaseReady ? <><div className="firebase-setup-note"><ShieldCheck size={20}/><div><strong>Connect your own Firebase project</strong><p>Accounts are unavailable until you create a Firebase project dedicated to DAYROVIA. Copy its web-app values into this project's <code>.env.local</code>, then restart the development server.</p></div></div><div className="auth-foot"><button className="text-link" onClick={onClose}>Continue as guest</button></div></> : <>
    <div className="auth-tabs"><button className={mode === 'signin' && !forgot ? 'active' : ''} onClick={() => { setForgot(false); setMode('signin'); }}>Sign in</button><button className={mode === 'signup' && !forgot ? 'active' : ''} onClick={() => { setForgot(false); setMode('signup'); }}>Create account</button></div>
    <form className="modal-form" onSubmit={submit}>{mode === 'signup' && !forgot && <label>Your name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we call you?" required maxLength={40}/></label>}<label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email"/></label>{!forgot && <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 6 characters" minLength={6} required autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}/></label>}{localError && <div className={cx('inline-error', localError.includes('sent') && 'success-message')}>{localError}</div>}{store.authError && <div className="inline-error">{store.authError}</div>}<button className="button button-primary full-width" disabled={busy}>{busy ? 'Please wait…' : forgot ? 'Send reset link' : mode === 'signup' ? 'Create free account' : 'Sign in'}</button></form>
    {!forgot && <><div className="auth-divider"><span>OR</span></div><button className="button button-google full-width" disabled={busy} onClick={google}><GoogleGlyph/> Continue with Google</button></>}
    <div className="auth-foot">{!forgot ? <button className="text-link" onClick={() => setForgot(true)}>Forgot password?</button> : <button className="text-link" onClick={() => setForgot(false)}>Back to sign in</button>}<span>·</span><button className="text-link" onClick={onClose}>Continue as guest</button></div>
    <p className="auth-privacy"><ShieldCheck size={13}/> Your guest progress is kept when you link this account on the same device.</p>
    </>}
  </Modal>;
}
function GoogleGlyph() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.22c0-.72-.06-1.41-.18-2.08H12v3.94h5.23a4.47 4.47 0 0 1-1.94 2.94v2.4h3.14c1.84-1.7 2.92-4.2 2.92-7.2Z"/><path fill="#34A853" d="M12 21.72c2.63 0 4.84-.87 6.45-2.35l-3.14-2.4c-.87.58-1.98.93-3.31.93-2.54 0-4.69-1.71-5.46-4.01H3.3v2.47A9.75 9.75 0 0 0 12 21.72Z"/><path fill="#FBBC05" d="M6.54 13.89a5.86 5.86 0 0 1 0-3.78V7.64H3.3a9.77 9.77 0 0 0 0 8.72l3.24-2.47Z"/><path fill="#EA4335" d="M12 6.1c1.43 0 2.72.49 3.73 1.46l2.8-2.8C16.83 3.16 14.63 2.28 12 2.28a9.75 9.75 0 0 0-8.7 5.36l3.24 2.47C7.31 7.81 9.46 6.1 12 6.1Z"/></svg>; }

function Modal({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  return <div className="modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal-panel"><div className="modal-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19}/></button></div>{children}</div></div>;
}

export default function App() { return <AppShell/>; }
