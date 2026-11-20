import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/features/dashboard/api/dashboard.api';

/** Dashboard metrics; refreshed every 2 minutes. */
export function useDashboard() {
  return useQuery({ queryKey: ['dashboard'], queryFn: dashboardApi.dashboard, refetchInterval: 120_000 });
}

/**
 * Executive dashboard figures and charts for a period and filters. All queries sit under the ['dashboard'] key, so the
 * realtime `lead:changed` signal refreshes them. The previous result stays on screen while a new period loads.
 */
export function useDashboardOverview(params, options = {}) {
  return useQuery({
    queryKey: ['dashboard', 'overview', params],
    queryFn: () => dashboardApi.overview(params),
    placeholderData: keepPreviousData,
    refetchInterval: 120_000,
    ...options,
  });
}

export function useDashboardSections(params, options = {}) {
  return useQuery({
    queryKey: ['dashboard', 'sections', params],
    queryFn: () => dashboardApi.sections(params),
    placeholderData: keepPreviousData,
    refetchInterval: 120_000,
    ...options,
  });
}
