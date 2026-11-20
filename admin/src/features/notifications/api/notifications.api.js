import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

export const notificationsApi = {
  list: (params) => apiRequest(`/notifications${toQueryString(params)}`),
  unreadCount: () => apiRequest('/notifications/unread-count'),
  markRead: (id) => apiRequest(`/notifications/${id}/read`, { method: 'POST' }),
  markAllRead: () => apiRequest('/notifications/read-all', { method: 'POST' }),
  preferences: () => apiRequest('/notifications/preferences'),
  updatePreferences: (groups) => apiRequest('/notifications/preferences', { method: 'PUT', body: { groups } }),
};
