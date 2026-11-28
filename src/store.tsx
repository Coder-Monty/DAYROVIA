import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AppData, ActiveSession, DailyTask, StudySession, Subject, ThemePreference } from './types';
import {
  auth, db, firebaseEnabled, ensureGuestAuth, watchAuth, watchCloudState, saveCloudState,
  loadCachedCloudState, loadCloudState,
  upgradeGuestWithEmail, loginWithEmail, loginWithGoogle, logout, resetPassword,
  readRedirectResult, deleteRegisteredAccount, isAccountDeletionPending, publishProfile, publishStudyStatus,
  createGroup as firebaseCreateGroup, loadPublicGroups, loadMyGroups, joinGroup as firebaseJoinGroup,
  loadFriends, loadIncomingFriendRequests, loadSentFriendRequests, watchFriendRequests, searchProfileByHandle, sendFriendRequest, acceptFriendRequest, removeFriend as removeFriendCloud, watchFriendsPresence, watchPresenceConnection, ensurePresenceFriendAccess,
  publishGroupStats, removeGroupStats, loadGroupLeaderboard,
} from './firebase';
import type { User } from 'firebase/auth';
import type { StudyGroup, FriendProfile } from './types';

const GUEST_KEY = 'dayrovia:guest:v1';
const USER_KEY = (uid: string) => `dayrovia:user:${uid}:v1`;
const RESET_KEY = (uid: string) => `${USER_KEY(uid)}:reset`;

export function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function dateFromKey(key: string) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}
export function addDays(key: string, amount: number) {
  const d = dateFromKey(key);
  d.setDate(d.getDate() + amount);
  return todayKey(d);
}
export const makeId = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function defaultData(): AppData {
  const now = Date.now();
  return {
    version: 1,
    subjects: [],
    sessions: [], activeSession: null, activeSessionUpdatedAt: now, tasks: [], checkpoints: {}, dailyGoalMinutes: 240,
    targetDate: '', targetTitle: 'My next milestone', theme: 'system', displayName: '', visibility: 'friends', shareStatsWithGroups: false,
    pomodoroFocusMinutes: 25, pomodoroBreakMinutes: 5, autoStartBreak: false, workspaceResetAt: 0, updatedAt: now,
  };
}

function normalizeData(raw: unknown): AppData {
  const base = defaultData();
  if (!raw || typeof raw !== 'object') return base;
  const value = raw as Partial<AppData>;
  return {
    ...base,
    ...value,
    // Remove the old built-in starter subjects from existing local caches.
    // Completed sessions keep their subjectName, so history is not erased.
    subjects: Array.isArray(value.subjects) ? value.subjects.filter((subject) => !['subject-dsa', 'subject-dbms', 'subject-os', 'subject-cn', 'subject-math'].includes(subject.id)) : base.subjects,
    sessions: Array.isArray(value.sessions) ? value.sessions : [],
    tasks: Array.isArray(value.tasks) ? value.tasks : [],
    checkpoints: value.checkpoints && typeof value.checkpoints === 'object' ? value.checkpoints : {},
    activeSession: value.activeSession || null,
    activeSessionUpdatedAt: Number(value.activeSessionUpdatedAt) || Number(value.activeSession?.updatedAt) || Number(value.updatedAt) || Date.now(),
    dailyGoalMinutes: Number(value.dailyGoalMinutes) || 240,
    theme: (['system', 'light', 'dark'].includes(String(value.theme)) ? value.theme : 'system') as ThemePreference,
    visibility: value.visibility === 'private' ? 'private' : 'friends',
    shareStatsWithGroups: typeof value.shareStatsWithGroups === 'boolean' ? value.shareStatsWithGroups : base.shareStatsWithGroups,
    workspaceResetAt: Number(value.workspaceResetAt) || 0,
    updatedAt: Number(value.updatedAt) || Date.now(),
  };
}

function mergeById<T extends { id: string; updatedAt?: number; createdAt?: number; archivedAt?: number | null }>(a: T[], b: T[]) {
  const map = new Map<string, T>();
  const version = (item: T) => Number(item.updatedAt ?? item.archivedAt ?? item.createdAt) || 0;
  [...a, ...b].forEach((item) => {
    const prev = map.get(item.id);
    if (!prev || version(item) >= version(prev)) map.set(item.id, item);
  });
  return [...map.values()];
}
function mergeData(left: AppData, right: AppData): AppData {
  const a = normalizeData(left), b = normalizeData(right);
  // An explicit reset is stronger than timestamp-based array merging. This
  // prevents another device's old local cache from resurrecting cleared data.
  if (b.workspaceResetAt > a.workspaceResetAt) return b;
  if (a.workspaceResetAt > b.workspaceResetAt) return a;
  const checkpoints: AppData['checkpoints'] = { ...a.checkpoints };
  Object.entries(b.checkpoints).forEach(([date, items]) => {
    checkpoints[date] = { ...(checkpoints[date] || {}) };
    Object.entries(items).forEach(([id, value]) => {
      const previous = checkpoints[date][id];
      if (!previous || value.updatedAt >= previous.updatedAt) checkpoints[date][id] = value;
    });
  });
  return {
    ...a,
    subjects: mergeById(a.subjects, b.subjects),
    tasks: mergeById(a.tasks, b.tasks),
    sessions: mergeById(a.sessions, b.sessions).sort((x, y) => x.startedAt - y.startedAt),
    checkpoints,
    activeSession: b.activeSessionUpdatedAt >= a.activeSessionUpdatedAt ? b.activeSession : a.activeSession,
    activeSessionUpdatedAt: Math.max(a.activeSessionUpdatedAt, b.activeSessionUpdatedAt),
    dailyGoalMinutes: b.updatedAt >= a.updatedAt ? b.dailyGoalMinutes : a.dailyGoalMinutes,
    targetDate: b.updatedAt >= a.updatedAt ? b.targetDate : a.targetDate,
    targetTitle: b.updatedAt >= a.updatedAt ? b.targetTitle : a.targetTitle,
    theme: b.updatedAt >= a.updatedAt ? b.theme : a.theme,
    displayName: b.updatedAt >= a.updatedAt ? b.displayName : a.displayName,
    visibility: b.updatedAt >= a.updatedAt ? b.visibility : a.visibility,
    shareStatsWithGroups: b.updatedAt >= a.updatedAt ? b.shareStatsWithGroups : a.shareStatsWithGroups,
    pomodoroFocusMinutes: b.updatedAt >= a.updatedAt ? b.pomodoroFocusMinutes : a.pomodoroFocusMinutes,
    pomodoroBreakMinutes: b.updatedAt >= a.updatedAt ? b.pomodoroBreakMinutes : a.pomodoroBreakMinutes,
    autoStartBreak: b.updatedAt >= a.updatedAt ? b.autoStartBreak : a.autoStartBreak,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

function hasMeaningfulGuestData(data: AppData) {
  const defaults = defaultData();
  return data.tasks.length > 0 || data.sessions.length > 0 || Object.keys(data.checkpoints).length > 0 || Boolean(data.activeSession)
    || data.subjects.length > defaults.subjects.length || data.dailyGoalMinutes !== defaults.dailyGoalMinutes
    || Boolean(data.targetDate) || data.targetTitle !== defaults.targetTitle || data.theme !== defaults.theme
    || Boolean(data.displayName) || data.visibility !== defaults.visibility || data.shareStatsWithGroups !== defaults.shareStatsWithGroups
    || data.pomodoroFocusMinutes !== defaults.pomodoroFocusMinutes || data.pomodoroBreakMinutes !== defaults.pomodoroBreakMinutes
    || data.autoStartBreak !== defaults.autoStartBreak;
}

function mergeGuestIntoAccount(account: AppData, guest: AppData) {
  // Guest data cached before an account-wide reset must not be imported later.
  if (account.workspaceResetAt > guest.workspaceResetAt) return account;
  const merged = mergeData(account, guest);
  return {
    ...merged,
    // Guest defaults must not replace preferences already saved in an account.
    // Only carry over guest settings that differ from the app defaults.
    dailyGoalMinutes: guest.dailyGoalMinutes !== 240 ? guest.dailyGoalMinutes : account.dailyGoalMinutes,
    targetDate: guest.targetDate || account.targetDate,
    targetTitle: guest.targetDate ? guest.targetTitle : account.targetTitle,
    theme: guest.theme !== 'system' ? guest.theme : account.theme,
    displayName: guest.displayName || account.displayName,
    visibility: guest.visibility !== 'friends' ? guest.visibility : account.visibility,
    shareStatsWithGroups: guest.shareStatsWithGroups !== defaultData().shareStatsWithGroups ? guest.shareStatsWithGroups : account.shareStatsWithGroups,
    pomodoroFocusMinutes: guest.pomodoroFocusMinutes !== 25 ? guest.pomodoroFocusMinutes : account.pomodoroFocusMinutes,
    pomodoroBreakMinutes: guest.pomodoroBreakMinutes !== 5 ? guest.pomodoroBreakMinutes : account.pomodoroBreakMinutes,
    autoStartBreak: guest.autoStartBreak ? true : account.autoStartBreak,
    updatedAt: Math.max(account.updatedAt, guest.updatedAt),
  };
}

function loadLocal(key: string): AppData {
  try { return normalizeData(JSON.parse(localStorage.getItem(key) || 'null')); }
  catch { return defaultData(); }
}

interface StoreContextValue {
  data: AppData;
  update: (updater: (current: AppData) => AppData) => void;
  saveNow: (snapshot: AppData) => Promise<void>;
  user: User | null;
  authReady: boolean;
  firebaseReady: boolean;
  isRegistered: boolean;
  syncState: 'local' | 'syncing' | 'synced' | 'error';
  themeResolved: 'light' | 'dark';
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  toast: (message: string) => void;
  toastMessage: string;
  authError: string;
  clearAuthError: () => void;
  signInEmail: (email: string, password: string) => Promise<void>;
  signUpEmail: (email: string, password: string, displayName: string) => Promise<void>;
  signInGoogle: () => Promise<void>;
  sendReset: (email: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  resetWorkspace: () => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  retrySync: () => void;
  groups: StudyGroup[];
  publicGroups: StudyGroup[];
  friends: FriendProfile[];
  incomingRequests: Array<{ fromUid: string; fromName: string; createdAt: number }>;
  outgoingRequests: Array<{ toUid: string; toName: string; createdAt: number }>;
  refreshCommunity: () => Promise<void>;
  createGroup: (name: string, description: string, visibility: 'public' | 'private', dailyGoalMinutes: number) => Promise<void>;
  joinGroup: (code: string) => Promise<void>;
  findFriend: (handle: string) => Promise<FriendProfile[]>;
  requestFriend: (uid: string) => Promise<void>;
  acceptRequest: (uid: string) => Promise<void>;
  removeFriend: (uid: string) => Promise<void>;
  loadGroupBoard: (groupId: string, memberUids: string[]) => Promise<Array<FriendProfile & { todayMinutes: number; weekMinutes: number; monthMinutes: number; dailyMinutes: Record<string, number>; statsShared: boolean }>>;
  pendingGoogleName: string | null;
  completeGoogleNameChoice: (name: string) => void;
}
const StoreContext = createContext<StoreContextValue | null>(null);

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!firebaseEnabled);
  const [cloudReady, setCloudReady] = useState(!firebaseEnabled);
  const [bootstrapRetryCount, setBootstrapRetryCount] = useState(0);
  const [systemDark, setSystemDark] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches));
  const [data, setData] = useState<AppData>(() => loadLocal(GUEST_KEY));
  const [syncState, setSyncState] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [toastMessage, setToastMessage] = useState('');
  const [authError, setAuthError] = useState('');
  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [publicGroups, setPublicGroups] = useState<StudyGroup[]>([]);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<Array<{ fromUid: string; fromName: string; createdAt: number }>>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<Array<{ toUid: string; toName: string; createdAt: number }>>([]);
  const [pendingGoogleName, setPendingGoogleName] = useState<string | null>(null);
  const cloudUnsubscribe = useRef<(() => void) | null>(null);
  const authGenerationRef = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDataRef = useRef(data);
  const currentUserRef = useRef(user);
  const cloudReadyRef = useRef(cloudReady);
  const authReadyRef = useRef(authReady);
  const lastCloudSavedRef = useRef('');
  const pendingCloudRef = useRef(false);
  const cloudSaveInProgressRef = useRef(false);
  const cloudWriteChainRef = useRef<Promise<void>>(Promise.resolve());
  latestDataRef.current = data;
  currentUserRef.current = user;
  cloudReadyRef.current = cloudReady;
  authReadyRef.current = authReady;
  const currentKey = user && !user.isAnonymous ? USER_KEY(user.uid) : GUEST_KEY;
  const isRegistered = Boolean(user && !user.isAnonymous);

  const toast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMessage(''), 2800);
  }, []);

  // Serialize Firestore writes so an older autosave cannot land after a reset.
  const enqueueCloudWrite = useCallback((uid: string, snapshot: AppData) => {
    const next = cloudWriteChainRef.current.catch(() => undefined).then(async () => {
      await saveCloudState(uid, snapshot);
    });
    cloudWriteChainRef.current = next;
    return next;
  }, []);

  // localStorage is shared by tabs on the same origin. If deletion starts in
  // one tab, pause any sibling tab before it can autosave the old workspace.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      const activeUser = currentUserRef.current;
      if (!activeUser || activeUser.isAnonymous || event.key !== `dayrovia:account-delete-pending:${activeUser.uid}` || event.newValue !== '1') return;
      if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
      cloudUnsubscribe.current?.();
      cloudUnsubscribe.current = null;
      cloudReadyRef.current = false;
      pendingCloudRef.current = false;
      const empty = defaultData();
      latestDataRef.current = empty;
      setData(empty);
      setCloudReady(false);
      setGroups([]);
      setFriends([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      setPublicGroups([]);
      setSyncState('error');
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const update = useCallback((updater: (current: AppData) => AppData) => {
    const activeUser = currentUserRef.current;
    if (activeUser && !activeUser.isAnonymous && isAccountDeletionPending(activeUser.uid)) return;
    // Mark intentional edits separately from the cached snapshot. This lets
    // bootstrap distinguish offline work from untouched local defaults.
    try { localStorage.setItem(`${currentKey}:pending`, '1'); } catch { /* state still remains in memory */ }
    // Set this synchronously as well as in the persistence effect so a fast
    // tab close/background immediately after a timer action can flush it.
    pendingCloudRef.current = true;
    setData((current) => {
      const updatedAt = Date.now();
      const next = updater(current);
      const activeSessionChanged = JSON.stringify(next.activeSession) !== JSON.stringify(current.activeSession);
      return {
        ...next,
        updatedAt,
        activeSessionUpdatedAt: activeSessionChanged ? updatedAt : current.activeSessionUpdatedAt,
      };
    });
  }, [currentKey]);

  // Timer Finish uses an immediate commit rather than waiting for the autosave debounce.
  const saveNow = useCallback(async (snapshot: AppData) => {
    const activeUser = currentUserRef.current;
    if (activeUser && !activeUser.isAnonymous && isAccountDeletionPending(activeUser.uid)) {
      throw new Error('Account deletion is pending. Cloud sync is paused.');
    }
    const previous = latestDataRef.current;
    const changedActive = JSON.stringify(previous.activeSession) !== JSON.stringify(snapshot.activeSession);
    const now = Date.now();
    const prepared: AppData = {
      ...snapshot,
      updatedAt: now,
      activeSessionUpdatedAt: changedActive ? now : Math.max(snapshot.activeSessionUpdatedAt || 0, previous.activeSessionUpdatedAt || 0),
    };
    latestDataRef.current = prepared;
    pendingCloudRef.current = Boolean(activeUser && !activeUser.isAnonymous);
    setData(prepared);
    const localKey = activeUser && !activeUser.isAnonymous ? USER_KEY(activeUser.uid) : GUEST_KEY;
    try { localStorage.setItem(localKey, JSON.stringify(prepared)); } catch { /* State remains available in memory. */ }

    if (!activeUser || activeUser.isAnonymous || !db) {
      setSyncState('local');
      return;
    }
    if (!cloudReadyRef.current || !navigator.onLine) {
      try { localStorage.setItem(`${localKey}:pending`, '1'); } catch { /* Pending flag remains in memory. */ }
      setSyncState('error');
      throw new Error(!navigator.onLine ? 'You are offline. The session is saved on this device and will sync when you reconnect.' : 'Cloud sync is still starting. The session is saved locally; use Retry cloud sync if it does not appear on your other devices.');
    }

    try {
      setSyncState('syncing');
      await enqueueCloudWrite(activeUser.uid, prepared);
      if (currentUserRef.current?.uid !== activeUser.uid) return;
      const serialized = JSON.stringify(prepared);
      lastCloudSavedRef.current = serialized;
      if (JSON.stringify(latestDataRef.current) === serialized) {
        pendingCloudRef.current = false;
        try { localStorage.removeItem(`${localKey}:pending`); } catch { /* Cloud save already succeeded. */ }
        setSyncState('synced');
      } else {
        setSyncState('syncing');
      }
    } catch (error) {
      pendingCloudRef.current = true;
      try { localStorage.setItem(`${localKey}:pending`, '1'); } catch { /* Pending state remains in memory. */ }
      setSyncState('error');
      throw error;
    }
  }, [enqueueCloudWrite]);

  useEffect(() => {
    if (!firebaseEnabled) return;
    let active = true;
    let unsubscribe: () => void = () => {};
    const attachAuthListener = async () => {
      try {
        // Resolve OAuth redirects before attaching the auth listener. A mobile
        // Google account-deletion redirect may delete the account on return.
        await readRedirectResult();
      } catch (error) {
        console.warn('Auth redirect result:', error);
        setAuthError(error instanceof Error ? error.message : 'Google sign-in could not be completed.');
      }
      if (!active) return;
      try {
        if (sessionStorage.getItem('dayrovia:account-delete-success') === '1') {
          sessionStorage.removeItem('dayrovia:account-delete-success');
          toast('Your DAYROVIA account has been permanently deleted.');
        }
      } catch { /* Session storage may be disabled. */ }
      unsubscribe = watchAuth(async (nextUser) => {
      if (!active) return;
      const generation = ++authGenerationRef.current;
      const isCurrentBootstrap = () => active && generation === authGenerationRef.current;
      setAuthReady(false);
      setUser(nextUser);
      if (!nextUser) {
        // Guest mode must never wait for a network request. Load the local
        // workspace immediately, then create the anonymous Firebase identity
        // in the background when connectivity and project settings permit it.
        setCloudReady(true);
        lastCloudSavedRef.current = '';
        pendingCloudRef.current = false;
        setData(loadLocal(GUEST_KEY));
        setSyncState('local');
        setAuthReady(true);
        ensureGuestAuth().catch((error) => console.warn('Anonymous auth unavailable; local guest mode remains available:', error));
        return;
      }
      const key = nextUser.isAnonymous ? GUEST_KEY : USER_KEY(nextUser.uid);
      const local = loadLocal(key);
      if (!nextUser.isAnonymous && isAccountDeletionPending(nextUser.uid)) {
        // A previous Spark-plan client deletion stopped part-way through.
        // Keep writes/listeners paused so old local data cannot recreate rows
        // that the user already asked us to delete. They can reverify and retry.
        const empty = defaultData();
        cloudReadyRef.current = false;
        pendingCloudRef.current = false;
        latestDataRef.current = empty;
        setData(empty);
        setCloudReady(false);
        setSyncState('error');
        setAuthError('An account deletion is unfinished. Open Settings → Delete account and verify again to retry. Workspace sync is paused in this browser.');
        setAuthReady(true);
        return;
      }
      if (nextUser.isAnonymous) {
        lastCloudSavedRef.current = '';
        pendingCloudRef.current = false;
        setCloudReady(true);
        if (active) { setData(local); setSyncState('local'); setAuthReady(true); }
        return;
      }

      // Hydrate from the account's local snapshot immediately. Previously this
      // happened only after the Firestore getDoc completed, so returning users
      // saw an empty/default workspace during slow network reads. Cloud writes
      // stay paused until the account's server state has been reconciled below.
      setCloudReady(false);
      lastCloudSavedRef.current = '';
      const resetPending = localStorage.getItem(RESET_KEY(nextUser.uid)) === '1';
      pendingCloudRef.current = resetPending || localStorage.getItem(`${key}:pending`) === '1';
      if (active) {
        setData(local);
        setSyncState('syncing');
        setAuthReady(true);
      }

      try {
        // First consult the persistent Firestore cache (fast/offline-capable),
        // then confirm against the server. A cache miss is normal for new devices.
        const cachedRemote = await loadCachedCloudState(nextUser.uid);
        if (!isCurrentBootstrap()) return;
        const accountHasPendingEdits = localStorage.getItem(`${key}:pending`) === '1' || hasMeaningfulGuestData(local);
        if (cachedRemote && !resetPending) {
          const cachedBase = accountHasPendingEdits
            ? mergeData(normalizeData(cachedRemote), local)
            : normalizeData(cachedRemote);
          if (active) setData(cachedBase);
        }

        const remote = await loadCloudState(nextUser.uid);
        if (!isCurrentBootstrap()) return;
        const accountBase = resetPending ? local : remote
          ? (accountHasPendingEdits ? mergeData(normalizeData(remote), local) : normalizeData(remote))
          : local;
        const guestData = loadLocal(GUEST_KEY);
        const guestHasPendingEdits = !resetPending && (localStorage.getItem(`${GUEST_KEY}:pending`) === '1' || hasMeaningfulGuestData(guestData));
        const merged = resetPending ? local : guestHasPendingEdits ? mergeGuestIntoAccount(accountBase, guestData) : accountBase;
        if (!isCurrentBootstrap()) return;
        const mergedSerialized = JSON.stringify(merged);
        const remoteSerialized = remote ? JSON.stringify(normalizeData(remote)) : '';
        const cloudNeedsWrite = resetPending || !remote || mergedSerialized !== remoteSerialized;
        if (cloudNeedsWrite && db) {
          setSyncState('syncing');
          await enqueueCloudWrite(nextUser.uid, merged);
        }
        if (!isCurrentBootstrap()) return;
        lastCloudSavedRef.current = mergedSerialized;
        pendingCloudRef.current = false;
        localStorage.removeItem(GUEST_KEY);
        localStorage.removeItem(`${GUEST_KEY}:pending`);
        localStorage.removeItem(`${key}:pending`);
        localStorage.removeItem(RESET_KEY(nextUser.uid));
        if (active) {
          setData(merged);
          setCloudReady(true);
          setSyncState('synced');
          setAuthReady(true);
        }
      } catch (error) {
        if (!isCurrentBootstrap()) return;
        console.warn('Cloud bootstrap failed; local data remains available and cloud writes are paused until retry:', error);
        pendingCloudRef.current = true;
        // Keep whatever was hydrated from localStorage/Firestore cache; never
        // replace it with an empty default after a transient network failure.
        setCloudReady(false);
        setSyncState('error');
        setAuthReady(true);
      }
      });
    };
    void attachAuthListener();
    return () => { active = false; unsubscribe(); cloudUnsubscribe.current?.(); };
  }, [bootstrapRetryCount, toast]);

  useEffect(() => {
    if (!authReady) return;
    try { localStorage.setItem(currentKey, JSON.stringify(data)); }
    catch { setSyncState('error'); toast('Local storage is full. Export or remove old sessions.'); }
    if (!isRegistered || !db || !user) {
      setSyncState('local');
      return;
    }
    // Keep a stable, non-null user reference inside the async save callback.
    // React effects can outlive the render that created them, so verify this
    // account is still active before and after each cloud write.
    const cloudUser = user;
    const isCurrentCloudUser = (): boolean => {
      const current = currentUserRef.current;
      return Boolean(current && current.uid === cloudUser.uid && !current.isAnonymous);
    };
    if (!cloudReady) {
      // Authentication is ready but the initial cloud snapshot is still being
      // reconciled. This is a normal loading state, not a sync failure.
      setSyncState('syncing');
      return;
    }
    const serialized = JSON.stringify(data);
    if (serialized === lastCloudSavedRef.current) {
      pendingCloudRef.current = false;
      setSyncState('synced');
      return;
    }
    pendingCloudRef.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSyncState('syncing');

    async function persistLatest(): Promise<void> {
      if (!isCurrentCloudUser() || isAccountDeletionPending(cloudUser.uid)) return;
      if (!cloudReady || !pendingCloudRef.current) return;
      if (!navigator.onLine) { setSyncState('error'); return; }
      if (cloudSaveInProgressRef.current) {
        saveTimer.current = setTimeout(() => void persistLatest(), 300);
        return;
      }
      const latest = latestDataRef.current;
      const latestSerialized = JSON.stringify(latest);
      if (latestSerialized === lastCloudSavedRef.current) {
        pendingCloudRef.current = false;
        setSyncState('synced');
        return;
      }
      cloudSaveInProgressRef.current = true;
      let failed = false;
      try {
        await enqueueCloudWrite(cloudUser.uid, latest);
        if (!isCurrentCloudUser()) return;
        lastCloudSavedRef.current = latestSerialized;
        if (JSON.stringify(latestDataRef.current) === latestSerialized) {
          pendingCloudRef.current = false;
          try { localStorage.removeItem(`${currentKey}:pending`); localStorage.removeItem(RESET_KEY(cloudUser.uid)); } catch { /* local cache remains */ }
          setSyncState('synced');
        } else {
          pendingCloudRef.current = true;
          setSyncState('syncing');
        }
      } catch (error) {
        if (!isCurrentCloudUser()) return;
        failed = true;
        console.error('Cloud save failed:', error);
        pendingCloudRef.current = true;
        setSyncState('error');
      } finally {
        cloudSaveInProgressRef.current = false;
        // If a newer edit arrived while this save was in flight, persist it next.
        // Failed saves wait for an explicit retry or the browser's next online event.
        if (!failed && isCurrentCloudUser() && pendingCloudRef.current && navigator.onLine && JSON.stringify(latestDataRef.current) !== lastCloudSavedRef.current) {
          saveTimer.current = setTimeout(() => void persistLatest(), 250);
        }
      }
    }

    // Timer start/pause/finish and ordinary edits are persisted quickly;
    // 650ms made short focus-session transitions easy to lose on tab changes.
    saveTimer.current = setTimeout(() => void persistLatest(), 200);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [data, currentKey, authReady, cloudReady, isRegistered, user, toast]);

  // Flush outstanding edits when the user backgrounds the app or navigates
  // away. This is especially useful for timer Finish/Pause transitions.
  useEffect(() => {
    let flushing = false;
    const flush = () => {
      const currentUser = currentUserRef.current;
      if (
        flushing || cloudSaveInProgressRef.current || !authReadyRef.current ||
        !cloudReadyRef.current || !pendingCloudRef.current || !db || !navigator.onLine ||
        !currentUser || currentUser.isAnonymous || isAccountDeletionPending(currentUser.uid)
      ) return;
      const snapshot = latestDataRef.current;
      const serialized = JSON.stringify(snapshot);
      flushing = true;
      cloudSaveInProgressRef.current = true;
      void enqueueCloudWrite(currentUser.uid, snapshot)
        .then(() => {
          if (currentUserRef.current?.uid !== currentUser.uid) return;
          lastCloudSavedRef.current = serialized;
          if (JSON.stringify(latestDataRef.current) === serialized) {
            pendingCloudRef.current = false;
            try { localStorage.removeItem(`${USER_KEY(currentUser.uid)}:pending`); localStorage.removeItem(RESET_KEY(currentUser.uid)); } catch { /* local cache is still safe */ }
            setSyncState('synced');
          }
        })
        .catch((error) => {
          if (currentUserRef.current?.uid !== currentUser.uid) return;
          console.error('Cloud flush failed:', error);
          pendingCloudRef.current = true;
          setSyncState('error');
        })
        .finally(() => {
          flushing = false;
          cloudSaveInProgressRef.current = false;
        });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!isRegistered || !user || !db) return;
    const retryUser = user;
    const isCurrentRetryUser = (): boolean => {
      const current = currentUserRef.current;
      return Boolean(current && current.uid === retryUser.uid && !current.isAnonymous);
    };
    const retryPendingCloudSave = async () => {
      if (!cloudReady || !pendingCloudRef.current) return;
      if (cloudSaveInProgressRef.current) return;
      const latest = latestDataRef.current;
      const serialized = JSON.stringify(latest);
      if (serialized === lastCloudSavedRef.current) { pendingCloudRef.current = false; setSyncState('synced'); return; }
      cloudSaveInProgressRef.current = true;
      setSyncState('syncing');
      try {
        if (!isCurrentRetryUser()) return;
        await enqueueCloudWrite(retryUser.uid, latest);
        if (!isCurrentRetryUser()) return;
        if (JSON.stringify(latestDataRef.current) === serialized) {
          lastCloudSavedRef.current = serialized;
          pendingCloudRef.current = false;
          try { localStorage.removeItem(`${USER_KEY(retryUser.uid)}:pending`); localStorage.removeItem(RESET_KEY(retryUser.uid)); } catch { /* local cache remains */ }
          setSyncState('synced');
        }
      } catch (error) {
        if (!isCurrentRetryUser()) return;
        console.warn('Cloud retry failed; local data is safe:', error);
        pendingCloudRef.current = true;
        setSyncState('error');
      } finally { cloudSaveInProgressRef.current = false; }
    };
    window.addEventListener('online', retryPendingCloudSave);
    return () => window.removeEventListener('online', retryPendingCloudSave);
  }, [isRegistered, user?.uid, cloudReady]);

  useEffect(() => {
    if (isRegistered && !cloudReady) {
      const retryBootstrapWhenOnline = () => setBootstrapRetryCount((count) => count + 1);
      window.addEventListener('online', retryBootstrapWhenOnline);
      return () => window.removeEventListener('online', retryBootstrapWhenOnline);
    }
  }, [isRegistered, cloudReady]);

  useEffect(() => {
    if (!isRegistered || !user || !db || isAccountDeletionPending(user.uid)) return;
    cloudUnsubscribe.current?.();
    const stop = watchCloudState(user.uid, (remote) => {
      if (!remote || localStorage.getItem(RESET_KEY(user.uid)) === '1') return;
      const incoming = normalizeData(remote);
      lastCloudSavedRef.current = JSON.stringify(incoming);
      setData((current) => {
        // A newer cloud snapshot is authoritative. This lets deliberate deletes
        // and full resets propagate instead of resurrecting old cached arrays.
        const next = current.updatedAt > incoming.updatedAt ? mergeData(incoming, current) : incoming;
        return JSON.stringify(next) === JSON.stringify(current) ? current : next;
      });
    }, (error) => {
      console.error('Cloud listener failed:', error);
      pendingCloudRef.current = true;
      setSyncState('error');
    });
    cloudUnsubscribe.current = stop;
    return () => stop();
  }, [isRegistered, user?.uid]);

  useEffect(() => {
    if (!isRegistered || !user || !cloudReady || isAccountDeletionPending(user.uid)) return;
    const subject = data.subjects.find((item) => item.id === data.activeSession?.subjectId)?.name || '';
    const startedAt = data.activeSession?.startedAt || null;
    const stopPresence = watchPresenceConnection(user.uid, { isStudying: Boolean(data.activeSession?.phase === 'focus' && data.activeSession?.resumedAt), subject, startedAt, visibleTo: data.visibility, shareWithGroups: data.shareStatsWithGroups });
    const publishCurrentStatus = () => {
      const today = todayKey();
      const todayMinutes = data.sessions.filter((session) => todayKey(new Date(session.startedAt)) === today && session.phase === 'focus' && session.status === 'completed').reduce((total, session) => total + session.durationMs, 0) / 60000
        + (data.activeSession?.phase === 'focus' && todayKey(new Date(data.activeSession.startedAt)) === today ? activeDuration(data.activeSession) / 60000 : 0);
      const dailyMinutes: Record<string, number> = {};
      // Keep each local calendar day independent; these are bounded buckets, not cumulative totals.
      for (let offset = 29; offset >= 0; offset -= 1) {
        const date = addDays(today, -offset);
        const dayStart = dateFromKey(date).getTime();
        const nextDayStart = dateFromKey(addDays(date, 1)).getTime();
        const completed = data.sessions.filter((session) => session.startedAt >= dayStart && session.startedAt < nextDayStart && session.phase === 'focus' && session.status === 'completed').reduce((total, session) => total + session.durationMs, 0);
        const activeForDay = data.activeSession?.phase === 'focus' && data.activeSession.startedAt >= dayStart && data.activeSession.startedAt < nextDayStart ? activeDuration(data.activeSession) : 0;
        dailyMinutes[date] = Math.round((completed + activeForDay) / 60000);
      }
      publishStudyStatus(user.uid, Math.round(todayMinutes), subject, Boolean(data.activeSession?.phase === 'focus' && data.activeSession?.resumedAt), data.visibility, dailyMinutes).catch(() => undefined);
    };
    publishProfile(user.uid, data.displayName || user.displayName || 'DAYROVIA member', user.uid.slice(0, 8).toLowerCase()).catch(() => undefined);
    publishCurrentStatus();
    const statusInterval = data.activeSession?.phase === 'focus' && data.activeSession?.resumedAt ? window.setInterval(publishCurrentStatus, 60_000) : null;
    return () => { stopPresence(); if (statusInterval !== null) window.clearInterval(statusInterval); };
  }, [data.activeSession, data.sessions, data.displayName, data.visibility, data.shareStatsWithGroups, isRegistered, cloudReady, user?.uid]);

  const signInEmail = useCallback(async (email: string, password: string) => {
    try { await loginWithEmail(email, password); setAuthError(''); }
    catch (error) { setAuthError(error instanceof Error ? error.message : 'Could not sign in.'); throw error; }
  }, []);
  const signUpEmail = useCallback(async (email: string, password: string, displayName: string) => {
    try {
      // Persist the requested profile name into the guest snapshot before
      // linking credentials. Firebase's auth-state callback can begin cloud
      // bootstrap immediately after linking, so it must see the latest guest data.
      const guest = loadLocal(GUEST_KEY);
      const namedGuest = { ...guest, displayName: displayName.trim(), updatedAt: Date.now() };
      try {
        localStorage.setItem(GUEST_KEY, JSON.stringify(namedGuest));
        localStorage.setItem(`${GUEST_KEY}:pending`, '1');
      } catch (storageError) {
        console.warn('Could not pre-save the guest profile name:', storageError);
      }
      setData(namedGuest);
      await upgradeGuestWithEmail(email, password);
      setAuthError('');
    } catch (error) { setAuthError(error instanceof Error ? error.message : 'Could not create account.'); throw error; }
  }, []);
  const signInGoogle = useCallback(async () => {
    try { await loginWithGoogle(); setAuthError(''); }
    catch (error) { setAuthError(error instanceof Error ? error.message : 'Google sign-in failed.'); throw error; }
  }, []);
  const sendReset = useCallback(async (email: string) => { await resetPassword(email); }, []);
  const signOutUser = useCallback(async () => { await logout(); setGroups([]); setFriends([]); }, []);
  const resetWorkspace = useCallback(async () => {
    const activeUser = currentUserRef.current;
    const registeredUser = activeUser && !activeUser.isAnonymous ? activeUser : null;
    if (registeredUser && isAccountDeletionPending(registeredUser.uid)) {
      throw new Error('Account deletion is unfinished. Finish or retry Delete Account before resetting the workspace.');
    }
    if (registeredUser && !navigator.onLine) {
      throw new Error('Connect to the internet before resetting cloud data. Your account data has not been changed.');
    }

    const empty: AppData = { ...defaultData(), workspaceResetAt: Date.now() };
    const serialized = JSON.stringify(empty);
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    // Invalidate unfinished first-login merges: an explicit reset must win over
    // data sitting in an older browser cache.
    authGenerationRef.current += 1;
    if (registeredUser) {
      try { localStorage.setItem(RESET_KEY(registeredUser.uid), '1'); } catch { /* Cloud reset still proceeds. */ }
      try {
        localStorage.setItem(USER_KEY(registeredUser.uid), serialized);
        localStorage.removeItem(`${USER_KEY(registeredUser.uid)}:pending`);
        // Prevent pre-login guest progress from being merged back afterwards.
        localStorage.removeItem(GUEST_KEY);
        localStorage.removeItem(`${GUEST_KEY}:pending`);
      } catch { /* React state and cloud write remain authoritative. */ }
      pendingCloudRef.current = true;
      lastCloudSavedRef.current = '';
      cloudReadyRef.current = false;
      setCloudReady(false);
      setSyncState('syncing');
    } else {
      try {
        localStorage.setItem(GUEST_KEY, serialized);
        localStorage.removeItem(`${GUEST_KEY}:pending`);
      } catch { /* Guest reset remains active in memory. */ }
      pendingCloudRef.current = false;
      lastCloudSavedRef.current = serialized;
      setSyncState('local');
    }
    latestDataRef.current = empty;
    setData(empty);
    setSelectedDate(todayKey());

    if (registeredUser) {
      try {
        await enqueueCloudWrite(registeredUser.uid, empty);
        if (currentUserRef.current?.uid !== registeredUser.uid) return;
        lastCloudSavedRef.current = serialized;
        pendingCloudRef.current = false;
        try {
          localStorage.removeItem(`${USER_KEY(registeredUser.uid)}:pending`);
          localStorage.removeItem(RESET_KEY(registeredUser.uid));
        } catch { /* The cloud reset already succeeded. */ }
        cloudReadyRef.current = true;
        setCloudReady(true);
        setSyncState('synced');
        toast('Your DAYROVIA workspace has been reset.');
      } catch (error) {
        pendingCloudRef.current = true;
        try { localStorage.setItem(`${USER_KEY(registeredUser.uid)}:pending`, '1'); } catch { /* State remains in memory. */ }
        cloudReadyRef.current = true;
        setCloudReady(true);
        setSyncState('error');
        throw new Error(`Your data was cleared on this device, but Firebase did not confirm the cloud reset. Use “Retry cloud sync” when the connection is restored. ${error instanceof Error ? error.message : ''}`.trim());
      }
    } else {
      toast('Your local DAYROVIA workspace has been reset.');
    }
  }, [enqueueCloudWrite, toast]);
  const deleteAccount = useCallback(async (password?: string) => {
    const activeUser = currentUserRef.current;
    if (!activeUser || activeUser.isAnonymous) {
      throw new Error('Sign in to a registered DAYROVIA account before deleting it.');
    }
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    // Pause new autosaves while the server performs the destructive operation.
    pendingCloudRef.current = false;
    cloudReadyRef.current = false;
    setCloudReady(false);
    try {
      await cloudWriteChainRef.current.catch(() => undefined);
      await deleteRegisteredAccount(password);
      setGroups([]);
      setFriends([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      setPublicGroups([]);
      setData(defaultData());
      latestDataRef.current = defaultData();
      setSelectedDate(todayKey());
      setSyncState('local');
      toast('Your DAYROVIA account has been permanently deleted.');
    } catch (error) {
      // On Spark, cleanup runs from this browser. If it stopped part-way,
      // leave cloud writes disabled so stale local data cannot recreate deleted
      // records; the user must reverify and retry account deletion.
      const deletionPending = isAccountDeletionPending(activeUser.uid);
      cloudReadyRef.current = !deletionPending;
      setCloudReady(!deletionPending);
      pendingCloudRef.current = false;
      if (deletionPending) { setGroups([]); setFriends([]); setIncomingRequests([]); setOutgoingRequests([]); setPublicGroups([]); }
      setSyncState('error');
      throw error;
    }
  }, [toast]);
  const retrySync = useCallback(() => { setCloudReady(false); setAuthReady(false); setBootstrapRetryCount((count) => count + 1); }, []);
  const refreshCommunity = useCallback(async () => {
    if (isRegistered && user && (!cloudReady || isAccountDeletionPending(user.uid))) return;
    const nextPublic = await loadPublicGroups();
    setPublicGroups(nextPublic);
    if (!isRegistered || !user) return;
    const [nextGroups, nextFriends, requests, sentRequests] = await Promise.all([loadMyGroups(user.uid), loadFriends(user.uid), loadIncomingFriendRequests(user.uid), loadSentFriendRequests(user.uid)]);
    setGroups(nextGroups); setFriends(nextFriends); setIncomingRequests(requests); setOutgoingRequests(sentRequests);
    const groupMemberUids = data.shareStatsWithGroups && data.visibility === 'friends' ? nextGroups.flatMap((group) => group.memberUids || []).filter((uid) => uid !== user.uid) : [];
    await ensurePresenceFriendAccess(user.uid, [...new Set([...nextFriends.map((friend) => friend.uid), ...groupMemberUids])]).catch((error) => console.warn('Presence permissions:', error));
  }, [isRegistered, cloudReady, user?.uid, data.shareStatsWithGroups, data.visibility]);
  useEffect(() => { refreshCommunity().catch((error) => console.warn('Community unavailable:', error)); }, [refreshCommunity]);
  useEffect(() => {
    if (!isRegistered || !user || !cloudReady || isAccountDeletionPending(user.uid)) return;
    return watchFriendRequests(user.uid, setIncomingRequests, setOutgoingRequests);
  }, [isRegistered, user?.uid, cloudReady]);
  const friendIds = friends.map((friend) => friend.uid).sort().join(',');
  useEffect(() => {
    if (!isRegistered || !user || !cloudReady || isAccountDeletionPending(user.uid) || groups.length === 0) return;
    const publishCurrentStats = () => {
      const today = todayKey();
      const todayStartDate = dateFromKey(today); todayStartDate.setHours(0, 0, 0, 0);
      const todayStart = todayStartDate.getTime();
      const weekOffset = (dateFromKey(today).getDay() + 6) % 7;
      const weekStartDate = dateFromKey(addDays(today, -weekOffset)); weekStartDate.setHours(0, 0, 0, 0);
      const weekStart = weekStartDate.getTime();
      const monthStart = new Date(dateFromKey(today).getFullYear(), dateFromKey(today).getMonth(), 1, 0, 0, 0, 0).getTime();
      const completed = data.sessions.filter((session) => session.status === 'completed' && session.phase === 'focus');
      const active = data.activeSession?.phase === 'focus' ? data.activeSession : null;
      const activeMs = active ? elapsedMs(active) : 0;
      const todayEnd = dateFromKey(addDays(today, 1)).getTime();
      const weekEnd = dateFromKey(addDays(today, 7 - weekOffset)).getTime();
      const nextMonthStart = new Date(dateFromKey(today).getFullYear(), dateFromKey(today).getMonth() + 1, 1, 0, 0, 0, 0).getTime();
      const minutesInRange = (start: number, end: number) => {
        const done = completed.filter((session) => session.startedAt >= start && session.startedAt < end).reduce((sum, session) => sum + session.durationMs, 0);
        const running = active && active.startedAt >= start && active.startedAt < end ? activeMs : 0;
        return Math.round((done + running) / 60_000);
      };
      const dailyMinutes: Record<string, number> = {};
      for (let offset = 29; offset >= 0; offset -= 1) {
        const dateKey = addDays(today, -offset);
        dailyMinutes[dateKey] = minutesInRange(dateFromKey(dateKey).getTime(), dateFromKey(addDays(dateKey, 1)).getTime());
      }
      const stats = {
        todayMinutes: minutesInRange(todayStart, todayEnd),
        weekMinutes: minutesInRange(weekStart, weekEnd),
        monthMinutes: minutesInRange(monthStart, nextMonthStart),
        dailyMinutes,
      };
      const groupIds = groups.map((group) => group.id);
      const task = data.visibility === 'friends' && data.shareStatsWithGroups ? publishGroupStats(user.uid, groupIds, stats) : removeGroupStats(user.uid, groupIds);
      task.catch((error) => console.warn('Group stats update:', error));
    };
    publishCurrentStats();
    const ticking = data.activeSession?.phase === 'focus' && Boolean(data.activeSession.resumedAt);
    const interval = ticking ? window.setInterval(publishCurrentStats, 60_000) : null;
    return () => { if (interval !== null) window.clearInterval(interval); };
  }, [isRegistered, cloudReady, user?.uid, groups.map((group) => group.id).join(','), data.sessions, data.activeSession, data.shareStatsWithGroups, data.visibility]);
  useEffect(() => {
    if (!isRegistered || !user || !cloudReady || isAccountDeletionPending(user.uid) || !friendIds) return;
    return watchFriendsPresence(friendIds.split(','), (uid, presence) => {
      setFriends((current) => current.map((friend) => friend.uid === uid ? {
        ...friend,
        isStudying: Boolean(presence?.state === 'online' && presence?.isStudying),
        activityPrivate: presence?.state === 'private',
        currentSubject: presence?.state === 'online' ? presence?.subject || '' : '',
        todayMinutes: presence?.todayMinutes ?? friend.todayMinutes,
        dailyMinutes: presence?.dailyMinutes ?? friend.dailyMinutes,
        statsShared: presence?.statsShared ?? friend.statsShared,
        lastStudiedAt: presence?.lastStudiedAt ?? friend.lastStudiedAt,
      } : friend));
    });
  }, [isRegistered, cloudReady, user?.uid, friendIds]);
  const createGroup = useCallback(async (name: string, description: string, visibility: 'public' | 'private', dailyGoalMinutes: number) => {
    if (!isRegistered || !user) throw new Error('Create a free account to create groups.');
    const code = Math.random().toString(36).slice(2, 9).toUpperCase();
    await firebaseCreateGroup({ name, description, visibility, ownerId: user.uid, memberUids: [user.uid], inviteCode: code, createdAt: Date.now(), dailyGoalMinutes: Math.max(60, Math.min(1440, Math.round(dailyGoalMinutes))) });
    await refreshCommunity(); toast(`Group created · invite code ${code}`);
  }, [isRegistered, user?.uid, refreshCommunity, toast]);
  const joinGroup = useCallback(async (code: string) => {
    if (!isRegistered || !user) throw new Error('Create a free account to join groups.');
    const group = await firebaseJoinGroup(code, user.uid);
    setGroups((current) => current.some((item) => item.id === group.id) ? current : [...current, group]);
    toast(`Joined ${group.name}`);
  }, [isRegistered, user?.uid, toast]);
  const findFriend = useCallback((handle: string) => searchProfileByHandle(handle), []);
  const loadGroupBoard = useCallback((groupId: string, memberUids: string[]) => loadGroupLeaderboard(groupId, memberUids), []);
  const requestFriend = useCallback(async (uid: string) => {
    if (!isRegistered || !user) throw new Error('Create a free account to add friends.');
    await sendFriendRequest(user.uid, uid); toast('Friend request sent.');
  }, [isRegistered, user?.uid, toast]);
  const acceptRequest = useCallback(async (uid: string) => {
    if (!isRegistered || !user) throw new Error('Sign in first.');
    await acceptFriendRequest(uid, user.uid); await refreshCommunity(); toast('Friend added.');
  }, [isRegistered, user?.uid, refreshCommunity, toast]);
  const removeFriend = useCallback(async (friendUid: string) => {
    if (!isRegistered || !user) throw new Error('Sign in first.');
    await removeFriendCloud(user.uid, friendUid);
    setFriends((current) => current.filter((friend) => friend.uid !== friendUid));
    toast('Friend removed.');
  }, [isRegistered, user?.uid, toast]);

  // Ask once on a first Google sign-in whether to use the Google profile name.
  // The chosen value is still editable later from Settings → Your profile.
  useEffect(() => {
    if (!user || user.isAnonymous || !authReady || !cloudReady || !user.providerData.some((provider) => provider.providerId === 'google.com')) return;
    if (data.displayName.trim()) return;
    const suggested = (user.displayName || '').trim();
    if (!suggested) return;
    const key = `dayrovia:google-name-choice:${user.uid}`;
    if (localStorage.getItem(key) === 'done') return;
    setPendingGoogleName(suggested);
  }, [user?.uid, user?.displayName, user?.isAnonymous, authReady, cloudReady, data.displayName]);
  const completeGoogleNameChoice = useCallback((name: string) => {
    const chosen = name.trim().slice(0, 40);
    if (!chosen) return;
    update((current) => ({ ...current, displayName: chosen }));
    if (user && !user.isAnonymous) localStorage.setItem(`dayrovia:google-name-choice:${user.uid}`, 'done');
    setPendingGoogleName(null);
  }, [update, user?.uid]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const updateTheme = () => setSystemDark(media.matches);
    updateTheme();
    media.addEventListener?.('change', updateTheme);
    return () => media.removeEventListener?.('change', updateTheme);
  }, []);
  const themeResolved = data.theme === 'system' ? (systemDark ? 'dark' : 'light') : data.theme;
  const value = useMemo<StoreContextValue>(() => ({
    data, update, saveNow, user, authReady, firebaseReady: firebaseEnabled, isRegistered, syncState,
    themeResolved, selectedDate, setSelectedDate, toast, toastMessage, authError,
    clearAuthError: () => setAuthError(''), signInEmail, signUpEmail, signInGoogle, sendReset, signOutUser, resetWorkspace, deleteAccount, retrySync,
    groups, publicGroups, friends, incomingRequests, outgoingRequests, refreshCommunity, createGroup, joinGroup, findFriend, requestFriend, acceptRequest, removeFriend, loadGroupBoard, pendingGoogleName, completeGoogleNameChoice,
  }), [data, update, saveNow, user, authReady, isRegistered, syncState, themeResolved, selectedDate, toast, toastMessage, authError, signInEmail, signUpEmail, signInGoogle, sendReset, signOutUser, resetWorkspace, deleteAccount, retrySync, groups, publicGroups, friends, incomingRequests, outgoingRequests, refreshCommunity, createGroup, joinGroup, findFriend, requestFriend, acceptRequest, removeFriend, loadGroupBoard, pendingGoogleName, completeGoogleNameChoice]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useAppStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useAppStore must be used inside AppStoreProvider');
  return context;
}

export function elapsedMs(active: ActiveSession, now = Date.now()) {
  return active.elapsedBeforeResumeMs + (active.resumedAt ? Math.max(0, now - active.resumedAt) : 0);
}

export function completeActiveSession(data: AppData, now = Date.now()): AppData {
  const active = data.activeSession;
  if (!active) return data;
  const elapsed = elapsedMs(active, now);
  const durationMs = active.mode === 'pomodoro' && active.plannedDurationMs > 0
    ? Math.min(elapsed, active.plannedDurationMs)
    : elapsed;
  const subject = data.subjects.find((item) => item.id === active.subjectId);
  const reachedPomodoroEnd = active.mode === 'pomodoro' && active.plannedDurationMs > 0 && elapsed >= active.plannedDurationMs;
  const endedAt = reachedPomodoroEnd && active.resumedAt !== null
    ? active.resumedAt + Math.max(0, active.plannedDurationMs - active.elapsedBeforeResumeMs)
    : now;
  if (active.phase === 'focus' && durationMs >= 60_000) {
    const session: StudySession = {
      id: makeId(), subjectId: active.subjectId, subjectName: subject?.name || 'Unknown subject',
      mode: active.mode, phase: 'focus', startedAt: active.startedAt, endedAt,
      durationMs, status: 'completed', updatedAt: now,
    };
    return { ...data, sessions: [...data.sessions, session], activeSession: null };
  }
  return { ...data, activeSession: null };
}

export function activeDuration(active: ActiveSession | null, now = Date.now()) {
  return active ? elapsedMs(active, now) : 0;
}
