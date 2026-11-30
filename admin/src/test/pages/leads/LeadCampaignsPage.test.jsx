import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { LeadCampaignsPage } from '@/pages/leads/LeadCampaignsPage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { campaigns: vi.fn(), createCampaign: vi.fn(), updateCampaign: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const campaign = { id: 'c1', name: 'Diwali Launch', sourceId: 's1', sourceName: 'WhatsApp', status: 'active', startDate: '2026-12-01T00:00:00.000Z', endDate: '2026-12-31T00:00:00.000Z' };

beforeEach(() => {
  vi.clearAllMocks();
  leadsApi.campaigns.mockResolvedValue({ data: [campaign] });
  settingsApi.lookups.mockResolvedValue({ data: { sources: [{ id: 's1', name: 'WhatsApp', standard: true }, { id: 's2', name: 'Walk-in', standard: false }] } });
});

describe('LeadCampaignsPage', () => {
  it('creates a campaign on a standard source only', async () => {
    leadsApi.createCampaign.mockResolvedValue({ data: campaign });
    renderWithProviders(<LeadCampaignsPage />);
    const add = await screen.findByRole('button', { name: 'Add campaign' });
    await waitFor(() => expect(add).toBeEnabled());
    await userEvent.click(add);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('option', { name: 'Walk-in' })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Add campaign' }));
    expect(await within(dialog).findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(leadsApi.createCampaign).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/campaign name/i), 'New Year');
    await userEvent.selectOptions(within(dialog).getByLabelText(/lead source/i), 's1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add campaign' }));
    await waitFor(() => expect(leadsApi.createCampaign).toHaveBeenCalledWith({ name: 'New Year', sourceId: 's1', status: 'active' }));
  });

  it('updates a campaign, sending null for a removed date', async () => {
    leadsApi.updateCampaign.mockResolvedValue({ data: campaign });
    renderWithProviders(<LeadCampaignsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Diwali Launch' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/lead source/i)).toBeDisabled();
    await userEvent.clear(within(dialog).getByLabelText(/end date/i));
    await userEvent.selectOptions(within(dialog).getByLabelText(/status/i), 'ended');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save campaign' }));
    await waitFor(() => expect(leadsApi.updateCampaign).toHaveBeenCalledWith('c1', { name: 'Diwali Launch', status: 'ended', startDate: '2026-12-01', endDate: null }));
  });
});
