import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { automationApi } from '@/features/automation/api/automation.api';

export const automationKeys = {
  all: ['automation'],
  rules: (params) => ['automation', 'rules', params],
  rule: (id) => ['automation', 'rule', id],
  executions: (params) => ['automation', 'executions', params],
  counts: ['automation', 'counts'],
  scoringConfig: ['scoring', 'config'],
  leadScore: (id) => ['scoring', 'lead', id],
  leadMatches: (id) => ['matching', 'lead', id],
};

export const useAutomationRules = (params) => useQuery({ queryKey: automationKeys.rules(params), queryFn: () => automationApi.rules(params) });
export const useAutomationRule = (id) => useQuery({ queryKey: automationKeys.rule(id), queryFn: () => automationApi.rule(id), enabled: Boolean(id) });
export const useAutomationCatalog = () => useQuery({ queryKey: ['automation', 'catalog'], queryFn: () => automationApi.catalog(), staleTime: Infinity });

/** Runs of the last days. Re-read every 15 seconds so a run that was queued shows its result without a reload. */
export function useExecutions(params) {
  return useQuery({ queryKey: automationKeys.executions(params), queryFn: () => automationApi.executions(params), placeholderData: keepPreviousData, refetchInterval: 15_000 });
}
export const useExecutionCounts = () => useQuery({ queryKey: automationKeys.counts, queryFn: () => automationApi.executionCounts(), refetchInterval: 15_000 });

function useAutomationMutation(fn) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: automationKeys.all }) });
}

export const useCreateRule = () => useAutomationMutation((body) => automationApi.createRule(body));
export const useUpdateRule = () => useAutomationMutation(({ id, body }) => automationApi.updateRule(id, body));
export const useSetRuleEnabled = () => useAutomationMutation(({ id, enabled }) => automationApi.setEnabled(id, enabled));
export const useDeleteRule = () => useAutomationMutation((id) => automationApi.deleteRule(id));
export const useTestRule = () => useAutomationMutation(({ id, body }) => automationApi.testRule(id, body));
export const useRetryExecution = () => useAutomationMutation((id) => automationApi.retryExecution(id));
export const usePreviewRule = () => useMutation({ mutationFn: (body) => automationApi.preview(body) });

export const useScoringConfig = () => useQuery({ queryKey: automationKeys.scoringConfig, queryFn: () => automationApi.scoringConfig() });
export function useSaveScoringConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => automationApi.saveScoringConfig(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: automationKeys.scoringConfig });
      qc.invalidateQueries({ queryKey: ['scoring', 'lead'] });
    },
  });
}

export const useLeadScore = (leadId, enabled = true) => useQuery({ queryKey: automationKeys.leadScore(leadId), queryFn: () => automationApi.leadScore(leadId), enabled: Boolean(leadId) && enabled });
export function useRefreshLeadScore(leadId) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => automationApi.refreshLeadScore(leadId), onSuccess: (res) => qc.setQueryData(automationKeys.leadScore(leadId), res) });
}
/** Matches are computed live on the server each time, so they are never treated as fresh for long. */
export const useLeadMatches = (leadId, enabled = true) => useQuery({ queryKey: automationKeys.leadMatches(leadId), queryFn: () => automationApi.leadMatches(leadId), enabled: Boolean(leadId) && enabled, staleTime: 30_000 });
