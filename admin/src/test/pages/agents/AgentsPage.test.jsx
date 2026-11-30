import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { AgentProfilePage } from '@/pages/agents/AgentProfilePage';
import { AgentsPage } from '@/pages/agents/AgentsPage';

vi.mock('@/features/agents/api/agents.api', () => ({
  agentsApi: { list: vi.fn(), workload: vi.fn(), get: vi.fn(), assignments: vi.fn(), setAvailability: vi.fn(), team: vi.fn() },
}));
vi.mock('@/features/users/api/users.api', () => ({
  usersApi: { create: vi.fn(), update: vi.fn(), setStatus: vi.fn() },
}));
vi.mock('@/features/roles/api/roles.api', () => ({ rolesApi: { list: vi.fn() } }));
vi.mock('@/features/teams/api/teams.api', () => ({ teamsApi: { list: vi.fn() } }));
vi.mock('@/features/projects/api/projects.api', () => ({ projectsApi: { list: vi.fn() } }));
vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({
  followUpsApi: { list: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }), assignees: vi.fn() },
}));

const { agentsApi } = await import('@/features/agents/api/agents.api');
const { usersApi } = await import('@/features/users/api/users.api');
const { rolesApi } = await import('@/features/roles/api/roles.api');
const { teamsApi } = await import('@/features/teams/api/teams.api');
const { projectsApi } = await import('@/features/projects/api/projects.api');
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');

const meta = (total) => ({ page: 1, limit: 10, total, totalPages: Math.max(Math.ceil(total / 10), 1) });
const workload = (over = {}) => ({
  openLeads: 12,
  hotLeads: 3,
  totalLeads: 20,
  overdueFollowUps: 2,
  capacity: 30,
  utilization: 40,
  canTakeLeads: true,
  blockedReason: null,
  ...over,
});
const agent = (over = {}) => ({
  id: 'u1',
  name: 'Asha Verma',
  email: 'asha@test.local',
  phone: '+919811100001',
  status: 'active',
  roleId: 'r1',
  roleName: 'Sales Agent',
  teamId: 't1',
  teamName: 'North',
  available: true,
  maxOpenLeads: 30,
  branch: 'Pune HQ',
  territories: ['Baner', 'Wakad'],
  projectIds: ['p1'],
  skills: ['Luxury'],
  languages: ['Hindi', 'English'],
  lastLoginAt: null,
  workload: workload(),
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  rolesApi.list.mockResolvedValue({ data: [{ id: 'r1', name: 'Sales Agent' }] });
  teamsApi.list.mockResolvedValue({ data: [{ id: 't1', name: 'North' }], meta: meta(1) });
  projectsApi.list.mockResolvedValue({ data: [{ id: 'p1', name: 'Green Valley' }], meta: meta(1) });
  agentsApi.workload.mockResolvedValue({ data: { agents: [agent(), agent({ id: 'u2', name: 'Rohan Das', workload: workload({ openLeads: 5 }) })], totals: { agents: 2, available: 2, openLeads: 17 } } });
});

/** Row actions live in the ⋯ menu: open it, then pick the item. */
async function openAction(name) {
  await userEvent.click(screen.getByRole('button', { name: /more actions for/i }));
  await userEvent.click(await screen.findByRole('button', { name }));
}

describe('AgentsPage', () => {
  it('lists agents with team, branch, territory, workload and availability', async () => {
    agentsApi.list.mockResolvedValue({
      data: [
        agent(),
        agent({ id: 'u2', name: 'Rohan Das', email: 'rohan@test.local', territories: [], maxOpenLeads: null, workload: workload({ capacity: null, utilization: null, openLeads: 4, canTakeLeads: false, blockedReason: 'unavailable' }) }),
      ],
      meta: meta(2),
    });
    renderWithProviders(<AgentsPage />);
    expect(screen.getByRole('status', { name: /loading agents/i })).toBeInTheDocument();
    expect(await screen.findByText('Asha Verma')).toBeInTheDocument();
    expect(screen.getAllByText('Pune HQ', { selector: 'td' })).toHaveLength(2);
    expect(screen.getByText('Baner, Wakad')).toBeInTheDocument();
    expect(screen.getByText('12 / 30 open')).toBeInTheDocument();
    expect(screen.getByText('4 open')).toBeInTheDocument();
    expect(screen.getByText('Everywhere')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Available')).toBeInTheDocument();
    expect(within(table).getByText('Unavailable')).toBeInTheDocument();
    expect(agentsApi.list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, limit: 10, sort: 'name' }));
  });

  it('sends search and filters to the server', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'inactive');
    await waitFor(() => expect(agentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'inactive', page: 1 })));
    await userEvent.selectOptions(screen.getByLabelText('Filter by availability'), 'false');
    await waitFor(() => expect(agentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ available: 'false' })));
    await screen.findByRole('option', { name: 'North' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by team'), 't1');
    await waitFor(() => expect(agentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ teamId: 't1' })));
  });

  it('shows empty, forbidden and error states', async () => {
    agentsApi.list.mockResolvedValueOnce({ data: [], meta: meta(0) });
    const { unmount } = renderWithProviders(<AgentsPage />);
    expect(await screen.findByText('No agents yet')).toBeInTheDocument();
    unmount();
    agentsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    renderWithProviders(<AgentsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });

  it('creates an agent with branch, territory, projects, skills and languages', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    usersApi.create.mockResolvedValue({ data: agent({ id: 'u9' }) });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await userEvent.click(screen.getByRole('button', { name: /add agent/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/full name/i), 'New Agent');
    await userEvent.type(within(dialog).getByLabelText(/^email/i), 'new@test.local');
    await userEvent.type(within(dialog).getByLabelText(/temporary password/i), 'Passw0rd123');
    await within(dialog).findByRole('option', { name: 'Sales Agent' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^role/i), 'r1');
    await userEvent.type(within(dialog).getByLabelText(/^branch/i), 'Mumbai');
    await userEvent.type(within(dialog).getByLabelText(/^territory/i), 'Andheri, Bandra');
    await userEvent.click(await within(dialog).findByRole('button', { name: /assigned projects.*all projects/i }));
    await userEvent.click(await within(dialog).findByLabelText('Green Valley'));
    expect(within(dialog).getByRole('button', { name: 'Remove Green Valley' })).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^skills/i), 'Luxury, NRI');
    await userEvent.type(within(dialog).getByLabelText(/^languages/i), 'Hindi, Marathi');
    await userEvent.click(within(dialog).getByRole('button', { name: /create user/i }));
    await waitFor(() => expect(usersApi.create).toHaveBeenCalledTimes(1));
    expect(usersApi.create.mock.calls[0][0]).toMatchObject({
      name: 'New Agent',
      email: 'new@test.local',
      branch: 'Mumbai',
      territories: ['Andheri', 'Bandra'],
      projectIds: ['p1'],
      skills: ['Luxury', 'NRI'],
      languages: ['Hindi', 'Marathi'],
    });
  });

  it('edits availability and capacity', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    agentsApi.setAvailability.mockResolvedValue({ data: agent({ available: false }) });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await openAction('Availability');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Available for new leads'));
    const cap = within(dialog).getByLabelText(/capacity/i);
    await userEvent.clear(cap);
    await userEvent.type(cap, '40');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(agentsApi.setAvailability).toHaveBeenCalledWith('u1', { available: false, maxOpenLeads: 40 }));
    expect(await screen.findByText('Availability updated.')).toBeInTheDocument();
  });

  it('rejects a bad capacity without calling the API', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await openAction('Availability');
    const dialog = await screen.findByRole('dialog');
    const cap = within(dialog).getByLabelText(/capacity/i);
    await userEvent.clear(cap);
    await userEvent.type(cap, '-4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Whole number from 0 to 10000')).toBeInTheDocument();
    expect(agentsApi.setAvailability).not.toHaveBeenCalled();
  });

  it('deactivates an agent and returns their open leads to the unassigned queue', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    agentsApi.get.mockResolvedValue({ data: { ...agent(), performance: {}, teamLeaderName: null } });
    usersApi.setStatus.mockResolvedValue({ data: { ...agent({ status: 'inactive' }), released: { moved: 12, failed: 0, remaining: 0 } } });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await openAction('Deactivate');
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/what should happen to their 12 open leads/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Return them to the unassigned queue'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(usersApi.setStatus).toHaveBeenCalledWith('u1', 'inactive', { leads: 'unassign' }));
    expect(await screen.findByText(/12 lead\(s\) moved/)).toBeInTheDocument();
  });

  it('needs a new owner when moving leads to another agent', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    agentsApi.get.mockResolvedValue({ data: { ...agent(), performance: {}, teamLeaderName: null } });
    usersApi.setStatus.mockResolvedValue({ data: agent({ status: 'inactive' }) });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await openAction('Deactivate');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByLabelText('Move them to another agent'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByText('Choose who takes over')).toBeInTheDocument();
    expect(usersApi.setStatus).not.toHaveBeenCalled();
    await userEvent.selectOptions(await within(dialog).findByLabelText(/new owner/i), 'u2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(usersApi.setStatus).toHaveBeenCalledWith('u1', 'inactive', { leads: 'reassign', reassignToId: 'u2' }));
  });

  it('gives their pending follow-ups to someone else when asked', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    agentsApi.get.mockResolvedValue({ data: { ...agent(), performance: {}, teamLeaderName: null } });
    usersApi.setStatus.mockResolvedValue({ data: agent({ status: 'inactive' }) });
    followUpsApi.list.mockResolvedValueOnce({ data: [], meta: { total: 3 } });
    followUpsApi.assignees.mockResolvedValue({ data: [{ id: 'u1', name: 'Asha Verma' }, { id: 'u7', name: 'Ravi Nair', roleName: 'Telecaller' }], auto: {} });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await openAction('Deactivate');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByLabelText('Give the follow-ups to someone else'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await within(dialog).findByText('Choose who takes over')).toBeInTheDocument();
    await within(dialog).findByRole('option', { name: 'Ravi Nair · Telecaller' });
    expect(within(dialog).queryByRole('option', { name: 'Asha Verma' })).not.toBeInTheDocument(); // never the person leaving
    await userEvent.selectOptions(within(dialog).getByLabelText(/new assignee/i), 'u7');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(usersApi.setStatus).toHaveBeenCalledWith('u1', 'inactive', { followUps: 'reassign', followUpAssigneeId: 'u7' }));
    expect(followUpsApi.list).toHaveBeenCalledWith({ ownerId: 'u1', status: 'pending', page: 1, limit: 1 });
  });

  it('hides add, edit and deactivate without user:manage', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent()], meta: meta(1) });
    renderWithProviders(<AgentsPage />, { permissions: ['user:view'] });
    await screen.findByText('Asha Verma');
    expect(screen.queryByRole('button', { name: /add agent/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Availability' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/agents/u1');
  });

  it('activates an inactive agent after confirmation', async () => {
    agentsApi.list.mockResolvedValue({ data: [agent({ status: 'inactive' })], meta: meta(1) });
    usersApi.setStatus.mockResolvedValue({ data: agent() });
    renderWithProviders(<AgentsPage />);
    await screen.findByText('Asha Verma');
    await openAction('Activate');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(usersApi.setStatus).toHaveBeenCalledWith('u1', 'active'));
  });
});

const renderProfile = (options) =>
  renderWithProviders(
    <Routes>
      <Route path="/agents/:agentId" element={<AgentProfilePage />} />
    </Routes>,
    { route: '/agents/u1', ...options },
  );

describe('AgentProfilePage', () => {
  beforeEach(() => {
    agentsApi.get.mockResolvedValue({
      data: {
        ...agent(),
        teamLeaderName: 'Priya Nair',
        performance: { days: 30, assigned: 14, leads: 12, contacted: 9, won: 2, lost: 1, conversionRate: 16.7, avgFirstResponseMinutes: 45, followUpsCompleted: 21 },
      },
    });
    agentsApi.assignments.mockResolvedValue({
      data: [
        { id: 'a1', leadId: 'l1', leadCode: 'LD-000001', leadName: 'Anita Rao', direction: 'received', kind: 'manual', reason: 'Closest to site', from: null, to: 'Asha Verma', by: 'Admin', createdAt: '2026-11-17T05:00:00.000Z' },
        { id: 'a2', leadId: 'l2', leadCode: 'LD-000002', leadName: 'Bharat', direction: 'released', kind: 'release', reason: 'Asha was deactivated', from: 'Asha Verma', to: null, by: 'Admin', createdAt: '2026-11-17T06:00:00.000Z' },
      ],
      meta: meta(2),
    });
  });

  it('shows profile, workload, performance and assignment history', async () => {
    renderProfile();
    expect(await screen.findByRole('heading', { name: 'Asha Verma' })).toBeInTheDocument();
    expect(screen.getByText('+919811100001')).toBeInTheDocument();
    expect(screen.getByText('Baner, Wakad')).toBeInTheDocument();
    expect(screen.getByText('Hindi, English')).toBeInTheDocument();
    expect(screen.getByText(/Leader: Priya Nair/)).toBeInTheDocument();
    const load = screen.getByLabelText('Workload', { selector: 'dl' });
    expect(within(load).getByText('12')).toBeInTheDocument();
    expect(within(load).getByText('30')).toBeInTheDocument();
    const perf = screen.getByLabelText('Performance summary');
    expect(within(perf).getByText('14')).toBeInTheDocument();
    expect(within(perf).getByText('16.7%')).toBeInTheDocument();
    expect(within(perf).getByText('45 min')).toBeInTheDocument();

    const table = await screen.findByRole('table', { name: 'Assignment history' });
    expect(within(table).getByRole('link', { name: 'LD-000001' })).toHaveAttribute('href', '/leads/l1');
    expect(within(table).getByText('Unassigned → Asha Verma')).toBeInTheDocument();
    expect(within(table).getByText('Asha Verma → Unassigned queue')).toBeInTheDocument();
    expect(within(table).getByText('Released')).toBeInTheDocument();
    expect(within(table).getByText('Closest to site')).toBeInTheDocument();
  });

  it('reloads performance for another period', async () => {
    renderProfile();
    await screen.findByRole('heading', { name: 'Asha Verma' });
    await userEvent.selectOptions(screen.getByLabelText('Performance period'), '90');
    await waitFor(() => expect(agentsApi.get).toHaveBeenLastCalledWith('u1', { days: 90 }));
  });

  it('shows a not-found state', async () => {
    agentsApi.get.mockRejectedValue(new ApiError('Agent not found', { status: 404 }));
    renderProfile();
    expect(await screen.findByText('Agent not found')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /back to agents/i })).not.toBeInTheDocument(); // the layout's Back button is the only one
  });

  it('shows the empty history state', async () => {
    agentsApi.assignments.mockResolvedValue({ data: [], meta: meta(0) });
    renderProfile();
    expect(await screen.findByText('No assignments yet')).toBeInTheDocument();
  });

  it('keeps management actions for user:manage only', async () => {
    renderProfile({ permissions: ['user:view'] });
    await screen.findByRole('heading', { name: 'Asha Verma' });
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Availability' })).not.toBeInTheDocument();
  });
});
