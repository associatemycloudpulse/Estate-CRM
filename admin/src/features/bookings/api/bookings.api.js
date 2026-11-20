import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

const post = (path, body) => apiRequest(path, { method: 'POST', body });

export const bookingsApi = {
  list: (params) => apiRequest(`/bookings${toQueryString(params)}`),
  summary: () => apiRequest('/bookings/summary'),
  get: (id) => apiRequest(`/bookings/${id}`),
  create: (body) => post('/bookings', body),
  update: (id, body) => apiRequest(`/bookings/${id}`, { method: 'PATCH', body }),
  history: (id) => apiRequest(`/bookings/${id}/history`),
  approveDiscount: (id) => post(`/bookings/${id}/approve-discount`),
  extend: (id, hours) => post(`/bookings/${id}/extend`, { hours }),
  confirm: (id) => post(`/bookings/${id}/confirm`),
  cancel: (id, reason) => post(`/bookings/${id}/cancel`, { reason }),
  requestCancellation: (id, body) => post(`/bookings/${id}/cancel-request`, body),
  approveCancellation: (id) => post(`/bookings/${id}/cancel-approve`),
  rejectCancellation: (id, reason) => post(`/bookings/${id}/cancel-reject`, { reason }),
  verification: (id, body) => apiRequest(`/bookings/${id}/verification`, { method: 'PATCH', body }),
  dealStage: (id, dealStage) => post(`/bookings/${id}/deal-stage`, { dealStage }),
  payments: (id) => apiRequest(`/bookings/${id}/payments`),
  addInstalment: (id, body) => post(`/bookings/${id}/payments`, body),
};
