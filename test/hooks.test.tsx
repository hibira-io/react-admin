import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

afterEach(cleanup);
import { QueryClient } from '@tanstack/react-query';
import { CoreAdminContext, RecordContextProvider, ResourceContextProvider, useGetOne, type DataProvider } from 'ra-core';
import type { ReactNode } from 'react';
import {
  addRealtimeMethods,
  LiveRefresh,
  NewRecordsBadge,
  RecordLockGuard,
  RecordViewers,
  useLiveRecord,
  useRecordLock,
  LIVE_EVENT,
} from '../src/index.js';
import { FakePusher } from './fake-pusher.js';

function setup(overrides: Partial<DataProvider> = {}) {
  const pusher = new FakePusher();
  let title = 'first';
  const getOne = vi.fn(async (_r: string, p: any) => ({ data: { id: p.id, title } }));
  const dataProvider = addRealtimeMethods({ getOne, ...overrides } as unknown as DataProvider, pusher);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const notifications: unknown[] = [];
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <CoreAdminContext dataProvider={dataProvider} queryClient={queryClient}>
      <ResourceContextProvider value="posts">
        <RecordContextProvider value={{ id: 1 }}>{children}</RecordContextProvider>
      </ResourceContextProvider>
    </CoreAdminContext>
  );
  return { pusher, getOne, Wrapper, setTitle: (t: string) => (title = t), notifications };
}

const emit = (pusher: FakePusher, type: string, ids: unknown[]) =>
  act(() => {
    pusher.channel('resource.posts')!.emit(LIVE_EVENT, { topic: 'resource/posts', type, payload: { ids }, date: new Date().toISOString() });
  });

function Title() {
  const { data } = useGetOne('posts', { id: 1 });
  return <p>{data?.title ?? '…'}</p>;
}

describe('LiveRefresh', () => {
  it('refetches the resource after a live event', async () => {
    const { pusher, Wrapper, setTitle, getOne } = setup();
    render(
      <Wrapper>
        <LiveRefresh debounce={0} />
        <Title />
      </Wrapper>,
    );
    await screen.findByText('first');
    setTitle('second');
    await emit(pusher, 'updated', [1]);
    await screen.findByText('second');
    expect(getOne).toHaveBeenCalledTimes(2);
  });
});

describe('useLiveRecord', () => {
  it('reloads right away in refresh mode', async () => {
    const { pusher, Wrapper, setTitle } = setup();
    function Live() {
      useLiveRecord({ onUpdated: 'refresh' });
      return null;
    }
    render(
      <Wrapper>
        <Live />
        <Title />
      </Wrapper>,
    );
    await screen.findByText('first');
    setTitle('second');
    await emit(pusher, 'updated', [2]);
    expect(screen.getByText('first')).toBeTruthy();
    await emit(pusher, 'updated', [1]);
    await screen.findByText('second');
  });

  it('calls custom handlers for updates and deletes', async () => {
    const { pusher, Wrapper } = setup();
    const onUpdated = vi.fn();
    const onDeleted = vi.fn();
    function Live() {
      useLiveRecord({ onUpdated, onDeleted });
      return null;
    }
    render(
      <Wrapper>
        <Live />
      </Wrapper>,
    );
    await waitFor(() => expect(pusher.channel('resource.posts')).toBeTruthy());
    await emit(pusher, 'updated', [1]);
    await emit(pusher, 'deleted', [1]);
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});

describe('presence', () => {
  it('shows other viewers and hides yourself', async () => {
    const { pusher, Wrapper } = setup();
    render(
      <Wrapper>
        <RecordViewers />
      </Wrapper>,
    );
    await waitFor(() => expect(pusher.channel('presence-ra.posts.1')).toBeTruthy());
    const channel = pusher.channel('presence-ra.posts.1')!;
    act(() => channel.join({ id: '1', info: { fullName: 'Me Myself', since: 5 } }));
    expect(screen.queryByText('Also here')).toBeNull();
    act(() => channel.addMember({ id: '2', info: { fullName: 'Aiko Tanaka', since: 9 } }));
    expect(screen.getByText('Also here')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Aiko Tanaka' }).textContent).toBe('AT');
    act(() => channel.removeMember('2'));
    expect(screen.queryByText('Also here')).toBeNull();
  });

  it('gives the lock to whoever arrived first and passes it on', async () => {
    const { pusher, Wrapper } = setup();
    const states: ReturnType<typeof useRecordLock>[] = [];
    function Probe() {
      states.push(useRecordLock());
      return null;
    }
    render(
      <Wrapper>
        <Probe />
        <RecordLockGuard>
          <input aria-label="title" />
        </RecordLockGuard>
      </Wrapper>,
    );
    await waitFor(() => expect(pusher.channel('presence-ra.posts.1')).toBeTruthy());
    expect(states.at(-1)?.isPending).toBe(true);
    const channel = pusher.channel('presence-ra.posts.1')!;
    act(() => channel.join({ id: 'me', info: { fullName: 'Me', since: 20 } }, [{ id: 'aiko', info: { fullName: 'Aiko', since: 10 } }]));
    expect(states.at(-1)).toMatchObject({ isLocked: true, isMine: false, lockedBy: { id: 'aiko' } });
    expect(screen.getByRole('status').textContent).toContain('Aiko is editing this record');
    expect((screen.getByRole('group') as HTMLFieldSetElement).disabled).toBe(true);
    act(() => channel.removeMember('aiko'));
    expect(states.at(-1)).toMatchObject({ isLocked: false, isMine: true });
    expect(screen.queryByRole('status')).toBeNull();
    expect((screen.getByRole('group') as HTMLFieldSetElement).disabled).toBe(false);
    act(() => channel.addMember({ id: 'zed', info: { fullName: 'Zed', since: 30 } }));
    expect(states.at(-1)).toMatchObject({ isLocked: false, isMine: true });
  });

  it('reloads a locked form silently instead of asking', async () => {
    const { pusher, Wrapper, setTitle } = setup();
    function Live() {
      useLiveRecord();
      return null;
    }
    render(
      <Wrapper>
        <Live />
        <RecordLockGuard>
          <Title />
        </RecordLockGuard>
      </Wrapper>,
    );
    await screen.findByText('first');
    const channel = pusher.channel('presence-ra.posts.1')!;
    act(() => channel.join({ id: 'me', info: { since: 20 } }, [{ id: 'aiko', info: { fullName: 'Aiko', since: 10 } }]));
    setTitle('second');
    await emit(pusher, 'updated', [1]);
    await screen.findByText('second');
  });

  it('fails open when presence is refused', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { pusher, Wrapper } = setup();
    render(
      <Wrapper>
        <RecordLockGuard>
          <input aria-label="title" />
        </RecordLockGuard>
      </Wrapper>,
    );
    await waitFor(() => expect(pusher.channel('presence-ra.posts.1')).toBeTruthy());
    act(() => pusher.channel('presence-ra.posts.1')!.emit('pusher:subscription_error', { status: 403 }));
    expect((screen.getByRole('group') as HTMLFieldSetElement).disabled).toBe(false);
    warn.mockRestore();
  });

  it('leaves the presence channel on unmount', async () => {
    const { pusher, Wrapper } = setup();
    const { unmount } = render(
      <Wrapper>
        <RecordViewers />
        <RecordLockGuard>x</RecordLockGuard>
      </Wrapper>,
    );
    await waitFor(() => expect(pusher.channel('presence-ra.posts.1')).toBeTruthy());
    expect(pusher.subscribes.filter((n) => n.startsWith('presence-'))).toHaveLength(1);
    unmount();
    expect(pusher.unsubscribes).toContain('presence-ra.posts.1');
  });
});

describe('NewRecordsBadge', () => {
  it('counts records created by others and resets while the list is open', async () => {
    const { pusher, Wrapper } = setup();
    const { rerender } = render(
      <Wrapper>
        <NewRecordsBadge resource="posts" />
      </Wrapper>,
    );
    await waitFor(() => expect(pusher.channel('resource.posts')).toBeTruthy());
    await emit(pusher, 'created', [5]);
    await emit(pusher, 'created', [6, 7]);
    await emit(pusher, 'updated', [5]);
    expect(screen.getByLabelText('3 new').textContent).toBe('3');
    rerender(
      <Wrapper>
        <NewRecordsBadge resource="posts" />
        <LiveRefresh />
      </Wrapper>,
    );
    await waitFor(() => expect(screen.queryByLabelText(/new/)).toBeNull());
    await emit(pusher, 'created', [8]);
    expect(screen.queryByLabelText(/new/)).toBeNull();
  });
});
