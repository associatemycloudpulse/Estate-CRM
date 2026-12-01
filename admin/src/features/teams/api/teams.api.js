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
  // Agents a leader can add: free, active, working on leads. Searched and paged by the server.
  candidates: (id, params) => apiRequest(`/teams/${id}/candidates${toQueryString(params)}`),
  requests: (params) => apiRequest(`/teams/requests${toQueryString(params)}`),
  requestTeam: (body) => apiRequest('/teams/requests', { method: 'POST', body }),
  approveRequest: (id, body = {}) => apiRequest(`/teams/requests/${id}/approve`, { method: 'POST', body }),
  rejectRequest: (id, body = {}) => apiRequest(`/teams/requests/${id}/reject`, { method: 'POST', body }),
};
