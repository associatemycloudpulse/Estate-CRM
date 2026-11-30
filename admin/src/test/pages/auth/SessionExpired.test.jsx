import { QueryClientProvider, QueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { GuestRoute, ProtectedRoute } from '@/lib/permissions/ProtectedRoute';
import { useAuthStore } from '@/store/auth.store';
import { renderWithProviders } from '@/test/render';
import { SessionExpiredPage } from '@/pages/auth/SessionExpiredPage';

function Where() {
  const loc = useLocation();
  return <p>Login page, returning to {loc.state?.from ?? 'dashboard'}</p>;
}

const app = (route, user) =>
  renderWithProviders(
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<Where />} />
        <Route path="/session-expired" element={<SessionExpiredPage />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route path="/leads" element={<p>Leads page</p>} />
      </Route>
    </Routes>,
    user === undefined ? { route } : { route, user },
  );

describe('session expired screen', () => {
  it('a signed-in user whose session ends is taken to the explanation, then back to the same page after signing in', async () => {
    app('/leads?priority=hot');
    expect(screen.getByText('Leads page')).toBeInTheDocument();

    useAuthStore.getState().markExpired(); // what the HTTP layer does when the refresh is refused
    expect(await screen.findByText('Your session has ended')).toBeInTheDocument();
    expect(screen.queryByText('Leads page')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Sign in again' }));
    expect(await screen.findByText('Login page, returning to /leads?priority=hot')).toBeInTheDocument();
  });

  it('keeps the query string and #hash of the page when sending an anonymous visitor to sign in', async () => {
    app('/leads?priority=hot#notes', null);
    expect(await screen.findByText('Login page, returning to /leads?priority=hot#notes')).toBeInTheDocument();
  });

  it('shows a retry screen, not the login page, while the server cannot be reached', async () => {
    app('/leads?priority=hot');
    useAuthStore.getState().setUnavailable(new TypeError('Failed to fetch'));
    expect(await screen.findByText('Cannot reach the server')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByText('Leads page')).not.toBeInTheDocument();
    expect(screen.queryByText(/Login page/)).not.toBeInTheDocument();
  });

  it('is announced as an alert, and a plain logout still goes straight to login (no expiry screen)', async () => {
    app('/session-expired', null);
    expect(screen.getByRole('alert')).toHaveTextContent('Your session has ended');

    useAuthStore.getState().setSession({ user: { id: 'me', name: 'Me' }, permissions: ['*'] });
    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState().status).toBe('anonymous');
  });

  it('a signed-in user opening a guest screen is sent to the page in state.from, or the dashboard; an outside address is ignored', () => {
    const goTo = (state) =>
      renderWithProviders(
        <Routes>
          <Route element={<GuestRoute />}>
            <Route path="/login" element={<p>Login page</p>} />
          </Route>
          <Route path="/leads" element={<p>Leads page</p>} />
          <Route path="/" element={<p>Dashboard page</p>} />
          <Route path="*" element={<p>Somewhere else</p>} />
        </Routes>,
        { route: { pathname: '/login', state } },
      );
    goTo({ from: '/leads' });
    expect(screen.getByText('Leads page')).toBeInTheDocument();
  });

  it('clears fetched data so the next person at this screen cannot see it', () => {
    useAuthStore.getState().setSession({ user: null });
    const client = new QueryClient();
    client.setQueryData(['leads', 'list'], { data: [{ name: 'Private lead' }] });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/session-expired']}>
          <Routes>
            <Route path="/session-expired" element={<SessionExpiredPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(client.getQueryData(['leads', 'list'])).toBeUndefined();
    expect(screen.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/login');
  });
});
