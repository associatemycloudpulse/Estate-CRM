import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { RolesAndPermissionsPage } from '@/pages/roles/RolesAndPermissionsPage';

vi.mock('@/features/roles/api/roles.api', () => ({
  rolesApi: { list: vi.fn(), catalogue: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
const { rolesApi } = await import('@/features/roles/api/roles.api');

const roles = [
  { id: 'sa', name: 'Super Admin', key: 'super_admin', editable: false, isSystem: true, permissions: ['*'], dataScope: 'company', userCount: 1, updatedAt: '1' },
  { id: 'a', name: 'Admin', key: 'company_admin', editable: false, isSystem: true, permissions: ['*'], dataScope: 'company', userCount: 1, updatedAt: '1' },
  { id: 'b', name: 'Sales Agent', key: 'sales_agent', isSystem: true, permissions: ['lead:view'], dataScope: 'own', userCount: 3, updatedAt: '1' },
  { id: 'c', name: 'Night Desk', key: 'custom_night', isSystem: false, permissions: [], dataScope: 'team', userCount: 0, updatedAt: '1' },
];
const groups = [
  { id: 'leads', label: 'Leads', keys: ['lead:view', 'lead:create', 'lead:update', 'lead:delete', 'lead:assign', 'lead:export'] },
  { id: 'users', label: 'Users', keys: ['user:view', 'user:manage'] },
  { id: 'payments', label: 'Payments', keys: ['payment:view', 'payment:record', 'payment:approve'] },
];

const dialog = () => screen.getByRole('dialog');
const box = (name) => within(dialog()).getByRole('checkbox', { name });
const viewBox = (name) => within(screen.getByRole('table', { name: 'Permission matrix' })).getByRole('checkbox', { name });
const pickRole = (name) => userEvent.click(screen.getByRole('button', { name }));
const editPermissions = () => userEvent.click(screen.getByRole('button', { name: /edit permissions/i }));

beforeEach(() => {
  vi.clearAllMocks();
  rolesApi.list.mockResolvedValue({ data: roles });
  rolesApi.catalogue.mockResolvedValue({ data: { groups } });
});

describe('RolesAndPermissionsPage', () => {
  it('summarises the roles and lists them with users and edit action', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    const table = await screen.findByRole('table', { name: 'Roles' });
    expect(within(table).getByText('Sales Agent')).toBeInTheDocument();
    expect(within(table).getByText('Night Desk')).toBeInTheDocument();
    expect(within(table).queryByText('custom_night')).not.toBeInTheDocument();
    expect(within(table).queryByText('System')).not.toBeInTheDocument();
    expect(within(table).getAllByRole('button', { name: 'Edit' }).length).toBeGreaterThan(0);

    const tiles = screen.getByLabelText('Role summary');
    const tile = (label) => within(tiles).getByText(label).closest('.crm-stat-card');
    expect(tile('Roles')).toHaveTextContent(/Roles.*4/);
    expect(tile('System roles')).toHaveTextContent(/System roles.*3/);
    expect(tile('Custom roles')).toHaveTextContent(/Custom roles.*1/);
    expect(tile('Users covered')).toHaveTextContent(/Users covered.*5/);
  });

  it('shows the matrix with modules down the side and actions across', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    const matrix = await screen.findByRole('table', { name: 'Permission matrix' });
    expect(within(matrix).getAllByRole('columnheader').map((h) => h.textContent.trim())).toEqual([
      'Module',
      'View',
      'Create',
      'Edit',
      'Delete',
      'More actions',
      'All',
    ]);
    for (const module of ['Leads', 'Users', 'Payments']) {
      expect(within(matrix).getByRole('rowheader', { name: module })).toBeInTheDocument();
    }
    expect(viewBox('Leads: Assign')).toBeInTheDocument();
    expect(viewBox('Leads: Export')).toBeInTheDocument();
    expect(viewBox('Payments: Approve')).toBeInTheDocument();
    expect(viewBox('Users: Manage')).toBeInTheDocument();
    expect(viewBox('Payments: Record')).toBeInTheDocument();
  });

  it('lists Super Admin then Admin, opens an editable role in view mode, and locks Admin when selected', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    const table = await screen.findByRole('table', { name: 'Roles' });
    const names = within(table)
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter((t) => !['Edit'].includes(t));
    expect(names.slice(0, 2)).toEqual(['Super Admin', 'Admin']);

    expect(await screen.findByRole('heading', { name: /Permissions — Sales Agent/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /edit permissions/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save role/i })).not.toBeInTheDocument();
    expect(viewBox('Leads: View')).toBeDisabled();

    await pickRole(/^Admin$/);
    expect(await screen.findByText(/can only be changed by the Super Admin/i)).toBeInTheDocument();
    expect(screen.getByText(/Pick another role from the list/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit permissions/i })).not.toBeInTheDocument();
    const matrix = screen.getByRole('table', { name: 'Permission matrix' });
    const boxes = within(matrix).getAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThan(10);
    boxes.forEach((b) => {
      expect(b).toBeChecked();
      expect(b).toBeDisabled();
    });
    expect(screen.getByText(/11 of 11 permissions/)).toBeInTheDocument();
  });

  it('edits a role in a modal and saves only the changed permissions', async () => {
    rolesApi.update.mockResolvedValue({ data: roles[1] });
    renderWithProviders(<RolesAndPermissionsPage />);
    await findMatrix();
    await pickRole(/Sales Agent/);
    await editPermissions();

    expect(screen.getByRole('dialog', { name: /Edit role — Sales Agent/i })).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: /grant all/i })).toBeInTheDocument();
    expect(within(dialog()).getByRole('button', { name: /clear all/i })).toBeInTheDocument();

    const save = within(dialog()).getByRole('button', { name: /save role/i });
    expect(save).toBeDisabled();
    expect(box('Leads: View')).toBeChecked();
    await userEvent.click(box('Leads: Create'));
    expect(save).toBeEnabled();
    await userEvent.click(save);

    await waitFor(() => expect(rolesApi.update).toHaveBeenCalledTimes(1));
    expect(rolesApi.update).toHaveBeenCalledWith('b', { dataScope: 'own', permissions: ['lead:view', 'lead:create'] });
    expect(await screen.findByText(/Role updated/)).toBeInTheDocument();
  });

  it('ticks a whole column, a whole row, and shows the partial state', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    await findMatrix();
    await pickRole(/Night Desk/);
    await editPermissions();

    await userEvent.click(box('Leads: all permissions'));
    for (const name of ['Leads: View', 'Leads: Create', 'Leads: Update', 'Leads: Delete', 'Leads: Assign', 'Leads: Export']) {
      expect(box(name)).toBeChecked();
    }
    expect(box('Leads: all permissions')).toBeChecked();

    const view = box('Select every module for View');
    expect(view.indeterminate).toBe(true);
    await userEvent.click(view);
    expect(box('Users: View')).toBeChecked();
    expect(box('Payments: View')).toBeChecked();
    expect(view).toBeChecked();
    expect(box('Users: all permissions').indeterminate).toBe(true);

    await userEvent.click(view);
    expect(box('Users: View')).not.toBeChecked();
    expect(box('Leads: Create')).toBeChecked();

    expect(box('Leads: all permissions').indeterminate).toBe(true);
    await userEvent.click(box('Leads: all permissions'));
    expect(box('Leads: View')).toBeChecked();
    await userEvent.click(box('Leads: all permissions'));
    expect(box('Leads: Create')).not.toBeChecked();
    expect(within(dialog()).getByRole('button', { name: /save role/i })).toBeDisabled();
  });

  it('sends the chosen permissions in catalogue order, with the data access scope', async () => {
    rolesApi.update.mockResolvedValue({ data: roles[2] });
    renderWithProviders(<RolesAndPermissionsPage />);
    await findMatrix();
    await pickRole(/Night Desk/);
    await editPermissions();
    await userEvent.click(box('Payments: Approve'));
    await userEvent.click(box('Leads: Export'));
    await userEvent.selectOptions(within(dialog()).getByLabelText('Data access'), 'company');
    await userEvent.click(within(dialog()).getByRole('button', { name: /save role/i }));
    await waitFor(() =>
      expect(rolesApi.update).toHaveBeenCalledWith('c', {
        name: 'Night Desk',
        dataScope: 'company',
        permissions: ['lead:export', 'payment:approve'],
      }),
    );
  });

  it('cancels unsaved changes', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    await findMatrix();
    await pickRole(/Sales Agent/);
    await editPermissions();
    await userEvent.click(box('Leads: Delete'));
    expect(box('Leads: Delete')).toBeChecked();
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /edit permissions/i })).toBeInTheDocument();
    expect(viewBox('Leads: Delete')).not.toBeChecked();
    expect(viewBox('Leads: Delete')).toBeDisabled();
  });

  it('filters the matrix by module name', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    const matrix = await findMatrix();
    await userEvent.type(screen.getByLabelText('Find a module'), 'pay');
    expect(within(matrix).queryByRole('rowheader', { name: 'Leads' })).not.toBeInTheDocument();
    expect(within(matrix).getByRole('rowheader', { name: 'Payments' })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Find a module'));
    await userEvent.type(screen.getByLabelText('Find a module'), 'zzz');
    expect(screen.getByText(/No module matches/)).toBeInTheDocument();
  });

  it('only lets a user grant permissions they hold', async () => {
    renderWithProviders(<RolesAndPermissionsPage />, { permissions: ['role:manage', 'lead:view', 'payment:view'] });
    await findMatrix();
    await pickRole(/Night Desk/);
    await editPermissions();
    expect(box('Leads: View')).toBeEnabled();
    expect(box('Payments: View')).toBeEnabled();
    expect(box('Leads: Create')).toBeDisabled();
    expect(box('Leads: Assign')).toBeDisabled();
    expect(box('Users: all permissions')).toBeDisabled();
    await userEvent.click(box('Select every module for View'));
    expect(box('Leads: View')).toBeChecked();
    expect(box('Payments: View')).toBeChecked();
    expect(box('Users: View')).not.toBeChecked();
  });

  it('is read-only without role:manage', async () => {
    renderWithProviders(<RolesAndPermissionsPage />, { permissions: ['role:view'] });
    await findMatrix();
    await pickRole(/Night Desk/);
    expect(viewBox('Leads: View')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /create role/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit permissions/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save role/i })).not.toBeInTheDocument();
  });

  it('only custom roles can be deleted', async () => {
    renderWithProviders(<RolesAndPermissionsPage />);
    await findMatrix();
    await pickRole(/Sales Agent/);
    await editPermissions();
    expect(within(dialog()).queryByRole('button', { name: /delete role/i })).not.toBeInTheDocument();
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await pickRole(/Night Desk/);
    await editPermissions();
    expect(within(dialog()).getByRole('button', { name: /delete role/i })).toBeInTheDocument();
  });

  it('shows a forbidden state when the API returns 403', async () => {
    const { ApiError } = await import('@/lib/api/http');
    rolesApi.list.mockRejectedValue(new ApiError('no', { status: 403 }));
    renderWithProviders(<RolesAndPermissionsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });
});

async function findMatrix() {
  return screen.findByRole('table', { name: 'Permission matrix' });
}
