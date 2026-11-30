import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '@/components/navigation/Sidebar';
import { useAuthStore } from '@/store/auth.store';
import { renderWithProviders } from '@/test/render';
import { AccessBanner } from '@/features/auth/components/AccessBanner';

vi.mock('@/lib/auth/session', async (importOriginal) => ({ ...(await importOriginal()), refreshAccess: vi.fn() }));

const restricted = (over = {}) => ({ restricted: true, readOnly: false, deniedPermissions: [], disabledModules: [], reason: null, ...over });
const show = (access) => {
  renderWithProviders(<AccessBanner />);
  useAuthStore.setState({ access });
};

beforeEach(() => {
  useAuthStore.setState({ access: null });
});

describe('AccessBanner', () => {
  it('shows nothing for people who are not restricted', () => {
    renderWithProviders(<AccessBanner />);
    expect(screen.queryByRole('status', { name: 'Access restricted' })).not.toBeInTheDocument();
  });

  it('explains read-only, removed permissions, switched-off modules and the reason', async () => {
    show(restricted({ readOnly: true, deniedPermissions: ['lead:delete', 'lead:export'], disabledModules: ['payments'], reason: 'Audit in progress' }));
    const banner = await screen.findByRole('status', { name: 'Access restricted' });
    expect(banner).toHaveTextContent('Your access is limited by the Super Admin.');
    expect(banner).toHaveTextContent('Your account is read-only');
    expect(banner).toHaveTextContent('2 of your permissions were removed.');
    expect(banner).toHaveTextContent('1 module is switched off for your company.');
    expect(banner).toHaveTextContent('Reason: Audit in progress');
  });

  it('uses the plural for several modules and omits parts that do not apply', async () => {
    show(restricted({ disabledModules: ['payments', 'bookings'] }));
    const banner = await screen.findByRole('status', { name: 'Access restricted' });
    expect(banner).toHaveTextContent('2 modules are switched off');
    expect(banner).not.toHaveTextContent('read-only');
    expect(banner).not.toHaveTextContent('Reason');
  });

  it('is hidden again when the restriction is lifted', async () => {
    show(restricted({ readOnly: true }));
    await screen.findByRole('status', { name: 'Access restricted' });
    useAuthStore.setState({ access: { ...restricted(), restricted: false } });
    await vi.waitFor(() => expect(screen.queryByRole('status', { name: 'Access restricted' })).not.toBeInTheDocument());
  });
});

describe('Super admin entry in the sidebar', () => {
  it('appears only for the Super Admin, even though Admin holds every permission', () => {
    const { unmount } = renderWithProviders(<Sidebar />, { user: { id: 'a', name: 'Anil', roleKey: 'company_admin' }, permissions: ['*'] });
    expect(within(screen.getByRole('navigation', { hidden: true })).queryByText('Super admin')).not.toBeInTheDocument();
    unmount();
    renderWithProviders(<Sidebar />, { user: { id: 's', name: 'Sunita', roleKey: 'super_admin' }, permissions: ['*'], route: '/super-admin' });
    expect(screen.getByRole('link', { name: 'Super admin' })).toHaveAttribute('href', '/super-admin');
  });
});
