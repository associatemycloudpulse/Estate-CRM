import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adSpendApi, reportsApi } from '@/features/reports/api/reports.api';

/** Lead summary report for a date range. */
export function useReportSummary(params, options = {}) {
  return useQuery({
    queryKey: ['reports', 'summary', params],
    queryFn: () => reportsApi.summary(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** Per-agent performance report for a date range. */
export function useAgentPerformance(params, options = {}) {
  return useQuery({
    queryKey: ['reports', 'agents', params],
    queryFn: () => reportsApi.agents(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** Revenue over time, follow-up activity, target achievement and leads by location for a date range. */
export function useReportInsights(params, options = {}) {
  return useQuery({
    queryKey: ['reports', 'insights', params],
    queryFn: () => reportsApi.insights(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** One Report center report (leads, team, estate, marketing, conversion) for a period and filters. */
export function useReportHub(kind, params, options = {}) {
  return useQuery({
    queryKey: ['reports', 'hub', kind, params],
    queryFn: () => reportsApi.hub(kind, params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** The lead records behind the Leads report numbers, one page at a time. */
export function useReportLeadList(params, options = {}) {
  return useQuery({
    queryKey: ['reports', 'hub', 'leadList', params],
    queryFn: () => reportsApi.leadList(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** Results of the campaigns that started in a period, with the revenue they led to. */
export function useReportCampaigns(params, options = {}) {
  return useQuery({
    queryKey: ['reports', 'campaigns', params],
    queryFn: () => reportsApi.campaigns(params),
    placeholderData: keepPreviousData,
    ...options,
  });
}

export function useAdSpend(params, options = {}) {
  return useQuery({ queryKey: ['adSpend', 'list', params], queryFn: () => adSpendApi.list(params), placeholderData: keepPreviousData, ...options });
}

/** Campaign names leads are tagged with, offered when recording spend. */
export function useSpendCampaigns(params, options = {}) {
  return useQuery({ queryKey: ['adSpend', 'campaigns', params], queryFn: () => adSpendApi.campaigns(params), staleTime: 60_000, ...options });
}

/** Any spend change moves cost per lead, so the reports refetch too. */
function useSpendMutation(fn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['adSpend'] }), qc.invalidateQueries({ queryKey: ['reports'] })]),
  });
}

export const useCreateSpend = () => useSpendMutation((body) => adSpendApi.create(body));
export const useUpdateSpend = () => useSpendMutation(({ id, body }) => adSpendApi.update(id, body));
export const useDeleteSpend = () => useSpendMutation((id) => adSpendApi.remove(id));
