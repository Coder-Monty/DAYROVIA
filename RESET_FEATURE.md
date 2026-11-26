# DAYROVIA workspace reset

Users can reset their personal workspace from:

**Settings → Reset workspace → Reset all workspace data**

The confirmation dialog requires typing `RESET`.

## What gets cleared

- Tasks and all daily completion checkpoints
- Subjects
- Completed study-session history
- Running/paused stopwatch or Pomodoro session
- Daily goal and milestone
- Theme and study preferences (returned to defaults)
- The local account snapshot and pre-login guest snapshot in the current browser
- The signed-in user's `dayroviaUsers/{uid}/state/main` Firestore workspace document data

A signed-in user must be online when initiating the reset. The operation updates Firestore, so other devices receive the empty workspace when their app syncs. The reset marker in `AppData.workspaceResetAt` prevents an older local cache from re-merging pre-reset tasks and sessions.

For a guest user, the reset only clears guest data stored on that browser/device.

## What is retained

- Firebase Authentication account and sign-in methods
- Public profile/handle
- Friend connections and pending friend relationships
- Group memberships and groups

This feature is a **workspace reset**, not full account deletion. The separate Spark-plan Delete Account action removes the user's permitted profile, social references, memberships and stats, then deletes the Firebase Authentication user after recent-login verification. See [ACCOUNT_DELETION.md](./ACCOUNT_DELETION.md) for its limitations and security rules.

## Deployment

No Firestore rules change is required for workspace reset. The existing owner rule already permits a signed-in user to update their own `dayroviaUsers/{uid}/state/main` document. Deploy the website update with the normal Hosting command after `npm run typecheck` and `npm run build` pass.
