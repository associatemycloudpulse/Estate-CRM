import { apiRequest } from '@/lib/api/http';

/** Super Admin controls (backend module: super-admin). Every call needs the Super Admin role. */
export const superAdminApi = {
  overview: () => apiRequest('/super-admin/overview'),
  modules: () => apiRequest('/super-admin/modules'),
  admins: () => apiRequest('/super-admin/admins'),
  restrict: (id, body) => apiRequest(`/super-admin/users/${id}/restrictions`, { method: 'PUT', body }),
  lift: (id) => apiRequest(`/super-admin/users/${id}/restrictions`, { method: 'DELETE' }),
  company: () => apiRequest('/super-admin/company'),
  updateCompany: (body) => apiRequest('/super-admin/company', { method: 'PATCH', body }),
};
