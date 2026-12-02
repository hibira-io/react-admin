// End-to-end test against a running Hibira (or Pusher-compatible) server with
// client events on for the app. Skipped unless HIBIRA_E2E_KEY is set:
//
//   HIBIRA_E2E_HOST=127.0.0.1 HIBIRA_E2E_PORT=6001 HIBIRA_E2E_TLS=0 \
//   HIBIRA_E2E_APP_ID=... HIBIRA_E2E_KEY=... HIBIRA_E2E_SECRET=... npm run test:e2e
import { afterAll, describe, expect, it } from 'vitest';
import PusherJs from 'pusher-js';
import PusherServer from 'pusher';
import type { DataProvider } from 'ra-core';
import { addRealtimeMethods, getSocketId, presenceChannel, type LiveEvent } from '../../src/index.js';
import { authorizeChannel, publishResourceEvent, type Identity } from '../../src/server.js';

const env = process.env;
const enabled = !!env.HIBIRA_E2E_KEY;
const host = env.HIBIRA_E2E_HOST ?? '127.0.0.1';
const port = Number(env.HIBIRA_E2E_PORT ?? 6001);
const tls = env.HIBIRA_E2E_TLS === '1';

const server = enabled
  ? new PusherServer({
      appId: env.HIBIRA_E2E_APP_ID!,
      key: env.HIBIRA_E2E_KEY!,
      secret: env.HIBIRA_E2E_SECRET!,
      host,
      port: String(port),
      useTLS: tls,
    })
  : (null as unknown as PusherServer);

// pusher-js's types declare a default export, but its Node build is the class itself.
const Pusher = PusherJs as unknown as (typeof import('pusher-js'))['default'];
type Client = InstanceType<typeof Pusher>;
const clients: Client[] = [];
const client = (identity?: Identity) => {
  const pusher = new Pusher(env.HIBIRA_E2E_KEY ?? 'x', {
    cluster: 'e2e',
    wsHost: host,
    wsPort: port,
    wssPort: port,
    forceTLS: tls,
    enabledTransports: ['ws'],
    channelAuthorization: {
      endpoint: '/unused',
      transport: 'ajax',
      customHandler: ({ socketId, channelName }: { socketId: string; channelName: string }, callback: (error: Error | null, data: any) => void) =>
        callback(null, authorizeChannel(server, socketId, channelName, identity) as any),
    },
  });
  clients.push(pusher);
  return pusher;
};

const connected = (pusher: Client) =>
  new Promise<void>((resolve) => {
    if (pusher.connection.state === 'connected') return resolve();
    pusher.connection.bind('connected', () => resolve());
  });

const subscribed = (pusher: Client, name: string) =>
  new Promise<void>((resolve, reject) => {
    const check = () => {
      const channel = pusher.channel(name);
      if (!channel) return setTimeout(check, 10);
      if (channel.subscribed) return resolve();
      channel.bind('pusher:subscription_succeeded', () => resolve());
      channel.bind('pusher:subscription_error', reject);
    };
    check();
  });

const until = async (check: () => boolean, ms = 5000) => {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

const empty = {} as DataProvider;

afterAll(() => clients.forEach((pusher) => pusher.disconnect()));

describe.skipIf(!enabled)('against a live server', () => {
  it('backend events reach list and record subscribers, and skip the sender', async () => {
    const a = client();
    const b = client();
    const dpA = addRealtimeMethods(empty, a as any, { channelPrefix: 'private-' });
    const dpB = addRealtimeMethods(empty, b as any, { channelPrefix: 'private-' });
    const list: LiveEvent[] = [];
    const record: LiveEvent[] = [];
    const sender: LiveEvent[] = [];
    await dpA.subscribe('resource/orders', (e) => list.push(e));
    await dpA.subscribe('resource/orders/2', (e) => record.push(e));
    await dpB.subscribe('resource/orders', (e) => sender.push(e));
    await Promise.all([subscribed(a, 'private-resource.orders'), subscribed(b, 'private-resource.orders'), connected(b)]);

    const opts = { channelPrefix: 'private-', socketId: getSocketId(b as any) };
    await publishResourceEvent(server, { resource: 'orders', type: 'updated', ids: [1] }, opts);
    await publishResourceEvent(server, { resource: 'orders', type: 'updated', ids: [2] }, opts);
    await until(() => list.length === 2);
    expect(record.map((e) => e.payload.ids)).toEqual([[2]]);
    await new Promise((r) => setTimeout(r, 300));
    expect(sender).toHaveLength(0);
  });

  it('a browser publishes to the others with client events', async () => {
    const a = client();
    const b = client();
    const dpA = addRealtimeMethods(empty, a as any, { channelPrefix: 'private-' });
    const dpB = addRealtimeMethods(empty, b as any, { channelPrefix: 'private-' });
    const got: LiveEvent[] = [];
    await dpA.subscribe('resource/tickets', (e) => got.push(e));
    await subscribed(a, 'private-resource.tickets');
    await dpB.publish('resource/tickets', { type: 'deleted', payload: { ids: [9] } });
    await until(() => got.length === 1);
    expect(got[0]).toMatchObject({ topic: 'resource/tickets', type: 'deleted', payload: { ids: [9] } });
  });

  it('presence shows who is viewing and orders them by arrival', async () => {
    const name = presenceChannel('orders', 42);
    const aiko = client({ id: 'aiko', fullName: 'Aiko Tanaka' });
    aiko.subscribe(name);
    await subscribed(aiko, name);
    await new Promise((r) => setTimeout(r, 20));
    const lin = client({ id: 'lin', fullName: 'Lin Wei' });
    lin.subscribe(name);
    await subscribed(lin, name);
    const members: any[] = [];
    (lin.channel(name) as any).members.each((m: any) => members.push(m));
    expect(members.map((m) => m.info.fullName).sort()).toEqual(['Aiko Tanaka', 'Lin Wei']);
    const first = [...members].sort((x, y) => x.info.since - y.info.since)[0];
    expect(first.id).toBe('aiko');
  });
});
