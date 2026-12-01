import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usersApi } from '@/features/users/api/users.api';

export const userKeys = {
  all: ['users'],
  list: (params) => ['users', 'list', params],
  detail: (id) => ['users', 'detail', id],
};

export function useUsers(params, options = {}) {
  return useQuery({
    queryKey: userKeys.list(params),
    queryFn: () => usersApi.list(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

export function useUser(id) {
  return useQuery({ queryKey: userKeys.detail(id), queryFn: () => usersApi.get(id), enabled: Boolean(id) });
}

/** Any user change can affect role user-counts and team member-counts too. */
function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['users'] }), qc.invalidateQueries({ queryKey: ['roles'] }), qc.invalidateQueries({ queryKey: ['teams'] })]);
}

export function useCreateUser() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: usersApi.create, onSuccess: invalidate });
}

export function useUpdateUser() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => usersApi.update(id, body), onSuccess: invalidate });
}

export function useSetUserStatus() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, status, ...options }) => (Object.keys(options).length ? usersApi.setStatus(id, status, options) : usersApi.setStatus(id, status)),
    onSuccess: invalidate });
}

export function useResetUserPassword() {
  return useMutation({ mutationFn: ({ id, password }) => usersApi.resetPassword(id, password) });
}

/** Emails a verification link to a user who has not verified their address. */
export function useSendUserVerification() {
  return useMutation({ mutationFn: (id) => usersApi.sendVerification(id) });
}
