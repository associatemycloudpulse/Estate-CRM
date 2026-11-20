import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { integrationsApi } from '@/features/integrations/api/integrations.api';

export const integrationKeys = {
  all: ['integrations'],
  usage: ['integrations', 'usage'],
  delivery: (params) => ['integrations', 'delivery-logs', params],
  webhooks: (params) => ['integrations', 'webhook-events', params],
};

export function useIntegrations() {
  return useQuery({ queryKey: integrationKeys.all, queryFn: integrationsApi.list });
}

function useAction(fn) {
  const qc = useQueryClient();
  // Sending depends on the connection status, so message screens are refreshed together with the settings.
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: integrationKeys.all }) });
}

export const useUpdateIntegration = () => useAction(({ provider, body }) => integrationsApi.update(provider, body));
export const useTestIntegration = () => useAction((provider) => integrationsApi.test(provider));
export const useDisconnectIntegration = () => useAction((provider) => integrationsApi.disconnect(provider));
/** A test message changes nothing in the settings, but it lands in the delivery log. */
export const useSendTestMessage = () => useAction(({ provider, to }) => integrationsApi.sendTest(provider, { to }));

export const useIntegrationUsage = () => useQuery({ queryKey: integrationKeys.usage, queryFn: integrationsApi.usage });

export function useDeliveryLogs(params) {
  return useQuery({ queryKey: integrationKeys.delivery(params), queryFn: () => integrationsApi.deliveryLogs(params), placeholderData: keepPreviousData });
}

export function useWebhookEvents(params) {
  return useQuery({ queryKey: integrationKeys.webhooks(params), queryFn: () => integrationsApi.webhookEvents(params), placeholderData: keepPreviousData });
}
