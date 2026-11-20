import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveHealth } from '@/features/health/hooks/useHealth';
import { useUiStore } from '@/store/ui.store';
import { renderWithProviders } from '@/test/render';
import { AutoBreadcrumbs } from './AutoBreadcrumbs';
import { GlobalSearch } from './GlobalSearch';
import { Header } from './Header';
import { ThemeSwitcher, UserMenu } from './UserMenus';

vi.mock('@/features/health/api/health.api', () => ({ healthApi: { liveness: vi.fn(), database: vi.fn() } }));
vi.mock('@/features/notifications/components/NotificationBell', () => ({ NotificationBell: () => <button type="button">Bell</button> }));
vi.mock('@/lib/auth/session', () => ({ logout: vi.fn() }));
const { healthApi } = await import('@/features/health/api/health.api');
const { logout } = await import('@/lib/auth/session');

const ok = { status: 200, data: { ok: true, uptimeSeconds: 3700, time: '2026-11-17T10:00:00.000Z' } };
const dbOk = { status: 200, data: { ok: true, state: 'connected', name: 'estate_crm', latencyMs: 12 } };
const dbDown = { status: 503, data: { ok: false, state: 'disconnected' } };

beforeEach(() => {
  vi.clearAllMocks();
  useUiStore.setState({ themeId: 'espresso-light', sidebarCollapsed: false, mobileNavOpen: false });
  healthApi.liveness.mockResolvedValue(ok);
  healthApi.database.mockResolvedValue(dbOk);
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

describe('health status', () => {
  it('maps the two probes to online, degraded and offline', () => {
    expect(deriveHealth(ok, dbOk)).toMatchObject({ status: 'online' });
    expect(deriveHealth(ok, dbDown)).toMatchObject({ status: 'degraded', label: 'Database unavailable' });
    expect(deriveHealth(ok, null)).toMatchObject({ status: 'degraded' });
    expect(deriveHealth(ok, { status: 200, data: { ok: false } })).toMatchObject({ status: 'degraded' });
    expect(deriveHealth(null, null)).toMatchObject({ status: 'offline', label: 'API unreachable' });
    expect(deriveHealth({ status: 500, data: null }, dbOk)).toMatchObject({ status: 'offline' });
  });

  it('shows the API as running with the database details when everything answers', async () => {
    renderWithProviders(<Header />);
    const pill = await screen.findByRole('button', { name: 'System status: All systems running' });
    await userEvent.click(pill);
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('12 ms')).toBeInTheDocument();
    expect(screen.getByText('1h 1m')).toBeInTheDocument(); // 3700 seconds of uptime
    expect(healthApi.liveness).toHaveBeenCalledTimes(1);
    expect(healthApi.database).toHaveBeenCalledTimes(1);
  });

  it('warns when the database is down while the API answers', async () => {
    healthApi.database.mockResolvedValue(dbDown);
    renderWithProviders(<Header />);
    expect(await screen.findByRole('button', { name: 'System status: Database unavailable' })).toBeInTheDocument();
  });

  it('reports the API unreachable on a network failure, and skips the database probe', async () => {
    healthApi.liveness.mockRejectedValue(new TypeError('Failed to fetch'));
    renderWithProviders(<Header />);
    expect(await screen.findByRole('button', { name: 'System status: API unreachable' })).toBeInTheDocument();
    expect(healthApi.database).not.toHaveBeenCalled();
  });

  it('checks again on request', async () => {
    renderWithProviders(<Header />);
    await userEvent.click(await screen.findByRole('button', { name: /System status/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(healthApi.liveness).toHaveBeenCalledTimes(2));
  });
});

describe('GlobalSearch', () => {
  const page = () =>
    renderWithProviders(
      <>
        <GlobalSearch />
        <input aria-label="Other field" />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </>,
    );

  it('opens the Leads list filtered by the typed text, encoded safely', async () => {
    page();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search leads' }), 'Anita & Co{Enter}');
    expect(screen.getByTestId('where')).toHaveTextContent('/leads?search=Anita%20%26%20Co');
  });

  it('goes to the plain list for an empty search', async () => {
    page();
    await userEvent.type(screen.getByRole('searchbox'), '   {Enter}');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/leads$/);
  });

  it('focuses with "/" unless you are already typing somewhere', async () => {
    page();
    await userEvent.keyboard('/');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    await userEvent.click(screen.getByLabelText('Other field'));
    await userEvent.keyboard('/');
    expect(screen.getByLabelText('Other field')).toHaveValue('/'); // typed into the field, not hijacked
  });

  it('clears and leaves the box on Escape', async () => {
    page();
    const box = screen.getByRole('searchbox');
    await userEvent.type(box, 'abc{Escape}');
    expect(box).toHaveValue('');
    expect(box).not.toHaveFocus();
  });

  it('is shown in the header only to people who can see leads', () => {
    const a = renderWithProviders(<Header />, { permissions: ['lead:view'] });
    expect(screen.getByRole('search')).toBeInTheDocument();
    a.unmount();
    renderWithProviders(<Header />, { permissions: ['dashboard:view'] });
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
  });
});

describe('AutoBreadcrumbs', () => {
  const at = (route) => renderWithProviders(<AutoBreadcrumbs />, { route });

  it('is hidden on the dashboard', () => {
    at('/');
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).not.toBeInTheDocument();
  });

  it('builds Home › Leads for a list page, with the current page as plain text', () => {
    at('/leads');
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(nav).getByText('Leads')).toHaveAttribute('aria-current', 'page');
  });

  it('links earlier crumbs and names record ids "Details"', () => {
    at('/leads/6afc2b0b4d91c73396c5cdf6');
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav).getByRole('link', { name: 'Leads' })).toHaveAttribute('href', '/leads');
    expect(within(nav).getByText('Details')).toHaveAttribute('aria-current', 'page');
  });

  it('does not link a level that has no page of its own', () => {
    at('/settings/integrations');
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav).queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument();
    expect(within(nav).getByText('Settings')).toBeInTheDocument();
    expect(within(nav).getByText('Integrations')).toHaveAttribute('aria-current', 'page');
  });

  it('uses readable names for hyphenated and nested pages', () => {
    at('/follow-ups/calendar');
    expect(screen.getByText('Follow-ups').closest('a')).toHaveAttribute('href', '/follow-ups');
    expect(screen.getByText('Calendar')).toHaveAttribute('aria-current', 'page');
  });
});

describe('theme switcher', () => {
  it('offers three palettes and a light / dark switch (six looks) and applies each choice', async () => {
    renderWithProviders(<ThemeSwitcher />);
    const group = screen.getByRole('group', { name: 'Colour theme' });
    const pills = within(group).getAllByRole('button');
    expect(pills).toHaveLength(3);
    expect(pills[0]).toHaveAttribute('aria-pressed', 'true'); // Espresso is the default

    await userEvent.click(within(group).getByRole('button', { name: /Cobalt/ }));
    expect(useUiStore.getState().themeId).toBe('cobalt-light');

    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(useUiStore.getState().themeId).toBe('cobalt-dark');

    // The palette changes while the mode stays dark.
    await userEvent.click(within(group).getByRole('button', { name: /Pine/ }));
    expect(useUiStore.getState().themeId).toBe('pine-dark');
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(useUiStore.getState().themeId).toBe('pine-light');
  });

  it('remembers the choice in the browser', async () => {
    window.localStorage.removeItem('estate-crm-theme');
    renderWithProviders(<ThemeSwitcher />);
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(window.localStorage.getItem('estate-crm-theme')).toBe('espresso-dark');
  });
});

describe('user menu', () => {
  it('shows the signed-in name and signs out from the menu', async () => {
    renderWithProviders(<UserMenu />, { user: { id: 'u1', name: 'Asha Verma', email: 'asha@example.com' } });
    expect(screen.getByRole('button', { name: 'Account menu for Asha Verma' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Account menu for Asha Verma' }));
    expect(screen.getByRole('link', { name: /Profile settings/i })).toHaveAttribute('href', '/settings/profile');
    await userEvent.click(screen.getByText('Logout', { selector: '.dropdown-item' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
