import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { teamsApi } from '@/features/teams/api/teams.api';

export const teamKeys = {
  all: ['teams'],
  list: (params) => ['teams', 'list', params],
  detail: (id) => ['teams', 'detail', id],
  candidates: (id, params) => ['teams', 'candidates', id, params],
  requests: (params) => ['teams', 'requests', params],
};

export function useTeamCandidates(id, params) {
  return useQuery({
    queryKey: teamKeys.candidates(id, params),
    queryFn: () => teamsApi.candidates(id, params),
    placeholderData: keepPreviousData,
    enabled: Boolean(id),
  });
}

export function useTeamRequests(params) {
  return useQuery({ queryKey: teamKeys.requests(params), queryFn: () => teamsApi.requests(params), placeholderData: keepPreviousData });
}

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

// Team changes also change user rows (their team name), agent workload and which team open leads belong to.
function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all(['teams', 'users', 'agents', 'leads'].map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export function useRequestTeam() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: teamsApi.requestTeam, onSuccess: invalidate });
}

/** `verdict`: 'approve' or 'reject'. The list refreshes even when the server refuses (someone else decided first). */
export function useDecideTeamRequest() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, verdict }) => (verdict === 'approve' ? teamsApi.approveRequest(id) : teamsApi.rejectRequest(id)),
    onSettled: invalidate,
  });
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
