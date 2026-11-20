import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const teamsApi = {
  list: (params) => apiRequest(`/teams${toQueryString(params)}`),
  get: (id) => apiRequest(`/teams/${id}`),
  create: (body) => apiRequest('/teams', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/teams/${id}`, { method: 'PATCH', body }),
  remove: (id) => apiRequest(`/teams/${id}`, { method: 'DELETE' }),
  addMembers: (id, userIds) => apiRequest(`/teams/${id}/members`, { method: 'POST', body: { userIds } }),
  removeMember: (id, userId) => apiRequest(`/teams/${id}/members/${userId}`, { method: 'DELETE' }),
};
