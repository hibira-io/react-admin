// The small part of the pusher-js client this package uses, so any client
// with the same API works (pusher-js, Laravel Echo's echo.connector.pusher).

export type Listener = (data?: any, metadata?: any) => void;

export interface ChannelLike {
  name?: string;
  subscribed?: boolean;
  bind(event: string, callback: Listener): unknown;
  unbind(event?: string, callback?: Listener): unknown;
  trigger(event: string, data: unknown): boolean;
  members?: MembersLike;
}

export interface MembersLike {
  me: { id: string; info?: any } | null | undefined;
  count?: number;
  each(callback: (member: { id: string; info?: any }) => void): void;
}

export interface PusherLike {
  subscribe(name: string): ChannelLike;
  unsubscribe(name: string): void;
  channel(name: string): ChannelLike | undefined | null;
  connection?: { socket_id?: string };
}

// Per client: how many of our users hold each channel, and whether we opened
// it ourselves (so we never unsubscribe a channel other code opened first).
const registries = new WeakMap<PusherLike, Map<string, { count: number; owned: boolean; channel: ChannelLike }>>();

function registry(pusher: PusherLike) {
  let reg = registries.get(pusher);
  if (!reg) registries.set(pusher, (reg = new Map()));
  return reg;
}

export function acquire(pusher: PusherLike, name: string): ChannelLike {
  const reg = registry(pusher);
  let entry = reg.get(name);
  if (!entry) {
    const owned = !pusher.channel(name);
    entry = { count: 0, owned, channel: pusher.subscribe(name) };
    reg.set(name, entry);
  }
  entry.count++;
  return entry.channel;
}

export function release(pusher: PusherLike, name: string): void {
  const reg = registry(pusher);
  const entry = reg.get(name);
  if (!entry) return;
  if (--entry.count > 0) return;
  reg.delete(name);
  if (entry.owned) pusher.unsubscribe(name);
}

export function assertPusher(pusher: unknown, where: string): asserts pusher is PusherLike {
  if (!pusher || typeof (pusher as PusherLike).subscribe !== 'function') {
    throw new TypeError(`${where}: pass a pusher-js client (new Pusher(key, options))`);
  }
}
