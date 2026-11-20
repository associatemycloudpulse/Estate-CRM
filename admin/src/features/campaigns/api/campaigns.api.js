import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const campaignsApi = {
  list: (params) => apiRequest(`/campaigns${toQueryString(params)}`),
  get: (id) => apiRequest(`/campaigns/${id}`),
  create: (body) => apiRequest('/campaigns', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/campaigns/${id}`, { method: 'PATCH', body }),
  remove: (id) => apiRequest(`/campaigns/${id}`, { method: 'DELETE' }),
  capacity: (channel) => apiRequest(`/campaigns/capacity${toQueryString({ channel })}`),
  audiencePreview: (body) => apiRequest('/campaigns/audience-preview', { method: 'POST', body }),
  testSend: (id, to) => apiRequest(`/campaigns/${id}/test-send`, { method: 'POST', body: { to } }),
  start: (id) => apiRequest(`/campaigns/${id}/start`, { method: 'POST' }),
  schedule: (id, scheduledAt) => apiRequest(`/campaigns/${id}/schedule`, { method: 'POST', body: { scheduledAt } }),
  change: (id, action) => apiRequest(`/campaigns/${id}/${action}`, { method: 'POST' }),
  report: (id) => apiRequest(`/campaigns/${id}/report`),
  outcomes: (id, params) => apiRequest(`/campaigns/${id}/outcomes${toQueryString(params)}`),
};
