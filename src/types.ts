export type ThemePreference = 'system' | 'light' | 'dark';
export type TimerMode = 'stopwatch' | 'pomodoro';
export type SessionPhase = 'focus' | 'break';
export type SessionStatus = 'completed' | 'cancelled';

export interface Subject {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  archivedAt?: number | null;
}

export interface StudySession {
  id: string;
  subjectId: string;
  subjectName: string;
  mode: TimerMode;
  phase: SessionPhase;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  status: SessionStatus;
  updatedAt: number;
}

export interface ActiveSession {
  id: string;
  subjectId: string;
  mode: TimerMode;
  phase: SessionPhase;
  startedAt: number;
  elapsedBeforeResumeMs: number;
  resumedAt: number | null;
  plannedDurationMs: number;
  updatedAt: number;
}

export interface DailyTask {
  id: string;
  title: string;
  createdOn: string;
  archivedOn: string | null;
  updatedAt: number;
}

export interface CheckpointRecord {
  done: boolean;
  updatedAt: number;
}

export interface AppData {
  version: 1;
  subjects: Subject[];
  sessions: StudySession[];
  activeSession: ActiveSession | null;
  activeSessionUpdatedAt: number;
  tasks: DailyTask[];
  checkpoints: Record<string, Record<string, CheckpointRecord>>;
  dailyGoalMinutes: number;
  targetDate: string;
  targetTitle: string;
  theme: ThemePreference;
  displayName: string;
  visibility: 'friends' | 'private';
  shareStatsWithGroups: boolean;
  pomodoroFocusMinutes: number;
  pomodoroBreakMinutes: number;
  autoStartBreak: boolean;
  /** Monotonic reset marker so other devices do not merge pre-reset arrays back in. */
  workspaceResetAt: number;
  updatedAt: number;
}

export interface StudyGroup {
  id: string;
  name: string;
  description: string;
  visibility: 'public' | 'private';
  ownerId: string;
  memberUids: string[];
  inviteCode: string;
  createdAt: number;
  dailyGoalMinutes?: number;
}

export interface FriendProfile {
  uid: string;
  displayName: string;
  handle: string;
  todayMinutes?: number;
  isStudying?: boolean;
  activityPrivate?: boolean;
  currentSubject?: string;
  dailyMinutes?: Record<string, number>;
  weekMinutes?: number;
  monthMinutes?: number;
  statsShared?: boolean;
  lastStudiedAt?: number;
}

export interface FriendRequestItem {
  fromUid: string;
  fromName: string;
  toUid?: string;
  toName?: string;
  createdAt: number;
}
