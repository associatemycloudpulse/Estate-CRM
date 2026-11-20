import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const automationApi = {
  catalog: () => apiRequest('/automation/catalog'),
  rules: (params) => apiRequest(`/automation/rules${toQueryString(params)}`),
  rule: (id) => apiRequest(`/automation/rules/${id}`),
  createRule: (body) => apiRequest('/automation/rules', { method: 'POST', body }),
  updateRule: (id, body) => apiRequest(`/automation/rules/${id}`, { method: 'PUT', body }),
  preview: (body) => apiRequest('/automation/rules/preview', { method: 'POST', body }),
  testRule: (id, body) => apiRequest(`/automation/rules/${id}/test`, { method: 'POST', body }),
  setEnabled: (id, enabled) => apiRequest(`/automation/rules/${id}/${enabled ? 'enable' : 'disable'}`, { method: 'POST' }),
  deleteRule: (id) => apiRequest(`/automation/rules/${id}`, { method: 'DELETE' }),
  executions: (params) => apiRequest(`/automation/executions${toQueryString(params)}`),
  executionCounts: () => apiRequest('/automation/executions/counts'),
  retryExecution: (id) => apiRequest(`/automation/executions/${id}/retry`, { method: 'POST' }),

  scoringConfig: () => apiRequest('/scoring/config'),
  saveScoringConfig: (body) => apiRequest('/scoring/config', { method: 'PUT', body }),
  leadScore: (leadId) => apiRequest(`/scoring/leads/${leadId}`),
  refreshLeadScore: (leadId) => apiRequest(`/scoring/leads/${leadId}/refresh`, { method: 'POST' }),
  leadMatches: (leadId) => apiRequest(`/matching/leads/${leadId}`),
};
