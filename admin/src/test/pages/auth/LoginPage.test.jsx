import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { useToastStore } from '@/store/toast.store';
import { renderWithProviders } from '@/test/render';
import { LoginPage } from '@/pages/auth/LoginPage';

vi.mock('@/lib/auth/session', () => ({ login: vi.fn() }));
const { login } = await import('@/lib/auth/session');

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.getState().clear();
});

const page = () =>
  renderWithProviders(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<p>Dashboard</p>} />
    </Routes>,
    { route: '/login' },
  );

describe('LoginPage', () => {
  it('warns that the email or password is wrong, without saying which', async () => {
    login.mockRejectedValue(new ApiError('Invalid email or password', { status: 401, code: 'INVALID_CREDENTIALS' }));
    page();
    await userEvent.type(screen.getByLabelText(/work email/i), 'asha@example.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'wrong-pass-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is wrong');
  });

  it('shows the server message for other failures, such as a locked account', async () => {
    login.mockRejectedValue(new ApiError('Account temporarily locked', { status: 423, code: 'LOCKED' }));
    page();
    await userEvent.type(screen.getByLabelText(/work email/i), 'asha@example.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'whatever-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Account temporarily locked');
  });

  it('welcomes the person by first name after a successful sign-in', async () => {
    login.mockResolvedValue({ id: 'u1', name: 'Asha Verma', email: 'asha@example.com' });
    page();
    await userEvent.type(screen.getByLabelText(/work email/i), 'asha@example.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'correct-pass-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('Welcome back, Asha!');
  });
});

describe('LoginPage validation', () => {
  it('shows a message under each empty field instead of the browser bubble, and does not call the server', async () => {
    login.mockClear();
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your work email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/work email/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('rejects a badly formed email, and clears the message once the person types', async () => {
    page();
    await userEvent.type(screen.getByLabelText(/work email/i), 'not-an-email');
    await userEvent.type(screen.getByLabelText(/^password/i), 'secret-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/work email/i), 'x');
    expect(screen.queryByText('Enter a valid email address')).not.toBeInTheDocument();
  });
});
