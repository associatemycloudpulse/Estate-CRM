import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/store/toast.store';
import { DASHBOARD_REFRESH_DELAY_MS, RECONNECT_MIN_DELAY_MS, bindRealtime, bindReconnect } from '@/lib/realtime/useRealtime';

/** A minimal socket: handlers by event name, and a way to "receive" an event. */
function fakeSocket() {
  const handlers = new Map();
  return {
    on: (event, fn) => handlers.set(event, fn),
    off: (event) => handlers.delete(event),
    receive: (event, payload) => handlers.get(event)?.(payload),
    has: (event) => handlers.has(event),
  };
}

let client;
let invalidated;

beforeEach(() => {
  vi.useFakeTimers();
  client = new QueryClient();
  invalidated = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation(({ queryKey }) => {
    invalidated.push(queryKey[0]);
    return Promise.resolve();
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('bindRealtime', () => {
  it('refreshes the dashboard when the server says it changed', () => {
    const socket = fakeSocket();
    bindRealtime(socket, client);
    socket.receive('dashboard:changed', { reason: 'lead_created' });
    expect(invalidated).toEqual([]); // waits a moment so a burst is one refetch
    vi.advanceTimersByTime(DASHBOARD_REFRESH_DELAY_MS);
    expect(invalidated).toEqual(['dashboard']);
  });

  it('turns a burst of signals into a single refresh', () => {
    const socket = fakeSocket();
    bindRealtime(socket, client);
    for (const reason of ['lead_created', 'lead_assigned', 'followup_completed']) {
      socket.receive('dashboard:changed', { reason });
      vi.advanceTimersByTime(DASHBOARD_REFRESH_DELAY_MS - 100);
    }
    expect(invalidated).toEqual([]);
    vi.advanceTimersByTime(DASHBOARD_REFRESH_DELAY_MS);
    expect(invalidated).toEqual(['dashboard']);
  });

  it('no longer refreshes the dashboard for every company-wide lead event', () => {
    const socket = fakeSocket();
    bindRealtime(socket, client);
    socket.receive('lead:changed', { id: 'l1', type: 'note' });
    vi.advanceTimersByTime(DASHBOARD_REFRESH_DELAY_MS * 2);
    expect(invalidated).not.toContain('dashboard');
    expect(invalidated).toEqual(expect.arrayContaining(['leads', 'follow-ups', 'bookings']));
  });

  it('refreshes notifications and conversations as before', () => {
    const socket = fakeSocket();
    bindRealtime(socket, client);
    socket.receive('notification');
    socket.receive('communication:changed');
    expect(invalidated).toEqual(['notifications', 'communications']);
  });

  it('refreshes the source lists when a lead source changes', () => {
    const socket = fakeSocket();
    bindRealtime(socket, client);
    socket.receive('lead-sources:changed', {});
    expect(client.invalidateQueries.mock.calls.map(([filters]) => filters.queryKey)).toEqual([
      ['settings', 'lookups'],
      ['settings', 'sources'],
    ]);
  });

  it('shows a new notification as a popup and refreshes the screen it is about', () => {
    useToastStore.getState().clear();
    const socket = fakeSocket();
    bindRealtime(socket, client);
    socket.receive('notification', { type: 'followup_assigned', title: 'New follow-up: Call Rahul' });
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['New follow-up: Call Rahul']);
    expect(invalidated).toEqual(['notifications', 'follow-ups']);
  });

  it('stops listening, and cancels a pending refresh, when unbound', () => {
    const socket = fakeSocket();
    const unbind = bindRealtime(socket, client);
    socket.receive('dashboard:changed', {});
    unbind();
    vi.advanceTimersByTime(DASHBOARD_REFRESH_DELAY_MS * 2);
    expect(invalidated).toEqual([]);
    for (const event of ['dashboard:changed', 'lead:changed', 'notification', 'communication:changed', 'lead-sources:changed']) expect(socket.has(event)).toBe(false);
  });
});

describe('bindRealtime: access changes', () => {
  it('re-reads permissions when the Super Admin changes this person\'s access, and ignores other notifications', async () => {
    const { refreshAccess } = await import('@/lib/auth/session');
    const spy = vi.spyOn(await import('@/lib/auth/session'), 'refreshAccess').mockResolvedValue(undefined);
    const socket = fakeSocket();
    bindRealtime(socket, client);
    socket.receive('notification', { type: 'lead_assigned' });
    expect(spy).not.toHaveBeenCalled();
    socket.receive('notification', { type: 'access_changed' });
    expect(spy).toHaveBeenCalledTimes(1);
    socket.receive('notification'); // older servers send no payload
    expect(spy).toHaveBeenCalledTimes(1);
    expect(refreshAccess).toBeTypeOf('function');
  });
});

describe('bindRealtime: stage moves made in this browser', () => {
  const seeded = () => {
    const real = new QueryClient();
    real.setQueryData(['leads', 'pipeline', {}], { data: {} });
    real.setQueryData(['leads', 'list', {}], { data: [] });
    return real;
  };
  const stale = (real, key) => real.getQueryCache().find({ queryKey: key })?.state.isInvalidated;

  it('does not reload the pipeline board for our own move, but still refreshes the lists', async () => {
    const { rememberOwnMove } = await import('@/features/leads/pipelineBoard');
    const real = seeded();
    const socket = fakeSocket();
    bindRealtime(socket, real);
    rememberOwnMove('l1');
    socket.receive('lead:changed', { id: 'l1', type: 'stage_changed' });
    expect(stale(real, ['leads', 'pipeline', {}])).toBe(false);
    expect(stale(real, ['leads', 'list', {}])).toBe(true);
  });

  it('reloads nothing for our own temperature change, only marks lead data stale', async () => {
    const { rememberOwnPriority } = await import('@/features/leads/pipelineBoard');
    const real = seeded();
    const spy = vi.spyOn(real, 'invalidateQueries');
    const socket = fakeSocket();
    bindRealtime(socket, real);
    rememberOwnPriority('l2');
    socket.receive('lead:changed', { id: 'l2', type: 'updated' });
    socket.receive('lead:changed', { id: 'l2', type: 'priority_changed' });
    expect(spy.mock.calls.map(([filters]) => filters.refetchType)).toEqual(['none', 'none']);
    expect(stale(real, ['leads', 'list', {}])).toBe(true);
  });

  it('still reloads the board when somebody else moves a lead', () => {
    const real = seeded();
    const socket = fakeSocket();
    bindRealtime(socket, real);
    socket.receive('lead:changed', { id: 'someone-elses-lead', type: 'stage_changed' });
    expect(stale(real, ['leads', 'pipeline', {}])).toBe(true);
  });
});

describe('bindReconnect', () => {
  const setup = (probe = vi.fn().mockResolvedValue()) => {
    const socket = { ...fakeSocket(), active: false, connect: vi.fn() };
    const stop = bindReconnect(socket, probe);
    return { socket, probe, stop };
  };

  it('refreshes the session and reconnects when the server closes the socket', async () => {
    const { socket, probe } = setup();
    socket.receive('disconnect', 'io server disconnect');
    await vi.advanceTimersByTimeAsync(0);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });

  it('leaves network failures to the client own retries', async () => {
    const { socket, probe } = setup();
    socket.active = true;
    socket.receive('connect_error');
    socket.receive('disconnect', 'transport close');
    await vi.advanceTimersByTimeAsync(RECONNECT_MIN_DELAY_MS);
    expect(probe).not.toHaveBeenCalled();
    expect(socket.connect).not.toHaveBeenCalled();
  });

  it('waits longer after a repeated refusal, even when the probe fails', async () => {
    const { socket } = setup(vi.fn().mockRejectedValue(new Error('offline')));
    socket.receive('connect_error');
    await vi.advanceTimersByTimeAsync(0);
    socket.receive('connect_error');
    await vi.advanceTimersByTimeAsync(RECONNECT_MIN_DELAY_MS - 1);
    expect(socket.connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.connect).toHaveBeenCalledTimes(2);
  });

  it('does not reopen the socket after cleanup', async () => {
    let finish;
    const { socket, stop } = setup(() => new Promise((resolve) => (finish = resolve)));
    socket.receive('connect_error');
    await vi.advanceTimersByTimeAsync(0);
    stop();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.connect).not.toHaveBeenCalled();
    expect(socket.has('connect_error')).toBe(false);
  });
});
