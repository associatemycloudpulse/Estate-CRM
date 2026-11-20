import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

/** Agent workload, performance, availability and history. Creating and editing an agent uses the users API. */
export const agentsApi = {
  list: (params) => apiRequest(`/agents${toQueryString(params)}`),
  workload: () => apiRequest('/agents/workload'),
  get: (id, params) => apiRequest(`/agents/${id}${toQueryString(params)}`),
  assignments: (id, params) => apiRequest(`/agents/${id}/assignments${toQueryString(params)}`),
  setAvailability: (id, body) => apiRequest(`/agents/${id}/availability`, { method: 'PATCH', body }),
  team: (id, params) => apiRequest(`/agents/teams/${id}${toQueryString(params)}`),
};
