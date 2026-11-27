import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const settingsApi = {
  get: () => apiRequest('/settings'),
  lookups: () => apiRequest('/settings/lookups'),
  update: (body) => apiRequest('/settings', { method: 'PATCH', body }),
  updateStages: (stages) => apiRequest('/settings/pipeline-stages', { method: 'PUT', body: { stages } }),
  deleteStage: (key, migrateToKey) => apiRequest(`/settings/pipeline-stages/${encodeURIComponent(key)}`, { method: 'DELETE', body: { migrateToKey } }),
  updateLostReasons: (reasons) => apiRequest('/settings/lost-reasons', { method: 'PUT', body: { reasons } }),
  listSources: () => apiRequest('/settings/lead-sources'),
  createSource: (body) => apiRequest('/settings/lead-sources', { method: 'POST', body }),
  updateSource: (id, body) => apiRequest(`/settings/lead-sources/${id}`, { method: 'PATCH', body }),
  removeSource: (id) => apiRequest(`/settings/lead-sources/${id}`, { method: 'DELETE' }),

  branches: () => apiRequest('/settings/branches'),
  createBranch: (body) => apiRequest('/settings/branches', { method: 'POST', body }),
  updateBranch: (id, body) => apiRequest(`/settings/branches/${id}`, { method: 'PATCH', body }),
  deleteBranch: (id) => apiRequest(`/settings/branches/${id}`, { method: 'DELETE' }),

  crmOptions: () => apiRequest('/settings/crm-options'),
  saveCrmOptions: (kind, items) => apiRequest(`/settings/crm-options/${kind}`, { method: 'PUT', body: { items } }),
  customFields: () => apiRequest('/settings/custom-fields'),
  saveCustomFields: (fields) => apiRequest('/settings/custom-fields', { method: 'PUT', body: { fields } }),

  platformLimits: () => apiRequest('/platform/limits'),
  saveLimits: (body) => apiRequest('/platform/limits', { method: 'PATCH', body }),
  storageSummary: () => apiRequest('/files/summary'),
  files: (params) => apiRequest(`/files${toQueryString(params)}`),
  /** The logo is behind the login, so it is fetched with the token as a blob. A missing logo resolves to null. */
  logoBlob: async () => {
    try {
      const response = await apiRequest('/files/logo', { raw: true });
      if (response.status === 204) return null; // no logo uploaded yet
      return await response.blob();
    } catch (error) {
      if (error?.status === 404 || !error?.status) return null;
      throw error;
    }
  },
  uploadLogo: (file) => {
    const form = new FormData();
    form.append('file', file);
    return apiRequest('/files/logo', { method: 'PUT', body: form });
  },
  removeLogo: () => apiRequest('/files/logo', { method: 'DELETE' }),
  consentHistory: (leadId) => apiRequest(`/leads/${leadId}/consent-history`),
};
