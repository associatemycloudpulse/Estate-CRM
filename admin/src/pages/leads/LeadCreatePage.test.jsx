import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadCreatePage } from './LeadCreatePage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: { create: vi.fn(), checkDuplicate: vi.fn(), userOptions: vi.fn() },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

async function fillRequired({ phone = '98111 00001' } = {}) {
  await userEvent.type(screen.getByLabelText(/customer name/i), 'Anita Rao');
  await userEvent.type(screen.getByLabelText(/^primary mobile/i), phone);
  await screen.findByRole('option', { name: 'Website' });
  await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's1');
}

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera' }] });
});

describe('LeadCreatePage', () => {
  it('validates required fields client-side without calling the API', async () => {
    renderWithProviders(<LeadCreatePage />);
    await userEvent.click(await screen.findByRole('button', { name: /create lead/i }));
    expect(await screen.findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(screen.getByText('Primary mobile number is required')).toBeInTheDocument();
    expect(screen.getByText('Choose a source')).toBeInTheDocument();
    expect(leadsApi.create).not.toHaveBeenCalled();
  });

  it('rejects a minimum budget above the maximum', async () => {
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await fillRequired();
    await userEvent.type(screen.getByLabelText(/minimum budget/i), '9000000');
    await userEvent.type(screen.getByLabelText(/maximum budget/i), '5000000');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    expect(await screen.findByText('Minimum cannot exceed maximum')).toBeInTheDocument();
    expect(leadsApi.create).not.toHaveBeenCalled();
  });

  it('submits a clean payload with budgets converted to minor units', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await fillRequired();
    await userEvent.type(screen.getByLabelText(/minimum budget/i), '5000000');
    await userEvent.type(screen.getByLabelText(/^tags/i), 'vip, nri');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));

    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    const payload = leadsApi.create.mock.calls[0][0];
    expect(payload).toMatchObject({
      name: 'Anita Rao',
      phone: '+919811100001',
      sourceId: 's1',
      priority: 'warm',
      tags: ['vip', 'nri'],
      requirement: { budgetMinMinor: 500_000_000 },
    });
    expect(payload.email).toBeUndefined();
    expect(payload.ownerId).toBeUndefined();
  });

  it('shows server-side field errors beside the field', async () => {
    leadsApi.create.mockRejectedValue(
      new ApiError('Validation failed', {
        status: 422,
        details: [{ in: 'body', path: 'phone', message: 'Enter a valid phone number (include country code if not Indian)' }],
      }),
    );
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await fillRequired();
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    expect(await screen.findByText(/include country code/i)).toBeInTheDocument();
  });

  it('warns about a duplicate phone on blur but still allows saving', async () => {
    leadsApi.checkDuplicate.mockResolvedValue({
      data: { exists: true, total: 1, matches: [{ id: 'l9', leadCode: 'LD-000009', name: 'Old', stageKey: 'new' }] },
    });
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await userEvent.type(screen.getByLabelText(/^primary mobile/i), '9811100001');
    await userEvent.tab();
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'LD-000009' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create lead/i })).toBeEnabled();
  });

  it('offers the owner picker only to users who can assign', async () => {
    const { unmount } = renderWithProviders(<LeadCreatePage />);
    expect(await screen.findByLabelText(/assigned agent/i)).toBeInTheDocument();
    unmount();

    renderWithProviders(<LeadCreatePage />, { permissions: ['lead:create'] });
    await screen.findByRole('button', { name: /create lead/i });
    expect(screen.queryByLabelText(/assigned agent/i)).not.toBeInTheDocument();
    expect(leadsApi.userOptions).toHaveBeenCalledTimes(1);
  });
  it('is organised in the three sections and has no audience-tag field', async () => {
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    for (const name of ['Contact details', 'Property requirements', 'Lead information']) {
      expect(screen.getByText(name, { selector: 'legend' })).toBeInTheDocument();
    }
    expect(screen.queryByLabelText(/audience/i)).not.toBeInTheDocument();
  });

  it('builds the phone from the country code and sends the full property requirement', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    settingsApi.lookups.mockResolvedValue({
      data: { ...lookups, teams: [{ id: 't1', name: 'Closers' }], stages: [...lookups.stages] },
    });
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await userEvent.type(screen.getByLabelText(/customer name/i), 'Omar Khan');
    await userEvent.selectOptions(screen.getByLabelText('Country code for primary number'), '+971');
    await userEvent.type(screen.getByLabelText(/^primary mobile/i), '50 123 4567');
    await userEvent.selectOptions(screen.getByLabelText('Country code for alternate number'), '+44');
    await userEvent.type(screen.getByLabelText(/^alternate mobile/i), '7700 900123');
    await userEvent.type(screen.getByLabelText(/^email/i), 'omar@test.local');
    await userEvent.type(screen.getByLabelText(/^city/i), 'Dubai');
    await userEvent.type(screen.getByLabelText(/area \/ locality/i), 'Marina');

    await userEvent.selectOptions(screen.getByLabelText(/^purpose/i), 'invest');
    await userEvent.selectOptions(screen.getByLabelText(/^property type/i), 'apartment');
    await userEvent.type(screen.getByLabelText(/preferred location/i), 'Marina, JVC');
    await userEvent.selectOptions(screen.getByLabelText(/preferred configuration/i), '3 BHK');
    await userEvent.type(screen.getByLabelText(/minimum area/i), '1200');
    await userEvent.type(screen.getByLabelText(/maximum area/i), '1800');
    await userEvent.type(screen.getByLabelText(/additional requirements/i), 'Sea view');

    await screen.findByRole('option', { name: 'Website' });
    await userEvent.selectOptions(screen.getByLabelText('Lead source *'), 's1');
    await userEvent.type(screen.getByLabelText(/^campaign/i), 'Dubai Roadshow');
    await userEvent.selectOptions(screen.getByLabelText(/lead stage/i), 'contacted');
    await userEvent.selectOptions(screen.getByLabelText(/^priority/i), 'hot');
    await userEvent.selectOptions(screen.getByLabelText(/assigned team/i), 't1');
    await userEvent.type(screen.getByLabelText(/^notes/i), 'Called back twice');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));

    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    expect(leadsApi.create.mock.calls[0][0]).toMatchObject({
      name: 'Omar Khan',
      phone: '+971501234567',
      altPhone: '+447700900123',
      email: 'omar@test.local',
      sourceId: 's1',
      campaignName: 'Dubai Roadshow',
      stageKey: 'contacted',
      priority: 'hot',
      teamId: 't1',
      notes: 'Called back twice',
      location: { city: 'Dubai', locality: 'Marina', preferredLocations: ['Marina', 'JVC'] },
      requirement: {
        purpose: 'invest',
        propertyTypes: ['apartment'],
        configuration: '3 BHK',
        bedrooms: 3,
        minAreaSqFt: 1200,
        maxAreaSqFt: 1800,
        notes: 'Sea view',
      },
    });
  });

  it('keeps the alternate mobile and email optional, and checks them when filled', async () => {
    leadsApi.create.mockResolvedValue({ data: lead(), warnings: [] });
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await fillRequired();
    await userEvent.type(screen.getByLabelText(/^alternate mobile/i), '12');
    await userEvent.type(screen.getByLabelText(/^email/i), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    expect(await screen.findAllByText('Enter a valid mobile number')).toHaveLength(1);
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(leadsApi.create).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText(/^alternate mobile/i));
    await userEvent.clear(screen.getByLabelText(/^email/i));
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    await waitFor(() => expect(leadsApi.create).toHaveBeenCalledTimes(1));
    const payload = leadsApi.create.mock.calls[0][0];
    expect(payload.altPhone).toBeUndefined();
    expect(payload.email).toBeUndefined();
  });

  it('rejects a minimum area above the maximum', async () => {
    renderWithProviders(<LeadCreatePage />);
    await screen.findByRole('button', { name: /create lead/i });
    await fillRequired();
    await userEvent.type(screen.getByLabelText(/minimum area/i), '2000');
    await userEvent.type(screen.getByLabelText(/maximum area/i), '1000');
    await userEvent.click(screen.getByRole('button', { name: /create lead/i }));
    expect(await screen.findByText('Minimum cannot exceed maximum')).toBeInTheDocument();
    expect(leadsApi.create).not.toHaveBeenCalled();
  });

  it('hides team and agent pickers from users who cannot assign', async () => {
    settingsApi.lookups.mockResolvedValue({ data: { ...lookups, teams: [{ id: 't1', name: 'Closers' }] } });
    renderWithProviders(<LeadCreatePage />, { permissions: ['lead:create'] });
    await screen.findByRole('button', { name: /create lead/i });
    expect(screen.queryByLabelText(/assigned team/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/assigned agent/i)).not.toBeInTheDocument();
  });
});
