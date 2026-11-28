# DAYROVIA Website 1.4.2

- Timer Finish now commits immediately to the shared Firebase workspace instead of relying only on the debounce autosave.
- Group analytics filters include all members, studying now, sharing stats, and private stats.
- Group-member daily charts now support 7-day and 30-day ranges.
- Android daily analytics no longer calculate cumulative since-date values; each plotted date uses its own bounded day window.
- Website and native apps continue sharing Firebase Auth, Firestore workspace, community stats and presence.
