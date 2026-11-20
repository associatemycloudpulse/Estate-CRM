import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { auditLogsApi } from '@/features/audit-logs/api/audit-logs.api';

/** Paginated audit trail with filters. */
export function useAuditLogs(params) {
  return useQuery({
    queryKey: ['audit-logs', 'list', params],
    queryFn: () => auditLogsApi.auditLogs(params),
    placeholderData: keepPreviousData,
  });
}

/** Distinct action names for the filter dropdown. */
export function useAuditActions() {
  return useQuery({ queryKey: ['audit-logs', 'actions'], queryFn: auditLogsApi.auditActions, staleTime: 60_000 });
}
