import { apiRequest } from '@/lib/api/http';

export const rolesApi = {
  list: () => apiRequest('/roles'),
  catalogue: () => apiRequest('/roles/permissions'),
  create: (body) => apiRequest('/roles', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/roles/${id}`, { method: 'PATCH', body }),
  remove: (id) => apiRequest(`/roles/${id}`, { method: 'DELETE' }),
};
