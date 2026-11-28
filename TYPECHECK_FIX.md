# TypeScript typecheck fixes for v1.4.0

This patch fixes the two TypeScript errors reported by `npm run typecheck`:

1. `src/firebase.ts`: `loadGroupLeaderboard` now returns the fully constructed `members` array directly. Each member object is constructed from a known group member UID, so filtering with an incompatible type predicate was unnecessary.
2. `src/store.tsx`: the serialized cloud-write promise now awaits `saveCloudState` without returning its `AppData` result, preserving the `Promise<void>` type required by `cloudWriteChainRef`.

After extracting this archive, copy your existing `.env.local` into the project root (it is intentionally not included), then run:

```powershell
npm ci
npm run typecheck
npm run build
```

Do not deploy until both the typecheck and production build succeed.


## Additional v1.4.2 finish-handler fix

`src/App.tsx` `StudyPage` now reads `saveNow` and `isRegistered` from `useAppStore()` and calls those context values directly. The finish handler no longer references an out-of-scope `store` variable. This fixes the `TS2552: Cannot find name 'store'` errors at the finish handler.
