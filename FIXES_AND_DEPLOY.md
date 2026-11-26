# DAYROVIA website fixes and deployment

## What changed

1. **Faster returning-user startup:** after Firebase restores the signed-in user, DAYROVIA immediately displays that user's saved browser snapshot instead of waiting for the Firestore server read. The cloud copy is then reconciled in the background. A network failure no longer replaces the visible workspace with an empty/default state.
2. **Persistent Firestore cache:** Firestore now uses IndexedDB persistence with multi-tab coordination where the browser supports it, so a previously-read account document can be available on a later visit. Browsers that disallow IndexedDB fall back to the standard memory cache.
3. **Timer persistence:** cloud-save debounce is reduced from 650 ms to 200 ms. Timer actions mark the data as pending synchronously, and pending cloud data is best-effort flushed on `visibilitychange` / `pagehide`. Existing data format and Firestore path are preserved.
4. **Visible sync failures:** Firestore live-listener errors are now logged and reflected in the existing sync indicator instead of being silently ignored.
5. **Documentation cleanup:** setup instructions now point to the existing `dayrovia-2026` project and describe where timer data is stored.
6. **Workspace reset:** Settings now has a destructive reset flow. It requires typing `RESET`, clears local account/guest workspace state and overwrites the signed-in user's Firestore `state/main` data. A reset marker prevents older cached tasks and sessions from being merged back from another device. The login, friend connections and group memberships are retained.

## Where to verify timer sync

The main personal workspace is stored in **Cloud Firestore**, not Realtime Database:

`dayroviaUsers/{signed-in-user-uid}/state/main`

Inspect:

- `data.activeSession` while a stopwatch or Pomodoro session is running or paused.
- `data.sessions` after a focus session finishes.

Realtime Database `dayroviaPresence/{uid}` is only for the live friends/presence indicator. A completed focus session shorter than one minute is intentionally omitted from history by the current app logic.

## Deploy the website

1. Keep your existing `.env.local` file with the current Web App config for `dayrovia-2026`. It is intentionally not included in this source ZIP.
2. Extract this project over/into your website source folder, or copy the updated files into your existing project. Do not delete the existing `.env.local`.
3. In PowerShell, from the website project directory, run:

```powershell
npm install
npm run typecheck
npm run build
firebase deploy --only hosting:dayrovia --project dayrovia-2026
```

A normal website code deployment does not require redeploying Firestore or Realtime Database rules.

## Post-deploy test

1. Open the website, sign in and verify existing tasks/subjects appear.
2. Refresh the page. Previously saved tasks should appear immediately from local cache while cloud reconciliation continues.
3. Start a stopwatch for at least one minute, then finish it. Wait until the sync indicator shows **Synced**.
4. In Firestore, verify the new record under `data.sessions` in the path above.
5. Start a Pomodoro, refresh in another tab/device using the same account, and verify the active timer state appears. Pause/resume/finish and confirm the completed focus record syncs.
6. Test after signing out and signing back in, and in a second browser/device. Cross-device first loads still require network access to fetch the cloud copy.

## Notes

- The TypeScript typecheck passed while this patch was prepared.
- A production Vite build could not be completed in this Linux workspace because the uploaded `node_modules` folder contains Windows-only Rollup native binaries and the matching Linux optional package was unavailable here. Run `npm install` and `npm run build` on your Windows development machine before deployment.
- These code changes have not been deployed to Firebase from this workspace. Your live website changes only after you run the deploy command.


## Resetting a user's workspace

In DAYROVIA, open **Settings → Reset workspace → Reset all workspace data**. The confirmation dialog requires the user to type `RESET`. For a signed-in account, the browser must be online so the reset can be written to Firestore. The user's tasks, subjects, checkpoints, sessions, active timer, goal, milestone and preferences return to defaults on this account and subsequently on their other devices. Guest data is cleared only from that browser/device.

This is a **workspace reset**, not account deletion: the user's Firebase login, profile, friends and group memberships remain. For permanent deletion, use the separate Settings → Delete account action described below and in [ACCOUNT_DELETION.md](./ACCOUNT_DELETION.md).


## Permanent account deletion (Firebase Spark)

The Settings page has a separate **Delete account** action. It uses client-side Firebase SDK cleanup and deletes Firebase Authentication last. No Cloud Functions deployment or Blaze upgrade is required. Because this runs in the user's browser, cleanup can stop part-way on network/rules errors; the login remains so the user can reauthenticate and retry. Read [ACCOUNT_DELETION.md](./ACCOUNT_DELETION.md) for exact limitations and required rule updates.

Deploy the changed rules first:

```powershell
firebase deploy --only firestore:rules,database --project dayrovia-2026
```

Then build and deploy the website:

```powershell
npm install
npm run typecheck
npm run build
firebase deploy --only hosting:dayrovia --project dayrovia-2026
```
