import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { LoginPage } from '@/pages/auth/LoginPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';
import { VerifyEmailPage } from '@/pages/auth/VerifyEmailPage';

vi.mock('@/lib/auth/session', () => ({ login: vi.fn(), resetPassword: vi.fn(), requestPasswordReset: vi.fn() }));
vi.mock('@/features/auth/api/auth.api', () => ({ authApi: { verifyEmail: vi.fn() } }));
const { resetPassword } = await import('@/lib/auth/session');
const { authApi } = await import('@/features/auth/api/auth.api');

beforeEach(() => vi.clearAllMocks());

const fieldByLabel = (text) => screen.getByText(text, { selector: 'label' }).closest('.crm-form-field').querySelector('input');

describe('ResetPasswordPage from the emailed link', () => {
  const page = (route) =>
    renderWithProviders(
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/forgot-password" element={<p>Forgot page</p>} />
        <Route path="/login" element={<LoginPage />} />
      </Routes>,
      { route },
    );

  it('without a token it explains and offers a new link instead of a dead form', async () => {
    page('/reset-password');
    expect(screen.getByText('Reset link missing')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Update password' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Request a new link' }));
    expect(await screen.findByText('Forgot page')).toBeInTheDocument();
  });

  it('an used or expired link shows a clear message with a way to ask again', async () => {
    resetPassword.mockRejectedValue(new ApiError('This password reset link is invalid or has expired', { status: 400, code: 'INVALID_TOKEN' }));
    page('/reset-password?token=abcdefghijkl');
    await userEvent.type(fieldByLabel('New password'), 'Strong123');
    await userEvent.type(fieldByLabel('Confirm new password'), 'Strong123');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText(/already been used, or has expired/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request a new link' })).toBeInTheDocument();
  });

  it('after success the sign-in page says the password was updated', async () => {
    resetPassword.mockResolvedValue({});
    page('/reset-password?token=abcdefghijkl');
    await userEvent.type(fieldByLabel('New password'), 'Strong123');
    await userEvent.type(fieldByLabel('Confirm new password'), 'Strong123');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Password updated. Sign in with your new password.')).toBeInTheDocument();
  });
});

describe('VerifyEmailPage', () => {
  const page = (route) => renderWithProviders(<Routes><Route path="/verify-email" element={<VerifyEmailPage />} /></Routes>, { route });

  it('verifies once with the token from the link and says so', async () => {
    authApi.verifyEmail.mockResolvedValue({ data: { ok: true } });
    page('/verify-email?token=abcdefghijkl');
    expect(await screen.findByText('Email verified')).toBeInTheDocument();
    expect(authApi.verifyEmail).toHaveBeenCalledTimes(1);
    expect(authApi.verifyEmail).toHaveBeenCalledWith({ token: 'abcdefghijkl' });
  });

  it('shows the server reason when the link is bad', async () => {
    authApi.verifyEmail.mockRejectedValue(new ApiError('This verification link is invalid or has expired', { status: 400, code: 'INVALID_TOKEN' }));
    page('/verify-email?token=abcdefghijkl');
    expect(await screen.findByText('Could not verify email')).toBeInTheDocument();
    expect(screen.getByText('This verification link is invalid or has expired')).toBeInTheDocument();
  });

  it('without a token it does not call the server', async () => {
    page('/verify-email');
    expect(await screen.findByText('Missing verification token')).toBeInTheDocument();
    await waitFor(() => expect(authApi.verifyEmail).not.toHaveBeenCalled());
  });
});
