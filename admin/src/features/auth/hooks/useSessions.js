import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/features/auth/api/auth.api';
import { usersApi } from '@/features/users/api/users.api';

/**
 * Sessions and sign-in history. Pass `userId` for an administrator looking at someone else
 * (needs user:manage); leave it out for the signed-in user's own.
 */
const key = (kind, userId) => ['auth', kind, userId ?? 'me'];

export function useSessions(userId) {
  return useQuery({ queryKey: key('sessions', userId), queryFn: () => (userId ? usersApi.sessions(userId) : authApi.sessions()) });
}

export function useLoginHistory(userId) {
  return useQuery({ queryKey: key('history', userId), queryFn: () => (userId ? usersApi.loginHistory(userId) : authApi.loginHistory()) });
}

/** Signs one device out. */
export function useRevokeSession(userId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId) => (userId ? usersApi.revokeSession(userId, sessionId) : authApi.revokeSession(sessionId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: key('sessions', userId) }),
  });
}

/** Signs the signed-in user out of every device, this one included. */
export function useLogoutAll() {
  return useMutation({ mutationFn: () => authApi.logoutAll() });
}

/** Signs every other device out (own), or every device (admin). */
export function useRevokeAllSessions(userId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => (userId ? usersApi.revokeAllSessions(userId) : authApi.revokeOtherSessions()),
    onSuccess: () => qc.invalidateQueries({ queryKey: key('sessions', userId) }),
  });
}
