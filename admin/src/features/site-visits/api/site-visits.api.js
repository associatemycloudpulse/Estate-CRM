import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

const post = (path, body) => apiRequest(path, { method: 'POST', body });

export const siteVisitsApi = {
  list: (params) => apiRequest(`/site-visits${toQueryString(params)}`),
  calendar: (params) => apiRequest(`/site-visits/calendar${toQueryString(params)}`),
  schedule: (params) => apiRequest(`/site-visits/schedule${toQueryString(params)}`),
  get: (id) => apiRequest(`/site-visits/${id}`),
  history: (id) => apiRequest(`/site-visits/${id}/history`),
  create: (body) => post('/site-visits', body),
  update: (id, body) => apiRequest(`/site-visits/${id}`, { method: 'PATCH', body }),
  saveFeedback: (id, body) => apiRequest(`/site-visits/${id}/feedback`, { method: 'PUT', body }),
  confirm: (id) => post(`/site-visits/${id}/confirm`),
  reschedule: (id, body) => post(`/site-visits/${id}/reschedule`, body),
  cancel: (id, reason) => post(`/site-visits/${id}/cancel`, { reason }),
  noShow: (id) => post(`/site-visits/${id}/no-show`),
  complete: (id, body) => post(`/site-visits/${id}/complete`, body),
};
