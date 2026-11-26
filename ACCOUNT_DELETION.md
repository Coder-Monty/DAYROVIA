# DAYROVIA account deletion on Firebase Spark

The website provides separate **Settings → Reset workspace** and **Settings → Delete account** actions. Account deletion uses the Firebase Web SDK from the signed-in browser; it does not use Cloud Functions or require a Blaze upgrade.

## Deletion flow

1. The user types `DELETE MY ACCOUNT`.
2. Email/password users re-enter their current password; Google users reauthenticate with Google (popup on desktop, redirect on mobile).
3. The browser reads the account's own social relationships and memberships, then deletes records allowed by the Firestore and Realtime Database rules.
4. The Firebase Authentication user is deleted last.
5. Local DAYROVIA data and the current browser's Firestore cache are cleared, then the user is returned to the signed-out app.

## Cloud records removed

- `dayroviaUsers/{uid}/state/main` and the user's root document.
- The user's own `friends` and `groups` membership documents.
- The user's `dayroviaProfiles/{uid}` and `dayroviaPublicStats/{uid}` documents.
- Friend-request documents where the user is sender or recipient.
- Invitations created by the user, except an invite transferred along with an owned group.
- The user's own group leaderboard stats.
- Reciprocal friend edges, using the updated rule that lets either participant delete only the edge to their own UID.
- Their Realtime Database presence, their outgoing presence grants, and incoming grants to their presence.
- Firebase Authentication account, after cloud cleanup succeeds.

## Shared groups

- If the user owns a group with other members, ownership transfers to the first remaining member and the user is removed from `memberUids`. The invite creator is transferred when the user created that invite.
- If the user is a regular member, the updated Firestore rule lets them remove only their own UID from `memberUids`; other members remain.
- If an owned group has no other members, the group document and the user's invite are deleted. Firestore does not cascade deletes into subcollections; other people's historical group-stat documents cannot be removed by this user and may remain as orphaned subcollection documents.

## Important limitations of client-side deletion on Spark

This is not equivalent to an Admin SDK / Cloud Function deletion:

- Cleanup runs in the user's browser. The user must keep the tab open and remain online until it completes.
- There is no server-side transaction across Firestore, Realtime Database and Firebase Authentication. A network error or permission failure can stop cleanup part-way. The Auth account is deleted last so the user can reauthenticate and retry, but some personal cloud records may already have been removed.
- A local pending-deletion marker pauses autosync in this browser after a partial failure. It cannot pause another device or another browser session globally.
- Existing cached profile data on another person's device may remain visible until that device refreshes or its cache expires.
- Data in Firebase products not used by this project, external backups, screenshots, or third-party exports are outside this client-side cleanup.
- If Firestore/Realtime Database rules are not deployed first, cleanup can fail with `permission-denied`.
- Only provider reauthentication supported by the website (email/password and Google) is enabled.

For stronger guarantees—server-side retries, globally coordinated deletion, exhaustive recursive cleanup, and cleanup even if the browser closes—a trusted backend is required. That would require a plan that supports Cloud Functions or another trusted server.

## Deploy on Firebase Spark

Deploy the updated security rules first, then the website. No functions deployment is required. From the project root in PowerShell:

```powershell
firebase deploy --only firestore:rules,database --project dayrovia-2026
```

Then build and deploy Hosting:

```powershell
npm install
npm run typecheck
npm run build
firebase deploy --only hosting:dayrovia --project dayrovia-2026
```

Test with disposable email/password and Google accounts before using a real account. Test owner and non-owner group deletion separately, and verify that the group remains accessible to remaining members.
