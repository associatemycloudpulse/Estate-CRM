import { BASE_URL } from '@/lib/api/http';

/**
 * Health probes are public and must report a failing answer (503) instead of throwing it away,
 * so they use fetch directly rather than the shared client (which turns every non-2xx into an error
 * and retries 401s). A network failure rejects; any HTTP answer resolves with its status and body.
 */
async function probe(path) {
  const response = await fetch(`${BASE_URL}${path}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  let body = null;
  try {
    body = await response.json();
  } catch {
    // a proxy error page or empty body: the status code alone says what we need
  }
  return { status: response.status, data: body?.data ?? null };
}

export const healthApi = {
  liveness: () => probe('/health'),
  database: () => probe('/health/db'),
};
