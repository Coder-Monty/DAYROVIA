# Friend removal and last-studied activity

- Added a Remove friend action to the Friends list. It removes both friendship documents and revokes reciprocal Realtime Database presence grants.
- Added `lastStudiedAt` to the shared `dayroviaPresence/{uid}` record. It changes only when a user transitions into an active focus session, not on ordinary app/browser open or presence refresh.
- Friend and group rows show “Studying now” during a shared active focus session; otherwise they show the last study-start time. Group last-study details are only exposed when the member has enabled group visibility.
- Existing privacy controls continue to hide live activity for private users.
- No Firestore or Realtime Database rules change is intended; the current Spark-compatible rules permit each friend to delete either side's friendship record and revoke its own presence grant.
