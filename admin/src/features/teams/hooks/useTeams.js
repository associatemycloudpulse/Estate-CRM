import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { teamsApi } from '@/features/teams/api/teams.api';

export const teamKeys = {
  all: ['teams'],
  list: (params) => ['teams', 'list', params],
  detail: (id) => ['teams', 'detail', id],
};

export function useTeams(params, options = {}) {
  return useQuery({
    queryKey: teamKeys.list(params),
    queryFn: () => teamsApi.list(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

export function useTeam(id) {
  return useQuery({ queryKey: teamKeys.detail(id), queryFn: () => teamsApi.get(id), enabled: Boolean(id) });
}

// Team changes also change user rows (their team name), so both caches refresh together.
function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['teams'] }), qc.invalidateQueries({ queryKey: ['users'] })]);
}

export function useCreateTeam() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: teamsApi.create, onSuccess: invalidate });
}

export function useUpdateTeam() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, body }) => teamsApi.update(id, body), onSuccess: invalidate });
}

export function useDeleteTeam() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: teamsApi.remove, onSuccess: invalidate });
}

export function useAddTeamMembers() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, userIds }) => teamsApi.addMembers(id, userIds), onSuccess: invalidate });
}

export function useRemoveTeamMember() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: ({ id, userId }) => teamsApi.removeMember(id, userId), onSuccess: invalidate });
}
