import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssignmentSettingsForm } from '@/features/settings/components/AssignmentSettingsForm';
import { renderWithProviders } from '@/test/render';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';

vi.mock('@/lib/auth/session', () => ({ requestPasswordReset: vi.fn(), resetPassword: vi.fn() }));
const { requestPasswordReset, resetPassword } = await import('@/lib/auth/session');

beforeEach(() => vi.clearAllMocks());

describe('ForgotPasswordPage validation', () => {
  it('refuses a blank or spaces-only email and a malformed one, without calling the server', async () => {
    renderWithProviders(<ForgotPasswordPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter your work email')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/work email/i), '    ');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter your work email')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/work email/i));
    await userEvent.type(screen.getByLabelText(/work email/i), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });

  it('sends a valid email (trimmed) and clears the message as the person types', async () => {
    requestPasswordReset.mockResolvedValue({});
    renderWithProviders(<ForgotPasswordPage />);
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText('Enter your work email')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/work email/i), '  asha@example.com ');
    expect(screen.queryByText('Enter your work email')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => expect(requestPasswordReset).toHaveBeenCalledWith('asha@example.com'));
  });
});

describe('ResetPasswordPage validation', () => {
  const page = () =>
    renderWithProviders(
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>,
      { route: '/reset-password?token=abc' },
    );

  // The page asks for the new password twice. getByLabelText(/new password/i) would match both boxes, so use exact labels.
  const fieldByLabel = (text) => screen.getByText(text, { selector: 'label' }).closest('.crm-form-field').querySelector('input');
  const WEAK = 'At least 8 characters with a letter and a number.';

  it('refuses blank, spaces-only and weak passwords without calling the server', async () => {
    page();
    const button = screen.getByRole('button', { name: 'Update password' });
    await userEvent.click(button);
    expect(await screen.findByText('Enter a new password')).toBeInTheDocument();
    const password = fieldByLabel('New password');
    await userEvent.type(password, '        ');
    await userEvent.click(button);
    expect(await screen.findByText('Enter a new password')).toBeInTheDocument();
    for (const weak of ['short1', 'longpasswordnodigits', '1234567890']) {
      await userEvent.clear(password);
      await userEvent.type(password, weak);
      await userEvent.type(fieldByLabel('Confirm new password'), '{Control>}a{/Control}{Backspace}');
      await userEvent.type(fieldByLabel('Confirm new password'), weak);
      await userEvent.click(button);
      expect(await screen.findAllByText(WEAK)).not.toHaveLength(0);
    }
    expect(resetPassword).not.toHaveBeenCalled();
  }, 20000); // types three passwords twice: close to the 5s default when the whole suite runs in parallel

  it('refuses when the two boxes differ', async () => {
    page();
    await userEvent.type(fieldByLabel('New password'), 'Strong123');
    await userEvent.type(fieldByLabel('Confirm new password'), 'Strong124');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('The passwords do not match')).toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('accepts a strong password that is typed twice', async () => {
    resetPassword.mockResolvedValue({});
    page();
    await userEvent.type(fieldByLabel('New password'), 'Strong123');
    await userEvent.type(fieldByLabel('Confirm new password'), 'Strong123');
    await userEvent.click(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() => expect(resetPassword).toHaveBeenCalledWith({ token: 'abc', password: 'Strong123' }));
    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });
});

describe('AssignmentSettingsForm: a blank box is not zero', () => {
  const settings = {
    assignment: { mode: 'manual', responseTargetMinutes: 60, acceptanceRequired: false },
    followUp: { defaultReminderMinutesBefore: 30, escalationAfterOverdueCount: 3 },
    booking: { reservationHoldHours: 48, discountApprovalThresholdPercent: 5 },
  };

  it.each([
    [/default reminder/i, 'followUp.defaultReminderMinutesBefore'],
    [/escalat/i, 'followUp.escalationAfterOverdueCount'],
    [/discount/i, 'booking.discountApprovalThresholdPercent'],
  ])('clearing %s blocks the save', async (label) => {
    const onSave = vi.fn();
    renderWithProviders(<AssignmentSettingsForm settings={settings} canManage onSave={onSave} />);
    const field = screen.getAllByLabelText(label)[0];
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave).not.toHaveBeenCalled();
    expect(document.querySelector('.invalid-feedback')).not.toBeNull();
  });

  it('saves when every box is filled', async () => {
    const onSave = vi.fn().mockResolvedValue();
    renderWithProviders(<AssignmentSettingsForm settings={settings} canManage onSave={onSave} />);
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  });
});
