import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

/** Dashboard API (backend module: dashboard). `params` is `{ period, from, to, ownerId, teamId, sourceId }`. */
export const dashboardApi = {
  dashboard: () => apiRequest('/dashboard'),
  overview: (params) => apiRequest(`/dashboard/overview${toQueryString(params)}`),
  sections: (params) => apiRequest(`/dashboard/sections${toQueryString(params)}`),
};
