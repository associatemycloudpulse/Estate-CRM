import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { renderWithProviders } from '@/test/render';
import { CompanySettingsPage } from '@/pages/settings/CompanySettingsPage';
import { groupSources } from '@/features/settings/components/LeadSourcesPanel';

vi.mock('@/features/settings/api/settings.api', () => ({
  settingsApi: {
    get: vi.fn(),
    lookups: vi.fn(),
    update: vi.fn(),
    updateStages: vi.fn(),
    deleteStage: vi.fn(),
    updateLostReasons: vi.fn(),
    listSources: vi.fn(),
    createSource: vi.fn(),
    updateSource: vi.fn(),
    removeSource: vi.fn(),
  },
}));
const { settingsApi } = await import('@/features/settings/api/settings.api');

const settings = {
  company: { name: 'Acme Estates', legalName: null, contact: { email: null, phone: null, website: null } },
  general: { currency: 'INR', timezone: 'Asia/Kolkata', language: 'en' },
  pipelineStages: [
    { key: 'new', name: 'New / Initial', order: 0, color: '#64748b', category: 'open', active: true, requiredFields: [] },
    { key: 'contacted', name: 'Contacted', order: 1, color: '#0ea5e9', category: 'open', active: true, requiredFields: [] },
    { key: 'won', name: 'Won / Booking Confirmed', order: 2, color: '#16a34a', category: 'won', active: true, requiredFields: [] },
    { key: 'lost', name: 'Lost', order: 3, color: '#dc2626', category: 'lost', active: true, requiredFields: [] },
  ],
  lostReasons: [
    { key: 'price_too_high', label: 'Price too high', active: true },
    { key: 'other', label: 'Other', active: true },
  ],
  assignment: { mode: 'manual', fallbackUserId: null, responseTargetMinutes: 60, acceptanceRequired: false },
  followUp: { defaultReminderMinutesBefore: 30, escalationAfterOverdueCount: 3 },
  booking: { wonTrigger: 'booking_confirmed', reservationHoldHours: 48, discountApprovalThresholdPercent: 5 },
  retention: { archivedLeadPurgeDays: null },
  updatedAt: '2026-11-17T05:00:00.000Z',
};

const sources = [
  { id: 's1', name: 'Website', key: 'website', channel: 'web_form', isSystem: true, active: true, leadCount: 4 },
  { id: 's2', name: 'Hoarding QR', key: 'custom_hoarding_qr', channel: 'offline', isSystem: false, active: true, leadCount: 0 },
];

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear(); // the page remembers the last section; each test starts fresh
  window.localStorage.clear();
  settingsApi.get.mockResolvedValue({ data: settings });
  settingsApi.listSources.mockResolvedValue({ data: sources });
});

describe('CompanySettingsPage', () => {
  it('shows loading, then the General tab populated from the API', async () => {
    renderWithProviders(<CompanySettingsPage />);
    expect(screen.getByRole('status', { name: /loading settings/i })).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Acme Estates')).toBeInTheDocument();
    expect(screen.getByDisplayValue('INR')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Asia/Kolkata')).toBeInTheDocument();
  });

  it('shows forbidden and error states', async () => {
    settingsApi.get.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const { unmount } = renderWithProviders(<CompanySettingsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    unmount();

    settingsApi.get.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<CompanySettingsPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('validates and saves general settings', async () => {
    settingsApi.update.mockResolvedValue({ data: settings });
    renderWithProviders(<CompanySettingsPage />);
    const name = await screen.findByDisplayValue('Acme Estates');
    await userEvent.clear(name);
    await userEvent.type(name, 'A');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(settingsApi.update).not.toHaveBeenCalled();

    await userEvent.type(name, 'cme Realty');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(settingsApi.update).toHaveBeenCalledTimes(1));
    expect(settingsApi.update.mock.calls[0][0]).toMatchObject({
      company: { name: 'Acme Realty' },
      general: { currency: 'INR', timezone: 'Asia/Kolkata' },
    });
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
  });

  it('is read-only without settings:manage', async () => {
    renderWithProviders(<CompanySettingsPage />, { permissions: ['settings:view'] });
    expect(await screen.findByDisplayValue('Acme Estates')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument();
    expect(screen.getByText(/view-only/i)).toBeInTheDocument();
  });

  it('edits the pipeline: fixed outcomes cannot be deactivated; reorder and add send the right payload', async () => {
    settingsApi.updateStages.mockResolvedValue({ data: settings.pipelineStages });
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Pipeline stages' }));

    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(within(rows[2]).queryByRole('checkbox', { name: 'Active' })).not.toBeInTheDocument(); // won is a fixed outcome
    expect(within(rows[2]).getByText(/won outcome/i)).toBeInTheDocument();
    expect(within(rows[0]).getByRole('checkbox', { name: 'Active' })).toBeChecked();

    const save = screen.getByRole('button', { name: /save pipeline/i });
    expect(save).toBeDisabled();

    await userEvent.click(within(rows[1]).getByRole('button', { name: 'Move up' }));
    await userEvent.click(screen.getByRole('button', { name: /add stage/i }));
    await userEvent.type(screen.getByLabelText('Name of stage 5'), 'Documents');
    await userEvent.click(save);

    await waitFor(() => expect(settingsApi.updateStages).toHaveBeenCalledTimes(1));
    const sent = settingsApi.updateStages.mock.calls[0][0];
    expect(sent.map((s) => s.key)).toEqual(['contacted', 'new', 'won', 'lost', undefined]);
    expect(sent[4]).toMatchObject({ name: 'Documents', active: true });
    expect(await screen.findByText('Pipeline saved.')).toBeInTheDocument();
  });

  it('blocks an invalid pipeline (empty name) before calling the API', async () => {
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Pipeline stages' }));
    await userEvent.click(await screen.findByRole('button', { name: /add stage/i }));
    await userEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    expect(await screen.findByText('Enter at least 2 characters')).toBeInTheDocument();
    expect(settingsApi.updateStages).not.toHaveBeenCalled();
  });

  it('adds and deactivates lost reasons', async () => {
    settingsApi.updateLostReasons.mockResolvedValue({ data: settings.lostReasons });
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lost reasons' }));
    await userEvent.click(await screen.findByRole('button', { name: /add reason/i }));
    await userEvent.type(screen.getByLabelText('Reason 3'), 'Family decision');
    await userEvent.click(within(screen.getAllByRole('listitem')[1]).getByRole('checkbox', { name: 'Active' }));
    await userEvent.click(screen.getByRole('button', { name: /save reasons/i }));

    await waitFor(() => expect(settingsApi.updateLostReasons).toHaveBeenCalledTimes(1));
    expect(settingsApi.updateLostReasons.mock.calls[0][0]).toEqual([
      { key: 'price_too_high', label: 'Price too high', active: true },
      { key: 'other', label: 'Other', active: false },
      { key: undefined, label: 'Family decision', active: true },
    ]);
  });

  it('lists lead sources, protects system sources, and shows a server error on failure', async () => {
    settingsApi.updateSource.mockRejectedValue(new ApiError('System sources cannot be renamed', { status: 403 }));
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lead sources' }));
    const panel = within(await screen.findByRole('tabpanel')); // other sections stay mounted (hidden) so their drafts survive
    const websiteRow = (await panel.findByText('Website')).closest('tr');
    expect(within(websiteRow).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    const customRow = screen.getByText('Hoarding QR').closest('tr');
    expect(within(customRow).getByRole('button', { name: 'Delete' })).toBeInTheDocument();

    await userEvent.click(within(websiteRow).getByRole('button', { name: /^Set .+ inactive$/ }));
    expect(await screen.findByText('System sources cannot be renamed')).toBeInTheDocument();
  });

  it('adds a lead source through the modal', async () => {
    settingsApi.createSource.mockResolvedValue({ data: sources[1] });
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lead sources' }));
    await userEvent.click(await screen.findByRole('button', { name: /add source/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /add source/i }));
    expect(await within(dialog).findByText('Enter at least 2 characters')).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText(/source name/i), 'Newspaper Ad');
    await userEvent.selectOptions(within(dialog).getByLabelText(/channel/i), 'offline');
    await userEvent.click(within(dialog).getByRole('button', { name: /add source/i }));
    await waitFor(() => expect(settingsApi.createSource).toHaveBeenCalledTimes(1));
    expect(settingsApi.createSource.mock.calls[0][0]).toEqual({ name: 'Newspaper Ad', channel: 'offline' });
    expect(await screen.findByText('Lead source added.')).toBeInTheDocument();
  });

  it('opens the Assignment tab from ?tab=assignment', async () => {
    renderWithProviders(<CompanySettingsPage />, { route: '/settings/company?tab=assignment' });
    expect(await screen.findByRole('tab', { name: 'Assignment & follow-up' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText(/assignment mode/i)).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Acme Estates')).not.toBeInTheDocument();
  });

  it('validates and saves assignment and follow-up settings', async () => {
    settingsApi.update.mockResolvedValue({ data: settings });
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Assignment & follow-up' }));
    const target = await screen.findByLabelText(/first response target/i);
    await userEvent.clear(target);
    await userEvent.type(target, '1');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByText('Between 5 and 10080 minutes')).toBeInTheDocument();
    expect(settingsApi.update).not.toHaveBeenCalled();

    await userEvent.clear(target);
    await userEvent.type(target, '30');
    await userEvent.selectOptions(screen.getByLabelText(/assignment mode/i), 'automatic');
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(settingsApi.update).toHaveBeenCalledTimes(1));
    expect(settingsApi.update.mock.calls[0][0]).toMatchObject({
      assignment: { mode: 'automatic', responseTargetMinutes: 30 },
      followUp: { defaultReminderMinutesBefore: 30 },
    });
  });
});

describe('CompanySettingsPage: stage rules and deletion (Part 10)', () => {
  const withCustom = () => {
    const stages = [
      ...settings.pipelineStages.slice(0, 2).map((s) => ({ ...s, baseline: true, allowedNext: [], stalledAfterDays: 7 })),
      { key: 'doc_check', name: 'Document Check', order: 2, color: '#334455', category: 'open', active: true, requiredFields: [], allowedNext: [], stalledAfterDays: 7, baseline: false },
      ...settings.pipelineStages.slice(2).map((s, i) => ({ ...s, order: i + 3, baseline: true, allowedNext: [], stalledAfterDays: null })),
    ];
    settingsApi.get.mockResolvedValue({ data: { ...settings, pipelineStages: stages } });
  };
  const openPipeline = async () => {
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Pipeline stages' }));
    return within(await screen.findByRole('list')).getAllByRole('listitem');
  };

  it('sets required fields, allowed next stages and the stalled limit, and sends them with the save', async () => {
    withCustom();
    settingsApi.updateStages.mockResolvedValue({ data: [] });
    const rows = await openPipeline();
    await userEvent.click(within(rows[1]).getByRole('button', { name: /rules for contacted/i }));
    const rules = within(rows[1]);
    await userEvent.click(rules.getByLabelText('Email address'));
    await userEvent.click(rules.getByLabelText('Maximum budget'));
    expect(rules.queryByLabelText('Won / Booking Confirmed')).not.toBeInTheDocument(); // set by the booking, never a manual move
    await userEvent.click(rules.getByLabelText('Document Check'));
    await userEvent.clear(rules.getByLabelText(/stalled after/i));
    await userEvent.type(rules.getByLabelText(/stalled after/i), '3');
    await userEvent.click(screen.getByRole('button', { name: /save pipeline/i }));

    await waitFor(() => expect(settingsApi.updateStages).toHaveBeenCalledTimes(1));
    const sent = settingsApi.updateStages.mock.calls[0][0].find((s) => s.key === 'contacted');
    expect(sent).toMatchObject({
      requiredFields: ['email', 'requirement.budgetMaxMinor'],
      allowedNext: ['doc_check'],
      stalledAfterDays: 3,
    });
  });

  it('rejects an out-of-range stalled limit before calling the API', async () => {
    withCustom();
    const rows = await openPipeline();
    await userEvent.click(within(rows[0]).getByRole('button', { name: /rules for new/i }));
    await userEvent.clear(within(rows[0]).getByLabelText(/stalled after/i));
    await userEvent.type(within(rows[0]).getByLabelText(/stalled after/i), '500');
    await userEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    expect(await screen.findByText('Enter 1 to 365 days')).toBeInTheDocument();
    expect(settingsApi.updateStages).not.toHaveBeenCalled();
  });

  it('offers Delete only for custom stages, and asks where the leads go', async () => {
    withCustom();
    settingsApi.deleteStage.mockResolvedValue({ data: { stages: [], moved: 3 } });
    const rows = await openPipeline();
    expect(screen.getAllByRole('button', { name: /^delete /i })).toHaveLength(1); // built-in stages, outcomes: none
    expect(within(rows[0]).queryByRole('button', { name: /^delete /i })).not.toBeInTheDocument();

    await userEvent.click(within(rows[2]).getByRole('button', { name: 'Delete Document Check' }));
    const dialog = await screen.findByRole('dialog');
    const target = within(dialog).getByLabelText(/move its leads to/i);
    expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual(['New / Initial', 'Contacted']);
    await userEvent.selectOptions(target, 'contacted');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete stage/i }));
    await waitFor(() => expect(settingsApi.deleteStage).toHaveBeenCalledWith('doc_check', 'contacted'));
    expect(await screen.findByText('Document Check deleted. 3 leads moved.')).toBeInTheDocument();
  });

  it('shows the server\'s reason when a stage cannot be deleted', async () => {
    withCustom();
    settingsApi.deleteStage.mockRejectedValue(new ApiError('Document Check still holds 2 lead(s). Choose a stage to move them to first.', { status: 409 }));
    const rows = await openPipeline();
    await userEvent.click(within(rows[2]).getByRole('button', { name: 'Delete Document Check' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete stage/i }));
    expect(await within(dialog).findByText(/still holds 2 lead/)).toBeInTheDocument();
  });
});

describe('CompanySettingsPage: side navigation', () => {
  it('lists every section in a left sidebar, with the selected one marked', async () => {
    renderWithProviders(<CompanySettingsPage />);
    await screen.findByDisplayValue('Acme Estates');
    const tabs = screen.getAllByRole('tab').map((t) => t.getAttribute('aria-label'));
    expect(tabs).toEqual(['General', 'Pipeline stages', 'Lost reasons', 'Lead sources', 'Priorities & types', 'Custom fields', 'Assignment & follow-up', 'Branches', 'Files & storage', 'Integrations']);
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical');
    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps a half-edited form when you switch sections and come back', async () => {
    renderWithProviders(<CompanySettingsPage />);
    const name = await screen.findByDisplayValue('Acme Estates');
    await userEvent.clear(name);
    await userEvent.type(name, 'Acme Realty');
    await userEvent.click(screen.getByRole('tab', { name: 'Lost reasons' }));
    await userEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.getByDisplayValue('Acme Realty')).toBeInTheDocument();
  });

  it('remembers the last section when you return without a ?tab=, and moves with the arrow keys', async () => {
    const first = renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lost reasons' }));
    first.unmount();
    renderWithProviders(<CompanySettingsPage />);
    expect(await screen.findByRole('tab', { name: 'Lost reasons' })).toHaveAttribute('aria-selected', 'true');
    screen.getByRole('tab', { name: 'Lost reasons' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('tab', { name: 'Lead sources' })).toHaveAttribute('aria-selected', 'true');
  });

  it('collapses to icons only and remembers the choice', async () => {
    const first = renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /collapse sections menu/i }));
    expect(first.container.querySelector('.crm-sidetabs')).toHaveClass('is-collapsed');
    expect(screen.getByRole('button', { name: /expand sections menu/i })).toHaveAttribute('aria-expanded', 'false');
    first.unmount();
    const second = renderWithProviders(<CompanySettingsPage />);
    await screen.findByRole('tab', { name: 'General' });
    expect(second.container.querySelector('.crm-sidetabs')).toHaveClass('is-collapsed');
  });

  it('offers the same sections as a dropdown for phones', async () => {
    renderWithProviders(<CompanySettingsPage />);
    const menu = await screen.findByLabelText('Settings sections (menu)');
    await userEvent.selectOptions(menu, 'branches');
    expect(screen.getByRole('tab', { name: 'Branches' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('lead sources under Meta Ads', () => {
  it('lists Facebook and Instagram directly under Meta Ads and adds their leads to its total', () => {
    const row = (key, leadCount) => ({ id: key, key, name: key, leadCount });
    const grouped = groupSources([row('website', 1), row('facebook', 2), row('instagram', 3), row('google', 0), row('meta_ads', 4)]);
    expect(grouped.map((s) => s.key)).toEqual(['website', 'google', 'meta_ads', 'facebook', 'instagram']);
    expect(grouped.find((s) => s.key === 'meta_ads').totalLeads).toBe(9);
    expect(grouped.filter((s) => s.child).map((s) => s.key)).toEqual(['facebook', 'instagram']);
  });

  it('leaves the list alone for a company without a Meta Ads source', () => {
    const list = [{ id: '1', key: 'facebook', name: 'Facebook', leadCount: 2 }];
    expect(groupSources(list)).toEqual(list);
  });
});

describe('switching Meta Ads off', () => {
  it('switches Facebook and Instagram off with it, and leaves other sources alone', async () => {
    const row = (id, key, name) => ({ id, key, name, channel: 'paid_social', isSystem: true, active: true, leadCount: 0 });
    settingsApi.listSources.mockResolvedValue({ data: [row('s1', 'website', 'Website'), row('f', 'facebook', 'Facebook'), row('i', 'instagram', 'Instagram'), row('m', 'meta_ads', 'Meta Ads')] });
    settingsApi.updateSource.mockResolvedValue({ data: {} });
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lead sources' }));
    const meta = (await screen.findByText('Meta Ads', { selector: '.crm-strong' })).closest('tr');
    await userEvent.click(within(meta).getByRole('button', { name: /^Set .+ inactive$/ }));
    await waitFor(() => expect(settingsApi.updateSource).toHaveBeenCalledTimes(3));
    expect(settingsApi.updateSource.mock.calls.map((call) => call[0])).toEqual(['m', 'f', 'i']);
    for (const call of settingsApi.updateSource.mock.calls) expect(call[1]).toEqual({ active: false });
  });
});

describe('switching Meta Ads back on', () => {
  it('switches Facebook and Instagram on with it', async () => {
    const row = (id, key, name) => ({ id, key, name, channel: 'paid_social', isSystem: true, active: false, leadCount: 0 });
    settingsApi.listSources.mockResolvedValue({ data: [row('f', 'facebook', 'Facebook'), row('i', 'instagram', 'Instagram'), row('m', 'meta_ads', 'Meta Ads')] });
    settingsApi.updateSource.mockResolvedValue({ data: {} });
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lead sources' }));
    const meta = (await screen.findByText('Meta Ads', { selector: '.crm-strong' })).closest('tr');
    await userEvent.click(within(meta).getByRole('button', { name: /^Set .+ \bactive$/ }));
    await waitFor(() => expect(settingsApi.updateSource).toHaveBeenCalledTimes(3));
    expect(settingsApi.updateSource.mock.calls.map((call) => call[0])).toEqual(['m', 'f', 'i']);
    for (const call of settingsApi.updateSource.mock.calls) expect(call[1]).toEqual({ active: true });
  });
});

describe('switching a source on or off', () => {
  const row = (active) => ({ id: 's1', key: 'website', name: 'Website', channel: 'web_form', isSystem: true, active, leadCount: 0 });
  const open = async () => {
    renderWithProviders(<CompanySettingsPage />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Lead sources' }));
    return (await screen.findByText('Website', { selector: '.crm-strong' })).closest('tr');
  };

  it('changes the row at once, before the server has answered', async () => {
    settingsApi.listSources.mockResolvedValue({ data: [row(true)] });
    settingsApi.updateSource.mockReturnValue(new Promise(() => {})); // the server never answers
    const line = await open();
    await userEvent.click(within(line).getByRole('button', { name: /^Set .+ inactive$/ }));
    await waitFor(() => expect(within(line).getByRole('button', { name: 'Set Website inactive' })).toHaveAttribute('aria-pressed', 'true'));
    expect(within(line).getByRole('button', { name: 'Set Website active' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('puts the row back when the server refuses', async () => {
    settingsApi.listSources.mockResolvedValue({ data: [row(true)] });
    settingsApi.updateSource.mockRejectedValue(new ApiError('Not allowed', { status: 403 }));
    const line = await open();
    await userEvent.click(within(line).getByRole('button', { name: /^Set .+ inactive$/ }));
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
    await waitFor(() => expect(within(line).getByRole('button', { name: 'Set Website active' })).toHaveAttribute('aria-pressed', 'true'));
  });
});
