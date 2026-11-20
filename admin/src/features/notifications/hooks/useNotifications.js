import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notificationsApi } from '@/features/notifications/api/notifications.api';

export const notificationKeys = {
  all: ['notifications'],
  list: (params) => ['notifications', 'list', params],
  unread: ['notifications', 'unread'],
};

export function useNotifications(params, options = {}) {
  return useQuery({
    queryKey: notificationKeys.list(params),
    queryFn: () => notificationsApi.list(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** Realtime pushes refresh this instantly; the interval is only a fallback if the socket drops. */
export function useUnreadCount(enabled = true) {
  return useQuery({
    queryKey: notificationKeys.unread,
    queryFn: notificationsApi.unreadCount,
    enabled,
    refetchInterval: 120_000,
    select: (res) => res.data.count,
  });
}

/**
 * Updates every cached notification list at once, before the server answers, so a message that is read leaves the unread
 * list and the bell badge immediately instead of after a refetch.
 *   `change(list, params)` returns the new `{ data, meta }` for one list (or the same value to leave it).
 * Returns the previous values so a failed request can put them back.
 */
function patchLists(qc, change, countChange) {
  const snapshot = qc.getQueriesData({ queryKey: notificationKeys.all });
  for (const [key, value] of snapshot) {
    if (key[1] === 'list' && value?.data) qc.setQueryData(key, change(value, key[2] ?? {}));
    else if (key[1] === 'unread' && value?.data) qc.setQueryData(key, { ...value, data: { ...value.data, count: countChange(value.data.count) } });
  }
  return snapshot;
}

function useOptimistic(mutationFn, change, countChange) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: async (arg) => {
      await qc.cancelQueries({ queryKey: notificationKeys.all });
      return { snapshot: patchLists(qc, (list, params) => change(list, params, arg), countChange) };
    },
    onError: (error, arg, context) => {
      for (const [key, value] of context?.snapshot ?? []) qc.setQueryData(key, value);
    },
    // Settle against the server either way: the Read list gains the message, counts become exact.
    onSettled: () => qc.invalidateQueries({ queryKey: notificationKeys.all }),
  });
}

/** One message read: it disappears from unread lists and the bell, and turns "read" everywhere else. */
export function useMarkRead() {
  return useOptimistic(
    (id) => notificationsApi.markRead(id),
    (list, params, id) => {
      const item = list.data.find((n) => n.id === id);
      if (!item || item.read) return list;
      if (params.unread) return { ...list, data: list.data.filter((n) => n.id !== id), meta: { ...list.meta, total: Math.max((list.meta?.total ?? 1) - 1, 0) } };
      if (params.read) return list; // the Read list picks it up when it refetches
      return { ...list, data: list.data.map((n) => (n.id === id ? { ...n, read: true } : n)) };
    },
    (count) => Math.max((count ?? 1) - 1, 0),
  );
}

/** Everything read: unread lists empty out, the badge goes to zero. */
export function useMarkAllRead() {
  return useOptimistic(
    () => notificationsApi.markAllRead(),
    (list, params) => {
      if (params.unread) return { ...list, data: [], meta: { ...list.meta, total: 0 } };
      if (params.read) return list;
      return { ...list, data: list.data.map((n) => ({ ...n, read: true })) };
    },
    () => 0,
  );
}

/** Which kinds of notification the signed-in person receives. */
export function useNotificationPreferences() {
  return useQuery({ queryKey: [...notificationKeys.all, 'preferences'], queryFn: notificationsApi.preferences });
}

export function useUpdateNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (groups) => notificationsApi.updatePreferences(groups),
    // The server answers with the full, saved list: that is what the screen shows afterwards.
    onSuccess: (res) => qc.setQueryData([...notificationKeys.all, 'preferences'], res),
  });
}
