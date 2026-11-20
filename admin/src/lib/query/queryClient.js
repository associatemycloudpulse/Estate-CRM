import { QueryClient } from '@tanstack/react-query';

/** Don't retry auth/validation/permission failures; retry network/5xx once. */
function shouldRetry(failureCount, error) {
  const status = error?.status ?? 0;
  if (status >= 400 && status < 500) return false;
  return failureCount < 1;
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: shouldRetry,
      },
      mutations: { retry: false },
    },
  });
}

export const queryClient = createQueryClient();
