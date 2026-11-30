import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { ProtectedRoute } from '@/lib/permissions/ProtectedRoute';
import { renderWithProviders } from '@/test/render';
import { SuperAdminPage } from '@/pages/super-admin/SuperAdminPage';

vi.mock('@/features/super-admin/api/superAdmin.api', () => ({
  superAdminApi: { overview: vi.fn(), modules: vi.fn(), admins: vi.fn(), restrict: vi.fn(), lift: vi.fn(), company: vi.fn(), updateCompany: vi.fn() },
}));
vi.mock('@/features/users/api/users.api', () => ({
  usersApi: { setStatus: vi.fn(), resetPassword: vi.fn(), revokeAllSessions: vi.fn(), list: vi.fn() },
}));
const { superAdminApi } = await import('@/features/super-admin/api/superAdmin.api');
const { usersApi } = await import('@/features/users/api/users.api');

const SUPER = { id: 'me', name: 'Sunita Super', roleKey: 'super_admin' };

const modules = [
  { id: 'leads', label: 'Leads', keys: ['lead:view', 'lead:create', 'lead:update', 'lead:delete', 'lead:export'] },
  { id: 'payments', label: 'Payments', keys: ['payment:view', 'payment:record'] },
];
const none = { active: false, deniedPermissions: [], readOnly: false, reason: null, restrictedAt: null, restrictedById: null };
const admin = (over = {}) => ({
  id: 'a1',
  name: 'Anil Admin',
  email: 'anil@test.local',
  status: 'active',
  roleName: 'Admin',
  roleKey: 'company_admin',
  lastLoginAt: null,
  restrictions: none,
  effective: { allowed: 60, total: 60, dataScope: 'company' },
  ...over,
});
const company = (over = {}) => ({
  id: 'c1',
  name: 'Acme Estates',
  slug: 'acme',
  legalName: 'Acme Estates Pvt Ltd',
  contact: { email: 'hello@acme.test', phone: '+919811100001', website: null },
  status: 'active',
  controls: { disabledModules: [], maxUsers: null },
  updatedAt: '1',
  ...over,
});
const overview = (over = {}) => ({
  company: company(),
  counts: { users: 8, active: 7, inactive: 1, seatsUsed: 7, maxUsers: 10, admins: 2, superAdmins: 1, restricted: 1, disabledModules: 1 },
  byRole: [{ key: 'sales_agent', name: 'Sales Agent', count: 4 }, { key: 'company_admin', name: 'Admin', count: 2 }],
  recentActions: [{ id: 'x1', action: 'superadmin.restrict', summary: 'Restricted anil@test.local (read-only)', actorName: 'Sunita Super', createdAt: '2026-11-17T05:00:00.000Z' }],
  ...over,
});

const renderPage = (options = {}) =>
  renderWithProviders(
    <Routes>
      <Route path="/super-admin" element={<ProtectedRoute superAdminOnly><SuperAdminPage /></ProtectedRoute>} />
      <Route path="/403" element={<div>Forbidden screen</div>} />
    </Routes>,
    { route: '/super-admin', user: SUPER, permissions: ['*'], ...options },
  );

beforeEach(() => {
  vi.clearAllMocks();
  superAdminApi.overview.mockResolvedValue({ data: overview() });
  superAdminApi.modules.mockResolvedValue({ data: modules });
  superAdminApi.admins.mockResolvedValue({ data: [admin(), admin({ id: 'a2', name: 'Ravi Restricted', email: 'ravi@test.local', roleName: 'Sales Manager', roleKey: 'sales_manager', restrictions: { ...none, active: true, readOnly: true, deniedPermissions: ['lead:delete'], reason: 'Under review' } })] });
  superAdminApi.company.mockResolvedValue({ data: company() });
});

describe('access to the console', () => {
  it('opens for the Super Admin and sends everyone else to the forbidden screen', async () => {
    const first = renderPage();
    expect(await screen.findByRole('heading', { name: 'Super admin console' })).toBeInTheDocument();
    first.unmount();
    renderPage({ user: { id: 'u', name: 'Anil', roleKey: 'company_admin' } });
    expect(await screen.findByText('Forbidden screen')).toBeInTheDocument();
    expect(superAdminApi.overview).toHaveBeenCalledTimes(1); // only the first render asked
  });
});

describe('overview', () => {
  it('summarises accounts, seats, restrictions, modules and recent actions', async () => {
    renderPage();
    const tiles = await screen.findByLabelText('Control summary');
    const tile = (label) => within(tiles).getByText(label).closest('.crm-stat-card');
    expect(tile('Staff accounts')).toHaveTextContent('8');
    expect(tile('Admins')).toHaveTextContent('2');
    expect(tile('Admins')).toHaveTextContent('1 Super Admin');
    expect(tile('Restricted people')).toHaveTextContent('1');
    expect(tile('Seats used')).toHaveTextContent('7 / 10');
    expect(tile('Modules off')).toHaveTextContent('1');
    expect(screen.getByRole('list', { name: 'Accounts by role' })).toHaveTextContent('Sales Agent4');
    expect(screen.getByRole('list', { name: 'Recent Super Admin actions' })).toHaveTextContent('Restricted anil@test.local (read-only)');
    expect(screen.getByRole('link', { name: 'Audit logs' })).toHaveAttribute('href', '/audit-logs');
  });

  it('shows "no limit" and an empty action list', async () => {
    superAdminApi.overview.mockResolvedValue({ data: overview({ counts: { ...overview().counts, maxUsers: null, restricted: 0, disabledModules: 0 }, recentActions: [] }) });
    renderPage();
    expect(await screen.findByText('No Super Admin actions yet')).toBeInTheDocument();
    expect(screen.getByText('No limit set')).toBeInTheDocument();
  });

  it('shows an error state with retry', async () => {
    superAdminApi.overview.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderPage();
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByLabelText('Control summary')).toBeInTheDocument();
  });
});

async function openAdmins() {
  await userEvent.click(await screen.findByRole('tab', { name: 'Accounts' }));
  return screen.findByRole('table', { name: 'Accounts' });
}

/** Everything except restricting lives in the row's ⋯ menu: open it, then pick the item. */
async function rowAction(row, name) {
  await userEvent.click(within(row).getByRole('button', { name: /more actions for/i }));
  await userEvent.click(await screen.findByRole('button', { name }));
}

describe('accounts', () => {
  it('lists accounts with how limited each one is', async () => {
    renderPage();
    const table = await openAdmins();
    expect(within(table).getByText('Anil Admin')).toBeInTheDocument();
    expect(within(table).getByText('Full access')).toBeInTheDocument();
    expect(within(table).getByText('Read-only · 1 denied')).toBeInTheDocument();
    expect(within(table).getByText('Under review')).toBeInTheDocument();
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]).getByRole('button', { name: 'Restrict' })).toBeInTheDocument();
    expect(within(rows[2]).getByRole('button', { name: 'Edit restrictions' })).toBeInTheDocument();
    await userEvent.click(within(rows[1]).getByRole('button', { name: /more actions for/i }));
    expect(await screen.findByRole('button', { name: 'Reset password' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lift restrictions' })).not.toBeInTheDocument();
  });

  it('shows limited access for a role that allows less than everything', async () => {
    const sam = admin({ id: 'a4', name: 'Sam Agent', roleName: 'Sales Agent', roleKey: 'sales_agent', effective: { allowed: 16, total: 60, dataScope: 'own' } });
    superAdminApi.admins.mockResolvedValue({ data: [admin(), sam] });
    renderPage();
    const table = await openAdmins();
    const row = within(table).getByText('Sam Agent').closest('tr');
    expect(within(row).getByText('Limited access')).toBeInTheDocument();
    expect(within(row).getByText('16 of 60 permissions')).toBeInTheDocument();
    expect(within(row).getByText('Own records')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Filter by access'), 'limited');
    expect(screen.queryByText('Anil Admin')).not.toBeInTheDocument();
  });

  it('filters by search, role and access', async () => {
    renderPage();
    await openAdmins();
    await userEvent.selectOptions(screen.getByLabelText('Filter by role'), 'sales_manager');
    expect(screen.queryByText('Anil Admin')).not.toBeInTheDocument();
    expect(screen.getByText('Ravi Restricted')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Filter by access'), 'full');
    expect(screen.getByText('No accounts match your filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await userEvent.type(screen.getByLabelText('Search accounts'), 'anil@');
    expect(screen.getByText('Showing 1 of 2 accounts')).toBeInTheDocument();
  });

  it('restricts an Admin by unticking permissions, with a reason', async () => {
    superAdminApi.restrict.mockResolvedValue({ data: admin() });
    renderPage();
    const table = await openAdmins();
    await userEvent.click(within(within(table).getAllByRole('row')[1]).getByRole('button', { name: 'Restrict' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('0 permissions will be denied.')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Leads: Delete' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Leads: Export' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Payments: all permissions' }));
    expect(within(dialog).getByText('4 permissions will be denied.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Audit in progress');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save restrictions' }));

    await waitFor(() => expect(superAdminApi.restrict).toHaveBeenCalledTimes(1));
    expect(superAdminApi.restrict).toHaveBeenCalledWith('a1', {
      deniedPermissions: ['lead:delete', 'lead:export', 'payment:view', 'payment:record'],
      readOnly: false,
      reason: 'Audit in progress',
    });
    expect(await screen.findByText('Anil Admin is now restricted.')).toBeInTheDocument();
  });

  it('read-only needs no unticking, and nothing selected is refused without calling the API', async () => {
    superAdminApi.restrict.mockResolvedValue({ data: admin() });
    renderPage();
    const table = await openAdmins();
    await userEvent.click(within(within(table).getAllByRole('row')[1]).getByRole('button', { name: 'Restrict' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save restrictions' }));
    expect(await within(dialog).findByText(/untick at least one permission/i)).toBeInTheDocument();
    expect(superAdminApi.restrict).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('checkbox', { name: /read-only/i }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save restrictions' }));
    await waitFor(() => expect(superAdminApi.restrict).toHaveBeenCalledWith('a1', { deniedPermissions: [], readOnly: true, reason: undefined }));
  });

  it('opens an existing restriction with its denied permissions unticked', async () => {
    renderPage();
    const table = await openAdmins();
    await userEvent.click(within(within(table).getAllByRole('row')[2]).getByRole('button', { name: 'Edit restrictions' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: /read-only/i })).toBeChecked();
    expect(within(dialog).getByLabelText(/reason/i)).toHaveValue('Under review');
  });

  it('shows a server error inside the dialog', async () => {
    superAdminApi.restrict.mockRejectedValue(new ApiError('A Super Admin cannot be restricted', { status: 403 }));
    renderPage();
    const table = await openAdmins();
    await userEvent.click(within(within(table).getAllByRole('row')[1]).getByRole('button', { name: 'Restrict' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /read-only/i }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save restrictions' }));
    expect(await within(dialog).findByText('A Super Admin cannot be restricted')).toBeInTheDocument();
  });

  it('lifts restrictions after confirmation', async () => {
    superAdminApi.lift.mockResolvedValue({ data: admin() });
    renderPage();
    const table = await openAdmins();
    await rowAction(within(table).getAllByRole('row')[2], 'Lift restrictions');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lift restrictions' }));
    await waitFor(() => expect(superAdminApi.lift).toHaveBeenCalledWith('a2'));
    expect(await screen.findByText('Restrictions on Ravi Restricted lifted.')).toBeInTheDocument();
  });

  it('suspends, activates, signs out everywhere and resets the password', async () => {
    usersApi.setStatus.mockResolvedValue({ data: {} });
    usersApi.revokeAllSessions.mockResolvedValue({ data: { ended: 2 } });
    usersApi.resetPassword.mockResolvedValue({ data: {} });
    superAdminApi.admins.mockResolvedValue({ data: [admin(), admin({ id: 'a3', name: 'Gone Admin', status: 'inactive' })] });
    renderPage();
    const table = await openAdmins();
    const first = within(table).getAllByRole('row')[1];

    await rowAction(first, 'Suspend');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Suspend' }));
    await waitFor(() => expect(usersApi.setStatus).toHaveBeenCalledWith('a1', 'inactive'));

    await rowAction(first, 'Sign out everywhere');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(usersApi.revokeAllSessions).toHaveBeenCalledWith('a1'));

    await rowAction(first, 'Reset password');
    const reset = await screen.findByRole('dialog');
    await userEvent.type(within(reset).getByLabelText(/password/i), 'NewPass123');
    await userEvent.click(within(reset).getByRole('button', { name: /reset/i }));
    await waitFor(() => expect(usersApi.resetPassword).toHaveBeenCalledWith('a1', 'NewPass123'));

    await rowAction(within(table).getAllByRole('row')[2], 'Activate');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(usersApi.setStatus).toHaveBeenCalledWith('a3', 'active'));
  });

  it('shows an empty state when there are no accounts', async () => {
    superAdminApi.admins.mockResolvedValue({ data: [] });
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: 'Accounts' }));
    expect(await screen.findByText('No accounts')).toBeInTheDocument();
  });
});

describe('company controls', () => {
  async function openCompany() {
    await userEvent.click(await screen.findByRole('tab', { name: 'Company controls' }));
    return screen.findByLabelText(/^company name/i);
  }

  it('shows the profile, the module switches and the staff limit', async () => {
    superAdminApi.company.mockResolvedValue({ data: company({ controls: { disabledModules: ['payments'], maxUsers: 25 } }) });
    renderPage();
    expect(await openCompany()).toHaveValue('Acme Estates');
    expect(screen.getByLabelText('Legal name (optional)')).toHaveValue('Acme Estates Pvt Ltd');
    expect(screen.getByRole('checkbox', { name: 'Leads' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Payments' })).not.toBeChecked(); // switched off
    expect(screen.getByLabelText(/maximum staff accounts/i)).toHaveValue('25');
  });

  it('saves the profile, switched-off modules and the limit', async () => {
    superAdminApi.updateCompany.mockResolvedValue({ data: company() });
    renderPage();
    const name = await openCompany();
    await userEvent.clear(name);
    await userEvent.type(name, 'Acme Realty');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Payments' })); // off
    await userEvent.type(screen.getByLabelText(/maximum staff accounts/i), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save controls' }));
    await waitFor(() => expect(superAdminApi.updateCompany).toHaveBeenCalledTimes(1));
    expect(superAdminApi.updateCompany).toHaveBeenCalledWith({
      name: 'Acme Realty',
      legalName: 'Acme Estates Pvt Ltd',
      contact: { email: 'hello@acme.test', phone: '+919811100001', website: null },
      controls: { disabledModules: ['payments'], maxUsers: 12, auditRetentionDays: null, maxFileMb: null, storageQuotaMb: null, deletedFileRetentionDays: null, superAdminLeadEntry: false },
    });
    expect(await screen.findByText('Company controls saved.')).toBeInTheDocument();
  });

  it('clears the limit when the field is emptied, and switches a module back on', async () => {
    superAdminApi.company.mockResolvedValue({ data: company({ controls: { disabledModules: ['payments'], maxUsers: 5 } }) });
    superAdminApi.updateCompany.mockResolvedValue({ data: company() });
    renderPage();
    await openCompany();
    await userEvent.clear(screen.getByLabelText(/maximum staff accounts/i));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Payments' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save controls' }));
    await waitFor(() => expect(superAdminApi.updateCompany).toHaveBeenCalledWith(expect.objectContaining({ controls: { disabledModules: [], maxUsers: null, auditRetentionDays: null, maxFileMb: null, storageQuotaMb: null, deletedFileRetentionDays: null, superAdminLeadEntry: false } })));
  });

  it('validates the name and the limit without calling the API', async () => {
    renderPage();
    const name = await openCompany();
    await userEvent.clear(name);
    await userEvent.type(name, 'A');
    await userEvent.type(screen.getByLabelText(/maximum staff accounts/i), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Save controls' }));
    expect(await screen.findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(screen.getByText(/whole number of at least 1/i)).toBeInTheDocument();
    expect(superAdminApi.updateCompany).not.toHaveBeenCalled();
  });

  it('maps a server error to the field', async () => {
    superAdminApi.updateCompany.mockRejectedValue(new ApiError('Validation failed', { status: 422, details: [{ in: 'body', path: 'contact.email', message: 'Invalid email' }] }));
    renderPage();
    await openCompany();
    await userEvent.click(screen.getByRole('button', { name: 'Save controls' }));
    expect(await screen.findByText('Invalid email')).toBeInTheDocument();
  });
});
