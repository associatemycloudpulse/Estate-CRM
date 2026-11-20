import { apiRequest } from '@/lib/api/http';
import { toQueryString } from '@/lib/api/query';

/** Audit-log API: GET /audit-logs and /audit-logs/actions (backend module: audit-logs). */
export const auditLogsApi = {
  auditLogs: (params) => apiRequest(`/audit-logs${toQueryString(params)}`),
  auditActions: () => apiRequest('/audit-logs/actions'),
  /** The filtered trail as a CSV file (needs audit:export). Fetched with the token, so it is returned as a blob. */
  exportCsv: async (params) => (await apiRequest(`/audit-logs/export${toQueryString(params)}`, { raw: true })).blob(),
};
