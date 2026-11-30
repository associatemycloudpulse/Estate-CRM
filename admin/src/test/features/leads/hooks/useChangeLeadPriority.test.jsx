// Changing the temperature shows at once, is undone when refused, and reloads only the lead and its timeline.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useChangeLeadPriority } from '@/features/leads/hooks/useLeads';

vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { update: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');

let client;
const priority = () => client.getQueryData(['leads', 'detail', 'l1']).data.priority;
const setup = () =>
  renderHook(() => useChangeLeadPriority(), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  }).result;

beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient();
  client.setQueryData(['leads', 'detail', 'l1'], { data: { id: 'l1', priority: 'cold' } });
});

describe('useChangeLeadPriority', () => {
  it('shows the new value before the server answers', async () => {
    leadsApi.update.mockReturnValue(new Promise(() => {}));
    const result = setup();
    act(() => result.current.mutate({ id: 'l1', priority: 'hot' }));
    await waitFor(() => expect(priority()).toBe('hot'));
    expect(leadsApi.update).toHaveBeenCalledWith('l1', { priority: 'hot' });
  });

  it('puts the old value back when the server refuses', async () => {
    leadsApi.update.mockRejectedValue(new Error('No access'));
    const result = setup();
    await act(() => result.current.mutateAsync({ id: 'l1', priority: 'hot' }).catch(() => {}));
    expect(priority()).toBe('cold');
  });

  it('asks again only for the lead and its timeline', async () => {
    leadsApi.update.mockResolvedValue({});
    const spy = vi.spyOn(client, 'invalidateQueries');
    const result = setup();
    await act(() => result.current.mutateAsync({ id: 'l1', priority: 'warm' }));
    const reloaded = spy.mock.calls.map(([f]) => f).filter((f) => f.refetchType !== 'none').map((f) => f.queryKey);
    expect(reloaded).toEqual([['leads', 'detail', 'l1'], ['leads', 'activities', 'l1']]);
  });
});
