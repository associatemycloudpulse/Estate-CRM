import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const usersApi = {
  list: (params) => apiRequest(`/users${toQueryString(params)}`),
  get: (id) => apiRequest(`/users/${id}`),
  create: (body) => apiRequest('/users', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/users/${id}`, { method: 'PATCH', body }),
  // `options` (deactivation only): { leads: 'keep' | 'unassign' | 'reassign', reassignToId }.
  setStatus: (id, status, options = {}) => apiRequest(`/users/${id}/status`, { method: 'POST', body: { status, ...options } }),
  resetPassword: (id, password) => apiRequest(`/users/${id}/reset-password`, { method: 'POST', body: { password } }),
  sendVerification: (id) => apiRequest(`/users/${id}/send-verification`, { method: 'POST' }),
  sessions: (id) => apiRequest(`/users/${id}/sessions`),
  revokeSession: (id, sessionId) => apiRequest(`/users/${id}/sessions/${sessionId}`, { method: 'DELETE' }),
  revokeAllSessions: (id) => apiRequest(`/users/${id}/sessions/revoke-all`, { method: 'POST' }),
  loginHistory: (id, limit = 20) => apiRequest(`/users/${id}/login-history?limit=${limit}`),
};
