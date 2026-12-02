import { describe, expect, it, vi } from 'vitest';
import { authorizeChannel, publishResourceEvent, publishResourceEvents } from '../src/server.js';

const fakeServer = () => ({
  trigger: vi.fn(async () => ({})),
  triggerBatch: vi.fn(async () => ({})),
  authorizeChannel: vi.fn((socketId: string, channel: string, data?: unknown) => ({ socketId, channel, data })),
});

describe('server helpers', () => {
  it('publishes one resource event', async () => {
    const pusher = fakeServer();
    const result = await publishResourceEvent(pusher, { resource: 'posts', type: 'updated', ids: [1] }, { channelPrefix: 'private-' });
    expect(result.channel).toBe('private-resource.posts');
    expect(pusher.trigger).toHaveBeenCalledWith(
      'private-resource.posts',
      'react-admin',
      expect.objectContaining({ topic: 'resource/posts', type: 'updated', payload: { ids: [1] } }),
    );
  });

  it('leaves out the tab that made the change', async () => {
    const pusher = fakeServer();
    await publishResourceEvent(pusher, { resource: 'posts', type: 'created', ids: [2] }, { socketId: '1.2' });
    expect(pusher.trigger).toHaveBeenCalledWith('resource.posts', 'react-admin', expect.anything(), { socket_id: '1.2' });
  });

  it('validates events', async () => {
    const pusher = fakeServer();
    await expect(publishResourceEvent(pusher, { type: 'updated' })).rejects.toThrow(/resource/);
    await expect(publishResourceEvent(pusher, { resource: 'posts' } as any)).rejects.toThrow(/type/);
  });

  it('batches 10 events per request', async () => {
    const pusher = fakeServer();
    const events = Array.from({ length: 23 }, (_, i) => ({ resource: 'posts', type: 'updated' as const, ids: [i] }));
    const sent = await publishResourceEvents(pusher, events, { socketId: '9.9' });
    expect(sent).toHaveLength(23);
    expect((pusher.triggerBatch.mock.calls as any[]).map(([batch]) => batch.length)).toEqual([10, 10, 3]);
    expect((pusher.triggerBatch.mock.calls as any[])[0][0][0]).toMatchObject({ channel: 'resource.posts', name: 'react-admin', socket_id: '9.9' });
  });

  it('signs private channels as they are', () => {
    const pusher = fakeServer();
    authorizeChannel(pusher, '1.1', 'private-resource.posts');
    expect(pusher.authorizeChannel).toHaveBeenCalledWith('1.1', 'private-resource.posts');
  });

  it('adds identity and arrival time to presence channels', () => {
    const pusher = fakeServer();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    authorizeChannel(pusher, '1.1', 'presence-ra.posts.1', { id: 5, fullName: 'Aiko', avatar: 'a.png', email: 'x' });
    expect(pusher.authorizeChannel).toHaveBeenCalledWith('1.1', 'presence-ra.posts.1', {
      user_id: '5',
      user_info: { since: 1000, fullName: 'Aiko', avatar: 'a.png' },
    });
    now.mockRestore();
    expect(() => authorizeChannel(pusher, '1.1', 'presence-ra.posts.1')).toThrow(/identity/);
  });
});
