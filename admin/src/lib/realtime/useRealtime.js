import { useEffect } from 'react';
import { apiRequest } from '@/lib/api/http';
import { getAccessToken } from '@/lib/auth/accessToken';
import { refreshAccess } from '@/lib/auth/session';
import { isOwnMove, isOwnPriority } from '@/features/leads/pipelineBoard';
import { settingsKeys } from '@/features/settings/hooks/useSettings';
import { queryClient } from '@/lib/query/queryClient';
import { useToastStore } from '@/store/toast.store';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

/** The socket lives on the API's origin (not under /api/v1). */
export function socketOrigin(base = API_BASE, fallback = window.location.origin) {
  try {
    return /^https?:\/\//i.test(base) ? new URL(base).origin : fallback;
  } catch {
    return fallback;
  }
}

/** Several signals can arrive together (a lead is created and assigned); the dashboard refetches once for the burst. */
export const DASHBOARD_REFRESH_DELAY_MS = 400;

/** The screens that hold the work a notification is about, for work that does not also announce a lead change. */
const NOTIFIED_SCREENS = { followup_assigned: 'follow-ups', visit_assigned: 'site-visits', visit_changed: 'site-visits', booking_event: 'bookings', system: 'teams' };

/** Wires a server event to query invalidation so open screens refresh without a reload. */
export function bindRealtime(socket, client = queryClient) {
  let dashboardTimer = null;
  // Sent only to people whose role and data scope cover the change (see backend realtime/dashboard-events.js).
  socket.on('dashboard:changed', () => {
    clearTimeout(dashboardTimer);
    dashboardTimer = setTimeout(() => client.invalidateQueries({ queryKey: ['dashboard'] }), DASHBOARD_REFRESH_DELAY_MS);
  });
  socket.on('notification', (notification) => {
    client.invalidateQueries({ queryKey: ['notifications'] });
    const screen = NOTIFIED_SCREENS[notification?.type];
    if (screen) client.invalidateQueries({ queryKey: [screen] });
    // A popup, so the person sees it on whichever page they are.
    if (notification?.title) useToastStore.getState().push(notification.title, 'info');
    // The Super Admin restricted or restored this person: refresh permissions and the notice banner right away.
    if (notification?.type === 'access_changed') refreshAccess();
  });
  socket.on('lead:changed', (change) => {
    // Our own temperature change is already on screen and the save refreshes what it touched.
    if (['updated', 'priority_changed'].includes(change?.type) && isOwnPriority(change.id)) {
      client.invalidateQueries({ queryKey: ['leads'], refetchType: 'none' });
      return;
    }
    // Our own stage move already updated the board; reloading it again would only repeat that work.
    const ownStageMove = change?.type === 'stage_changed' && isOwnMove(change.id);
    client.invalidateQueries({ queryKey: ['leads'], predicate: (query) => !(ownStageMove && query.queryKey[1] === 'pipeline') });
    client.invalidateQueries({ queryKey: ['follow-ups'] });
    // Bookings, visits and payments write to the lead timeline, so they share this signal.
    for (const key of ['bookings', 'site-visits', 'payments', 'properties', 'projects']) {
      client.invalidateQueries({ queryKey: [key] });
    }
  });
  // A message arrived, was sent, or its delivery ticks changed: refresh the inbox and any open conversation at once.
  socket.on('communication:changed', () => client.invalidateQueries({ queryKey: ['communications'] }));
  // A lead source was added, switched on or off, or removed: refresh the source lists. Anything typed in a form stays.
  socket.on('lead-sources:changed', () => {
    client.invalidateQueries({ queryKey: settingsKeys.lookups });
    client.invalidateQueries({ queryKey: settingsKeys.sources });
  });
  return () => {
    clearTimeout(dashboardTimer);
    socket.off('dashboard:changed');
    socket.off('notification');
    socket.off('lead:changed');
    socket.off('communication:changed');
    socket.off('lead-sources:changed');
  };
}

export const RECONNECT_MIN_DELAY_MS = 1_000;
export const RECONNECT_MAX_DELAY_MS = 15_000;

/**
 * Socket.IO does not retry by itself when the server refuses the handshake or closes the socket, which is what happens once
 * the access token expires. Any authenticated call triggers the 401 -> refresh flow in http.js, and the next attempt then
 * sends the new token. If the session is really over, http.js signs the user out and the cleanup stops the retries.
 */
export function bindReconnect(socket, probe = () => apiRequest('/auth/me')) {
  let timer = null;
  let delay = 0; // the first attempt is immediate, repeated refusals back off
  let stopped = false;
  const recover = () => {
    if (stopped || timer !== null) return;
    timer = setTimeout(async () => {
      try {
        await probe();
      } catch {
        // signed out, or a temporary failure: a refused attempt below comes back here after a longer wait
      }
      timer = null;
      if (!stopped) socket.connect();
    }, delay);
    delay = Math.min(Math.max(delay * 2, RECONNECT_MIN_DELAY_MS), RECONNECT_MAX_DELAY_MS);
  };
  socket.on('connect', () => {
    delay = 0;
  });
  socket.on('connect_error', () => {
    if (!socket.active) recover(); // still active means a network failure, which the client retries itself
  });
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') recover();
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket.off('connect');
    socket.off('connect_error');
    socket.off('disconnect');
  };
}

/** Opens the authenticated Socket.IO connection for the signed-in staff user. */
export function useRealtime() {
  useEffect(() => {
    let close = null;
    let left = false;
    // The Socket.IO library is downloaded once the screen is up, so it never delays the first view.
    import('socket.io-client')
      .then(({ io }) => {
        if (left) return;
        const socket = io(socketOrigin(), {
          auth: (cb) => cb({ token: getAccessToken() }), // re-read on every reconnect so a refreshed token is used
          transports: ['websocket', 'polling'],
          reconnectionDelayMax: 15_000,
        });
        const unbind = bindRealtime(socket);
        const unbindReconnect = bindReconnect(socket);
        close = () => {
          unbind();
          unbindReconnect();
          socket.close();
        };
      })
      .catch(() => {}); // offline: the screens still work, they just do not update by themselves
    return () => {
      left = true;
      close?.();
    };
  }, []);
}
