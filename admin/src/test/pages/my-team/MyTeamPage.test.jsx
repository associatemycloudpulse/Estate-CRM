import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '@/components/navigation/Sidebar';
import { TeamRequests } from '@/features/teams/components/TeamRequests';
import { MyTeamPage } from '@/pages/my-team/MyTeamPage';
import { TeamsPage } from '@/pages/teams/TeamsPage';
import { useAuthStore } from '@/store/auth.store';
import { lead, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';

vi.mock('@/features/agents/api/agents.api', () => ({ agentsApi: { team: vi.fn(), workload: vi.fn() } }));
vi.mock('@/features/teams/api/teams.api', () => ({
  teamsApi: { list: vi.fn(), addMembers: vi.fn(), removeMember: vi.fn(), candidates: vi.fn(), requests: vi.fn(), requestTeam: vi.fn(), approveRequest: vi.fn(), rejectRequest: vi.fn() },
}));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), assign: vi.fn(), userOptions: vi.fn(), assignmentOptions: vi.fn() } }));
vi.mock('@/features/users/api/users.api', () => ({ usersApi: { list: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn(), logo: vi.fn() } }));

const { agentsApi } = await import('@/features/agents/api/agents.api');
const { teamsApi } = await import('@/features/teams/api/teams.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { usersApi } = await import('@/features/users/api/users.api');

const workload = { openLeads: 3, hotLeads: 0, totalLeads: 4, overdueFollowUps: 1, capacity: null, utilization: null, canTakeLeads: true, blockedReason: null };
const member = (id, name) => ({ id, name, email: `${id}@test.local`, status: 'active', roleName: 'Sales Agent', workload });
const leader = { user: { id: 'me', name: 'Me', roleKey: 'sales_agent' }, permissions: ['lead:view'], ledTeams: [{ id: 't1', name: 'North' }] };

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no matchMedia, which the side drawer (Offcanvas) asks for.
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  useAuthStore.setState({ access: null });
  agentsApi.workload.mockRejectedValue(new Error('forbidden'));
  agentsApi.team.mockResolvedValue({
    data: {
      team: { id: 't1', name: 'North', managerId: 'me', managerName: 'Me' },
      workload: { members: 2, activeMembers: 2, totalLeads: 8, openLeads: 6, unassignedLeads: 1 },
      members: [member('me', 'Me'), member('a1', 'Asha Verma')],
    },
  });
  teamsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
  teamsApi.candidates.mockResolvedValue({ data: [{ id: 'a2', name: 'Rohan Das', email: 'r@test.local', roleName: 'Sales Agent' }], meta: meta(1) });
  teamsApi.requests.mockResolvedValue({ data: [], meta: meta(0) });
  teamsApi.addMembers.mockResolvedValue({ data: {} });
  teamsApi.removeMember.mockResolvedValue({ data: {} });
  teamsApi.requestTeam.mockResolvedValue({ data: {} });
  teamsApi.approveRequest.mockResolvedValue({ data: {} });
  leadsApi.list.mockResolvedValue({ data: [lead({ id: 'l1', name: 'Walk In', teamId: 't1', ownerId: null, ownerName: null })], meta: meta(1) });
  leadsApi.assignmentOptions.mockResolvedValue({
    data: { teams: [{ id: 't1', name: 'North' }], agents: [{ id: 'a1', name: 'Asha Verma', designation: 'Sales Agent', teamId: 't1' }] },
  });
  leadsApi.assign.mockResolvedValue({ data: {} });
  usersApi.list.mockResolvedValue({ data: [], meta: meta(0) });
});

describe('MyTeamPage', () => {
  it('shows the overview and agents, without a remove button for the manager', async () => {
    renderWithProviders(<MyTeamPage />, leader);
    const overview = await screen.findByLabelText('Team overview');
    expect(within(overview).getByText('Unassigned leads')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'My agents' });
    expect(within(table).getByRole('button', { name: 'Remove Asha Verma' })).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Remove Me' })).not.toBeInTheDocument();
    expect(agentsApi.team).toHaveBeenCalledWith('t1', { days: 30 });
  });

  it('adds a free agent and removes a member after confirming', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyTeamPage />, leader);
    await user.click(await screen.findByRole('button', { name: 'Remove Asha Verma' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(teamsApi.removeMember).toHaveBeenCalledWith('t1', 'a1'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Add agent' }));
    await user.click(await screen.findByRole('button', { name: 'Add Rohan Das' }));
    await waitFor(() => expect(teamsApi.addMembers).toHaveBeenCalledWith('t1', ['a2']));
  });

  it('assigns a team lead to a team agent, without the company-wide user list', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyTeamPage />, leader);
    await user.click(await screen.findByRole('tab', { name: 'Leads' }));
    await user.click(await screen.findByRole('button', { name: 'Assign Walk In' }));
    await user.click(await screen.findByRole('radio', { name: /Asha Verma/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(leadsApi.assign).toHaveBeenCalledWith('l1', expect.objectContaining({ ownerId: 'a1' })));
    expect(leadsApi.list).toHaveBeenCalledWith(expect.objectContaining({ teamId: 't1' }));
    expect(leadsApi.userOptions).not.toHaveBeenCalled();
  });

  it('sends a new team request', async () => {
    const user = userEvent.setup();
    renderWithProviders(<MyTeamPage />, leader);
    await user.click(await screen.findByRole('button', { name: 'Request new team' }));
    await user.type(screen.getByRole('textbox', { name: /Team name/ }), 'East');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(teamsApi.requestTeam).toHaveBeenCalled());
    expect(teamsApi.requestTeam.mock.calls[0][0]).toEqual({ name: 'East', description: undefined });
  });

  it('hides changes from a read-only leader', async () => {
    renderWithProviders(<MyTeamPage />, leader);
    useAuthStore.setState({ access: { readOnly: true } });
    await screen.findByRole('table', { name: 'My agents' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add agent' })).not.toBeInTheDocument());
  });
});

describe('who sees what', () => {
  it('shows My Team in the sidebar only to someone who leads a team', () => {
    const first = renderWithProviders(<Sidebar />, { ...leader, route: '/my-team' });
    expect(screen.getByRole('link', { name: 'My Team' })).toBeInTheDocument();
    first.unmount();
    renderWithProviders(<Sidebar />, { ...leader, ledTeams: [] });
    expect(screen.queryByRole('link', { name: 'My Team' })).not.toBeInTheDocument();
  });

  it('gives team administration and request approval to Admins only', async () => {
    const view = renderWithProviders(<TeamsPage />, { user: { id: 'x', name: 'Custom', roleKey: 'custom' } });
    await screen.findByText('No teams yet');
    expect(screen.queryByRole('button', { name: 'Add team' })).not.toBeInTheDocument();
    expect(screen.queryByText('Team requests')).not.toBeInTheDocument();
    view.unmount();
    renderWithProviders(<TeamsPage />);
    expect(await screen.findByText('Team requests')).toBeInTheDocument();
  });

  it('approves a pending request after confirming', async () => {
    const user = userEvent.setup();
    teamsApi.requests.mockResolvedValue({
      data: [{ id: 'r1', name: 'East', status: 'pending', requestedBy: { id: 'p', name: 'Priya' }, createdAt: '2026-12-01T05:00:00Z' }],
      meta: meta(1),
    });
    renderWithProviders(<TeamRequests canDecide />);
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(teamsApi.approveRequest).toHaveBeenCalledWith('r1'));
  });
});
