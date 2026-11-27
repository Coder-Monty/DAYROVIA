import { getApps, initializeApp, type FirebaseApp, type FirebaseOptions, type FirebaseError } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithCredential,
  linkWithPopup,
  linkWithRedirect,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  deleteUser,
  EmailAuthProvider,
  getRedirectResult,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  type User,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  terminate,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocFromCache,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  onSnapshot,
  query,
  setDoc,
  serverTimestamp,
  updateDoc,
  runTransaction,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { getDatabase, get, ref, remove, set, update, onDisconnect, onValue, type Database } from 'firebase/database';
import type { AppData, FriendProfile } from './types';

const env = import.meta.env;

// DAYROVIA uses its existing dedicated Firebase project. Keep this configuration
// pointed at dayrovia-2026 in the local .env.local file for website + Android sync.
const config: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
  ...(env.VITE_FIREBASE_DATABASE_URL ? { databaseURL: env.VITE_FIREBASE_DATABASE_URL } : {}),
};

const configured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
let app: FirebaseApp | null = null;
if (configured) {
  app = getApps().find((candidate) => candidate.name === 'dayrovia')
    || initializeApp(config, 'dayrovia');
}

export const firebaseEnabled = Boolean(app);
export const auth = app ? getAuth(app) : null;

// Keep Firestore data available between browser visits. The default Web SDK
// cache is memory-only, so a returning user could otherwise see an empty
// workspace while the first server read is still in flight.
let firestore: Firestore | null = null;
if (app) {
  try {
    firestore = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (error) {
    // IndexedDB can be unavailable in private browsing or under strict browser
    // storage policies. Fall back to Firestore's in-memory cache in that case.
    console.warn('Persistent Firestore cache unavailable; using memory cache:', error);
    firestore = getFirestore(app);
  }
}
export const db = firestore;
export const realtimeDb: Database | null = app && config.databaseURL ? getDatabase(app) : null;

export const userStateRef = (uid: string) => doc(db!, 'dayroviaUsers', uid, 'state', 'main');
export const profileRef = (uid: string) => doc(db!, 'dayroviaProfiles', uid);

export async function ensureGuestAuth() {
  if (!auth || auth.currentUser) return;
  await signInAnonymously(auth);
}

export async function upgradeGuestWithEmail(email: string, password: string) {
  if (!auth) throw new Error('Firebase Authentication is not configured.');
  const credential = EmailAuthProvider.credential(email, password);
  if (auth.currentUser?.isAnonymous) {
    try {
      return (await linkWithCredential(auth.currentUser, credential)).user;
    } catch (error) {
      const code = (error as { code?: string })?.code;
      // If this email already belongs to a DAYROVIA account, sign in to that
      // account instead. The auth-state bootstrap merges the guest's local
      // workspace into the existing account without replacing its cloud data.
      if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
        return (await signInWithEmailAndPassword(auth, email, password)).user;
      }
      throw error;
    }
  }
  return (await createUserWithEmailAndPassword(auth, email, password)).user;
}

export async function loginWithEmail(email: string, password: string) {
  if (!auth) throw new Error('Firebase Authentication is not configured.');
  return (await signInWithEmailAndPassword(auth, email, password)).user;
}

function isCredentialAlreadyInUse(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'auth/credential-already-in-use';
}

async function signInToExistingGoogleAccount(error: unknown) {
  if (!auth) throw new Error('Firebase Authentication is not configured.');
  const credential = GoogleAuthProvider.credentialFromError(error as FirebaseError);
  if (!credential) throw error;
  // A Google identity can only belong to one Firebase UID. If it is already
  // registered, switch from the temporary anonymous UID to that existing UID.
  // The store's auth-state handler preserves and merges the guest's local data.
  return (await signInWithCredential(auth, credential)).user;
}

export async function loginWithGoogle() {
  if (!auth) throw new Error('Firebase Authentication is not configured.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (auth.currentUser?.isAnonymous) {
    if (mobile) {
      // Redirect errors are handled in readRedirectResult after the page returns.
      await linkWithRedirect(auth.currentUser, provider);
      return null;
    }
    try {
      return (await linkWithPopup(auth.currentUser, provider)).user;
    } catch (error) {
      if (isCredentialAlreadyInUse(error)) return await signInToExistingGoogleAccount(error);
      throw error;
    }
  }
  if (mobile) {
    await signInWithRedirect(auth, provider);
    return null;
  }
  return (await signInWithPopup(auth, provider)).user;
}

const ACCOUNT_DELETE_REDIRECT_KEY = 'dayrovia:account-delete-redirect';
const ACCOUNT_DELETE_SUCCESS_KEY = 'dayrovia:account-delete-success';
const ACCOUNT_DELETE_PENDING_PREFIX = 'dayrovia:account-delete-pending:';

export function isAccountDeletionPending(uid: string): boolean {
  try { return localStorage.getItem(`${ACCOUNT_DELETE_PENDING_PREFIX}${uid}`) === '1'; }
  catch { return false; }
}

function markAccountDeletionPending(uid: string) {
  try {
    localStorage.setItem(`${ACCOUNT_DELETE_PENDING_PREFIX}${uid}`, '1');
    if (localStorage.getItem(`${ACCOUNT_DELETE_PENDING_PREFIX}${uid}`) !== '1') throw new Error('Could not save the deletion safety marker.');
  } catch {
    throw new Error('Browser storage is unavailable. Account deletion cannot safely continue on this device. Enable site storage and try again.');
  }
}

function clearAccountLocalData(uid: string) {
  const userKey = `dayrovia:user:${uid}:v1`;
  for (const key of [
    userKey,
    `${userKey}:pending`,
    `${userKey}:reset`,
    `${ACCOUNT_DELETE_PENDING_PREFIX}${uid}`,
    'dayrovia:guest:v1',
    'dayrovia:guest:v1:pending',
  ]) {
    try { localStorage.removeItem(key); } catch { /* Browser storage may be unavailable. */ }
  }
}

async function finishLocalAccountDeletion(uid: string) {
  clearAccountLocalData(uid);
  if (auth) {
    try { await signOut(auth); }
    catch (error) { console.warn('The Auth session could not be cleared locally after account deletion:', error); }
  }
  // Clear this browser's Firestore cache as a privacy cleanup. Another open tab
  // can prevent the cleanup; remote deletion is already complete in that case.
  if (db) {
    try {
      await terminate(db);
      await clearIndexedDbPersistence(db);
    } catch (error) {
      console.warn('Could not clear the local Firestore cache after account deletion:', error);
    }
  }
  try {
    sessionStorage.removeItem(ACCOUNT_DELETE_REDIRECT_KEY);
    sessionStorage.setItem(ACCOUNT_DELETE_SUCCESS_KEY, '1');
  } catch { /* The account is already deleted on the server. */ }
  window.location.replace('/');
}

async function deleteReferencesInChunks(references: DocumentReference[]) {
  if (!db) throw new Error('Cloud database is unavailable.');
  for (let offset = 0; offset < references.length; offset += 350) {
    const batch = writeBatch(db);
    references.slice(offset, offset + 350).forEach((reference) => batch.delete(reference));
    await batch.commit();
  }
}

async function deleteAccountCloudDataAndAuth(currentUser: User): Promise<void> {
  if (!db) throw new Error('Cloud Firestore is not configured. Your account has not been deleted.');
  if (!navigator.onLine) throw new Error('Connect to the internet before deleting your account. No cloud data has been changed.');

  const uid = currentUser.uid;
  const ownUserRef = doc(db, 'dayroviaUsers', uid);
  const friendsCollection = collection(db, 'dayroviaUsers', uid, 'friends');
  const membershipsCollection = collection(db, 'dayroviaUsers', uid, 'groups');

  // Preflight every collection the browser is allowed to clean. Do all reads
  // before the first delete so missing rules fail before destructive changes.
  const [friendsSnapshot, membershipsSnapshot, outgoingRequests, incomingRequests, ownInvites, memberGroupsSnapshot] = await Promise.all([
    getDocs(friendsCollection),
    getDocs(membershipsCollection),
    getDocs(query(collection(db, 'dayroviaFriendRequests'), where('fromUid', '==', uid))),
    getDocs(query(collection(db, 'dayroviaFriendRequests'), where('toUid', '==', uid))),
    getDocs(query(collection(db, 'dayroviaInvites'), where('createdBy', '==', uid))),
    getDocs(query(collection(db, 'dayroviaGroups'), where('memberUids', 'array-contains', uid))),
  ]);

  const friendUids = friendsSnapshot.docs.map((item) => item.id);
  const memberships = membershipsSnapshot.docs;
  const groupRefs = new Map<string, DocumentReference>();
  memberships.forEach((membership) => groupRefs.set(membership.id, doc(db, 'dayroviaGroups', membership.id)));
  memberGroupsSnapshot.docs.forEach((group) => groupRefs.set(group.id, group.ref));
  const groupSnapshots = await Promise.all([...groupRefs.values()].map((groupRef) => getDoc(groupRef)));
  const groups = groupSnapshots.filter((snapshot) => snapshot.exists()).map((snapshot) => ({
    id: snapshot.id,
    ref: snapshot.ref,
    data: snapshot.data(),
  }));
  const inviteByCode = new Map(ownInvites.docs.map((invite) => [invite.id, invite]));

  let presenceAccess: Record<string, unknown> = {};
  if (realtimeDb) {
    const accessSnapshot = await get(ref(realtimeDb, `dayroviaPresenceAccess/${uid}`));
    presenceAccess = (accessSnapshot.val() && typeof accessSnapshot.val() === 'object') ? accessSnapshot.val() : {};
  }

  // No server function exists on Spark, so a per-browser lock prevents this
  // tab from autosaving old cached data if a later client-side delete fails.
  markAccountDeletionPending(uid);

  try {
    const preservedInviteCodes = new Set<string>();

    // Remove per-user group stats while this UID is still a member; the rules
    // deliberately stop a user modifying a group's stats after they leave.
    for (const group of groups) {
      const memberUids = Array.isArray(group.data.memberUids)
        ? group.data.memberUids.filter((value: unknown): value is string => typeof value === 'string')
        : [];
      if (memberUids.includes(uid)) {
        const statsRef = doc(db, 'dayroviaGroups', group.id, 'stats', uid);
        const statsSnapshot = await getDoc(statsRef);
        if (statsSnapshot.exists()) await deleteDoc(statsRef);
      }
    }

    // Remove the departing UID from group membership. Owners can transfer a
    // shared group to the first remaining member; normal members can remove
    // only themselves under the tightened Firestore rule.
    for (const group of groups) {
      const memberUids = Array.isArray(group.data.memberUids)
        ? group.data.memberUids.filter((value: unknown): value is string => typeof value === 'string')
        : [];
      const remainingMembers = memberUids.filter((member) => member !== uid);
      const isOwner = group.data.ownerId === uid;
      const inviteCode = typeof group.data.inviteCode === 'string' ? group.data.inviteCode : '';

      if (isOwner && remainingMembers.length === 0) {
        const invite = inviteCode ? inviteByCode.get(inviteCode) : undefined;
        if (invite?.exists() && invite.data().createdBy === uid) await deleteDoc(invite.ref);
        await deleteDoc(group.ref);
      } else if (isOwner && remainingMembers.length > 0) {
        const nextOwner = remainingMembers[0];
        const invite = inviteCode ? inviteByCode.get(inviteCode) : undefined;
        if (invite?.exists() && invite.data().createdBy === uid) {
          await updateDoc(invite.ref, { createdBy: nextOwner });
          preservedInviteCodes.add(invite.id);
        }
        await updateDoc(group.ref, { ownerId: nextOwner, memberUids: remainingMembers });
      } else if (memberUids.includes(uid)) {
        await updateDoc(group.ref, { memberUids: remainingMembers });
      }
    }

    // Delete requests in which this UID is either sender or recipient.
    const requestRefs = new Map<string, DocumentReference>();
    [...outgoingRequests.docs, ...incomingRequests.docs].forEach((item) => requestRefs.set(item.ref.path, item.ref));
    await deleteReferencesInChunks([...requestRefs.values()]);

    // Delete invites the user created, except invite documents transferred to
    // the new owner above.
    await deleteReferencesInChunks(ownInvites.docs
      .filter((invite) => !preservedInviteCodes.has(invite.id))
      .map((invite) => invite.ref));

    // Remove both ends of each friendship. The Firestore rules are updated so
    // either participant can delete the reciprocal edge, but neither can read
    // or edit the other person's workspace.
    const friendshipRefs: DocumentReference[] = [];
    for (const friendUid of friendUids) {
      friendshipRefs.push(doc(db, 'dayroviaUsers', uid, 'friends', friendUid));
      friendshipRefs.push(doc(db, 'dayroviaUsers', friendUid, 'friends', uid));
    }
    await deleteReferencesInChunks(friendshipRefs);

    // Clear this user's public profile/stat rows and own live-presence data.
    await deleteReferencesInChunks([
      doc(db, 'dayroviaProfiles', uid),
      doc(db, 'dayroviaPublicStats', uid),
    ]);

    if (realtimeDb) {
      await remove(ref(realtimeDb, `dayroviaPresence/${uid}`));
      // A user may remove their own grants and revoke grants they previously
      // gave to friends. Updated RTDB rules also let the target UID revoke a
      // stale incoming grant to its own presence path.
      await Promise.all(Object.keys(presenceAccess).map((friendUid) =>
        remove(ref(realtimeDb!, `dayroviaPresenceAccess/${uid}/${friendUid}`)),
      ));
      await Promise.all(friendUids.map((friendUid) =>
        remove(ref(realtimeDb!, `dayroviaPresenceAccess/${friendUid}/${uid}`)),
      ));
    }

    // Firestore does not cascade deletes into subcollections, so remove every
    // known child document explicitly before deleting the parent user record.
    await deleteReferencesInChunks([
      doc(db, 'dayroviaUsers', uid, 'state', 'main'),
      ...friendsSnapshot.docs.map((item) => item.ref),
      ...memberships.map((item) => item.ref),
      ownUserRef,
    ]);

    // Delete Auth last. If any Firestore/Realtime Database operation fails,
    // the login remains so the user can reauthenticate and retry cleanup.
    await deleteUser(currentUser);
    await finishLocalAccountDeletion(uid);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown Firebase error.';
    throw new Error(
      `Account deletion stopped during cloud cleanup. Your Firebase login has not been intentionally deleted, but some personal records may already have been removed. Your workspace is paused in this browser to prevent old data from syncing back. Re-verify and retry Delete Account. Details: ${reason}`,
    );
  }
}

export async function readRedirectResult() {
  if (!auth) return null;
  const pendingDeleteUid = (() => {
    try { return sessionStorage.getItem(ACCOUNT_DELETE_REDIRECT_KEY); }
    catch { return null; }
  })();
  try {
    const result = await getRedirectResult(auth);
    if (pendingDeleteUid) {
      if (!result || result.user.uid !== pendingDeleteUid) {
        sessionStorage.removeItem(ACCOUNT_DELETE_REDIRECT_KEY);
        throw new Error('Google verification was not completed. Your DAYROVIA account has not been deleted.');
      }
      await deleteAccountCloudDataAndAuth(result.user);
      return null;
    }
    return result;
  } catch (error) {
    if (pendingDeleteUid) {
      try { sessionStorage.removeItem(ACCOUNT_DELETE_REDIRECT_KEY); } catch { /* Ignore unavailable session storage. */ }
    }
    // When linking a guest account on Android, Firebase may report that the
    // chosen Google identity is already attached to another Firebase UID.
    if (!pendingDeleteUid && auth.currentUser?.isAnonymous && isCredentialAlreadyInUse(error)) {
      return await signInToExistingGoogleAccount(error);
    }
    throw error;
  }
}

export async function deleteRegisteredAccount(password?: string): Promise<void> {
  if (!auth?.currentUser || auth.currentUser.isAnonymous) {
    throw new Error('Sign in to a registered DAYROVIA account before deleting it.');
  }
  const currentUser = auth.currentUser;
  const providerIds = currentUser.providerData.map((provider) => provider.providerId);

  if (providerIds.includes('password')) {
    if (!password) throw new Error('Enter your current account password to verify this deletion.');
    if (!currentUser.email) throw new Error('This account has no email address for password verification.');
    await reauthenticateWithCredential(currentUser, EmailAuthProvider.credential(currentUser.email, password));
  } else if (providerIds.includes('google.com')) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (mobile) {
      try { sessionStorage.setItem(ACCOUNT_DELETE_REDIRECT_KEY, currentUser.uid); }
      catch { throw new Error('Session storage is unavailable, so Google redirect verification cannot safely continue.'); }
      await reauthenticateWithRedirect(currentUser, provider);
      return;
    }
    await reauthenticateWithPopup(currentUser, provider);
  } else {
    throw new Error('This sign-in provider is not supported for self-service deletion yet. Contact DAYROVIA support.');
  }

  await deleteAccountCloudDataAndAuth(currentUser);
}

export async function resetPassword(email: string) {
  if (!auth) throw new Error('Firebase Authentication is not configured.');
  await sendPasswordResetEmail(auth, email);
}

export async function logout() {
  if (!auth) return;
  if (realtimeDb && auth.currentUser) {
    try { await set(ref(realtimeDb, `dayroviaPresence/${auth.currentUser.uid}`), { state: 'offline', isStudying: false, subject: '', lastChanged: Date.now() }); }
    catch (error) { console.warn('Could not mark presence offline:', error); }
  }
  await signOut(auth);
  // The auth-state listener creates the next anonymous guest identity.
}

export function watchAuth(callback: (user: User | null) => void) {
  if (!auth) return () => undefined;
  return onAuthStateChanged(auth, callback);
}

export async function loadCachedCloudState(uid: string): Promise<AppData | null> {
  if (!db) return null;
  try {
    const snap = await getDocFromCache(userStateRef(uid));
    return snap.exists() ? (snap.data().data as AppData) : null;
  } catch {
    // A cache miss is expected on a first visit or after browser storage is cleared.
    return null;
  }
}

export async function loadCloudState(uid: string): Promise<AppData | null> {
  if (!db) return null;
  const snap = await getDoc(userStateRef(uid));
  return snap.exists() ? (snap.data().data as AppData) : null;
}

export function watchCloudState(
  uid: string,
  callback: (data: AppData | null) => void,
  onError?: (error: Error) => void,
) {
  if (!db) return () => undefined;
  return onSnapshot(
    userStateRef(uid),
    (snap) => callback(snap.exists() ? (snap.data().data as AppData) : null),
    (error) => onError?.(error),
  );
}

function mergeCloudWorkspace(remote: AppData | null, local: AppData): AppData {
  if (!remote) return local;
  if ((local.workspaceResetAt || 0) > (remote.workspaceResetAt || 0)) return local;
  if ((remote.workspaceResetAt || 0) > (local.workspaceResetAt || 0)) return remote;
  const mergeById = <T extends { id: string; updatedAt?: number }>(a: T[] = [], b: T[] = []) => {
    const map = new Map<string, T>();
    const itemVersion = (item: T) => Number(item.updatedAt ?? (item as any).archivedAt ?? (item as any).createdAt) || 0;
    [...a, ...b].forEach((item) => {
      const previous = map.get(item.id);
      if (!previous || itemVersion(item) >= itemVersion(previous)) map.set(item.id, item);
    });
    return [...map.values()];
  };
  const checkpoints: AppData['checkpoints'] = { ...(remote.checkpoints || {}) };
  Object.entries(local.checkpoints || {}).forEach(([date, records]) => {
    checkpoints[date] = { ...(checkpoints[date] || {}) };
    Object.entries(records || {}).forEach(([id, record]) => {
      const previous = checkpoints[date][id];
      if (!previous || record.updatedAt >= previous.updatedAt) checkpoints[date][id] = record;
    });
  });
  const localNewer = (local.updatedAt || 0) >= (remote.updatedAt || 0);
  const preferred = localNewer ? local : remote;
  return {
    ...preferred,
    subjects: mergeById(remote.subjects || [], local.subjects || []),
    tasks: mergeById(remote.tasks || [], local.tasks || []),
    sessions: mergeById(remote.sessions || [], local.sessions || []).sort((a, b) => a.startedAt - b.startedAt),
    checkpoints,
    activeSession: (local.activeSessionUpdatedAt || 0) >= (remote.activeSessionUpdatedAt || 0) ? local.activeSession : remote.activeSession,
    activeSessionUpdatedAt: Math.max(local.activeSessionUpdatedAt || 0, remote.activeSessionUpdatedAt || 0),
    workspaceResetAt: Math.max(local.workspaceResetAt || 0, remote.workspaceResetAt || 0),
    updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0),
  };
}

/** Merge against the current server document inside a transaction. This prevents
 * a web write and Android write arriving together from replacing each other's
 * newer tasks, checkpoints or study sessions. */
export async function saveCloudState(uid: string, data: AppData): Promise<AppData> {
  if (!db) return data;
  const stateRef = userStateRef(uid);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(stateRef);
    const remote = snapshot.exists() ? (snapshot.data().data as AppData) : null;
    const merged = mergeCloudWorkspace(remote, data);
    transaction.set(stateRef, { data: merged, updatedAt: serverTimestamp() }, { merge: true });
    return merged;
  });
}

export async function publishProfile(uid: string, displayName: string, handle: string) {
  if (!db) return;
  await setDoc(profileRef(uid), {
    uid,
    displayName: displayName || 'DAYROVIA member',
    handle: handle || uid.slice(0, 8),
    updatedAt: Date.now(),
  }, { merge: true });
}

export async function publishStudyStatus(uid: string, todayMinutes: number, currentSubject: string, isStudying: boolean, visibleTo: 'friends' | 'private', dailyMinutes: Record<string, number>) {
  if (!db) return;
  const { doc: docInner, setDoc: setDocInner } = await import('firebase/firestore');
  await setDocInner(docInner(db, 'dayroviaPublicStats', uid), {
    todayMinutes: visibleTo === 'friends' ? todayMinutes : 0,
    dailyMinutes: visibleTo === 'friends' ? dailyMinutes : {},
    statsShared: visibleTo === 'friends',
    currentSubject: visibleTo === 'friends' && isStudying ? currentSubject : '',
    isStudying: visibleTo === 'friends' && isStudying,
    updatedAt: Date.now(),
  }, { merge: true });
}

export function watchPresenceConnection(uid: string, payload: { isStudying: boolean; subject: string; startedAt: number | null; visibleTo: 'friends' | 'private'; shareWithGroups?: boolean }): () => void {
  if (!realtimeDb) return () => undefined;
  const statusRef = ref(realtimeDb, `dayroviaPresence/${uid}`);
  const connectedRef = ref(realtimeDb, '.info/connected');
  // Keep this listener active so a phone/browser that reconnects after a network
  // interruption republishes its live state instead of remaining marked offline.
  return onValue(connectedRef, async (snap) => {
    if (snap.val() !== true) return;
    try {
      const previous = (await get(statusRef)).val() as { isStudying?: boolean; lastStudiedAt?: number } | null;
      const studyingNow = payload.visibleTo === 'friends' && payload.isStudying;
      const lastStudiedAt = studyingNow && !previous?.isStudying ? Date.now() : Number(previous?.lastStudiedAt) || 0;
      await onDisconnect(statusRef).update({ state: 'offline', isStudying: false, subject: '', lastChanged: Date.now() });
      await update(statusRef, {
        state: payload.visibleTo === 'friends' ? 'online' : 'private',
        isStudying: studyingNow,
        groupVisible: payload.visibleTo === 'friends' && Boolean(payload.shareWithGroups),
        subject: payload.visibleTo === 'friends' ? payload.subject : '',
        startedAt: payload.visibleTo === 'friends' ? payload.startedAt : null,
        lastStudiedAt,
        lastChanged: Date.now(),
      });
    } catch (error) {
      console.warn('Could not update live study presence:', error);
    }
  });
}

export function watchFriendsPresence(friendUids: string[], callback: (uid: string, value: {
  state?: string; isStudying?: boolean; subject?: string; groupVisible?: boolean; lastStudiedAt?: number;
  todayMinutes?: number; dailyMinutes?: Record<string, number>; statsShared?: boolean;
} | null) => void) {
  if (friendUids.length === 0) return () => undefined;
  const latest = new Map<string, {
    live: { state?: string; isStudying?: boolean; subject?: string; groupVisible?: boolean; lastStudiedAt?: number } | null;
    stats: { todayMinutes?: number; dailyMinutes?: Record<string, number>; statsShared?: boolean };
  }>();
  const stops: Array<() => void> = [];
  friendUids.forEach((uid) => {
    latest.set(uid, { live: null, stats: {} });
    if (realtimeDb) {
      stops.push(onValue(ref(realtimeDb, `dayroviaPresence/${uid}`), (snap) => {
        const entry = latest.get(uid);
        if (!entry) return;
        entry.live = snap.val();
        callback(uid, { ...(entry.live || {}), ...entry.stats });
      }));
    }
    if (db) {
      stops.push(onSnapshot(doc(db, 'dayroviaPublicStats', uid), (snap) => {
        const entry = latest.get(uid);
        if (!entry) return;
        const value = snap.exists() ? snap.data() : {};
        const rawDaily = value.dailyMinutes;
        entry.stats = {
          todayMinutes: Number(value.todayMinutes) || 0,
          dailyMinutes: rawDaily && typeof rawDaily === 'object' ? rawDaily as Record<string, number> : {},
          statsShared: value.statsShared !== false,
        };
        callback(uid, { ...(entry.live || {}), ...entry.stats });
      }));
    }
  });
  return () => stops.forEach((stop) => stop());
}

export async function createGroup(group: Omit<import('./types').StudyGroup, 'id'>) {
  if (!db) throw new Error('Firestore is not configured.');
  const { collection, doc: docInner, writeBatch } = await import('firebase/firestore');
  const groupRef = docInner(collection(db, 'dayroviaGroups'));
  const batch = writeBatch(db);
  batch.set(groupRef, group);
  batch.set(docInner(db, 'dayroviaInvites', group.inviteCode), { groupId: groupRef.id, createdBy: group.ownerId, createdAt: Date.now() });
  batch.set(docInner(db, 'dayroviaUsers', group.ownerId, 'groups', groupRef.id), { groupId: groupRef.id, joinedAt: Date.now() });
  await batch.commit();
  return groupRef.id;
}

export async function loadPublicGroups() {
  if (!db) return [] as import('./types').StudyGroup[];
  const { collection, getDocs, limit, query, where } = await import('firebase/firestore');
  const q = query(collection(db, 'dayroviaGroups'), where('visibility', '==', 'public'), limit(30));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as import('./types').StudyGroup));
}

export async function loadMyGroups(uid: string) {
  if (!db) return [] as import('./types').StudyGroup[];
  const { collection, getDocs, doc: docInner, getDoc: getDocInner } = await import('firebase/firestore');
  const memberships = await getDocs(collection(db, 'dayroviaUsers', uid, 'groups'));
  const groups = await Promise.all(memberships.docs.map(async (member) => {
    const groupSnap = await getDocInner(docInner(db, 'dayroviaGroups', member.id));
    return groupSnap.exists() ? ({ id: groupSnap.id, ...groupSnap.data() } as import('./types').StudyGroup) : null;
  }));
  return groups.filter((group): group is import('./types').StudyGroup => Boolean(group));
}

export async function joinGroup(code: string, uid: string) {
  if (!db) throw new Error('Firestore is not configured.');
  const { arrayUnion, collection, doc: docInner, getDoc: getDocInner, setDoc: setDocInner, updateDoc, writeBatch } = await import('firebase/firestore');
  const inviteCode = code.trim().toUpperCase();
  const inviteSnap = await getDocInner(docInner(db, 'dayroviaInvites', inviteCode));
  if (!inviteSnap.exists()) throw new Error('That invite code is not valid.');
  const groupId = String(inviteSnap.data().groupId || '');
  if (!groupId) throw new Error('That invitation is not linked to a group.');
  const groupRef = docInner(db, 'dayroviaGroups', groupId);
  const batch = writeBatch(db);
  batch.update(groupRef, { memberUids: arrayUnion(uid), lastUsedInviteCode: inviteCode });
  batch.set(docInner(db, 'dayroviaUsers', uid, 'groups', groupId), { groupId, joinedAt: Date.now() });
  await batch.commit();
  const groupSnap = await getDocInner(groupRef);
  return { id: groupSnap.id, ...groupSnap.data() } as import('./types').StudyGroup;
}

export async function loadFriends(uid: string): Promise<FriendProfile[]> {
  if (!db) return [];
  const { collection, getDocs, doc: docInner, getDoc: getDocInner } = await import('firebase/firestore');
  const friends = await getDocs(collection(db, 'dayroviaUsers', uid, 'friends'));
  const profiles = await Promise.all(friends.docs.map(async (friend) => {
    const [profile, stats, live] = await Promise.all([
      getDocInner(docInner(db, 'dayroviaProfiles', friend.id)),
      getDocInner(docInner(db, 'dayroviaPublicStats', friend.id)),
      realtimeDb ? get(ref(realtimeDb, `dayroviaPresence/${friend.id}`)).then((snap) => snap.val()).catch(() => null) : Promise.resolve(null),
    ]);
    return profile.exists() ? ({ ...profile.data(), ...(stats.exists() ? stats.data() : {}), dailyMinutes: stats.exists() && stats.data().dailyMinutes && typeof stats.data().dailyMinutes === 'object' ? stats.data().dailyMinutes : {}, isStudying: live?.state === 'online' && live?.isStudying === true, lastStudiedAt: Number(live?.lastStudiedAt) || 0 } as FriendProfile) : null;
  }));
  return profiles.filter((friend): friend is FriendProfile => Boolean(friend));
}

export async function searchProfileByHandle(handle: string) {
  if (!db) return [] as FriendProfile[];
  const { collection, getDocs, limit, query, where } = await import('firebase/firestore');
  const q = query(collection(db, 'dayroviaProfiles'), where('handle', '==', handle.replace(/^@/, '').toLowerCase()), limit(5));
  const snap = await getDocs(q);
  return snap.docs.map((item) => item.data() as FriendProfile);
}

export async function sendFriendRequest(fromUid: string, toUid: string) {
  if (!db) throw new Error('Firestore is not configured.');
  const { doc: docInner, setDoc: setDocInner } = await import('firebase/firestore');
  if (fromUid === toUid) throw new Error('You cannot send a friend request to yourself.');
  await setDocInner(docInner(db, 'dayroviaFriendRequests', `${fromUid}_${toUid}`), { fromUid, toUid, status: 'pending', createdAt: Date.now() });
}

export async function acceptFriendRequest(fromUid: string, toUid: string) {
  if (!db) throw new Error('Firestore is not configured.');
  const { doc: docInner, writeBatch } = await import('firebase/firestore');
  // Accept the request and create both friendship records atomically.
  const batch = writeBatch(db);
  batch.update(docInner(db, 'dayroviaFriendRequests', `${fromUid}_${toUid}`), { status: 'accepted', acceptedAt: Date.now() });
  batch.set(docInner(db, 'dayroviaUsers', toUid, 'friends', fromUid), { uid: fromUid, since: Date.now() });
  batch.set(docInner(db, 'dayroviaUsers', fromUid, 'friends', toUid), { uid: toUid, since: Date.now() });
  await batch.commit();
  // The accepting user grants the other friend access to this user's own
  // presence. The other person grants reciprocal access from their own device.
  if (realtimeDb) await set(ref(realtimeDb, `dayroviaPresenceAccess/${toUid}/${fromUid}`), true);
}

export async function removeFriend(uid: string, friendUid: string) {
  if (!db) throw new Error('Firestore is not configured.');
  const { deleteDoc: deleteDocInner, doc: docInner } = await import('firebase/firestore');
  await Promise.all([
    deleteDocInner(docInner(db, 'dayroviaUsers', uid, 'friends', friendUid)),
    deleteDocInner(docInner(db, 'dayroviaUsers', friendUid, 'friends', uid)),
  ]);
  if (realtimeDb) await Promise.all([
    remove(ref(realtimeDb, `dayroviaPresenceAccess/${uid}/${friendUid}`)),
    remove(ref(realtimeDb, `dayroviaPresenceAccess/${friendUid}/${uid}`)),
  ]);
}

export async function ensurePresenceFriendAccess(uid: string, friendUids: string[]) {
  if (!realtimeDb || friendUids.length === 0) return;
  await Promise.all(friendUids.map((friendUid) => set(ref(realtimeDb!, `dayroviaPresenceAccess/${uid}/${friendUid}`), true)));
}

export { GoogleAuthProvider, signInAnonymously, type User };

export async function loadIncomingFriendRequests(uid: string) {
  if (!db) return [] as Array<{ fromUid: string; fromName: string; createdAt: number }>;
  const { collection, getDocs, query, where, doc: docInner, getDoc: getDocInner } = await import('firebase/firestore');
  const snap = await getDocs(query(collection(db, 'dayroviaFriendRequests'), where('toUid', '==', uid), where('status', '==', 'pending')));
  const requests = await Promise.all(snap.docs.map(async (item) => {
    const fromUid = String(item.data().fromUid || '');
    const profile = await getDocInner(docInner(db, 'dayroviaProfiles', fromUid));
    return { fromUid, fromName: profile.exists() ? String(profile.data().displayName || 'DAYROVIA member') : 'DAYROVIA member', createdAt: Number(item.data().createdAt) || Date.now() };
  }));
  return requests;
}

export async function loadSentFriendRequests(uid: string) {
  if (!db) return [] as Array<{ toUid: string; toName: string; createdAt: number }>;
  const snap = await getDocs(query(collection(db, 'dayroviaFriendRequests'), where('fromUid', '==', uid), where('status', '==', 'pending')));
  return Promise.all(snap.docs.map(async (item) => {
    const toUid = String(item.data().toUid || '');
    const profile = await getDoc(doc(db, 'dayroviaProfiles', toUid));
    return { toUid, toName: profile.exists() ? String(profile.data().displayName || 'DAYROVIA member') : 'DAYROVIA member', createdAt: Number(item.data().createdAt) || Date.now() };
  }));
}

export function watchFriendRequests(uid: string, onIncoming: (items: Array<{ fromUid: string; fromName: string; createdAt: number }>) => void, onOutgoing: (items: Array<{ toUid: string; toName: string; createdAt: number }>) => void) {
  if (!db) return () => undefined;
  const incomingQuery = query(collection(db, 'dayroviaFriendRequests'), where('toUid', '==', uid), where('status', '==', 'pending'));
  const outgoingQuery = query(collection(db, 'dayroviaFriendRequests'), where('fromUid', '==', uid), where('status', '==', 'pending'));
  let stopped = false;
  const stopIncoming = onSnapshot(incomingQuery, async (snapshot) => {
    const items = await Promise.all(snapshot.docs.map(async (item) => {
      const fromUid = String(item.data().fromUid || '');
      const profile = await getDoc(doc(db!, 'dayroviaProfiles', fromUid));
      return { fromUid, fromName: profile.exists() ? String(profile.data().displayName || 'DAYROVIA member') : 'DAYROVIA member', createdAt: Number(item.data().createdAt) || Date.now() };
    }));
    if (!stopped) onIncoming(items);
  });
  const stopOutgoing = onSnapshot(outgoingQuery, async (snapshot) => {
    const items = await Promise.all(snapshot.docs.map(async (item) => {
      const toUid = String(item.data().toUid || '');
      const profile = await getDoc(doc(db!, 'dayroviaProfiles', toUid));
      return { toUid, toName: profile.exists() ? String(profile.data().displayName || 'DAYROVIA member') : 'DAYROVIA member', createdAt: Number(item.data().createdAt) || Date.now() };
    }));
    if (!stopped) onOutgoing(items);
  });
  return () => { stopped = true; stopIncoming(); stopOutgoing(); };
}

export async function publishGroupStats(uid: string, groupIds: string[], stats: { todayMinutes: number; weekMinutes: number; monthMinutes: number; dailyMinutes: Record<string, number> }) {
  if (!db || groupIds.length === 0) return;
  const { doc: docInner, setDoc: setDocInner } = await import('firebase/firestore');
  await Promise.all(groupIds.map((groupId) => setDocInner(docInner(db, 'dayroviaGroups', groupId, 'stats', uid), {
    uid, ...stats, statsShared: true, updatedAt: Date.now(),
  }, { merge: true })));
}

export async function loadGroupLeaderboard(groupId: string, memberUids: string[] = []) {
  if (!db) return [] as Array<FriendProfile & { todayMinutes: number; weekMinutes: number; monthMinutes: number; dailyMinutes: Record<string, number>; statsShared: boolean }>;
  const { doc: docInner, getDoc: getDocInner } = await import('firebase/firestore');
  const ids = [...new Set(memberUids)];
  const members = await Promise.all(ids.map(async (uid) => {
    const [profile, stats, presence] = await Promise.all([
      getDocInner(docInner(db, 'dayroviaProfiles', uid)),
      getDocInner(docInner(db, 'dayroviaGroups', groupId, 'stats', uid)),
      realtimeDb ? get(ref(realtimeDb, `dayroviaPresence/${uid}`)).then((snap) => snap.val()).catch(() => null) : Promise.resolve(null),
    ]);
    const profileData = profile.exists() ? profile.data() : {};
    const live = presence && typeof presence === 'object' ? presence as { state?: string; isStudying?: boolean; groupVisible?: boolean; subject?: string; lastStudiedAt?: number } : null;
    const hasStats = stats.exists() && stats.data().statsShared !== false;
    const statsData = stats.data() || {};
    const dailyMinutes = hasStats && statsData.dailyMinutes && typeof statsData.dailyMinutes === 'object' ? statsData.dailyMinutes as Record<string, number> : {};
    return {
      ...(profileData as Partial<FriendProfile>), uid,
      displayName: String(profileData.displayName || 'DAYROVIA member'),
      handle: String(profileData.handle || uid.slice(0, 8)),
      todayMinutes: hasStats ? Number(statsData.todayMinutes) || 0 : 0,
      weekMinutes: hasStats ? Number(statsData.weekMinutes) || 0 : 0,
      monthMinutes: hasStats ? Number(statsData.monthMinutes) || 0 : 0,
      dailyMinutes,
      statsShared: hasStats,
      isStudying: Boolean(live?.state === 'online' && live?.groupVisible && live?.isStudying),
      currentSubject: live?.state === 'online' && live?.groupVisible ? String(live?.subject || '') : '',
      lastStudiedAt: live?.state === 'online' && live?.groupVisible ? Number(live?.lastStudiedAt) || 0 : 0,
      activityPrivate: live?.state === 'private' || (live?.state === 'online' && !live?.groupVisible),
    };
  }));
  // Every entry above is constructed for a known member UID; don't use a
  // type predicate here because optional FriendProfile activity fields are
  // made concrete by the returned object shape.
  return members;
}


export async function removeGroupStats(uid: string, groupIds: string[]) {
  if (!db || groupIds.length === 0) return;
  const { deleteDoc, doc: docInner } = await import('firebase/firestore');
  await Promise.all(groupIds.map((groupId) => deleteDoc(docInner(db, 'dayroviaGroups', groupId, 'stats', uid))));
}
