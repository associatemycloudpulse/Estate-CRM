import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const leadsApi = {
  list: (params) => apiRequest(`/leads${toQueryString(params)}`),
  get: (id) => apiRequest(`/leads/${id}`),
  create: (body) => apiRequest('/leads', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/leads/${id}`, { method: 'PATCH', body }),
  updateConsent: (id, body) => apiRequest(`/leads/${id}/consent`, { method: 'PATCH', body }),
  changeStage: (id, body) => apiRequest(`/leads/${id}/stage`, { method: 'POST', body }),
  archive: (id) => apiRequest(`/leads/${id}/archive`, { method: 'PATCH' }),
  restore: (id) => apiRequest(`/leads/${id}/restore`, { method: 'PATCH' }),
  remove: (id) => apiRequest(`/leads/${id}`, { method: 'DELETE' }),
  stageHistory: (id) => apiRequest(`/leads/${id}/stage-history`),
  activities: (id, params) => apiRequest(`/leads/${id}/activities${toQueryString(params)}`),
  checkDuplicate: (params) => apiRequest(`/leads/check-duplicate${toQueryString(params)}`),
  userOptions: () => apiRequest('/users/options'),
  assignmentOptions: () => apiRequest('/leads/assignment-options'),

  addNote: (id, body) => apiRequest(`/leads/${id}/notes`, { method: 'POST', body }),
  updateNote: (id, noteId, body) => apiRequest(`/leads/${id}/notes/${noteId}`, { method: 'PATCH', body }),
  deleteNote: (id, noteId) => apiRequest(`/leads/${id}/notes/${noteId}`, { method: 'DELETE' }),
  tags: () => apiRequest('/leads/tags'),
  campaigns: (params) => apiRequest(`/lead-campaigns${toQueryString(params)}`), // acquisition campaigns, not WhatsApp / email broadcasts
  createCampaign: (body) => apiRequest('/lead-campaigns', { method: 'POST', body }),
  updateCampaign: (id, body) => apiRequest(`/lead-campaigns/${id}`, { method: 'PATCH', body }),

  duplicates: (id) => apiRequest(`/leads/${id}/duplicates`),
  dismissDuplicate: (id) => apiRequest(`/leads/${id}/duplicates/dismiss`, { method: 'POST' }),
  merges: (id) => apiRequest(`/leads/${id}/merges`),
  merge: (id, sourceId) => apiRequest(`/leads/${id}/merge`, { method: 'POST', body: { sourceId } }),

  assign: (id, body) => apiRequest(`/leads/${id}/assign`, { method: 'POST', body }),
  bulkAssign: (body) => apiRequest('/leads/assign', { method: 'POST', body }),
  assignments: (id) => apiRequest(`/leads/${id}/assignments`),
  // One action over up to 100 leads: { action: 'archive'|'restore'|'stage'|'priority', leadIds, ... }. Each lead succeeds or fails on its own.
  bulkUpdate: (body) => apiRequest('/leads/bulk', { method: 'POST', body }),

  attachments: (id) => apiRequest(`/leads/${id}/attachments`),
  uploadAttachment: (id, file) => {
    const form = new FormData();
    form.append('file', file);
    return apiRequest(`/leads/${id}/attachments`, { method: 'POST', body: form });
  },
  deleteAttachment: (id, attachmentId) => apiRequest(`/leads/${id}/attachments/${attachmentId}`, { method: 'DELETE' }),
  importLeads: (file, { dryRun, duplicates }) => {
    const form = new FormData();
    form.append('file', file);
    form.append('dryRun', String(dryRun));
    form.append('duplicates', duplicates);
    return apiRequest('/leads/import', { method: 'POST', body: form });
  },

  pipeline: (params) => apiRequest(`/leads/pipeline${toQueryString(params)}`),
};
