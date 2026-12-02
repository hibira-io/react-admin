import {
  LIVE_EVENT,
  resourceTopic,
  serializeLiveEvent,
  toPusherChannel,
  type ChannelOptions,
  type LiveEventPayload,
} from './channel.js';

export { LIVE_EVENT, resourceTopic, recordTopic, toPusherChannel, presenceChannel } from './channel.js';

/** The part of the `pusher` Node SDK this module uses. */
export interface PusherServerLike {
  trigger(channel: string | string[], event: string, data: unknown, params?: { socket_id?: string }): Promise<unknown>;
  triggerBatch(batch: { channel: string; name: string; data: unknown; socket_id?: string }[]): Promise<unknown>;
  authorizeChannel(socketId: string, channel: string, presenceData?: { user_id: string; user_info?: Record<string, unknown> }): unknown;
}

export interface ResourceEvent {
  /** "posts": the event goes to topic "resource/posts". */
  resource?: string;
  /** Or any topic of your own. */
  topic?: string;
  type: 'created' | 'updated' | 'deleted' | (string & {});
  /** Ids of the records that changed. */
  ids?: (string | number)[];
  payload?: LiveEventPayload;
  date?: Date | string;
}

export interface PublishOptions extends ChannelOptions {
  /** The socket id of the browser tab that made the change, to leave it out (it already has the new data). */
  socketId?: string;
}

const BATCH_LIMIT = 10;

function normalize(event: ResourceEvent) {
  if (!event || typeof event !== 'object') throw new TypeError('expected a live event object');
  const topic = event.topic ?? (event.resource !== undefined ? resourceTopic(event.resource) : undefined);
  if (!topic) throw new TypeError('a live event needs a resource ("posts") or a topic ("resource/posts")');
  if (!event.type) throw new TypeError('a live event needs a type ("created", "updated", "deleted" or your own)');
  const payload = event.payload ?? (event.ids !== undefined ? { ids: event.ids } : {});
  return serializeLiveEvent({ topic, type: event.type, payload, date: event.date });
}

/** Sends one live event from your backend. Every admin tab on the resource refreshes. */
export async function publishResourceEvent(pusher: PusherServerLike, event: ResourceEvent, options: PublishOptions = {}) {
  const data = normalize(event);
  const channel = toPusherChannel(data.topic, options);
  if (options.socketId) await pusher.trigger(channel, LIVE_EVENT, data, { socket_id: options.socketId });
  else await pusher.trigger(channel, LIVE_EVENT, data);
  return { channel, event: data };
}

/** Sends many live events, 10 per request (the Pusher batch limit). */
export async function publishResourceEvents(pusher: PusherServerLike, events: ResourceEvent[], options: PublishOptions = {}) {
  const sent = events.map((event) => {
    const data = normalize(event);
    return { channel: toPusherChannel(data.topic, options), event: data };
  });
  for (let i = 0; i < sent.length; i += BATCH_LIMIT) {
    await pusher.triggerBatch(
      sent.slice(i, i + BATCH_LIMIT).map(({ channel, event }) => ({
        channel,
        name: LIVE_EVENT,
        data: event,
        ...(options.socketId ? { socket_id: options.socketId } : {}),
      })),
    );
  }
  return sent;
}

/** The signed-in admin user, as your authProvider's getIdentity() returns it. */
export interface Identity {
  id: string | number;
  fullName?: string;
  avatar?: string;
  [key: string]: unknown;
}

/**
 * Signs a private- or presence- channel subscription. Check your own session
 * first and only call this for signed-in users. For presence channels (who's
 * viewing, edit locks) it adds the user's id, name, avatar and the time they
 * joined, which decides who holds an edit lock.
 */
export function authorizeChannel(pusher: PusherServerLike, socketId: string, channel: string, identity?: Identity) {
  if (!channel.startsWith('presence-')) return pusher.authorizeChannel(socketId, channel);
  if (!identity || identity.id === undefined || identity.id === null) {
    throw new TypeError(`authorizeChannel: presence channel "${channel}" needs the user's identity ({ id, fullName })`);
  }
  const user_info: Record<string, unknown> = { since: Date.now() };
  if (identity.fullName !== undefined) user_info.fullName = identity.fullName;
  if (identity.avatar !== undefined) user_info.avatar = identity.avatar;
  return pusher.authorizeChannel(socketId, channel, { user_id: String(identity.id), user_info });
}
