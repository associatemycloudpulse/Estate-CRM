import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { campaignsApi } from '@/features/campaigns/api/campaigns.api';

export const campaignKeys = {
  all: ['campaigns'],
  list: (params) => ['campaigns', 'list', params],
  detail: (id) => ['campaigns', 'detail', id],
  report: (id) => ['campaigns', 'report', id],
  outcomes: (id, params) => ['campaigns', 'outcomes', id, params],
};

/** While a campaign is sending, its numbers are re-read every few seconds. Otherwise they are left alone. */
const LIVE_MS = 5_000;
const isActive = (status) => status === 'running' || status === 'scheduled';

export function useCampaigns(params) {
  return useQuery({
    queryKey: campaignKeys.list(params),
    queryFn: () => campaignsApi.list(params),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.data.some((c) => isActive(c.status)) ? LIVE_MS * 2 : false),
  });
}

export function useCampaign(id) {
  return useQuery({
    queryKey: campaignKeys.detail(id),
    queryFn: () => campaignsApi.get(id),
    enabled: Boolean(id),
    refetchInterval: (query) => (isActive(query.state.data?.data.status) ? LIVE_MS : false),
  });
}

export function useCampaignReport(id, status) {
  return useQuery({
    queryKey: campaignKeys.report(id),
    queryFn: () => campaignsApi.report(id),
    enabled: Boolean(id),
    refetchInterval: isActive(status) ? LIVE_MS : false,
  });
}

export function useCampaignOutcomes(id, params, enabled = true) {
  return useQuery({ queryKey: campaignKeys.outcomes(id, params), queryFn: () => campaignsApi.outcomes(id, params), enabled: Boolean(id) && enabled, placeholderData: keepPreviousData });
}

function useCampaignMutation(fn) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: campaignKeys.all }) });
}

export const useCreateCampaign = () => useCampaignMutation((body) => campaignsApi.create(body));
export const useUpdateCampaign = () => useCampaignMutation(({ id, body }) => campaignsApi.update(id, body));
export const useDeleteCampaign = () => useCampaignMutation((id) => campaignsApi.remove(id));
export const useStartCampaign = () => useCampaignMutation((id) => campaignsApi.start(id));
export const useScheduleCampaign = () => useCampaignMutation(({ id, scheduledAt }) => campaignsApi.schedule(id, scheduledAt));
export const useChangeCampaign = () => useCampaignMutation(({ id, action }) => campaignsApi.change(id, action));

export const useTestSend = () => useMutation({ mutationFn: ({ id, to }) => campaignsApi.testSend(id, to) });
export const useAudiencePreview = () => useMutation({ mutationFn: (body) => campaignsApi.audiencePreview(body) });

/** What the channel can carry: speed, daily room and, for Resend, whether the sending domain is verified. */
export function useChannelCapacity(channel) {
  return useQuery({ queryKey: ['campaigns', 'capacity', channel], queryFn: () => campaignsApi.capacity(channel), staleTime: 30_000 });
}

/** The live count behind the audience step. The filters are the cache key, so each change is counted once. */
export function useAudienceCount(channel, audience) {
  return useQuery({
    queryKey: ['campaigns', 'audience', channel, audience],
    queryFn: () => campaignsApi.audiencePreview({ channel, audience }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}
