import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const paymentsApi = {
  list: (params) => apiRequest(`/payments${toQueryString(params)}`),
  summary: () => apiRequest('/payments/summary'),
  transactions: (params) => apiRequest(`/payments/transactions${toQueryString(params)}`),
  update: (id, body) => apiRequest(`/payments/${id}`, { method: 'PATCH', body }),
  addTransaction: (id, body) => apiRequest(`/payments/${id}/transactions`, { method: 'POST', body }),
  voidTransaction: (id, transactionId, reason) =>
    apiRequest(`/payments/${id}/transactions/${transactionId}/void`, { method: 'POST', body: { reason } }),
  waive: (id, reason) => apiRequest(`/payments/${id}/waive`, { method: 'POST', body: { reason } }),
};
