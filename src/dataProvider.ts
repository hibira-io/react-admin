import type { DataProvider, Identifier } from 'ra-core';
import {
  CLIENT_LIVE_EVENT,
  LIVE_EVENT,
  parseTopic,
  resourceTopic,
  serializeLiveEvent,
  toPusherChannel,
  type ChannelOptions,
  type LiveEvent,
  type LiveEventPayload,
} from './channel.js';
import { acquire, assertPusher, release, type Listener, type PusherLike } from './pusher.js';

export type LiveEventCallback = (event: LiveEvent, unsubscribe: () => void) => void;

export type PublishFunction = (event: ReturnType<typeof serializeLiveEvent>, channel: string) => unknown;

export interface RealtimeOptions extends ChannelOptions {
  /**
   * How publish() reaches other browsers:
   * - "client" (default): a Pusher client event, on private- or presence- channels only
   * - a function: send it yourself, for example with fetch() to your backend
   * - false: never publish from the browser (your backend sends events)
   */
  publish?: 'client' | false | PublishFunction;
  /**
   * Publish created / updated / deleted events after every successful
   * create, update, updateMany, delete and deleteMany. Off by default: the
   * recommended setup sends events from your backend.
   */
  publishOnMutation?: boolean;
  /** Prefix for presence channels ("who's viewing" and locks). */
  presencePrefix?: string;
}

/** The methods this package adds to your dataProvider. */
export interface RealtimeDataProvider {
  subscribe(topic: string, callback: LiveEventCallback): Promise<{ data: null }>;
  unsubscribe(topic: string, callback: LiveEventCallback): Promise<{ data: null }>;
  publish(topic: string, event: { type: string; payload?: LiveEventPayload; date?: Date | string }): Promise<{ data: null }>;
}

export const REALTIME = Symbol.for('@hibira-io/react-admin');

export interface RealtimeClient {
  pusher: PusherLike;
  options: RealtimeOptions;
}

function reviveLiveEvent(data: unknown, fallbackTopic: string): LiveEvent {
  const event = (typeof data === 'string' ? JSON.parse(data) : data) as Partial<LiveEvent> & { date?: string };
  return {
    topic: event.topic ?? fallbackTopic,
    type: String(event.type ?? ''),
    payload: (event.payload ?? {}) as LiveEventPayload,
    date: event.date ? new Date(event.date) : new Date(),
  };
}

function matchesRecord(event: LiveEvent, id: string): boolean {
  const ids = event.payload?.ids;
  if (!Array.isArray(ids)) {
    const { id: eventId } = parseTopic(event.topic);
    return eventId === undefined || eventId === id;
  }
  return ids.some((value) => String(value) === id);
}

function matchesTopic(event: LiveEvent, topic: string): boolean {
  const wanted = parseTopic(topic);
  if (wanted.resource === undefined) return event.topic === topic;
  const got = parseTopic(event.topic);
  if (got.resource !== wanted.resource) return false;
  if (wanted.id === undefined) return true;
  if (event.type === 'created') return false;
  return matchesRecord(event, wanted.id);
}

function isClientEventChannel(name: string): boolean {
  return name.startsWith('private-') || name.startsWith('presence-');
}

/**
 * Adds realtime methods (subscribe, unsubscribe, publish) to a react-admin
 * dataProvider, on a pusher-js client connected to Hibira or any
 * Pusher-compatible server. Topics follow react-admin's convention:
 * "resource/posts" for a list, "resource/posts/123" for one record.
 */
export function addRealtimeMethods<DP extends DataProvider>(
  dataProvider: DP,
  pusher: PusherLike,
  options: RealtimeOptions = {},
): DP & RealtimeDataProvider {
  assertPusher(pusher, 'addRealtimeMethods(dataProvider, pusher)');
  const publishMode = options.publish ?? 'client';
  const subscriptions = new Map<string, Map<LiveEventCallback, { channel: string; listener: Listener }>>();
  const warned = new Set<string>();
  const warnOnce = (key: string, message: string) => {
    if (warned.has(key)) return;
    warned.add(key);
    console.warn(`[@hibira-io/react-admin] ${message}`);
  };
  const done = { data: null } as const;

  const unsubscribe = (topic: string, callback: LiveEventCallback) => {
    const byCallback = subscriptions.get(topic);
    const entry = byCallback?.get(callback);
    if (!byCallback || !entry) return;
    byCallback.delete(callback);
    if (byCallback.size === 0) subscriptions.delete(topic);
    const channel = pusher.channel(entry.channel);
    if (channel) {
      channel.unbind(LIVE_EVENT, entry.listener);
      channel.unbind(CLIENT_LIVE_EVENT, entry.listener);
    }
    release(pusher, entry.channel);
  };

  const subscribe = (topic: string, callback: LiveEventCallback) => {
    if (subscriptions.get(topic)?.has(callback)) return;
    const name = toPusherChannel(topic, options);
    const channel = acquire(pusher, name);
    const stop = () => unsubscribe(topic, callback);
    const listener: Listener = (data) => {
      let event: LiveEvent;
      try {
        event = reviveLiveEvent(data, topic);
      } catch {
        return;
      }
      if (matchesTopic(event, topic)) callback(event, stop);
    };
    channel.bind(LIVE_EVENT, listener);
    channel.bind(CLIENT_LIVE_EVENT, listener);
    let byCallback = subscriptions.get(topic);
    if (!byCallback) subscriptions.set(topic, (byCallback = new Map()));
    byCallback.set(callback, { channel: name, listener });
  };

  const publish = async (topic: string, event: { type: string; payload?: LiveEventPayload; date?: Date | string }) => {
    if (publishMode === false) return;
    const name = toPusherChannel(topic, options);
    const data = serializeLiveEvent({ ...event, topic });
    if (typeof publishMode === 'function') {
      await publishMode(data, name);
      return;
    }
    if (!isClientEventChannel(name)) {
      warnOnce(
        `public:${name}`,
        `not publishing to "${name}": browsers can only send events on private- or presence- channels. ` +
          "Set channelPrefix: 'private-', pass publish: (event, channel) => fetch(...) to send through your backend, " +
          'or publish: false if your backend already sends events.',
      );
      return;
    }
    const channel = acquire(pusher, name);
    await new Promise<void>((resolve, reject) => {
      const send = () => {
        try {
          channel.trigger(CLIENT_LIVE_EVENT, data);
          resolve();
        } catch (error) {
          reject(error);
        } finally {
          release(pusher, name);
        }
      };
      if (channel.subscribed) return send();
      const cleanup = () => {
        channel.unbind('pusher:subscription_succeeded', onSucceeded);
        channel.unbind('pusher:subscription_error', onError);
      };
      const onSucceeded = () => {
        cleanup();
        send();
      };
      const onError = (status: unknown) => {
        cleanup();
        release(pusher, name);
        reject(new Error(`could not subscribe to "${name}" to publish (${JSON.stringify(status)})`));
      };
      channel.bind('pusher:subscription_succeeded', onSucceeded);
      channel.bind('pusher:subscription_error', onError);
    });
  };

  const realtime: RealtimeDataProvider = {
    subscribe: async (topic, callback) => {
      subscribe(topic, callback);
      return done;
    },
    unsubscribe: async (topic, callback) => {
      unsubscribe(topic, callback);
      return done;
    },
    publish: async (topic, event) => {
      await publish(topic, event);
      return done;
    },
  };

  const wrapped: Record<string, unknown> = Object.assign(Object.create(dataProvider), realtime);

  if (options.publishOnMutation) {
    const announce = (resource: string, type: string, ids: Identifier[]) => {
      publish(resourceTopic(resource), { type, payload: { ids } }).catch((error) =>
        warnOnce(`publish:${error}`, `publish failed: ${error?.message ?? error}`),
      );
    };
    const after = <A extends any[], R>(
      method: ((...args: A) => Promise<R>) | undefined,
      onDone: (args: A, result: R) => void,
    ) =>
      method &&
      (async (...args: A) => {
        const result = await method.apply(dataProvider, args);
        try {
          onDone(args, result);
        } catch {
          // never fail the mutation because of the live event
        }
        return result;
      });
    const dp = dataProvider as DataProvider;
    Object.assign(wrapped, {
      create: after(dp.create, ([resource], result: any) => announce(resource, 'created', [result?.data?.id])),
      update: after(dp.update, ([resource, params], result: any) =>
        announce(resource, 'updated', [result?.data?.id ?? params.id]),
      ),
      updateMany: after(dp.updateMany, ([resource, params], result: any) =>
        announce(resource, 'updated', result?.data ?? params.ids),
      ),
      delete: after(dp.delete, ([resource, params]) => announce(resource, 'deleted', [params.id])),
      deleteMany: after(dp.deleteMany, ([resource, params], result: any) =>
        announce(resource, 'deleted', result?.data ?? params.ids),
      ),
    });
  }

  Object.defineProperty(wrapped, REALTIME, { value: { pusher, options } satisfies RealtimeClient, enumerable: false });
  return wrapped as DP & RealtimeDataProvider;
}

/** The pusher-js client and options behind a dataProvider from addRealtimeMethods(), if any. */
export function getRealtimeClient(dataProvider: unknown): RealtimeClient | undefined {
  if (!dataProvider || typeof dataProvider !== 'object') return undefined;
  return (dataProvider as { [REALTIME]?: RealtimeClient })[REALTIME];
}

/** The socket id of this browser tab, to send with requests so your backend can leave this tab out. */
export function getSocketId(pusher: PusherLike): string | undefined {
  return pusher.connection?.socket_id;
}
