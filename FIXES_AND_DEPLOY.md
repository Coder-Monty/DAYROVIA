# DAYROVIA website fixes and deployment

## What changed

1. **Faster returning-user startup:** after Firebase restores the signed-in user, DAYROVIA immediately displays that user's saved browser snapshot instead of waiting for the Firestore server read. The cloud copy is then reconciled in the background.
2. **Persistent Firestore cache:** Firestore uses IndexedDB persistence with multi-tab coordination where supported.
3. **Timer persistence:** timer actions are saved quickly and pending saves are best-effort flushed when the page is hidden or closed.
4. **Visible sync failures:** Firestore listener errors are reflected in the sync indicator.
5. **Workspace reset:** reset has typed confirmation and a reset marker so stale device caches do not repopulate cleared workspace data.
6. **Friends and groups:** received and sent requests are displayed separately; friends have today and seven-day reports; groups show all members, live study status where permitted, daily reports, and today/week/month totals.
7. **Chart scaling and session history:** weekly bars use a linear time scale, and recent focus sessions are read-only with no manual duration editor.
8. **Display name choice:** first Google sign-in offers the Google profile name or an edited name; Settings can change the name later.
9. **Safer cross-client saves:** Firestore transactions merge task, subject, checkpoint and session records against the latest server workspace to reduce simultaneous website/Android overwrites.
10. **Firestore index:** an additional `fromUid + status` composite index supports outgoing friend-request queries. Deploy indexes before Hosting.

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
firebase deploy --only firestore:indexes --project dayrovia-2026
firebase deploy --only hosting:dayrovia --project dayrovia-2026
```

This release adds a Firestore composite index for outgoing requests; deploy indexes once. No Firestore or Realtime Database rules changed in this release, so do not redeploy rules just for these UI/code changes.

## Post-deploy test

0. Confirm the Firestore `fromUid + status` index has finished building in Firebase Console.

1. Open the website, sign in and verify existing tasks/subjects appear.
2. Refresh the page. Previously saved tasks should appear immediately from local cache while cloud reconciliation continues.
3. Start a stopwatch for at least one minute, then finish it. Wait until the sync indicator shows **Synced**.
4. In Firestore, verify the new record under `data.sessions` in the path above.
5. Start a Pomodoro, refresh in another tab/device using the same account, and verify the active timer state appears. Pause/resume/finish and confirm the completed focus record syncs.
6. Test after signing out and signing back in, and in a second browser/device. Cross-device first loads still require network access to fetch the cloud copy.

## Notes

- Source syntax was checked with TypeScript transpilation. A full semantic typecheck and Vite production build must be run on the Windows development machine after installing dependencies; the packaging workspace did not have a complete dependency install.
- A production Vite build could not be completed in this Linux workspace because the uploaded `node_modules` folder contains Windows-only Rollup native binaries and the matching Linux optional package was unavailable here. Run `npm install` and `npm run build` on your Windows development machine before deployment.
- These code changes have not been deployed to Firebase from this workspace. Your live website changes only after you run the deploy command.


## Resetting a user's workspace

In DAYROVIA, open **Settings → Reset workspace → Reset all workspace data**. The confirmation dialog requires the user to type `RESET`. For a signed-in account, the browser must be online so the reset can be written to Firestore. The user's tasks, subjects, checkpoints, sessions, active timer, goal, milestone and preferences return to defaults on this account and subsequently on their other devices. Guest data is cleared only from that browser/device.

This is a **workspace reset**, not account deletion: the user's Firebase login, profile, friends and group memberships remain. For permanent deletion, use the separate Settings → Delete account action described below and in [ACCOUNT_DELETION.md](./ACCOUNT_DELETION.md).


## Permanent account deletion (Firebase Spark)

The Settings page has a separate **Delete account** action. It uses client-side Firebase SDK cleanup and deletes Firebase Authentication last. No Cloud Functions deployment or Blaze upgrade is required. Because this runs in the user's browser, cleanup can stop part-way on network/rules errors; the login remains so the user can reauthenticate and retry. Read [ACCOUNT_DELETION.md](./ACCOUNT_DELETION.md) for exact limitations and required rule updates.

Only deploy Firestore/Realtime Database rules when you have deliberately changed and reviewed them against the current Spark rules. Do not deploy older rule copies just for a UI update. Then build and deploy the website:

```powershell
npm install
npm run typecheck
npm run build
firebase deploy --only hosting:dayrovia --project dayrovia-2026
```
