import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agentsApi } from '@/features/agents/api/agents.api';

export const agentKeys = {
  all: ['agents'],
  list: (params) => ['agents', 'list', params],
  workload: ['agents', 'workload'],
  detail: (id, params) => ['agents', 'detail', id, params],
  assignments: (id, params) => ['agents', 'assignments', id, params],
  team: (id, params) => ['agents', 'team', id, params],
};

export function useAgents(params, options = {}) {
  return useQuery({
    queryKey: agentKeys.list(params),
    queryFn: () => agentsApi.list(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** Every active agent with open leads against capacity (workload view and assignment pickers). */
export function useAgentWorkload(enabled = true) {
  return useQuery({ queryKey: agentKeys.workload, queryFn: agentsApi.workload, enabled, staleTime: 15_000, retry: false });
}

export function useAgent(id, params = { days: 30 }, options = {}) {
  return useQuery({
    queryKey: agentKeys.detail(id, params),
    queryFn: () => agentsApi.get(id, params),
    enabled: Boolean(id),
    ...options,
  });
}

export function useAgentAssignments(id, params = { page: 1, limit: 10 }) {
  return useQuery({
    queryKey: agentKeys.assignments(id, params),
    queryFn: () => agentsApi.assignments(id, params),
    enabled: Boolean(id),
    placeholderData: keepPreviousData,
  });
}

export function useTeamInsights(id, params = { days: 30 }) {
  return useQuery({ queryKey: agentKeys.team(id, params), queryFn: () => agentsApi.team(id, params), enabled: Boolean(id) });
}

export function useSetAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }) => agentsApi.setAvailability(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: agentKeys.all }),
  });
}
