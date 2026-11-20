import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const communicationsApi = {
  inbox: (params) => apiRequest(`/communications/inbox${toQueryString(params)}`),
  setStatus: (leadId, status) => apiRequest(`/communications/leads/${leadId}/status`, { method: 'PATCH', body: { status } }),
  messages: (params) => apiRequest(`/communications${toQueryString(params)}`),
  send: (leadId, body) => apiRequest(`/communications/leads/${leadId}/send`, { method: 'POST', body }),
  markRead: (leadId) => apiRequest(`/communications/leads/${leadId}/read`, { method: 'POST' }),
  relink: (leadId, targetLeadId) => apiRequest(`/communications/leads/${leadId}/relink`, { method: 'POST', body: { targetLeadId } }),
  unmatched: () => apiRequest('/communications/unmatched'),
  linkUnmatched: (id, leadId) => apiRequest(`/communications/unmatched/${id}/link`, { method: 'POST', body: { leadId } }),
  dismissUnmatched: (id) => apiRequest(`/communications/unmatched/${id}/dismiss`, { method: 'POST' }),
  resend: (id) => apiRequest(`/communications/${id}/resend`, { method: 'POST' }),

  templates: (params) => apiRequest(`/communications/templates${toQueryString(params)}`),
  createTemplate: (body) => apiRequest('/communications/templates', { method: 'POST', body }),
  updateTemplate: (id, body) => apiRequest(`/communications/templates/${id}`, { method: 'PATCH', body }),
  deleteTemplate: (id) => apiRequest(`/communications/templates/${id}`, { method: 'DELETE' }),
  checkTemplateStatus: (id) => apiRequest(`/communications/templates/${id}/check-status`, { method: 'POST' }),
};
