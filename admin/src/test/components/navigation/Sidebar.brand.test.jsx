import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiStore } from '@/store/ui.store';
import { renderWithProviders } from '@/test/render';
import { Header } from '@/components/navigation/Header';
import { Sidebar } from '@/components/navigation/Sidebar';

vi.mock('@/features/health/api/health.api', () => ({ healthApi: { liveness: vi.fn().mockResolvedValue({ status: 200, data: {} }), database: vi.fn().mockResolvedValue({ status: 200, data: { ok: true } }) } }));
vi.mock('@/features/notifications/components/NotificationBell', () => ({ NotificationBell: () => <button type="button">Bell</button> }));

beforeEach(() => useUiStore.setState({ sidebarCollapsed: false, mobileNavOpen: false }));

describe('sidebar brand', () => {
  it('is a link that takes you to the dashboard, and closes the phone menu', async () => {
    useUiStore.setState({ mobileNavOpen: true });
    renderWithProviders(
      <Routes>
        <Route path="/" element={<p>Dashboard page</p>} />
        <Route path="*" element={<Sidebar />} />
      </Routes>,
      { route: '/leads' },
    );
    const brand = screen.getByRole('link', { name: 'Estate CRM, go to dashboard' });
    expect(brand).toHaveAttribute('href', '/');
    await userEvent.click(brand);
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    expect(useUiStore.getState().mobileNavOpen).toBe(false);
  });
});

describe('header', () => {
  it('no longer repeats the Estate CRM name next to the menu button (the sidebar carries it)', () => {
    renderWithProviders(<Header />);
    expect(screen.queryByRole('link', { name: 'Estate CRM' })).not.toBeInTheDocument();
  });

  it('has a menu button for phones and tablets, and no collapse button for desktop', async () => {
    renderWithProviders(<Header />);
    expect(screen.queryByRole('button', { name: /collapse sidebar|expand sidebar/i })).not.toBeInTheDocument();
    const menu = screen.getByRole('button', { name: 'Open navigation' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(menu);
    expect(useUiStore.getState().mobileNavOpen).toBe(true);
    expect(screen.getByRole('button', { name: 'Open navigation' })).toHaveAttribute('aria-expanded', 'true');
  });
});
