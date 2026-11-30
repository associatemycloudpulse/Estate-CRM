import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { NotificationPreferences } from '@/features/notifications/components/NotificationPreferences';

vi.mock('@/features/notifications/api/notifications.api', () => ({
  notificationsApi: { list: vi.fn(), unreadCount: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn(), preferences: vi.fn(), updatePreferences: vi.fn() },
}));
const { notificationsApi } = await import('@/features/notifications/api/notifications.api');

const groups = (over = {}) => ({
  data: [
    { key: 'lead_assignment', label: 'Lead assigned or reassigned', enabled: true, locked: false },
    { key: 'payment_overdue', label: 'Payment overdue', enabled: true, locked: false },
    { key: 'account', label: 'Access and system notices', enabled: true, locked: true },
  ].map((g) => ({ ...g, ...(over[g.key] ?? {}) })),
});

beforeEach(() => vi.clearAllMocks());

describe('NotificationPreferences', () => {
  it('shows one switch per kind, with the always-on group locked', async () => {
    notificationsApi.preferences.mockResolvedValue(groups({ payment_overdue: { enabled: false } }));
    renderWithProviders(<NotificationPreferences />);
    expect(await screen.findByLabelText('Lead assigned or reassigned')).toBeChecked();
    expect(screen.getByLabelText('Payment overdue')).not.toBeChecked();
    const locked = screen.getByLabelText('Access and system notices (always on)');
    expect(locked).toBeChecked();
    expect(locked).toBeDisabled();
  });

  it('saves a change straight away and shows what the server saved', async () => {
    notificationsApi.preferences.mockResolvedValue(groups());
    notificationsApi.updatePreferences.mockResolvedValue(groups({ lead_assignment: { enabled: false } }));
    renderWithProviders(<NotificationPreferences />);
    await userEvent.click(await screen.findByLabelText('Lead assigned or reassigned'));
    await waitFor(() => expect(notificationsApi.updatePreferences).toHaveBeenCalledWith({ lead_assignment: false }));
    await waitFor(() => expect(screen.getByLabelText('Lead assigned or reassigned')).not.toBeChecked());
  });

  it('moves the switch at once, before the server has answered, and does not lock it meanwhile', async () => {
    notificationsApi.preferences.mockResolvedValue(groups());
    notificationsApi.updatePreferences.mockReturnValue(new Promise(() => {})); // never answers
    renderWithProviders(<NotificationPreferences />);
    const sw = await screen.findByLabelText('Lead assigned or reassigned');
    await userEvent.click(sw);
    expect(screen.getByLabelText('Lead assigned or reassigned')).not.toBeChecked();
    expect(screen.getByLabelText('Lead assigned or reassigned')).toBeEnabled();
    await userEvent.click(screen.getByLabelText('Payment overdue')); // another switch can be changed straight away too
    expect(screen.getByLabelText('Payment overdue')).not.toBeChecked();
    expect(notificationsApi.updatePreferences).toHaveBeenCalledTimes(2);
  });

  it('keeps the old setting and says why when saving fails', async () => {
    notificationsApi.preferences.mockResolvedValue(groups());
    notificationsApi.updatePreferences.mockRejectedValue(new ApiError('Could not save', { status: 500 }));
    renderWithProviders(<NotificationPreferences />);
    await userEvent.click(await screen.findByLabelText('Payment overdue'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.getByLabelText('Payment overdue')).toBeChecked();
  });

  it('shows an error state with retry when the settings cannot be loaded', async () => {
    notificationsApi.preferences.mockRejectedValue(new ApiError('boom', { status: 500 }));
    renderWithProviders(<NotificationPreferences />);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });
});
