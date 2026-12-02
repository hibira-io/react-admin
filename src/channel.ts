import type { Identifier } from 'ra-core';

/** Pusher event name for live events sent from a backend. */
export const LIVE_EVENT = 'react-admin';

/** Pusher event name for live events sent by browsers (client events must start with "client-"). */
export const CLIENT_LIVE_EVENT = 'client-react-admin';

/** A react-admin live event: the same shape react-admin's realtime hooks use. */
export interface LiveEvent<Payload = LiveEventPayload> {
  /** "resource/posts" or "resource/posts/123", or any topic of your own. */
  topic: string;
  /** "created", "updated", "deleted" or your own. */
  type: string;
  payload: Payload;
  date: Date;
}

export interface LiveEventPayload {
  ids?: Identifier[];
  [key: string]: unknown;
}

export interface ChannelOptions {
  /** Added in front of every live channel name. Use "private-" in production. */
  channelPrefix?: string;
  /** Map a topic to a Pusher channel name yourself, for example per tenant. Overrides channelPrefix. */
  channel?: (topic: string) => string;
}

const INVALID = /[^A-Za-z0-9_\-=@,.;]/g;
const RESOURCE = /^resource\/([^/]+)(?:\/(.+))?$/;

/** The topic of every event about a resource: "resource/posts". */
export function resourceTopic(resource: string): string {
  return `resource/${resource}`;
}

/** The topic of events about one record: "resource/posts/123". */
export function recordTopic(resource: string, id: Identifier): string {
  return `resource/${resource}/${id}`;
}

/** Splits "resource/posts/123" into { resource: "posts", id: "123" }. */
export function parseTopic(topic: string): { resource?: string; id?: string } {
  const match = RESOURCE.exec(topic);
  if (!match) return {};
  return match[2] === undefined ? { resource: match[1] } : { resource: match[1], id: match[2] };
}

function clean(value: string): string {
  return value.replace(INVALID, '.');
}

/**
 * The Pusher channel a topic's events travel on. Record topics share their
 * resource's channel ("resource/posts/123" → "resource.posts"), so a list and
 * the records in it cost one subscription, and events are filtered by id.
 */
export function toPusherChannel(topic: string, options: ChannelOptions = {}): string {
  const { resource } = parseTopic(topic);
  const base = resource !== undefined ? resourceTopic(resource) : topic;
  if (typeof options.channel === 'function') return options.channel(base);
  return (options.channelPrefix ?? '') + clean(base);
}

/** The presence channel of one record, used for "who's viewing" and edit locks. */
export function presenceChannel(resource: string, id: Identifier, options: { presencePrefix?: string } = {}): string {
  const encodedId = encodeURIComponent(String(id)).replace(/%/g, '=');
  return 'presence-' + (options.presencePrefix ?? '') + clean(`ra.${resource}.${encodedId}`);
}

/** A live event as JSON: the date becomes an ISO string. */
export function serializeLiveEvent(event: {
  topic: string;
  type: string;
  payload?: LiveEventPayload;
  date?: Date | string | number;
}): { topic: string; type: string; payload: LiveEventPayload; date: string } {
  const date = event.date instanceof Date ? event.date : new Date(event.date ?? Date.now());
  return { topic: event.topic, type: event.type, payload: event.payload ?? {}, date: date.toISOString() };
}
