import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { useUiStore } from '@/store/ui.store';
import { Sidebar } from '@/components/navigation/Sidebar';

beforeEach(() => useUiStore.setState({ sidebarCollapsed: false, mobileNavOpen: false }));

describe('Sidebar', () => {
  it('shows section headings as real headings', () => {
    renderWithProviders(<Sidebar />);
    for (const name of ['Workspace', 'People', 'Insights', 'Settings']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
  });

  it('hides People links the user has no permission for, and empty groups', () => {
    renderWithProviders(<Sidebar />, { permissions: ['lead:view'] });
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Roles & Permissions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'People' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Leads' })).toBeInTheDocument();
  });

  it('shows the matching links when permissions are held', async () => {
    renderWithProviders(<Sidebar />, { permissions: ['user:view', 'team:view'] });
    // Settings comes before People now, so Settings is the group open by default; open People to see its links.
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'People' }));
    expect(screen.getByRole('button', { name: 'People' })).toHaveAttribute('aria-expanded', 'true');
    const people = screen.getByRole('heading', { name: 'People' }).closest('.crm-sidebar__group');
    expect(within(people).getByRole('link', { name: 'Users' })).toBeInTheDocument();
    expect(within(people).getByRole('link', { name: 'Teams' })).toBeInTheDocument();
    expect(within(people).queryByRole('link', { name: 'Roles & Permissions' })).not.toBeInTheDocument();
  });

  it('keeps accessible names when collapsed and exposes expand control', async () => {
    useUiStore.setState({ sidebarCollapsed: true });
    renderWithProviders(<Sidebar />);
    expect(screen.queryByRole('heading', { name: 'People' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(useUiStore.getState().sidebarCollapsed).toBe(false);
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });

  it('collapses the rail from the footer control', async () => {
    renderWithProviders(<Sidebar />);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('marks only Pipeline active on /leads/pipeline, not Leads', () => {
    renderWithProviders(<Sidebar />, { permissions: ['lead:view'], route: '/leads/pipeline' });
    expect(screen.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Leads' })).not.toHaveAttribute('aria-current');
  });

  it('keeps Leads active on lead detail pages', () => {
    renderWithProviders(<Sidebar />, { permissions: ['lead:view'], route: '/leads/abc123' });
    expect(screen.getByRole('link', { name: 'Leads' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Pipeline' })).not.toHaveAttribute('aria-current');
  });

  it('folds inactive sections and reopens them on toggle', async () => {
    renderWithProviders(<Sidebar />, { route: '/bookings' });
    expect(screen.getByRole('button', { name: 'Sales' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Bookings' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Leads' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Workspace' }));
    expect(screen.getByRole('link', { name: 'Leads' })).toBeInTheDocument();
  });
});
