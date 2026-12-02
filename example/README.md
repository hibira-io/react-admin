# Example: live orders in react-admin

An orders admin with a live list, "also here" avatars, edit locks, change warnings and a menu badge. `server.mjs` is a small REST API for `ra-data-simple-rest` that publishes an event after each change and signs private and presence channels.

1. Create an app in the [Hibira console](https://hibira.io) and turn on client events in its settings (only needed if you try `publishOnMutation`).
2. Install and run:

```sh
npm install
HIBIRA_APP_ID=... HIBIRA_KEY=... HIBIRA_SECRET=... npm run api
VITE_HIBIRA_KEY=... npm run dev
```

3. Open http://localhost:5173/?user=aiko and http://localhost:5173/?user=lin side by side. Edit an order in one window and watch the other.

With a local Pusher-compatible server, also set `HIBIRA_HOST=127.0.0.1 HIBIRA_PORT=6001 HIBIRA_TLS=0` for the API and `VITE_HIBIRA_HOST=127.0.0.1 VITE_HIBIRA_PORT=6001 VITE_HIBIRA_TLS=0` for Vite.

`shot.cjs` drives two browsers through the whole flow with Playwright and saves screenshots.
