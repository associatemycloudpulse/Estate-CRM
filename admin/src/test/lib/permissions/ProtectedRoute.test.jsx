// Where the next sign-in starts: back on the page for an interrupted visit, on the dashboard after a deliberate sign-out.
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/store/auth.store';
import { queryClient } from '@/lib/query/queryClient';
import { ProtectedRoute } from '@/lib/permissions/ProtectedRoute';
import { safeReturnPath } from '@/lib/permissions/returnPath';

vi.mock('@/features/auth/api/auth.api', () => ({ authApi: { login: vi.fn(), logout: vi.fn() } }));
const { authApi } = await import('@/features/auth/api/auth.api');
const { login, logout } = await import('@/lib/auth/session');

function SignIn() {
  return <div>return to: {useLocation().state?.from ?? 'none'}</div>;
}

const open = () =>
  render(
    <MemoryRouter initialEntries={['/leads?priority=hot']}>
      <Routes>
        <Route path="/login" element={<SignIn />} />
        <Route path="/leads" element={<ProtectedRoute><div>Leads</div></ProtectedRoute>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => useAuthStore.getState().clearSession());

describe('ProtectedRoute: where sign-in returns to', () => {
  it('remembers the page for someone who arrives signed out', () => {
    open();
    expect(screen.getByText('return to: /leads?priority=hot')).toBeInTheDocument();
  });

  it('forgets the page after a deliberate sign-out', async () => {
    useAuthStore.getState().setSession({ user: { id: 'u1' } });
    await logout();
    open();
    expect(screen.getByText('return to: none')).toBeInTheDocument();
  });
});

describe('signing in after someone else', () => {
  const signIn = async (id) => {
    authApi.login.mockResolvedValue({ data: { user: { id }, accessToken: 'tok' } });
    await login({ email: 'a@b.com', password: 'x' });
    return safeReturnPath('/leads', { switchedUser: useAuthStore.getState().switchedUser });
  };

  it('reopens the page for the same person, but not for a different one', async () => {
    await signIn('u1');
    useAuthStore.getState().markExpired('idle');
    expect(await signIn('u1')).toBe('/leads');
    useAuthStore.getState().markExpired('idle');
    expect(await signIn('u2')).toBe('/');
    expect(sessionStorage.getItem('estate_last_user')).toBe('u2');
  });

  it('drops data fetched for the earlier session', async () => {
    queryClient.setQueryData(['leads'], ['private']);
    await signIn('u3');
    expect(queryClient.getQueryData(['leads'])).toBeUndefined();
  });
});
