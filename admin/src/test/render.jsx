import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastHost } from '@/components/ui/ToastHost';
import { createQueryClient } from '@/lib/query/queryClient';
import { useToastStore } from '@/store/toast.store';
import { useAuthStore } from '@/store/auth.store';

/** Renders UI with a fresh query client, router and a signed-in user holding `permissions`. */
export function renderWithProviders(ui, { permissions = ['*'], route = '/', user = { id: 'me', name: 'Me', roleKey: 'company_admin' }, ledTeams = [], client = createQueryClient() } = {}) {
  useAuthStore.getState().setSession({ user, permissions, ledTeams });
  useToastStore.getState().clear(); // a toast from the previous test must not leak into this one
  client.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      <ToastHost />
    </QueryClientProvider>,
  );
}
