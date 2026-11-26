/**
 * Auth API only — raw `/auth/*` HTTP calls.
 * Flow (login/logout/bootstrap) → `lib/auth/session.js`
 * Map: `features/auth/README.md`
 */
import { apiRequest } from '@/lib/api/http';

export const authApi = {
  login: (body) => apiRequest('/auth/login', { method: 'POST', auth: false, body }),
  logout: () => apiRequest('/auth/logout', { method: 'POST' }),
  /** Genuine user activity (not polling): restarts the server's 60-minute idle clock. */
  activity: () => apiRequest('/auth/activity', { method: 'POST' }),
  logoutAll: () => apiRequest('/auth/sessions/logout-all', { method: 'POST' }),
  me: () => apiRequest('/auth/me'),
  refresh: () => apiRequest('/auth/refresh', { method: 'POST', auth: false }),
  forgotPassword: (body) => apiRequest('/auth/forgot-password', { method: 'POST', auth: false, body }),
  resetPassword: (body) => apiRequest('/auth/reset-password', { method: 'POST', auth: false, body }),
  updateProfile: (body) => apiRequest('/auth/profile', { method: 'PATCH', body }),
  /** The photo is an image behind the login, so it is fetched with the access token and turned into a blob. */
  avatarBlob: async (version) => {
    const response = await apiRequest(`/auth/avatar?v=${version ?? ''}`, { raw: true });
    return response.blob();
  },
  uploadAvatar: (blob) => {
    const form = new FormData();
    form.append('file', blob, 'avatar.jpg');
    return apiRequest('/auth/avatar', { method: 'POST', body: form });
  },
  removeAvatar: () => apiRequest('/auth/avatar', { method: 'DELETE' }),
  changePassword: (body) => apiRequest('/auth/change-password', { method: 'POST', body }),
  sessions: () => apiRequest('/auth/sessions'),
  revokeSession: (id) => apiRequest(`/auth/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => apiRequest('/auth/sessions/revoke-others', { method: 'POST' }),
  loginHistory: (limit = 20) => apiRequest(`/auth/login-history?limit=${limit}`),
  resendVerification: () => apiRequest('/auth/resend-verification', { method: 'POST' }),
  verifyEmail: (body) => apiRequest('/auth/verify-email', { method: 'POST', auth: false, body }),
};
