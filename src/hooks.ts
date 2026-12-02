import { useCallback, useContext, useEffect, useMemo, useRef, useState, createElement } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  DataProviderContext,
  useDataProvider,
  useNotify,
  useRecordContext,
  useRedirect,
  useResourceContext,
  type Identifier,
} from 'ra-core';
import { presenceChannel, recordTopic, resourceTopic, type LiveEvent } from './channel.js';
import { getRealtimeClient, type LiveEventCallback, type RealtimeDataProvider } from './dataProvider.js';
import { acquire, release, type MembersLike } from './pusher.js';
import { useLiveTranslate } from './i18n.js';
import { RecordUpdatedNotice } from './notice.js';

const warned = new Set<string>();
function warnOnce(key: string, message: string) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[@hibira-io/react-admin] ${message}`);
}

const MISSING =
  'the dataProvider has no subscribe() method. Wrap it: addRealtimeMethods(dataProvider, pusher) from @hibira-io/react-admin.';

export interface UseSubscribeOptions {
  enabled?: boolean;
}

/**
 * Calls `callback` for every live event on `topic` while the component is
 * mounted. Topics: "resource/posts", "resource/posts/123" or your own.
 */
export function useSubscribe(
  topic: string | undefined,
  callback: LiveEventCallback | undefined,
  options: UseSubscribeOptions = {},
): void {
  const dataProvider = useDataProvider() as unknown as RealtimeDataProvider;
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const enabled = options.enabled ?? true;

  useEffect(() => {
    if (!topic || !enabled) return;
    let active = true;
    const listener: LiveEventCallback = (event, unsubscribe) => {
      if (active) callbackRef.current?.(event, unsubscribe);
    };
    try {
      dataProvider.subscribe(topic, listener).catch((error: Error) => warnOnce(`sub:${topic}`, String(error?.message)));
    } catch {
      warnOnce('missing', MISSING);
      return;
    }
    return () => {
      active = false;
      try {
        dataProvider.unsubscribe(topic, listener).catch(() => undefined);
      } catch {
        // dataProvider without realtime methods: nothing to undo
      }
    };
  }, [dataProvider, topic, enabled]);
}

/** Live events about one record. Resource and id default to the current resource and record. */
export function useSubscribeToRecord(
  callback: LiveEventCallback,
  resource?: string,
  recordId?: Identifier,
  options: UseSubscribeOptions = {},
): void {
  const currentResource = useResourceContext({ resource });
  const record = useRecordContext();
  const id = recordId ?? record?.id;
  const topic = currentResource && id !== undefined && id !== null ? recordTopic(currentResource, id) : undefined;
  useSubscribe(topic, callback, options);
}

/** Live events about any record of a resource (defaults to the current resource). */
export function useSubscribeToRecordList(
  callback: LiveEventCallback,
  resource?: string,
  options: UseSubscribeOptions = {},
): void {
  const currentResource = useResourceContext({ resource });
  useSubscribe(currentResource ? resourceTopic(currentResource) : undefined, callback, options);
}

// Which resources have a live list on screen right now, so badges of new
// records reset while someone is looking at the list.
const viewing = new Map<string, number>();
const resetListeners = new Set<(resource: string) => void>();

function startViewing(resource: string) {
  viewing.set(resource, (viewing.get(resource) ?? 0) + 1);
  for (const listener of resetListeners) listener(resource);
}

function stopViewing(resource: string) {
  const count = (viewing.get(resource) ?? 1) - 1;
  if (count <= 0) viewing.delete(resource);
  else viewing.set(resource, count);
}

export interface UseLiveRefreshOptions extends UseSubscribeOptions {
  resource?: string;
  /** Wait this many ms after the last event before refetching, so a burst of changes costs one refetch. Default 250. */
  debounce?: number;
  /** Called for every event, before the refetch. */
  onEvent?: (event: LiveEvent) => void;
}

/**
 * Refetches every query of a resource (lists, records, references) when
 * someone else creates, updates or deletes one of its records. Put it, or
 * <LiveRefresh />, inside a <List>, <Edit>, <Show> or a dashboard.
 */
export function useLiveRefresh(options: UseLiveRefreshOptions = {}): void {
  const resource = useResourceContext({ resource: options.resource });
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const delay = options.debounce ?? 250;
  const onEvent = useRef(options.onEvent);
  onEvent.current = options.onEvent;

  useEffect(() => {
    if (!resource) return;
    startViewing(resource);
    return () => {
      stopViewing(resource);
      clearTimeout(timer.current);
    };
  }, [resource]);

  useSubscribe(
    resource ? resourceTopic(resource) : undefined,
    (event) => {
      onEvent.current?.(event);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: [resource] }).catch(() => undefined);
      }, delay);
    },
    options,
  );
}

export interface UseNewRecordsCountOptions extends UseSubscribeOptions {
  resource: string;
}

/**
 * Counts records created by others since the component mounted, for a badge
 * in the menu. Resets to 0 while a <LiveRefresh /> for the resource is on
 * screen, or when you call reset().
 */
export function useNewRecordsCount(options: UseNewRecordsCountOptions): { count: number; reset: () => void } {
  const { resource } = options;
  const [count, setCount] = useState(0);
  useEffect(() => {
    const listener = (reset: string) => {
      if (reset === resource) setCount(0);
    };
    resetListeners.add(listener);
    return () => {
      resetListeners.delete(listener);
    };
  }, [resource]);
  useSubscribe(
    resourceTopic(resource),
    (event) => {
      if (event.type === 'created' && !viewing.get(resource)) setCount((value) => value + (event.payload.ids?.length || 1));
    },
    options,
  );
  const reset = useCallback(() => setCount(0), []);
  return { count, reset };
}

// Records whose edit form is locked on this page: nothing can be unsaved, so
// a change by someone else reloads silently instead of asking.
const lockedRecords = new Map<string, number>();
const lockKey = (resource: string, id: Identifier) => `${resource}\u0000${id}`;

export function markRecordLocked(resource: string, id: Identifier): () => void {
  const key = lockKey(resource, id);
  lockedRecords.set(key, (lockedRecords.get(key) ?? 0) + 1);
  return () => {
    const count = (lockedRecords.get(key) ?? 1) - 1;
    if (count <= 0) lockedRecords.delete(key);
    else lockedRecords.set(key, count);
  };
}

export interface UseLiveRecordOptions extends UseSubscribeOptions {
  resource?: string;
  id?: Identifier;
  /**
   * What happens when someone else updates the record:
   * - "notify" (default, for edit forms): a notification with a Reload button, so unsaved changes are not lost
   * - "refresh" (for show pages): reload the record right away
   */
  onUpdated?: 'notify' | 'refresh' | ((event: LiveEvent) => void);
  /** What happens when someone else deletes the record. Default "notify-and-redirect" back to the list. */
  onDeleted?: 'notify' | 'notify-and-redirect' | ((event: LiveEvent) => void);
}

/** Keeps one record fresh while it is on screen, and tells the user when someone else changed or deleted it. */
export function useLiveRecord(options: UseLiveRecordOptions = {}): void {
  const resource = useResourceContext({ resource: options.resource });
  const record = useRecordContext();
  const id = options.id ?? record?.id;
  const queryClient = useQueryClient();
  const notify = useNotify();
  const redirect = useRedirect();
  const translate = useLiveTranslate();
  const onUpdated = options.onUpdated ?? 'notify';
  const onDeleted = options.onDeleted ?? 'notify-and-redirect';

  const reload = useCallback(() => {
    if (!resource) return;
    queryClient.invalidateQueries({ queryKey: [resource] }).catch(() => undefined);
  }, [queryClient, resource]);

  useSubscribeToRecord(
    (event) => {
      if (event.type === 'updated') {
        if (typeof onUpdated === 'function') return onUpdated(event);
        if (onUpdated === 'refresh') return reload();
        if (resource && id !== undefined && id !== null && lockedRecords.has(lockKey(resource, id))) return reload();
        const message = translate('hibira.live.record_updated', 'Someone else just saved this record.');
        const action = translate('hibira.live.reload', 'Reload');
        notify(createElement(RecordUpdatedNotice, { message, action, onReload: reload }), {
          type: 'warning',
          autoHideDuration: null,
        });
        return;
      }
      if (event.type === 'deleted') {
        if (typeof onDeleted === 'function') return onDeleted(event);
        notify(translate('hibira.live.record_deleted', 'Someone else deleted this record.'), { type: 'error' });
        if (onDeleted === 'notify-and-redirect' && resource) redirect('list', resource);
      }
    },
    resource,
    id,
    options,
  );
}

export interface Viewer {
  id: string;
  fullName?: string;
  avatar?: string;
  /** When the viewer opened the record (ms since epoch), set by the server helper. */
  since?: number;
  info: Record<string, unknown>;
}

export interface UseRecordViewersOptions {
  resource?: string;
  id?: Identifier;
  enabled?: boolean;
}

export interface RecordViewersState {
  /** Everyone else on this record right now. */
  viewers: Viewer[];
  /** Everyone, including you. */
  all: Viewer[];
  me?: Viewer;
  status: 'idle' | 'connecting' | 'subscribed' | 'error';
}

function toViewer(member: { id: string; info?: any }): Viewer {
  const info = (member.info && typeof member.info === 'object' ? member.info : {}) as Record<string, unknown>;
  const name = info.fullName ?? info.name;
  return {
    id: String(member.id),
    fullName: typeof name === 'string' ? name : undefined,
    avatar: typeof info.avatar === 'string' ? info.avatar : undefined,
    since: typeof info.since === 'number' ? info.since : undefined,
    info,
  };
}

function readMembers(members: MembersLike | undefined): Pick<RecordViewersState, 'all' | 'me'> {
  const all: Viewer[] = [];
  members?.each((member) => all.push(toViewer(member)));
  return { all, me: members?.me ? toViewer(members.me) : undefined };
}

const IDLE: RecordViewersState = { viewers: [], all: [], status: 'idle' };

/**
 * Who else has this record open, over a Pusher presence channel. Needs a
 * channel auth endpoint that signs presence channels with the user's id and
 * name (authorizeChannel() from @hibira-io/react-admin/server does this).
 */
export function useRecordViewers(options: UseRecordViewersOptions = {}): RecordViewersState {
  const resource = useResourceContext({ resource: options.resource });
  const record = useRecordContext();
  const id = options.id ?? record?.id;
  const client = getRealtimeClient(useContext(DataProviderContext));
  const enabled = options.enabled ?? true;
  const [state, setState] = useState<RecordViewersState>(IDLE);

  const name =
    client && resource && id !== undefined && id !== null
      ? presenceChannel(resource, id, { presencePrefix: client.options.presencePrefix })
      : undefined;

  useEffect(() => {
    if (!client) warnOnce('presence-missing', MISSING);
    if (!client || !name || !enabled) {
      setState(IDLE);
      return;
    }
    const { pusher } = client;
    const channel = acquire(pusher, name);
    const sync = () => {
      const { all, me } = readMembers(channel.members);
      setState({ all, me, viewers: all.filter((viewer) => viewer.id !== me?.id), status: 'subscribed' });
    };
    const onError = (status: unknown) => {
      warnOnce(`presence:${name}`, `could not join "${name}" (${JSON.stringify(status)}). Is your auth endpoint signing presence channels?`);
      setState({ ...IDLE, status: 'error' });
    };
    setState({ ...IDLE, status: 'connecting' });
    channel.bind('pusher:subscription_succeeded', sync);
    channel.bind('pusher:member_added', sync);
    channel.bind('pusher:member_removed', sync);
    channel.bind('pusher:subscription_error', onError);
    if (channel.subscribed && channel.members?.me) sync();
    return () => {
      channel.unbind('pusher:subscription_succeeded', sync);
      channel.unbind('pusher:member_added', sync);
      channel.unbind('pusher:member_removed', sync);
      channel.unbind('pusher:subscription_error', onError);
      release(pusher, name);
    };
  }, [client, name, enabled]);

  return state;
}

export interface RecordLockState {
  /** Someone else is editing: keep this form read-only. */
  isLocked: boolean;
  /** You hold the lock. */
  isMine: boolean;
  /** Who holds the lock when it is not you. */
  lockedBy?: Viewer;
  /** Still joining the record's presence channel. */
  isPending: boolean;
  viewers: Viewer[];
}

function byArrival(a: Viewer, b: Viewer) {
  const since = (a.since ?? Number.MAX_SAFE_INTEGER) - (b.since ?? Number.MAX_SAFE_INTEGER);
  return since !== 0 ? since : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * An edit lock with no lock table: the first person to open the record holds
 * it, everyone after them sees it as locked, and it passes on as soon as the
 * holder leaves or closes the tab. If presence is unavailable, nothing is
 * locked.
 */
export function useRecordLock(options: UseRecordViewersOptions = {}): RecordLockState {
  const { all, me, viewers, status } = useRecordViewers(options);
  const resource = useResourceContext({ resource: options.resource });
  const record = useRecordContext();
  const id = options.id ?? record?.id;
  const state = useMemo(() => {
    const holder = status === 'subscribed' ? [...all].sort(byArrival)[0] : undefined;
    const isMine = !!holder && !!me && holder.id === me.id;
    const isLocked = !!holder && !isMine;
    return {
      isLocked,
      isMine,
      lockedBy: isLocked ? holder : undefined,
      isPending: status === 'connecting',
      viewers,
    };
  }, [all, me, viewers, status]);
  useEffect(() => {
    if (!state.isLocked || !resource || id === undefined || id === null) return;
    return markRecordLocked(resource, id);
  }, [state.isLocked, resource, id]);
  return state;
}
