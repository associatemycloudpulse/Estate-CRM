import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsPage } from '@/pages/notifications/NotificationsPage';
import { meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { NotificationBell } from './components/NotificationBell';
import { notificationTarget } from './notificationLink';

vi.mock('@/features/notifications/api/notifications.api', () => ({
  notificationsApi: { list: vi.fn(), unreadCount: vi.fn(), markRead: vi.fn(), markAllRead: vi.fn() },
}));
const { notificationsApi } = await import('@/features/notifications/api/notifications.api');

const note = (over = {}) => ({
  id: 'n1',
  type: 'followup_overdue',
  title: 'Overdue: Call Anita Rao',
  body: 'Anita Rao was due 2026-11-17 10:00',
  link: { kind: 'lead', id: 'l1' },
  read: false,
  createdAt: '2026-11-17T06:00:00.000Z',
  ...over,
});
const second = () => note({ id: 'n3', title: 'Second unread', createdAt: '2026-11-17T05:00:00.000Z' });
const readOne = () => note({ id: 'n2', title: 'Read one', read: true });

/** The bell lives in the header, so it stays on screen while the page changes. */
const withHeader = (
  <>
    <NotificationBell />
    <Routes>
      <Route path="/" element={<p>Home page</p>} />
      <Route path="/leads/:leadId" element={<p>Lead page</p>} />
    </Routes>
  </>
);

const withRoutes = (ui) => (
  <Routes>
    <Route path="/" element={ui} />
    <Route path="/leads/:leadId" element={<p>Lead page</p>} />
    <Route path="/notifications" element={<p>All notifications page</p>} />
  </Routes>
);

/** A small fake server: remembers which messages were read and answers list / count like the real API. */
function fakeServer() {
  const state = { read: new Set(['n2']) };
  const all = () => [note(), second(), readOne()].map((n) => ({ ...n, read: state.read.has(n.id) }));
  notificationsApi.list.mockImplementation(async (params = {}) => {
    const data = all().filter((n) => (params.unread ? !n.read : params.read ? n.read : true));
    return { data, meta: meta(data.length) };
  });
  notificationsApi.unreadCount.mockImplementation(async () => ({ data: { count: all().filter((n) => !n.read).length } }));
  notificationsApi.markRead.mockImplementation(async (id) => {
    state.read.add(id);
    return { data: { ok: true } };
  });
  notificationsApi.markAllRead.mockImplementation(async () => {
    all().forEach((n) => state.read.add(n.id));
    return { data: { updated: 2 } };
  });
  return state;
}

beforeEach(() => {
  vi.clearAllMocks();
  fakeServer();
});

describe('notificationTarget', () => {
  it('links lead notifications to the lead page and others to nothing', () => {
    expect(notificationTarget({ link: { kind: 'lead', id: 'abc' } })).toBe('/leads/abc');
    expect(notificationTarget({ link: null })).toBeNull();
    expect(notificationTarget({ link: { kind: 'booking', id: '1' } })).toBeNull();
  });
});

describe('NotificationBell', () => {
  it('shows the unread count and lists only unread notifications', async () => {
    renderWithProviders(withRoutes(<NotificationBell />));
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' });
    await userEvent.click(bell);
    expect(await screen.findByText('Overdue: Call Anita Rao')).toBeInTheDocument();
    expect(screen.getByText('Second unread')).toBeInTheDocument();
    expect(screen.queryByText('Read one')).not.toBeInTheDocument(); // already read: it lives under Read, not in the bell
    expect(notificationsApi.list).toHaveBeenCalledWith(expect.objectContaining({ limit: 6, unread: true }));
  });

  it('caps a large count and hides the badge at zero', async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { count: 250 } });
    const a = renderWithProviders(withRoutes(<NotificationBell />));
    expect(await screen.findByText('99+')).toBeInTheDocument();
    a.unmount();
    notificationsApi.unreadCount.mockResolvedValue({ data: { count: 0 } });
    renderWithProviders(withRoutes(<NotificationBell />));
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('marks a notification read and opens its lead when clicked', async () => {
    renderWithProviders(withRoutes(<NotificationBell />));
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await userEvent.click(await screen.findByText('Overdue: Call Anita Rao'));
    await waitFor(() => expect(notificationsApi.markRead).toHaveBeenCalledTimes(1));
    expect(notificationsApi.markRead.mock.calls[0][0]).toBe('n1');
    expect(await screen.findByText('Lead page')).toBeInTheDocument();
  });

  it('closes the popup when a message is opened and only reopens when the bell is clicked', async () => {
    // The bell sits in the header, so it stays on screen while the page changes.
    renderWithProviders(
      <>
        <NotificationBell />
        <Routes>
          <Route path="/" element={<p>Home page</p>} />
          <Route path="/leads/:leadId" element={<p>Lead page</p>} />
        </Routes>
      </>,
    );
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    expect(await screen.findByText('Mark all read')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Overdue: Call Anita Rao'));
    expect(await screen.findByText('Lead page')).toBeInTheDocument();
    const menu = () => screen.getByText('Mark all read').closest('.dropdown-menu');
    await waitFor(() => expect(menu()).not.toHaveClass('show'));

    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    await waitFor(() => expect(menu()).toHaveClass('show'));
  });

  it('removes a message from the bell as soon as it is read, and lowers the badge', async () => {
    renderWithProviders(
      <>
        <NotificationBell />
        <Routes>
          <Route path="/" element={<p>Home page</p>} />
          <Route path="/leads/:leadId" element={<p>Lead page</p>} />
        </Routes>
      </>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await userEvent.click(await screen.findByText('Overdue: Call Anita Rao'));
    await screen.findByText('Lead page');
    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    expect(await screen.findByText('Second unread')).toBeInTheDocument();
    expect(screen.queryByText('Overdue: Call Anita Rao')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();
  });

  it('takes the message out before the server has answered (no waiting for a refetch)', async () => {
    let release;
    notificationsApi.markRead.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ data: { ok: true } }); }));
    renderWithProviders(withHeader);
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await userEvent.click(await screen.findByText('Overdue: Call Anita Rao'));
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    expect(screen.queryByText('Overdue: Call Anita Rao')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument();
    release?.();
  });

  it('puts the message back if marking it read fails', async () => {
    notificationsApi.markRead.mockRejectedValue(new Error('network'));
    notificationsApi.unreadCount.mockResolvedValue({ data: { count: 2 } });
    renderWithProviders(withHeader);
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await userEvent.click(await screen.findByText('Overdue: Call Anita Rao'));
    await waitFor(() => expect(notificationsApi.markRead).toHaveBeenCalled());
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    expect(await screen.findByText('Overdue: Call Anita Rao')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();
  });

  it('marks everything read: the list empties at once and the full list is one click away', async () => {
    renderWithProviders(withRoutes(<NotificationBell />));
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(notificationsApi.markAllRead).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('You are all caught up.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'View all notifications' }));
    expect(await screen.findByText('All notifications page')).toBeInTheDocument();
  });

  it('is hidden without notification:view and shows an empty state when caught up', async () => {
    const a = renderWithProviders(withRoutes(<NotificationBell />), { permissions: ['lead:view'] });
    expect(screen.queryByRole('button', { name: /Notifications/ })).not.toBeInTheDocument();
    expect(notificationsApi.unreadCount).not.toHaveBeenCalled();
    a.unmount();

    notificationsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    notificationsApi.unreadCount.mockResolvedValue({ data: { count: 0 } });
    renderWithProviders(withRoutes(<NotificationBell />));
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('You are all caught up.')).toBeInTheDocument();
  });
});

describe('NotificationsPage', () => {
  it('shows Unread and Read as two lists, each loaded from the server', async () => {
    renderWithProviders(withRoutes(<NotificationsPage />));
    expect(await screen.findByText('Overdue: Call Anita Rao')).toBeInTheDocument();
    expect(screen.getAllByText('Unread:', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Read one')).not.toBeInTheDocument();
    expect(notificationsApi.list).toHaveBeenLastCalledWith({ page: 1, limit: 20, unread: true });

    await userEvent.click(screen.getByRole('tab', { name: 'Read' }));
    expect(await screen.findByText('Read one')).toBeInTheDocument();
    expect(screen.queryByText('Overdue: Call Anita Rao')).not.toBeInTheDocument();
    expect(notificationsApi.list).toHaveBeenLastCalledWith({ page: 1, limit: 20, read: true });
  });

  it('moves a message from Unread to Read when it is opened', async () => {
    renderWithProviders(withRoutes(<NotificationsPage />));
    await userEvent.click(await screen.findByText('Overdue: Call Anita Rao'));
    expect(await screen.findByText('Lead page')).toBeInTheDocument();
    expect(notificationsApi.markRead).toHaveBeenCalledWith('n1');
  });

  it('shows it under Read afterwards, and it is gone from Unread', async () => {
    renderWithProviders(
      <>
        <Routes>
          <Route path="/" element={<NotificationsPage />} />
          <Route path="/leads/:leadId" element={<p>Lead page</p>} />
        </Routes>
      </>,
    );
    // Open it without leaving the page: the click marks it read, then we look at both lists.
    const row = await screen.findByText('Overdue: Call Anita Rao');
    await userEvent.click(row);
    await screen.findByText('Lead page');
    // Back on the list (a new visit): the message is under Read.
    const page = renderWithProviders(withRoutes(<NotificationsPage />));
    await waitFor(() => expect(screen.queryAllByText('Overdue: Call Anita Rao')).toHaveLength(0));
    await userEvent.click(screen.getAllByRole('tab', { name: 'Read' }).at(-1));
    expect(await screen.findByText('Overdue: Call Anita Rao')).toBeInTheDocument();
    expect(screen.getByText('Read one')).toBeInTheDocument();
    page.unmount();
  });

  it('marks everything read from the Unread list', async () => {
    renderWithProviders(withRoutes(<NotificationsPage />));
    await screen.findByText('Overdue: Call Anita Rao');
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await waitFor(() => expect(notificationsApi.markAllRead).toHaveBeenCalled());
    expect(await screen.findByText('You are all caught up')).toBeInTheDocument();
  });

  it('turns the mark-all button off when nothing is unread', async () => {
    notificationsApi.unreadCount.mockResolvedValue({ data: { count: 0 } });
    notificationsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    renderWithProviders(withRoutes(<NotificationsPage />));
    expect(await screen.findByText('You are all caught up')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
  });

  it('shows a helpful empty state for each list', async () => {
    notificationsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    renderWithProviders(withRoutes(<NotificationsPage />));
    expect(await screen.findByText('You are all caught up')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Read' }));
    expect(await screen.findByText('No read notifications yet')).toBeInTheDocument();
  });
});
