import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const projectsApi = {
  list: (params) => apiRequest(`/projects${toQueryString(params)}`),
  options: () => apiRequest('/projects/options'),
  get: (id) => apiRequest(`/projects/${id}`),
  create: (body) => apiRequest('/projects', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/projects/${id}`, { method: 'PATCH', body }),
  archive: (id) => apiRequest(`/projects/${id}/archive`, { method: 'POST' }),
  restore: (id) => apiRequest(`/projects/${id}/restore`, { method: 'POST' }),
};
