import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const propertiesApi = {
  list: (params) => apiRequest(`/properties${toQueryString(params)}`),
  summary: (params) => apiRequest(`/properties/summary${toQueryString(params)}`),
  available: (params) => apiRequest(`/properties/available${toQueryString(params)}`),
  get: (id) => apiRequest(`/properties/${id}`),
  create: (body) => apiRequest('/properties', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/properties/${id}`, { method: 'PATCH', body }),
  priceHistory: (id) => apiRequest(`/properties/${id}/price-history`),
  statusHistory: (id) => apiRequest(`/properties/${id}/status-history`),
  changePrice: (id, body) => apiRequest(`/properties/${id}/price`, { method: 'POST', body }),
  setStatus: (id, body) => apiRequest(`/properties/${id}/status`, { method: 'POST', body }),
  archive: (id) => apiRequest(`/properties/${id}/archive`, { method: 'POST' }),
  restore: (id) => apiRequest(`/properties/${id}/restore`, { method: 'POST' }),
};
