import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadAssignmentPage } from '@/pages/leads/LeadAssignmentPage';
import { AssignModal } from '@/features/leads/components/AssignModal';
import { TeamDetailPage } from './TeamDetailPage';

vi.mock('@/features/agents/api/agents.api', () => ({
  agentsApi: { team: vi.fn(), workload: vi.fn() },
}));
vi.mock('@/features/teams/api/teams.api', () => ({
  teamsApi: { get: vi.fn(), update: vi.fn(), list: vi.fn(), addMembers: vi.fn(), removeMember: vi.fn() },
}));
vi.mock('@/features/users/api/users.api', () => ({ usersApi: { list: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), bulkAssign: vi.fn(), userOptions: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));

const { agentsApi } = await import('@/features/agents/api/agents.api');
const { teamsApi } = await import('@/features/teams/api/teams.api');
const { usersApi } = await import('@/features/users/api/users.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const wl = (over = {}) => ({ openLeads: 6, hotLeads: 1, totalLeads: 9, overdueFollowUps: 1, capacity: 10, utilization: 60, canTakeLeads: true, blockedReason: null, ...over });
const member = (over = {}) => ({ id: 'm1', name: 'Asha Verma', email: 'asha@test.local', status: 'active', roleName: 'Sales Agent', workload: wl(), ...over });
const insights = (over = {}) => ({
  team: { id: 't1', name: 'North', description: 'Northern region', status: 'active', managerId: 'm9', managerName: 'Priya Nair' },
  workload: { members: 2, activeMembers: 2, availableMembers: 1, openLeads: 11, hotLeads: 2, totalLeads: 15, overdueFollowUps: 3, capacity: 20 },
  performance: { days: 30, assigned: 18, leads: 15, contacted: 12, won: 3, lost: 2, conversionRate: 20, avgFirstResponseMinutes: 30, followUpsCompleted: 40 },
  members: [member(), member({ id: 'm2', name: 'Rohan Das', email: 'rohan@test.local', workload: wl({ openLeads: 5, canTakeLeads: false, blockedReason: 'unavailable' }) })],
  ...over,
});

const renderTeam = (options) =>
  renderWithProviders(
    <Routes>
      <Route path="/teams/:teamId" element={<TeamDetailPage />} />
    </Routes>,
    { route: '/teams/t1', ...options },
  );

beforeEach(() => {
  vi.clearAllMocks();
  agentsApi.team.mockResolvedValue({ data: insights() });
  usersApi.list.mockResolvedValue({ data: [{ id: 'm9', name: 'Priya Nair' }], meta: meta(1) });
  teamsApi.get.mockResolvedValue({ data: { id: 't1', name: 'North', members: [] } });
  teamsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
});

describe('TeamDetailPage', () => {
  it('shows leader, combined workload, performance and member workload', async () => {
    renderTeam();
    expect(await screen.findByRole('heading', { name: 'North' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Priya Nair' })).toHaveAttribute('href', '/agents/m9');
    const load = screen.getByLabelText('Team workload');
    expect(within(load).getByText('11 / 20')).toBeInTheDocument();
    expect(within(load).getByText('2 active of 2')).toBeInTheDocument();
    const perf = screen.getByLabelText('Team performance');
    expect(within(perf).getByText('20%')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Team members' });
    expect(within(table).getByRole('link', { name: 'Asha Verma' })).toHaveAttribute('href', '/agents/m1');
    expect(within(table).getByText('6 / 10 open')).toBeInTheDocument();
    expect(within(table).getByText('Unavailable')).toBeInTheDocument();
    expect(agentsApi.team).toHaveBeenCalledWith('t1', { days: 30 });
  });

  it('reloads the numbers for another period', async () => {
    renderTeam();
    await screen.findByRole('heading', { name: 'North' });
    await userEvent.selectOptions(screen.getByLabelText('Performance period'), '7');
    await waitFor(() => expect(agentsApi.team).toHaveBeenLastCalledWith('t1', { days: 7 }));
  });

  it('lets a team manager change the leader and hides editing from viewers', async () => {
    teamsApi.update.mockResolvedValue({ data: {} });
    const { unmount } = renderTeam();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit team' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/manager/i)).toHaveValue('m9');
    await userEvent.click(within(dialog).getByRole('button', { name: /save/i }));
    await waitFor(() => expect(teamsApi.update).toHaveBeenCalledWith('t1', expect.objectContaining({ managerId: 'm9' })));
    unmount();

    renderTeam({ permissions: ['team:view'] });
    await screen.findByRole('heading', { name: 'North' });
    expect(screen.queryByRole('button', { name: 'Edit team' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Members' })).toBeInTheDocument();
  });

  it('handles empty teams, missing teams and forbidden access', async () => {
    agentsApi.team.mockResolvedValueOnce({ data: insights({ members: [] }) });
    const first = renderTeam();
    expect(await screen.findByText(/no members yet/i)).toBeInTheDocument();
    first.unmount();

    agentsApi.team.mockRejectedValueOnce(new ApiError('Team not found', { status: 404 }));
    const second = renderTeam();
    expect(await screen.findByText('Team not found')).toBeInTheDocument();
    second.unmount();

    agentsApi.team.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    renderTeam();
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });
});

describe('Assign modal with workload and availability confirmation', () => {
  const agents = [
    { id: 'u1', name: 'Meera', workload: wl({ openLeads: 8, capacity: 10 }) },
    { id: 'u2', name: 'Rohan', workload: wl({ openLeads: 10, capacity: 10, canTakeLeads: false, blockedReason: 'at_capacity' }) },
  ];

  beforeEach(() => {
    agentsApi.workload.mockResolvedValue({ data: { agents, totals: { agents: 2, available: 1, openLeads: 18 } } });
  });

  it('shows open leads and the blocked reason next to each agent', async () => {
    renderWithProviders(
      <AssignModal title="Assign" owners={[{ id: 'u1', name: 'Meera' }, { id: 'u2', name: 'Rohan' }]} onClose={() => {}} onSubmit={() => {}} />,
    );
    expect(await screen.findByRole('option', { name: /Meera – 8 \/ 10 open/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Rohan – 10 \/ 10 open, At capacity/ })).toBeInTheDocument();
  });

  it('asks to confirm when the server refuses an unavailable agent, then resends with allowUnavailable', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('Rohan already has 10 open leads (limit 10). Confirm to assign anyway.', { status: 409, code: 'AGENT_UNAVAILABLE' }))
      .mockResolvedValueOnce(undefined);
    renderWithProviders(
      <AssignModal title="Assign" owners={[{ id: 'u2', name: 'Rohan' }]} onClose={() => {}} onSubmit={onSubmit} />,
    );
    await userEvent.selectOptions(await screen.findByLabelText(/assign to/i), 'u2');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText(/already has 10 open leads/)).toBeInTheDocument();
    expect(onSubmit).toHaveBeenLastCalledWith({ ownerId: 'u2', reason: undefined });

    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText('Tick the box to assign anyway')).toBeInTheDocument();
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByLabelText('Assign anyway'));
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit).toHaveBeenLastCalledWith({ ownerId: 'u2', reason: undefined, allowUnavailable: true });
  });

  it('shows other server errors beside the form instead of the confirmation', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new ApiError('Boom', { status: 500 }));
    renderWithProviders(<AssignModal title="Assign" owners={[{ id: 'u1', name: 'Meera' }]} onClose={() => {}} onSubmit={onSubmit} />);
    await userEvent.selectOptions(await screen.findByLabelText(/assign to/i), 'u1');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText('Boom')).toBeInTheDocument();
    expect(screen.queryByLabelText('Assign anyway')).not.toBeInTheDocument();
  });
});

describe('Lead assignment page workload view', () => {
  beforeEach(() => {
    settingsApi.lookups.mockResolvedValue({ data: lookups });
    leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera' }] });
    leadsApi.list.mockResolvedValue({ data: [lead({ id: 'l1', name: 'Anita Rao' })], meta: meta(1) });
    agentsApi.workload.mockResolvedValue({
      data: {
        agents: [
          { id: 'u1', name: 'Meera', teamName: 'North', workload: wl() },
          { id: 'u2', name: 'Rohan', teamName: null, workload: wl({ canTakeLeads: false, blockedReason: 'unavailable' }) },
        ],
        totals: { agents: 2, available: 1, openLeads: 12 },
      },
    });
  });

  it('lists each agent with workload and availability, and totals', async () => {
    renderWithProviders(<LeadAssignmentPage />);
    const table = await screen.findByRole('table', { name: 'Agent workload' });
    expect(within(table).getByText('Meera')).toBeInTheDocument();
    expect(within(table).getByText('Available')).toBeInTheDocument();
    expect(within(table).getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 agents can take new leads/)).toBeInTheDocument();
  });

  it('says so when the role cannot see workload', async () => {
    agentsApi.workload.mockRejectedValue(new ApiError('no', { status: 403 }));
    renderWithProviders(<LeadAssignmentPage />);
    expect(await screen.findByText(/not available for your role/i)).toBeInTheDocument();
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
  });
});
