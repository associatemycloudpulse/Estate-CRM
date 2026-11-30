import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '@/lib/query/queryClient';

function Demo() {
  const { data, isLoading } = useQuery({ queryKey: ['demo'], queryFn: async () => 'loaded' });
  return <p>{isLoading ? 'loading' : data}</p>;
}

describe('QueryClientProvider', () => {
  it('fetches and renders data', async () => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <Demo />
      </QueryClientProvider>,
    );
    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(await screen.findByText('loaded')).toBeInTheDocument();
  });

  it('does not retry 4xx errors', () => {
    const retry = createQueryClient().getDefaultOptions().queries.retry;
    expect(retry(0, { status: 403 })).toBe(false);
    expect(retry(0, { status: 500 })).toBe(true);
    expect(retry(1, { status: 500 })).toBe(false);
  });
});
