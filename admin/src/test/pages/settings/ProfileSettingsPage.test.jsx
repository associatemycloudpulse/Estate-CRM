import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { socketOrigin, bindRealtime } from '@/lib/realtime/useRealtime';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/store/auth.store';
import { ProfileSettingsPage } from '@/pages/settings/ProfileSettingsPage';

vi.mock('@/features/auth/api/auth.api', () => ({
  authApi: { updateProfile: vi.fn(), changePassword: vi.fn(), logout: vi.fn(), sessions: vi.fn(), loginHistory: vi.fn(), resendVerification: vi.fn(), revokeSession: vi.fn(), revokeOtherSessions: vi.fn() },
}));
vi.mock('@/lib/auth/session', () => ({ logout: vi.fn() }));
const { authApi } = await import('@/features/auth/api/auth.api');
const { logout } = await import('@/lib/auth/session');

const user = { id: 'me', name: 'Meera Shah', email: 'meera@test.local', phone: '+91 98765 11111' };
const render = () => renderWithProviders(<ProfileSettingsPage />, { user, permissions: ['lead:view'] });

beforeEach(() => {
  vi.clearAllMocks();
  authApi.sessions.mockResolvedValue({ data: [] });
  authApi.loginHistory.mockResolvedValue({ data: [] });
});
afterEach(() => vi.useRealTimers());

describe('ProfileSettingsPage', () => {
  it('shows the current details with a read-only email', async () => {
    render();
    expect(await screen.findByDisplayValue('Meera Shah')).toBeInTheDocument();
    expect(screen.getByDisplayValue('+91 98765 11111')).toBeInTheDocument();
    expect(screen.getByDisplayValue('meera@test.local')).toBeDisabled();
  });

  it('validates, saves, and updates the signed-in user in the store', async () => {
    authApi.updateProfile.mockResolvedValue({ data: { user: { ...user, name: 'Meera S' } } });
    render();
    const name = await screen.findByDisplayValue('Meera Shah');
    await userEvent.clear(name);
    await userEvent.type(name, 'M');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(authApi.updateProfile).not.toHaveBeenCalled();

    await userEvent.type(name, 'eera S');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(authApi.updateProfile).toHaveBeenCalledWith({ name: 'Meera S', phone: '+91 98765 11111' }));
    expect(await screen.findByText('Profile updated.')).toBeInTheDocument();
    expect(useAuthStore.getState().user.name).toBe('Meera S');
    expect(useAuthStore.getState().permissions).toEqual(['lead:view']); // permissions untouched
  });

  it('clears the phone by sending null, and maps server errors to the field', async () => {
    authApi.updateProfile.mockRejectedValueOnce(new ApiError('Validation failed', { status: 422, details: [{ path: 'phone', message: 'Invalid phone number' }] }));
    render();
    const phone = await screen.findByDisplayValue('+91 98765 11111');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Invalid phone number')).toBeInTheDocument();

    authApi.updateProfile.mockResolvedValue({ data: { user: { ...user, phone: null } } });
    await userEvent.clear(phone);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(authApi.updateProfile).toHaveBeenLastCalledWith({ name: 'Meera Shah', phone: null }));
  });

  it('validates the password form before calling the API', async () => {
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Enter your current password')).toBeInTheDocument();
    expect(screen.getByText(/At least 8 characters with a letter and a number\./, { selector: '.invalid-feedback' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/^current password/i), 'OldPassw0rd');
    await userEvent.type(screen.getByLabelText(/^new password/i), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText(/confirm new password/i), 'Different1');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('The passwords do not match')).toBeInTheDocument();
    expect(authApi.changePassword).not.toHaveBeenCalled();
  });

  it('shows a wrong current password beside that field and keeps the user signed in', async () => {
    authApi.changePassword.mockRejectedValue(
      new ApiError('Validation failed', { status: 422, details: [{ path: 'currentPassword', message: 'Your current password is incorrect' }] }),
    );
    render();
    await userEvent.type(await screen.findByLabelText(/^current password/i), 'wrong');
    await userEvent.type(screen.getByLabelText(/^new password/i), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText(/confirm new password/i), 'NewPassw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Your current password is incorrect')).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
  });

  it('signs the user out shortly after a successful password change', async () => {
    authApi.changePassword.mockResolvedValue({ data: { ok: true, reauthenticate: true } });
    render();
    await userEvent.type(await screen.findByLabelText(/^current password/i), 'OldPassw0rd');
    await userEvent.type(screen.getByLabelText(/^new password/i), 'NewPassw0rd');
    await userEvent.type(screen.getByLabelText(/confirm new password/i), 'NewPassw0rd');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await userEvent.click(screen.getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(authApi.changePassword).toHaveBeenCalledWith({ currentPassword: 'OldPassw0rd', newPassword: 'NewPassw0rd' }));
    expect(await screen.findByText('Password changed. Signing you out…')).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1600);
    });
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

describe('realtime helpers', () => {
  it('derives the socket origin from the API base URL', () => {
    expect(socketOrigin('http://localhost:5000/api/v1', 'http://app')).toBe('http://localhost:5000');
    expect(socketOrigin('https://api.example.com/api/v1', 'http://app')).toBe('https://api.example.com');
    expect(socketOrigin('/api/v1', 'http://app')).toBe('http://app');
  });

  it('refreshes the right queries when events arrive and unbinds cleanly', () => {
    const handlers = {};
    const socket = {
      on: vi.fn((event, fn) => {
        handlers[event] = fn;
      }),
      off: vi.fn(),
    };
    const client = { invalidateQueries: vi.fn() };
    const unbind = bindRealtime(socket, client);

    handlers.notification();
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['notifications'] });
    client.invalidateQueries.mockClear();
    handlers['lead:changed']();
    expect(client.invalidateQueries.mock.calls.map((c) => c[0].queryKey[0])).toEqual([
      'leads', 'follow-ups', 'bookings', 'site-visits', 'payments', 'properties', 'projects', // the dashboard has its own authorized signal
    ]);

    client.invalidateQueries.mockClear();
    handlers['communication:changed']();
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['communications'] }); // inbox and open threads refresh at once

    unbind();
    expect(socket.off).toHaveBeenCalledWith('notification');
    expect(socket.off).toHaveBeenCalledWith('lead:changed');
    expect(socket.off).toHaveBeenCalledWith('dashboard:changed');
    expect(socket.off).toHaveBeenCalledWith('communication:changed');
  });
});

describe('ProfileSettingsPage: email verification banner', () => {
  const unverified = { ...user, emailVerifiedAt: null };
  const renderAs = (u) => renderWithProviders(<ProfileSettingsPage />, { user: u, permissions: ['lead:view'] });

  it('is not shown once the address is verified', async () => {
    renderAs({ ...user, emailVerifiedAt: '2026-11-01T10:00:00.000Z' });
    await screen.findByDisplayValue('Meera Shah');
    expect(screen.queryByText(/not verified yet/)).not.toBeInTheDocument();
  });

  it('asks for a new email and confirms it was sent', async () => {
    authApi.resendVerification.mockResolvedValue({ data: { sent: true, delivery: 'sent' } });
    renderAs(unverified);
    await userEvent.click(await screen.findByRole('button', { name: 'Resend email' }));
    expect(authApi.resendVerification).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Verification email sent. Check your inbox.')).toBeInTheDocument();
  });

  it('says so when the server cannot send email', async () => {
    authApi.resendVerification.mockResolvedValue({ data: { sent: false, delivery: 'not_configured' } });
    renderAs(unverified);
    await userEvent.click(await screen.findByRole('button', { name: 'Resend email' }));
    expect(await screen.findByText(/Email is not set up on this server yet/)).toBeInTheDocument();
  });

  it('shows the wait message, and hides the banner if the server says it is already verified', async () => {
    authApi.resendVerification.mockRejectedValueOnce(new ApiError('Please wait a minute before asking again', { status: 429, code: 'TOO_SOON' }));
    renderAs(unverified);
    await userEvent.click(await screen.findByRole('button', { name: 'Resend email' }));
    expect(await screen.findByText('Please wait a minute before asking again')).toBeInTheDocument();

    authApi.resendVerification.mockRejectedValueOnce(new ApiError('already', { status: 409, code: 'ALREADY_VERIFIED' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resend email' }));
    await waitFor(() => expect(screen.queryByText(/not verified yet/)).not.toBeInTheDocument());
  });
});
