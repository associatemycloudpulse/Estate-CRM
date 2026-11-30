import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { useUiStore } from '@/store/ui.store';
import { DashboardLayout } from '@/layouts/DashboardLayout';

vi.mock('@/components/navigation/Sidebar', () => ({ Sidebar: () => null }));
vi.mock('@/components/navigation/Header', () => ({ Header: () => null }));
vi.mock('@/components/navigation/AutoBreadcrumbs', () => ({ AutoBreadcrumbs: () => null }));
vi.mock('@/components/navigation/GlobalBackButton', () => ({ GlobalBackButton: () => null }));
vi.mock('@/components/navigation/UnsavedChangesGuard', () => ({ UnsavedChangesGuard: () => null }));
vi.mock('@/features/auth/components/AccessBanner', () => ({ AccessBanner: () => null }));
vi.mock('@/features/settings/hooks/useSettings', () => ({ useLookups: () => ({}) }));
vi.mock('@/lib/auth/useActivityHeartbeat', () => ({ useActivityHeartbeat: () => {} }));
vi.mock('@/lib/realtime/useRealtime', () => ({ useRealtime: () => {} }));

const original = window.matchMedia;
/** A window 1400px wide: narrow enough for the inbox to fold the sidebar, not for other pages. */
beforeEach(() => {
  useUiStore.setState({ sidebarCollapsed: false });
  window.matchMedia = (query) => ({ matches: query.includes('1649.98'), addEventListener() {}, removeEventListener() {} });
});
afterEach(() => {
  window.matchMedia = original;
});

describe('sidebar on the inbox', () => {
  it('folds on the inbox and opens again on other pages', async () => {
    renderWithProviders(
      <Routes>
        <Route element={<DashboardLayout />}>
          <Route path="/" element={<Link to="/communications/inbox">Go to inbox</Link>} />
          <Route path="/communications/inbox" element={<Link to="/">Leave</Link>} />
        </Route>
      </Routes>,
    );
    expect(useUiStore.getState().sidebarCollapsed).toBe(false);
    await userEvent.click(await screen.findByRole('link', { name: 'Go to inbox' }));
    await waitFor(() => expect(useUiStore.getState().sidebarCollapsed).toBe(true));
    await userEvent.click(screen.getByRole('link', { name: 'Leave' }));
    await waitFor(() => expect(useUiStore.getState().sidebarCollapsed).toBe(false));
  });
});
