import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { LoginHistoryPanel, SessionsPanel } from '@/features/auth/components/SessionsPanel';

vi.mock('@/features/auth/api/auth.api', () => ({
  authApi: { sessions: vi.fn(), revokeSession: vi.fn(), revokeOtherSessions: vi.fn(), loginHistory: vi.fn() },
}));
vi.mock('@/features/users/api/users.api', () => ({
  usersApi: { sessions: vi.fn(), revokeSession: vi.fn(), revokeAllSessions: vi.fn(), loginHistory: vi.fn() },
}));
vi.mock('@/lib/auth/session', () => ({ logout: vi.fn() }));
const { authApi } = await import('@/features/auth/api/auth.api');
const { usersApi } = await import('@/features/users/api/users.api');
const { logout } = await import('@/lib/auth/session');

const session = (over = {}) => ({
  id: 's1',
  device: 'Chrome on Windows',
  ip: '10.0.0.5',
  signedInAt: '2026-11-17T08:00:00.000Z',
  lastActiveAt: '2026-11-17T09:00:00.000Z',
  expiresAt: '2026-12-17T08:00:00.000Z',
  current: false,
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe('SessionsPanel (own sessions)', () => {
  it('lists devices and marks this one', async () => {
    authApi.sessions.mockResolvedValue({ data: [session({ id: 'a', current: true }), session({ id: 'b', device: 'Safari on iOS' })] });
    renderWithProviders(<SessionsPanel />);
    expect(await screen.findByText('Safari on iOS')).toBeInTheDocument();
    expect(screen.getByText('This device')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out other devices' })).toBeInTheDocument();
  });

  it('revokes another device after confirming, without signing me out', async () => {
    authApi.sessions.mockResolvedValue({ data: [session({ id: 'a', current: true }), session({ id: 'b', device: 'Safari on iOS' })] });
    authApi.revokeSession.mockResolvedValue({ data: { ok: true } });
    const onMessage = vi.fn();
    renderWithProviders(<SessionsPanel onMessage={onMessage} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(authApi.revokeSession).toHaveBeenCalledWith('b'));
    expect(logout).not.toHaveBeenCalled();
    expect(onMessage).toHaveBeenCalledWith('Device signed out.');
  });

  it('signing out the current device also clears the local sign-in', async () => {
    authApi.sessions.mockResolvedValue({ data: [session({ id: 'a', current: true })] });
    authApi.revokeSession.mockResolvedValue({ data: { ok: true, signedOut: true } });
    renderWithProviders(<SessionsPanel />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(logout).toHaveBeenCalled());
    expect(authApi.revokeSession).toHaveBeenCalledWith('a');
  });

  it('hides "sign out other devices" when there is only this device, and "sign out others" reports the count', async () => {
    authApi.sessions.mockResolvedValue({ data: [session({ id: 'a', current: true })] });
    renderWithProviders(<SessionsPanel />);
    await screen.findByText('This device');
    expect(screen.queryByRole('button', { name: 'Sign out other devices' })).not.toBeInTheDocument();
  });

  it('signs out other devices and shows how many', async () => {
    authApi.sessions.mockResolvedValue({ data: [session({ id: 'a', current: true }), session({ id: 'b' }), session({ id: 'c' })] });
    authApi.revokeOtherSessions.mockResolvedValue({ data: { ended: 2 } });
    const onMessage = vi.fn();
    renderWithProviders(<SessionsPanel onMessage={onMessage} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out other devices' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(onMessage).toHaveBeenCalledWith('Signed out 2 devices.'));
  });

  it('collapses a long list and expands it on request', async () => {
    authApi.sessions.mockResolvedValue({ data: Array.from({ length: 12 }, (_, i) => session({ id: `s${i}`, device: `Device ${i}`, current: i === 0 })) });
    renderWithProviders(<SessionsPanel />);
    await screen.findByText('Device 0');
    expect(screen.queryByText('Device 11')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show all 12 sessions' }));
    expect(screen.getByText('Device 11')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.queryByText('Device 11')).not.toBeInTheDocument();
  });

  it('shows an error state when sessions cannot be loaded', async () => {
    authApi.sessions.mockRejectedValue(new Error('boom'));
    renderWithProviders(<SessionsPanel />);
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  });
});

describe('SessionsPanel (admin, another user)', () => {
  it('uses the user endpoints and offers "sign out everywhere"', async () => {
    usersApi.sessions.mockResolvedValue({ data: [session({ id: 'x' })] });
    usersApi.revokeAllSessions.mockResolvedValue({ data: { ended: 1 } });
    const onMessage = vi.fn();
    renderWithProviders(<SessionsPanel userId="u9" onMessage={onMessage} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(usersApi.revokeAllSessions).toHaveBeenCalledWith('u9'));
    expect(authApi.sessions).not.toHaveBeenCalled();
    expect(onMessage).toHaveBeenCalledWith('Signed out 1 device.');
  });
});

describe('LoginHistoryPanel', () => {
  it('shows each attempt with a readable outcome', async () => {
    authApi.loginHistory.mockResolvedValue({
      data: [
        { id: '1', success: true, outcome: 'ok', device: 'Chrome on Windows', ip: '1.2.3.4', at: '2026-11-17T09:00:00.000Z' },
        { id: '2', success: false, outcome: 'invalid_credentials', device: 'Firefox on Linux', ip: null, at: '2026-11-16T09:00:00.000Z' },
      ],
    });
    renderWithProviders(<LoginHistoryPanel />);
    expect(await screen.findByText('Signed in')).toBeInTheDocument();
    expect(screen.getByText('Wrong password')).toBeInTheDocument();
    expect(screen.getByText('Firefox on Linux')).toBeInTheDocument();
  });

  it('says so when there is nothing yet, and loads another user via the users API', async () => {
    usersApi.loginHistory.mockResolvedValue({ data: [] });
    renderWithProviders(<LoginHistoryPanel userId="u9" />);
    expect(await screen.findByText('No sign-ins recorded yet')).toBeInTheDocument();
    expect(usersApi.loginHistory).toHaveBeenCalledWith('u9');
  });
});
