import { describe, expect, it, vi } from 'vitest';
import type { DataProvider } from 'ra-core';
import {
  addRealtimeMethods,
  getRealtimeClient,
  getSocketId,
  parseTopic,
  presenceChannel,
  recordTopic,
  resourceTopic,
  toPusherChannel,
  CLIENT_LIVE_EVENT,
  LIVE_EVENT,
} from '../src/index.js';
import { FakePusher } from './fake-pusher.js';

const base = (): DataProvider =>
  ({
    getList: vi.fn(async () => ({ data: [], total: 0 })),
    getOne: vi.fn(async (_r: string, p: any) => ({ data: { id: p.id } })),
    getMany: vi.fn(async () => ({ data: [] })),
    getManyReference: vi.fn(async () => ({ data: [], total: 0 })),
    create: vi.fn(async (_r: string, p: any) => ({ data: { ...p.data, id: 7 } })),
    update: vi.fn(async (_r: string, p: any) => ({ data: { ...p.data, id: p.id } })),
    updateMany: vi.fn(async (_r: string, p: any) => ({ data: p.ids })),
    delete: vi.fn(async (_r: string, p: any) => ({ data: { id: p.id } })),
    deleteMany: vi.fn(async (_r: string, p: any) => ({ data: p.ids })),
  }) as unknown as DataProvider;

const event = (topic: string, type: string, ids?: unknown[]) => ({
  topic,
  type,
  payload: ids ? { ids } : {},
  date: '2026-12-02T00:00:00.000Z',
});

describe('topics and channels', () => {
  it('maps topics to Pusher channel names', () => {
    expect(resourceTopic('posts')).toBe('resource/posts');
    expect(recordTopic('posts', 12)).toBe('resource/posts/12');
    expect(parseTopic('resource/posts/12')).toEqual({ resource: 'posts', id: '12' });
    expect(parseTopic('resource/posts')).toEqual({ resource: 'posts' });
    expect(parseTopic('my/topic')).toEqual({});
    expect(toPusherChannel('resource/posts')).toBe('resource.posts');
    expect(toPusherChannel('resource/posts/12', { channelPrefix: 'private-' })).toBe('private-resource.posts');
    expect(toPusherChannel('resource/posts', { channel: (t) => `private-acme.${t.replace('/', '.')}` })).toBe(
      'private-acme.resource.posts',
    );
    expect(toPusherChannel('my topic/x')).toBe('my.topic.x');
  });

  it('builds presence channel names that are always valid', () => {
    expect(presenceChannel('posts', 12)).toBe('presence-ra.posts.12');
    expect(presenceChannel('posts', 'a b/c')).toBe('presence-ra.posts.a=20b=2Fc');
    expect(presenceChannel('posts', 1, { presencePrefix: 'acme.' })).toBe('presence-acme.ra.posts.1');
  });
});

describe('addRealtimeMethods', () => {
  it('keeps the original methods, including prototype ones', async () => {
    class Api {
      async getOne(_r: string, p: any) {
        return { data: { id: p.id, from: 'class' } };
      }
    }
    const dp = addRealtimeMethods(new Api() as unknown as DataProvider, new FakePusher());
    await expect(dp.getOne('posts', { id: 1 })).resolves.toEqual({ data: { id: 1, from: 'class' } });
    expect(typeof dp.subscribe).toBe('function');
  });

  it('rejects a missing pusher client', () => {
    expect(() => addRealtimeMethods(base(), undefined as any)).toThrow(/pusher-js client/);
  });

  it('delivers resource events from the backend and from browsers', async () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher);
    const callback = vi.fn();
    await dp.subscribe('resource/posts', callback);
    const channel = pusher.channel('resource.posts')!;
    channel.emit(LIVE_EVENT, event('resource/posts', 'created', [3]));
    channel.emit(CLIENT_LIVE_EVENT, JSON.stringify(event('resource/posts', 'deleted', [4])));
    channel.emit(LIVE_EVENT, event('resource/comments', 'created', [1]));
    channel.emit(LIVE_EVENT, '{not json');
    expect(callback).toHaveBeenCalledTimes(2);
    const first = callback.mock.calls[0][0];
    expect(first.type).toBe('created');
    expect(first.payload.ids).toEqual([3]);
    expect(first.date).toBeInstanceOf(Date);
  });

  it('filters record topics by id on the shared resource channel', async () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher);
    const one = vi.fn();
    const list = vi.fn();
    await dp.subscribe('resource/posts/12', one);
    await dp.subscribe('resource/posts', list);
    expect(pusher.subscribes).toEqual(['resource.posts']);
    const channel = pusher.channel('resource.posts')!;
    channel.emit(LIVE_EVENT, event('resource/posts', 'updated', [12, 13]));
    channel.emit(LIVE_EVENT, event('resource/posts', 'updated', [99]));
    channel.emit(LIVE_EVENT, event('resource/posts', 'created', [12]));
    channel.emit(LIVE_EVENT, event('resource/posts/12', 'updated'));
    expect(one).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(4);
  });

  it('unsubscribes and releases the channel only when nobody uses it', async () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher);
    const a = vi.fn();
    const b = vi.fn();
    await dp.subscribe('resource/posts', a);
    await dp.subscribe('resource/posts/1', b);
    await dp.unsubscribe('resource/posts', a);
    expect(pusher.unsubscribes).toEqual([]);
    pusher.channel('resource.posts')!.emit(LIVE_EVENT, event('resource/posts', 'updated', [1]));
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    await dp.unsubscribe('resource/posts/1', b);
    expect(pusher.unsubscribes).toEqual(['resource.posts']);
  });

  it('passes an unsubscribe function to the callback', async () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher);
    const callback = vi.fn((_e, unsubscribe: () => void) => unsubscribe());
    await dp.subscribe('resource/posts', callback);
    const channel = pusher.channel('resource.posts')!;
    channel.emit(LIVE_EVENT, event('resource/posts', 'updated', [1]));
    channel.emit(LIVE_EVENT, event('resource/posts', 'updated', [1]));
    expect(callback).toHaveBeenCalledTimes(1);
    expect(pusher.unsubscribes).toEqual(['resource.posts']);
  });

  it('never unsubscribes a channel the app opened itself', async () => {
    const pusher = new FakePusher();
    pusher.subscribe('resource.posts');
    const dp = addRealtimeMethods(base(), pusher);
    const callback = vi.fn();
    await dp.subscribe('resource/posts', callback);
    await dp.unsubscribe('resource/posts', callback);
    expect(pusher.unsubscribes).toEqual([]);
  });

  it('publishes client events on private channels once subscribed', async () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher, { channelPrefix: 'private-' });
    const sent = dp.publish('resource/posts', { type: 'updated', payload: { ids: [1] } });
    const channel = pusher.channel('private-resource.posts')!;
    channel.succeed();
    await sent;
    expect(channel.triggered).toHaveLength(1);
    expect(channel.triggered[0].event).toBe(CLIENT_LIVE_EVENT);
    expect(channel.triggered[0].data).toMatchObject({ topic: 'resource/posts', type: 'updated', payload: { ids: [1] } });
    expect(pusher.unsubscribes).toEqual(['private-resource.posts']);
  });

  it('rejects publish when the private channel cannot be joined', async () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher, { channelPrefix: 'private-' });
    const sent = dp.publish('resource/posts', { type: 'updated' });
    pusher.channel('private-resource.posts')!.emit('pusher:subscription_error', { status: 403 });
    await expect(sent).rejects.toThrow(/could not subscribe/);
  });

  it('warns instead of publishing on public channels', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher);
    await dp.publish('resource/posts', { type: 'updated' });
    expect(pusher.subscribes).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('private- or presence-'));
    warn.mockRestore();
  });

  it('publishes through a function or not at all', async () => {
    const pusher = new FakePusher();
    const send = vi.fn();
    await addRealtimeMethods(base(), pusher, { publish: send }).publish('resource/posts', { type: 'deleted', payload: { ids: [2] } });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ topic: 'resource/posts', type: 'deleted' }), 'resource.posts');
    await addRealtimeMethods(base(), pusher, { publish: false }).publish('resource/posts', { type: 'deleted' });
    expect(pusher.subscribes).toEqual([]);
  });

  it('announces mutations when publishOnMutation is on', async () => {
    const pusher = new FakePusher();
    const send = vi.fn();
    const dp = addRealtimeMethods(base(), pusher, { publish: send, publishOnMutation: true });
    await dp.create('posts', { data: { title: 'x' } });
    await dp.update('posts', { id: 2, data: {}, previousData: { id: 2 } });
    await dp.updateMany('posts', { ids: [3, 4], data: {} });
    await dp.delete('posts', { id: 5, previousData: { id: 5 } });
    await dp.deleteMany('posts', { ids: [6] });
    await new Promise((r) => setTimeout(r, 0));
    expect(send.mock.calls.map(([e]) => [e.type, e.payload.ids])).toEqual([
      ['created', [7]],
      ['updated', [2]],
      ['updated', [3, 4]],
      ['deleted', [5]],
      ['deleted', [6]],
    ]);
  });

  it('does not announce mutations by default', async () => {
    const pusher = new FakePusher();
    const send = vi.fn();
    const dp = addRealtimeMethods(base(), pusher, { publish: send });
    await dp.create('posts', { data: {} });
    expect(send).not.toHaveBeenCalled();
  });

  it('exposes the client and socket id', () => {
    const pusher = new FakePusher();
    const dp = addRealtimeMethods(base(), pusher, { presencePrefix: 'x.' });
    expect(getRealtimeClient(dp)?.pusher).toBe(pusher);
    expect(getRealtimeClient(dp)?.options.presencePrefix).toBe('x.');
    expect(getRealtimeClient(base())).toBeUndefined();
    expect(Object.keys(dp)).not.toContain('pusher');
    expect(getSocketId(pusher)).toBe('123.456');
  });
});
