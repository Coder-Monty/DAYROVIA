# DAYROVIA

**Your day. Your focus. Your journey.**

https://dayrovia-2026.firebaseapp.com/

A unified study and productivity platform with personal planning, stopwatch/Pomodoro study tracking, friends, public and private groups, and progress analytics.

> DAYROVIA website and its native Android app share the existing dedicated Firebase project `dayrovia-2026`. Keep both platforms pointed at this same project to retain account and data synchronization.

## Features

### Home
- Today's study time and daily goal progress
- Daily task completion and current/best task streaks
- Active study session and weekly overview
- Friends' live study activity when the existing Realtime Database is configured

### Study Room
- Stopwatch and Pomodoro modes
- No pre-filled subjects: create only the subjects you need
- Add and remove subjects; removing a subject archives it while preserving completed session history
- 25, 50, 90-minute presets and custom focus duration
- Pause, resume and finish controls
- Configurable focus/break lengths and optional auto-start break
- Recent completed focus-session history (read-only; session duration cannot be edited from history)
- Timestamp-based elapsed-time calculation and recovery after backgrounding

### Productivity
- Daily recurring tasks that begin on their creation date
- Click anywhere on a task row to toggle completion (keyboard Enter/Space also works)
- Per-date completion checkpoints; historical checkpoints are read-only
- Future dates are disabled
- Removing a task stops it appearing from the current day forward while preserving past checkpoints
- Daily study goal, target milestone and countdown
- Monthly calendar with completed/total checkpoint counts; past days are read-only and future dates are disabled
- Current and best task-completion streaks

### Community
- Public and private study groups
- Create groups and join with invitation codes
- Friend search, requests and acceptance
- Friends-only live study presence and current subject when shared
- Incoming and outgoing friend-request lists with live pending status
- Friends’ today totals and seven-day daily study reports
- Group member roster with live studying status, per-member daily reports and daily/weekly/monthly leaderboards
- Opt-in sharing of group study totals (off by default); private members remain listed without exposing their study totals
- First Google sign-in offers to use the Google profile name or choose another; display name remains editable in Settings

### Preferences
- System theme by default, with manual light/dark options
- Quick light/dark toggle in the top bar
- Guest-first local device storage
- Instant local account-data hydration on return, followed by background cloud reconciliation
- Persistent Firestore browser cache for faster repeat visits and offline reads
- Email/password and Google login through the existing DAYROVIA Firebase project
- Explicit workspace reset with typed confirmation; signed-in resets are synced through Firestore across devices
- Transactional cloud workspace merges reduce lost updates when web and Android save tasks, checkpoints or sessions close together

## Technology

- React + TypeScript + Vite
- Firebase Authentication
- Cloud Firestore
- Firebase Realtime Database for live presence
- Lucide icons
- PWA manifest and service worker
- Native Android app is maintained as a separate Kotlin + Jetpack Compose project; this website remains a separate React app

## Local development

Requirements: Node.js 20 or newer and npm.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Vite normally serves the app at `http://localhost:5173`.

Without Firebase values, personal guest mode works locally. For accounts, cloud sync, friends, groups and live presence, use the existing DAYROVIA Web App configuration from Firebase project `dayrovia-2026`.

## Existing Firebase project configuration

DAYROVIA already uses Firebase project `dayrovia-2026`; do not create another project for this website. The native Android app will use the same Firebase project and the same account data.

1. Open Firebase Console and select `dayrovia-2026`.
2. Open Project settings > Your apps > the existing Web App.
3. Copy its Web App configuration into `.env.local` (use the exact values from Firebase; the values in `.env.example` are only the project/domain hints).
4. Confirm Authentication has Anonymous, Email/Password and Google providers enabled.
5. Confirm Firestore and Realtime Database are enabled.
6. Restart the Vite dev server after editing `.env.local`.

Example `.env.local` (replace blank entries with the existing Web App config):

```env
VITE_FIREBASE_API_KEY=your-existing-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=dayrovia-2026.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=dayrovia-2026
VITE_FIREBASE_STORAGE_BUCKET=your-existing-storage-bucket
VITE_FIREBASE_MESSAGING_SENDER_ID=your-existing-sender-id
VITE_FIREBASE_APP_ID=your-existing-web-app-id
VITE_FIREBASE_DATABASE_URL=https://dayrovia-2026-default-rtdb.firebaseio.com
```

Never commit `.env.local`. The Firebase Web API key is intended to be used by client apps, but keep configuration files out of public source control and rely on Firebase Authentication and database security rules for access control.

## Cloud data layout

- Main personal workspace (tasks, checkpoints, subjects, timer state and completed study sessions): Cloud Firestore document `dayroviaUsers/{uid}/state/main`, under its `data` field.
- Public profile and friend-visible summary stats: separate Cloud Firestore documents.
- Live online/studying presence: Firebase Realtime Database under `dayroviaPresence/{uid}`.

Study sessions are not written as top-level Realtime Database records. To verify a timer sync, open Cloud Firestore, find the signed-in user's `dayroviaUsers/{uid}/state/main` document, and inspect `data.activeSession` while a timer is running or `data.sessions` after a focus session is completed. Focus sessions shorter than one minute are intentionally not added to history.

## Deploy website updates

From this folder, run:

```bash
npm install
npm run typecheck
npm run build
firebase deploy --only firestore:indexes --project dayrovia-2026
firebase deploy --only hosting:dayrovia --project dayrovia-2026
```

This release adds the compound index for sent friend requests. Deploy `firestore:indexes` once before relying on the outgoing-request query. No Firestore or Realtime Database rules changed in this release; do not redeploy rules for this update.

## Security rules

- `firestore.rules` contains the DAYROVIA Firestore access rules.
- `database.rules.json` controls DAYROVIA Realtime Database presence and access.
- These rules are intended only for the existing dedicated DAYROVIA project `dayrovia-2026`. Review any rule changes before deploying them.

## Data and privacy

- Guest personal data is stored locally in this browser/device. Clearing site data or uninstalling before creating an account can remove guest-only progress.
- Returning registered users are hydrated from the local account snapshot immediately, then reconciled with Firestore. Firestore IndexedDB persistence also keeps a browser-side cache between visits where supported.
- Linking guest credentials to an account in the same DAYROVIA project preserves the guest identity and its data.
- Registered accounts unlock friend connections, groups and cross-device cloud sync.
- No other product's account or database is accessed. The website and DAYROVIA native Android app share this project's Firebase accounts and data.
- Live study status is shared only according to the user's visibility setting; group statistics require separate opt-in.

## Android

The native DAYROVIA Android app is a separate Kotlin + Jetpack Compose project. It connects directly to this same Firebase project using Firebase Android SDKs; it does not load this website in a WebView or TWA. Keep the Android package registered in Firebase and maintain the same Firestore data path/schema so the website and Android app share accounts and cloud state. See the separate native Android project's README and `FIREBASE_SETUP.md` for setup and build instructions.

## Release checklist

- [ ] Confirm the existing `dayrovia-2026` Web App config is in `.env.local` (never commit it).
- [ ] Confirm Anonymous, Email/Password and Google sign-in are enabled.
- [ ] Confirm Firestore and Realtime Database are enabled.
- [ ] Test guest-to-account linking, Google sign-in and cloud sync.
- [ ] Test subjects, timer recovery, manual session corrections and planner task row toggling.
- [ ] Test friend privacy, groups and leaderboards with two test accounts.
- [ ] Run `npm run typecheck` and `npm run build`.
- [ ] Deploy to the existing `dayrovia` Hosting target in project `dayrovia-2026`.
- [ ] Build and sign Android APK/AAB; test on real devices.

## Current status

Version 1.4.0 coordinates the Friends/Groups/analytics/sync changes with native Android. The website source includes the new Firestore index definition. The changes have not been deployed from this workspace; run the checks and deployment commands above.

This is the editable DAYROVIA website source. It requires the existing `dayrovia-2026` Web App configuration in `.env.local` for account and cloud features. Run the typecheck/build and complete the release checklist before public use.


## Reset workspace data

Users can open **Settings → Reset workspace → Reset all workspace data**, then type `RESET` to confirm. This clears tasks, subjects, daily checkpoints, study history, active timer, daily goal, milestone and app preferences. Signed-in users must be online for the reset to be written to Firestore; the reset then propagates to their other devices. Guest data is reset locally on that device.

The reset keeps the user's Firebase login, profile, friends and group memberships. It is not account deletion.


## Account deletion

The Settings page includes a permanent account deletion flow designed for the Firebase Spark plan. It uses the Firebase Web SDK to remove the signed-in user's Authentication account and records the user is permitted to delete, while preserving shared groups for remaining members. It does not require Cloud Functions or a Blaze upgrade. See [ACCOUNT_DELETION.md](./ACCOUNT_DELETION.md) for the security-rule deployment steps, limitations, ownership-transfer behavior, and test checklist.


## v1.4.1 friend activity update
See `FRIEND_ACTIVITY_UPDATE.md` for friend removal and last-studied behavior.
## Cross-platform direction

See [CROSS_PLATFORM_PLAN.md](CROSS_PLATFORM_PLAN.md) for the shared Android, iOS, website and Firebase architecture.
