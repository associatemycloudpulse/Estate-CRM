import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const integrationsApi = {
  list: () => apiRequest('/integrations'),
  update: (provider, body) => apiRequest(`/integrations/${provider}`, { method: 'PUT', body }),
  test: (provider) => apiRequest(`/integrations/${provider}/test`, { method: 'POST' }),
  sendTest: (provider, body) => apiRequest(`/integrations/${provider}/send-test`, { method: 'POST', body }),
  disconnect: (provider) => apiRequest(`/integrations/${provider}/disconnect`, { method: 'POST' }),
  usage: () => apiRequest('/integrations/usage'),
  deliveryLogs: (params) => apiRequest(`/integrations/logs/delivery${toQueryString(params)}`),
  webhookEvents: (params) => apiRequest(`/integrations/logs/webhooks${toQueryString(params)}`),
};
