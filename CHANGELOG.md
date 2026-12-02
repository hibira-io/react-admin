# Changelog

## 0.1.0

- `addRealtimeMethods(dataProvider, pusher, options)`: adds `subscribe`, `unsubscribe` and `publish` to any react-admin dataProvider, on pusher-js, for Hibira and any Pusher-compatible server. Topics use react-admin's names (`resource/posts`, `resource/posts/123`); a resource and its records share one Pusher channel, and a channel that other code opened first is never unsubscribed.
- Publishing from the browser: Pusher client events on private channels, your own function, or off. `publishOnMutation: true` announces every successful create, update, updateMany, delete and deleteMany.
- Hooks: `useSubscribe`, `useSubscribeToRecord`, `useSubscribeToRecordList`, `useLiveRefresh`, `useLiveRecord`, `useNewRecordsCount`, `useRecordViewers`, `useRecordLock`.
- Components: `<LiveRefresh />`, `<LiveRecord />`, `<RecordViewers />`, `<RecordLockGuard>`, `<NewRecordsBadge />`, `<ViewerAvatar />`.
- Edit locks over presence channels, with no lock table: the first viewer holds the lock and it passes on when they leave. Locked forms reload by themselves when the editor saves.
- `@hibira-io/react-admin/server`: `publishResourceEvent()`, `publishResourceEvents()` (10 per request, `socketId` to skip the sender) and `authorizeChannel()` (adds identity and arrival time to presence channels).
