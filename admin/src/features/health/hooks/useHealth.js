import { useQuery } from '@tanstack/react-query';
import { healthApi } from '@/features/health/api/health.api';

export const HEALTH_POLL_MS = 30_000;

/**
 * What the header shows, from two probes:
 *  - `offline`   the API did not answer at all (server down, network, wrong URL)
 *  - `degraded`  the API answers but the database does not
 *  - `online`    both answer
 */
export function deriveHealth(liveness, database) {
  if (!liveness || liveness.status !== 200) return { status: 'offline', label: 'API unreachable' };
  if (!database || database.status !== 200 || !database.data?.ok) return { status: 'degraded', label: 'Database unavailable' };
  return { status: 'online', label: 'All systems running' };
}

export function useHealth() {
  const query = useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      // A network failure on the first probe means the API is unreachable; the database probe is then pointless.
      const liveness = await healthApi.liveness().catch(() => null);
      const database = liveness?.status === 200 ? await healthApi.database().catch(() => null) : null;
      return { liveness, database, checkedAt: new Date() };
    },
    refetchInterval: HEALTH_POLL_MS,
    staleTime: HEALTH_POLL_MS / 2,
    retry: false,
  });

  if (query.isLoading) return { status: 'checking', label: 'Checking…', refetch: query.refetch, isFetching: true };
  const { liveness, database, checkedAt } = query.data ?? {};
  return {
    ...deriveHealth(liveness, database),
    uptimeSeconds: liveness?.data?.uptimeSeconds ?? null,
    latencyMs: database?.data?.latencyMs ?? null,
    databaseName: database?.data?.name ?? null,
    checkedAt: checkedAt ?? null,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
}
