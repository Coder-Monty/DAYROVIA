# DAYROVIA Cross-Platform Direction

## Product decision

DAYROVIA will be delivered as one connected product across:

- Website: keep the existing React + TypeScript + Vite website.
- Android + iOS: build both from one React Native + Expo + TypeScript mobile codebase so mobile screens, behavior and feature releases stay aligned.

The existing Kotlin Android app remains the current Android release until the shared mobile app reaches feature parity and has been tested. Do not replace the installed Android app with an Expo build until its Android application ID, signing identity, Firebase config, data migration and upgrade path have been checked.

## One shared Firebase backend

All three clients must use the existing Firebase project `dayrovia-2026`. Do not create separate Android, iOS or website databases.

- Firebase Authentication: the Firebase UID is the account identity across devices and platforms.
- Firestore workspace: `dayroviaUsers/{uid}/state/main` remains the canonical personal workspace document.
- Public member stats: `dayroviaPublicStats/{uid}`.
- Group stats: `dayroviaGroups/{groupId}/stats/{uid}`.
- Profiles: `dayroviaProfiles/{uid}`.
- Membership, friend requests and relationships: keep the existing `dayroviaUsers/{uid}` subcollection layout used by the current website/native app.
- Realtime Database presence: `dayroviaPresence/{uid}` and the existing permission grants.

The Expo app must read and write the same field names and timestamps as the website and Kotlin Android app. No platform may keep a separate copy of the user's authoritative workspace in a different cloud collection.

## Sync and conflict rules

- Save workspace changes through Firestore transactions using the same merge rules on every client.
- Keep stable IDs for tasks, subjects, checkpoints and study sessions; merge by ID instead of appending duplicate records.
- Use `updatedAt` per item and `activeSessionUpdatedAt` for active timer state.
- Treat Finish as an immediate durable save: persist locally, write to Firestore immediately, show a synced state only after the cloud write succeeds, and preserve a retryable local change on failure.
- Daily analytics use independent date-keyed buckets (`YYYY-MM-DD`), never cumulative totals from a day to the present.
- Respect each user's study visibility and group-stat sharing choices on every platform.

Before shipping the shared mobile implementation, extract the TypeScript data types, normalization/merge rules, date helpers and analytics calculations into a reusable `packages/core` module consumed by the website and mobile app. Android/iOS UI should be one Expo app, not two separately maintained native screens.

## Mobile identity and migration

- Android package must remain `com.dayrovia.app` to preserve the existing Android Play listing and installed app identity.
- Android updates must use the existing accepted upload/signing identity and a strictly higher `versionCode` than the last uploaded bundle.
- Register an iOS app in the same Firebase project with the chosen iOS bundle identifier (recommended `com.dayrovia.app` if available).
- Configure iOS Google sign-in URL scheme and include the iOS Firebase configuration file; keep Android `google-services.json` in the Android native build environment only.
- Keep the same Google/Firebase account UID so the same Firestore workspace is visible on web, Android and iOS.

## Rollout order

1. Fix and validate the current website + Kotlin Android release.
2. Build the shared Expo Android/iOS app against the existing Firebase schema, starting with sign-in, workspace sync, timer, tasks, planner, analytics, friends and groups.
3. Verify read/write compatibility against the website and current Android app using test accounts before migrating the Android release.
4. Test the iOS app on simulator and a physical device, including Google sign-in and notifications where supported.
5. Release the shared mobile app only after feature parity, account migration and signing checks pass.

## Current bug-fix release

Release `1.4.2` contains the timer Finish sync path improvement, group member filters, 7/30-day group member reports and corrected independent daily analytics buckets. Firebase rules and the Firebase project are unchanged; no rules deployment is required for these code changes.
