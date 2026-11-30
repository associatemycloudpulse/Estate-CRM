// New-lead form: fields that depend on each other (property type -> configuration, source -> details and campaigns,
// team <-> agent), tags, the default lead temperature, and double-submit protection.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query/queryClient';
import { lead, lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadCreatePage } from '@/pages/leads/LeadCreatePage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { create: vi.fn(), checkDuplicate: vi.fn(), assignmentOptions: vi.fn(), campaigns: vi.fn(), tags: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

// Teams and the people who can be given a lead, as the API returns them (never role names).
const ASSIGNMENT = {
  teams: [{ id: 't1', name: 'Closers' }, { id: 't2', name: 'Pune Team' }],
  agents: [
    { id: 'u1', name: 'Rahul Sharma', designation: 'Sales Agent', teamId: 't1', teamName: 'Closers', available: true },
    { id: 'u2', name: 'Priya Singh', designation: 'Telecaller', teamId: 't2', teamName: 'Pune Team', available: false },
    { id: 'u3', name: 'Amit Verma', designation: 'Sales Agent', teamId: null, teamName: null, available: true },
  ],
};

const optionNames = (label) => within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent);
const openForm = async (client) => {
  renderWithProviders(<LeadCreatePage />, { client });
  await screen.findByRole('button', { name: /create lead/i });
};
async function fillRequired() {
  await userEvent.type(screen.getByLabelText(/customer name/i), 'Anita Rao');
  await userEvent.type(screen.getByLabelText(/^primary mobile/i), '98111 00001');
  await screen.findByRole('option', { name: 'WhatsApp' });
  await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's5');
}

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.assignmentOptions.mockResolvedValue({ data: ASSIGNMENT });
  leadsApi.campaigns.mockResolvedValue({ data: [] });
  leadsApi.tags.mockResolvedValue({ data: ['VIP', 'Investor'] });
});

describe('property configuration', () => {
  it('offers only the configurations of the chosen property type and clears one that no longer fits', async () => {
    await openForm();
    expect(screen.getByLabelText(/preferred configuration/i)).toBeDisabled(); // no property type yet
    await userEvent.selectOptions(screen.getByLabelText(/^property type/i), 'apartment');
    expect(optionNames(/preferred configuration/i)).toEqual(['Not specified', 'Studio', '1 RK', '1 BHK', '2 BHK', '3 BHK', '4 BHK', '5+ BHK']);
    await userEvent.selectOptions(screen.getByLabelText(/preferred configuration/i), '2 BHK');
    await userEvent.selectOptions(screen.getByLabelText(/^property type/i), 'commercial');
    expect(optionNames(/preferred configuration/i)).toEqual(['Not specified', 'Office Space', 'Retail Shop', 'Showroom', 'Warehouse']);
    expect(screen.getByLabelText(/preferred configuration/i)).toHaveValue(''); // 2 BHK does not belong to commercial
    await userEvent.selectOptions(screen.getByLabelText(/^property type/i), 'plot');
    expect(optionNames(/preferred configuration/i)).toEqual(['Not specified', 'Residential Plot', 'Commercial Plot', 'Agricultural Land']);
  });

  it('keeps a configuration that still fits the new property type', async () => {
    await openForm();
    await userEvent.selectOptions(screen.getByLabelText(/^property type/i), 'apartment');
    await userEvent.selectOptions(screen.getByLabelText(/preferred configuration/i), '3 BHK');
    await userEvent.selectOptions(screen.getByLabelText(/^property type/i), 'villa');
    expect(screen.getByLabelText(/preferred configuration/i)).toHaveValue('3 BHK');
  });
});

describe('source details and campaigns', () => {
  it('offers every active source, each with its own detail field', async () => {
    await openForm();
    await screen.findByRole('option', { name: 'WhatsApp' });
    expect(optionNames('Lead source *')).toEqual(expect.arrayContaining(['Website', 'Facebook', 'Meta Ads', 'WhatsApp', 'Email']));
    expect(screen.queryByLabelText(/^platform/i)).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's5');
    expect(screen.getByLabelText(/entry details/i)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's6');
    expect(screen.getByLabelText(/email subject or mailer/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/entry details/i)).not.toBeInTheDocument();
  });

  it('loads only the campaigns of the chosen source and sends the picked one', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    leadsApi.campaigns.mockResolvedValue({ data: [{ id: 'c9', name: 'Diwali Mailer' }] });
    await openForm();
    expect(screen.getByLabelText(/^campaign/i)).toBeDisabled(); // optional, and nothing to pick before a source
    await userEvent.type(screen.getByLabelText(/customer name/i), 'Sana Khan');
    await userEvent.type(screen.getByLabelText(/^primary mobile/i), '98111 00002');
    await screen.findByRole('option', { name: 'Email' });
    await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's6');
    await waitFor(() => expect(leadsApi.campaigns).toHaveBeenCalledWith({ sourceId: 's6', status: 'active' }));
    await screen.findByRole('option', { name: 'Diwali Mailer' });
    await userEvent.selectOptions(screen.getByLabelText(/^campaign/i), 'c9');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    expect(leadsApi.create.mock.calls[0][0]).toMatchObject({ sourceId: 's6', campaignId: 'c9' });
    expect(leadsApi.create.mock.calls[0][0].campaignName).toBeUndefined();
  });

  it('drops the campaign and the source details when the source changes', async () => {
    leadsApi.campaigns.mockResolvedValue({ data: [{ id: 'c9', name: 'Diwali Mailer' }] });
    await openForm();
    await screen.findByRole('option', { name: 'Email' });
    await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's6');
    await userEvent.type(screen.getByLabelText(/email subject or mailer/i), 'Hello');
    await screen.findByRole('option', { name: 'Diwali Mailer' });
    await userEvent.selectOptions(screen.getByLabelText(/^campaign/i), 'c9');
    await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's5');
    expect(screen.getByLabelText(/^campaign/i)).toHaveValue('');
    expect(screen.getByLabelText(/entry details/i)).toHaveValue('');
  });
});

describe('team and agent', () => {
  it('filters agents by team, fills the team from an agent, and shows people, not role names', async () => {
    await openForm();
    await screen.findByRole('option', { name: /Rahul Sharma/ });
    expect(optionNames(/assigned agent/i)).toEqual([
      'Unassigned',
      'Rahul Sharma – Sales Agent · Closers',
      'Priya Singh – Telecaller · Pune Team (unavailable)', // offline people are still offered
      'Amit Verma – Sales Agent',
    ]);
    expect(optionNames(/assigned team/i)).toEqual(['Unassigned', 'Closers', 'Pune Team']);

    await userEvent.selectOptions(screen.getByLabelText(/assigned team/i), 't2');
    expect(optionNames(/assigned agent/i)).toEqual(['Unassigned', 'Priya Singh – Telecaller · Pune Team (unavailable)']);

    await userEvent.selectOptions(screen.getByLabelText(/assigned team/i), '');
    await userEvent.selectOptions(screen.getByLabelText(/assigned agent/i), 'u1');
    expect(screen.getByLabelText(/assigned team/i)).toHaveValue('t1'); // the agent decides the team

    await userEvent.selectOptions(screen.getByLabelText(/assigned team/i), 't2');
    expect(screen.getByLabelText(/assigned agent/i)).toHaveValue(''); // Rahul is not in Pune Team, so the choice is dropped
  });

  it('sends the agent together with their team', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    await openForm();
    await fillRequired();
    await screen.findByRole('option', { name: /Rahul Sharma/ });
    await userEvent.selectOptions(screen.getByLabelText(/assigned agent/i), 'u1');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    expect(leadsApi.create.mock.calls[0][0]).toMatchObject({ ownerId: 'u1', teamId: 't1' });
  });

  it('sends a team on its own, so the lead waits in the team queue', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    await openForm();
    await fillRequired();
    await screen.findByRole('option', { name: 'Closers' });
    await userEvent.selectOptions(screen.getByLabelText(/assigned team/i), 't1');
    expect(screen.getByText(/waits in this team’s queue/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    const payload = leadsApi.create.mock.calls[0][0];
    expect(payload.teamId).toBe('t1');
    expect(payload.ownerId).toBeUndefined();
  });
});

describe('tags, temperature and submitting', () => {
  it('adds tags from the existing list or by typing, without duplicates, and sends them', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    await openForm();
    await fillRequired();
    const tags = screen.getByLabelText('Tags');
    await userEvent.type(tags, 'vip{Enter}'); // matches the existing "VIP" ignoring case
    await userEvent.type(tags, 'VIP{Enter}'); // duplicate: ignored
    await userEvent.type(tags, 'Gated community{Enter}');
    expect(screen.getByRole('list', { name: 'Selected tags' }).querySelectorAll('li')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    expect(leadsApi.create.mock.calls[0][0].tags).toEqual(['VIP', 'Gated community']);
  });

  it('starts with Not assessed as the lead temperature', async () => {
    await openForm();
    expect(screen.getByLabelText(/^lead temperature/i)).toHaveValue('not_assessed');
    expect(optionNames(/^lead temperature/i)).toEqual(['Hot', 'Warm', 'Cold', 'Not assessed']);
  });

  it('ignores a second click while the first save is still running', async () => {
    let finish;
    leadsApi.create.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await openForm();
    await fillRequired();
    await userEvent.dblClick(screen.getByRole('button', { name: /create lead/i }));
    expect(leadsApi.create).toHaveBeenCalledTimes(1);
    finish({ data: lead(), warnings: [] });
  });
});

describe('sources changed while the form is open', () => {
  it('keeps what was typed and asks for another source when the chosen one is switched off', async () => {
    const client = createQueryClient();
    await openForm(client);
    await fillRequired();
    settingsApi.lookups.mockResolvedValue({ data: { ...lookups, sources: lookups.sources.filter((s) => s.id !== 's5') } });
    await act(() => client.invalidateQueries({ queryKey: ['settings', 'lookups'] })); // what the live signal does
    await waitFor(() => expect(screen.queryByRole('option', { name: 'WhatsApp' })).not.toBeInTheDocument());
    expect(screen.getByLabelText(/customer name/i)).toHaveValue('Anita Rao');
    expect(screen.getByText('This source was switched off. Choose another.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    expect(leadsApi.create).not.toHaveBeenCalled();
  });

  it('keeps the form on screen when the background refresh fails', async () => {
    const client = createQueryClient();
    await openForm(client);
    await fillRequired();
    settingsApi.lookups.mockRejectedValue(new Error('offline'));
    await act(() => client.invalidateQueries({ queryKey: ['settings', 'lookups'] }));
    expect(screen.getByLabelText(/customer name/i)).toHaveValue('Anita Rao');
  });
});
