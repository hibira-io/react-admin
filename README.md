# @hibira-io/react-admin

[![npm](https://img.shields.io/npm/v/@hibira-io/react-admin)](https://www.npmjs.com/package/@hibira-io/react-admin)
[![ci](https://github.com/hibira-io/react-admin/actions/workflows/ci.yml/badge.svg)](https://github.com/hibira-io/react-admin/actions/workflows/ci.yml)

Realtime for [react-admin](https://marmelab.com/react-admin/), free and MIT licensed. Lists and records update by themselves when a teammate changes the data, you see who else has a record open, and only one person at a time can edit it. It runs over [pusher-js](https://github.com/pusher/pusher-js) on [Hibira](https://hibira.io) or any Pusher-compatible server.

![Two people open the same order: the first can edit, the second sees who is editing and gets a read-only form](https://raw.githubusercontent.com/hibira-io/react-admin/main/.github/hero.png)

Works with react-admin 5 on React 18 and 19, with any data provider, and in headless `ra-core` apps (the components are plain HTML with inline styles, so they fit any theme, light or dark).

```sh
npm install @hibira-io/react-admin pusher-js
# on your backend
npm install pusher
```

## Features

### Live lists and records

Put `<LiveRefresh />` in a `<List>` and the list refetches when anyone creates, updates or deletes a record, whether the change came from another admin, your API, a job or a webhook. Records, references and dashboards on the same resource refresh too, and a burst of changes costs a single refetch.

![Aiko saves an order as Paid and the list in Lin's window updates without a reload](https://raw.githubusercontent.com/hibira-io/react-admin/main/.github/live-list.png)

```tsx
<List>
  <LiveRefresh />
  <DataTable>{/* ... */}</DataTable>
</List>
```

### Who's viewing

`<RecordViewers />` shows the avatars of everyone else who has the record open, with their names on hover. It appears when someone joins and disappears when they leave.

![Also here: two avatars in the edit page toolbar](https://raw.githubusercontent.com/hibira-io/react-admin/main/.github/viewers-close.png)

```tsx
<Edit actions={<TopToolbar><RecordViewers /><ListButton /></TopToolbar>}>
```

### Edit locks

Wrap a form in `<RecordLockGuard>`. The first person to open the record can edit it; everyone after them sees who is editing and gets a read-only form, so two people never overwrite each other. When the editor leaves or closes the tab, the next person in line can edit right away. There is no lock table and no cleanup job: the lock lives in the record's presence channel.

![A read-only form with the notice "Lin Wei is editing this record", in dark mode](https://raw.githubusercontent.com/hibira-io/react-admin/main/.github/lock-sam-dark.png)

```tsx
<Edit>
  <LiveRecord />
  <RecordLockGuard>
    <SimpleForm>{/* ... */}</SimpleForm>
  </RecordLockGuard>
</Edit>
```

### Change warnings

`<LiveRecord />` watches the record you are editing. When someone else saves it, for example a script or a teammate without locks, a notice offers to reload instead of letting you overwrite their change. If someone deletes it, you are told and taken back to the list. Locked forms skip the notice and simply show the latest data.

![A notice at the bottom of an edit form: Someone else just saved this record. Reload](https://raw.githubusercontent.com/hibira-io/react-admin/main/.github/updated-notice.png)

On a show page, `<LiveRecord onUpdated="refresh" />` reloads without asking.

### New-record badges

`<NewRecordsBadge resource="orders" />` in a menu item counts orders created since you last looked at the list, and resets while the list is on screen.

![A red badge with 1 next to Orders in the menu](https://raw.githubusercontent.com/hibira-io/react-admin/main/.github/badge-close.png)

```tsx
<Menu.Item to="/orders" primaryText={<>Orders <NewRecordsBadge resource="orders" /></>} />
```

### Hooks and dataProvider methods

For anything else, `useSubscribe`, `useSubscribeToRecord`, `useSubscribeToRecordList`, `useRecordViewers` and `useRecordLock` give you the events and presence state, and the dataProvider gets `subscribe`, `unsubscribe` and `publish` with react-admin's topic names (`resource/posts`, `resource/posts/123`). See [Hooks](#hooks).

## Setup

### Client

Wrap your dataProvider:

```tsx
import { Admin, Resource } from 'react-admin';
import Pusher from 'pusher-js';
import simpleRestProvider from 'ra-data-simple-rest';
import { addRealtimeMethods } from '@hibira-io/react-admin';

const pusher = new Pusher(import.meta.env.VITE_HIBIRA_KEY, {
  cluster: 'hkg',
  wsHost: 'ws.hibira.io', // the host shown on your app page
  forceTLS: true,
  channelAuthorization: { endpoint: '/api/hibira/auth', transport: 'ajax' },
});

const dataProvider = addRealtimeMethods(simpleRestProvider('/api'), pusher, { channelPrefix: 'private-' });

export const App = () => (
  <Admin dataProvider={dataProvider}>
    <Resource name="orders" list={OrderList} edit={OrderEdit} />
  </Admin>
);
```

Then add the components where you want them (a full list and edit page):

```tsx
import { Edit, List, DataTable, SimpleForm, TextInput, TopToolbar, ListButton } from 'react-admin';
import { LiveRecord, LiveRefresh, RecordLockGuard, RecordViewers } from '@hibira-io/react-admin';

export const OrderList = () => (
  <List>
    <LiveRefresh />
    <DataTable>{/* ... */}</DataTable>
  </List>
);

export const OrderEdit = () => (
  <Edit
    actions={
      <TopToolbar>
        <RecordViewers />
        <ListButton />
      </TopToolbar>
    }
  >
    <LiveRecord />
    <RecordLockGuard>
      <SimpleForm>
        <TextInput source="customer" />
        {/* ... */}
      </SimpleForm>
    </RecordLockGuard>
  </Edit>
);
```

All components read the resource and record from react-admin's contexts. Pass `resource` and `id` to use them elsewhere, for example `<LiveRefresh resource="orders" />` on a dashboard.

## Sending events

### From your backend (recommended)

Your API knows about every change, including ones from jobs, webhooks and other apps. Send an event after saving:

```ts
import Pusher from 'pusher';
import { publishResourceEvent } from '@hibira-io/react-admin/server';

const pusher = new Pusher({
  appId: process.env.HIBIRA_APP_ID!,
  key: process.env.HIBIRA_KEY!,
  secret: process.env.HIBIRA_SECRET!,
  host: 'ws.hibira.io',
  useTLS: true,
});

// after updating order 42
await publishResourceEvent(
  pusher,
  { resource: 'orders', type: 'updated', ids: [42] },
  { channelPrefix: 'private-', socketId: req.headers['x-socket-id'] },
);
```

`type` is `'created'`, `'updated'`, `'deleted'` or your own. `publishResourceEvents(pusher, events, options)` sends many, 10 per request.

`socketId` leaves out the tab that made the change, since react-admin already updated it. Send it from the browser with your httpClient:

```ts
import { fetchUtils } from 'react-admin';
import { getSocketId } from '@hibira-io/react-admin';

const httpClient = (url: string, options: fetchUtils.Options = {}) => {
  const headers = new Headers(options.headers ?? { Accept: 'application/json' });
  const socketId = getSocketId(pusher);
  if (socketId) headers.set('X-Socket-Id', socketId);
  return fetchUtils.fetchJson(url, { ...options, headers });
};
const dataProvider = addRealtimeMethods(simpleRestProvider('/api', httpClient), pusher, { channelPrefix: 'private-' });
```

### From the browser

With `publishOnMutation: true`, every successful `create`, `update`, `updateMany`, `delete` and `deleteMany` sends an event as a Pusher [client event](https://pusher.com/docs/channels/using_channels/events/#triggering-client-events). No backend code, but:

- the channel must be private (`channelPrefix: 'private-'`),
- client events must be on for the app (Hibira console → your app → Settings),
- only changes made in react-admin are sent.

`publish: (event, channel) => fetch('/api/live', { method: 'POST', body: JSON.stringify(event) })` hands events to your own code instead, and `publish: false` turns browser publishing off.

### From Laravel or another backend

Send the event `react-admin` to the channel `private-resource.<resource>` with this JSON body:

```json
{ "topic": "resource/orders", "type": "updated", "payload": { "ids": [42] }, "date": "2026-12-02T08:00:00.000Z" }
```

## Channel auth, who's viewing and locks

pusher-js asks `channelAuthorization.endpoint` to sign private and presence channels. `authorizeChannel()` signs both, and for presence channels adds the user's id, name and avatar plus the time they joined:

```ts
// app/api/hibira/auth/route.ts (Next.js)
import { authorizeChannel } from '@hibira-io/react-admin/server';

export async function POST(req: Request) {
  const user = await getUser(req); // your session check: { id, fullName, avatar }
  if (!user) return new Response('Unauthorized', { status: 401 });
  const form = await req.formData();
  return Response.json(authorizeChannel(pusher, String(form.get('socket_id')), String(form.get('channel_name')), user));
}
```

Each record has its own presence channel, `presence-ra.<resource>.<id>`. The lock goes to whoever joined first. Nothing is stored: when the holder leaves the page or closes the tab, the next person in line gets the form right away (after a lost connection, as soon as the server notices). If presence is unavailable (for example the auth endpoint refuses), nothing is locked and the app keeps working.

People who are locked out still see the latest data: with `<LiveRecord />` on the page, their read-only form reloads by itself when the editor saves.

## Hooks

| Hook | |
| --- | --- |
| `useSubscribe(topic, callback, { enabled })` | Every event on a topic. |
| `useSubscribeToRecord(callback, resource?, id?)` | Events about one record. |
| `useSubscribeToRecordList(callback, resource?)` | Events about any record of a resource. |
| `useLiveRefresh({ resource?, debounce? })` | What `<LiveRefresh />` does. Bursts of events cost one refetch (`debounce`, 250 ms). |
| `useLiveRecord({ onUpdated?, onDeleted? })` | What `<LiveRecord />` does. `onUpdated: 'notify' \| 'refresh' \| fn`, `onDeleted: 'notify' \| 'notify-and-redirect' \| fn`. |
| `useRecordViewers({ resource?, id? })` | `{ viewers, all, me, status }`. |
| `useRecordLock({ resource?, id? })` | `{ isLocked, isMine, lockedBy, isPending, viewers }`, for example to disable one button yourself. |
| `useNewRecordsCount({ resource })` | `{ count, reset }`. |

The callback gets `(event, unsubscribe)`, with `event` shaped `{ topic, type, payload: { ids }, date }`.

## Options

| Option | Default | |
| --- | --- | --- |
| `channelPrefix` | `''` | Put before every live channel name. Use `'private-'` in production. |
| `channel` | | `(topic) => pusherChannel`, for example per tenant. Replaces the default mapping and `channelPrefix`. |
| `publish` | `'client'` | `'client'`, `false`, or `(event, pusherChannel) => unknown`. |
| `publishOnMutation` | `false` | Publish after each successful mutation. |
| `presencePrefix` | `''` | Put after `presence-` in presence channel names, for example per tenant. |

A resource and its records share one channel (`resource/orders/42` listens on `resource.orders` and keeps events whose `ids` include 42), so a list page with many records costs one subscription. Hooks on the same topic share it too.

## Translations

Messages have English defaults and these i18n keys: `hibira.live.record_updated`, `hibira.live.reload`, `hibira.live.record_deleted`, `hibira.live.also_here`, `hibira.live.locked_by` (with `%{name}`).

## Example

[`example/`](example) is a react-admin app with an orders list, edit locks, viewers and a menu badge, plus a small Node API that publishes the events and signs channels. Open it as two users (`?user=aiko` and `?user=lin`) side by side.

## Hibira

[Hibira](https://hibira.io) is a hosted Pusher-compatible realtime service with a free plan. Any Pusher-compatible server works with this package too.

## License

MIT

## 中文摘要

`@hibira-io/react-admin` 是 react-admin 的免費開源（MIT）即時套件，底層用 pusher-js 連線到 Hibira 或任何 Pusher 相容伺服器。用 `addRealtimeMethods(dataProvider, pusher, { channelPrefix: 'private-' })` 包住原本的 dataProvider 後：

- 在 `<List>` 裡放 `<LiveRefresh />`，別人新增、修改、刪除資料時列表自動更新。
- `<RecordViewers />` 顯示還有誰正在看同一筆資料。
- `<RecordLockGuard>` 包住表單：第一個打開的人可以編輯，其他人看到「某某正在編輯」且表單唯讀；對方離開或關掉分頁後自動解鎖，不需要鎖定資料表。
- `<LiveRecord />` 在別人存檔或刪除時提醒正在編輯的人，附「Reload」按鈕，不會悄悄蓋掉未儲存的內容。
- `<NewRecordsBadge resource="orders" />` 在選單上顯示新資料數量。

建議由後端在每次修改後呼叫 `publishResourceEvent()`（`@hibira-io/react-admin/server`），並帶 `socketId` 排除發起修改的分頁；頻道授權用 `authorizeChannel()`，它會替 presence 頻道加上使用者名稱與加入時間（決定誰持有編輯鎖）。也可以設 `publishOnMutation: true` 直接從瀏覽器用 client event 發送。
