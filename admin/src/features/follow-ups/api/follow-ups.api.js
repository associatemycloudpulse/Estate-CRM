import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const followUpsApi = {
  list: (params) => apiRequest(`/follow-ups${toQueryString(params)}`),
  counts: () => apiRequest('/follow-ups/counts'),
  calendar: (params) => apiRequest(`/follow-ups/calendar${toQueryString(params)}`),
  assignees: (params) => apiRequest(`/follow-ups/assignees${toQueryString(params)}`),
  get: (id) => apiRequest(`/follow-ups/${id}`),
  history: (id) => apiRequest(`/follow-ups/${id}/history`),
  reminders: (id) => apiRequest(`/follow-ups/${id}/reminders`),
  create: (body) => apiRequest('/follow-ups', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/follow-ups/${id}`, { method: 'PATCH', body }),
  reschedule: (id, body) => apiRequest(`/follow-ups/${id}/reschedule`, { method: 'POST', body }),
  start: (id) => apiRequest(`/follow-ups/${id}/start`, { method: 'POST' }),
  complete: (id, body) => apiRequest(`/follow-ups/${id}/complete`, { method: 'POST', body }),
  updateOutcome: (id, body) => apiRequest(`/follow-ups/${id}/outcome`, { method: 'PATCH', body }),
  cancel: (id, body = {}) => apiRequest(`/follow-ups/${id}/cancel`, { method: 'POST', body }),
  addNote: (id, body) => apiRequest(`/follow-ups/${id}/notes`, { method: 'POST', body }),
  updateNote: (id, noteId, body) => apiRequest(`/follow-ups/${id}/notes/${noteId}`, { method: 'PATCH', body }),
  deleteNote: (id, noteId) => apiRequest(`/follow-ups/${id}/notes/${noteId}`, { method: 'DELETE' }),
};
