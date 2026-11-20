import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

/** Reports API: GET /reports/summary and /reports/agents (backend module: reports). */
export const reportsApi = {
  summary: (params) => apiRequest(`/reports/summary${toQueryString(params)}`),
  agents: (params) => apiRequest(`/reports/agents${toQueryString(params)}`),
  insights: (params) => apiRequest(`/reports/insights${toQueryString(params)}`),
  campaigns: (params) => apiRequest(`/reports/campaigns${toQueryString(params)}`),
  // Report center: one endpoint per report, all taking the same period + filters.
  hub: (kind, params) => apiRequest(`/reports/${kind}${toQueryString(params)}`),
  leadList: (params) => apiRequest(`/reports/leads/list${toQueryString(params)}`),
};

/** Ad spend per source / campaign (backend module: ad-spend). It feeds cost per lead in the Marketing report. */
export const adSpendApi = {
  list: (params) => apiRequest(`/ad-spend${toQueryString(params)}`),
  campaigns: (params) => apiRequest(`/ad-spend/campaigns${toQueryString(params)}`),
  create: (body) => apiRequest('/ad-spend', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/ad-spend/${id}`, { method: 'PATCH', body }),
  remove: (id) => apiRequest(`/ad-spend/${id}`, { method: 'DELETE' }),
};
