import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { CampaignDetailPage } from '@/pages/campaigns/CampaignDetailPage';
import { CampaignEditorPage } from '@/pages/campaigns/CampaignEditorPage';
import { CampaignsPage } from '@/pages/campaigns/CampaignsPage';

vi.mock('@/features/campaigns/api/campaigns.api', () => ({
  campaignsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), audiencePreview: vi.fn(), capacity: vi.fn(), testSend: vi.fn(), start: vi.fn(), schedule: vi.fn(), change: vi.fn(), report: vi.fn(), outcomes: vi.fn() },
}));
vi.mock('@/features/communications/api/communications.api', () => ({ communicationsApi: { templates: vi.fn(), createTemplate: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { userOptions: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { campaignsApi } = await import('@/features/campaigns/api/campaigns.api');
const { communicationsApi } = await import('@/features/communications/api/communications.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const campaign = (over = {}) => ({
  id: 'c1', name: 'Diwali offer', channel: 'email', status: 'draft', templateId: null, subject: 'Hello', bodyText: 'Hi there', bodyHtml: '', blocks: null, editor: 'text',
  audience: { stageKeys: [], sourceIds: [], priorities: [], ownerIds: [], cities: [], createdFrom: null, createdTo: null },
  scheduledAt: null, startedAt: null, finishedAt: null, pausedReason: null, waitingReason: null,
  totals: { matched: 0, eligible: 0, skipped: 0 }, createdByName: 'Asha', createdAt: '2026-11-17T06:00:00.000Z', updatedAt: '2026-11-17T06:00:00.000Z', ...over,
});
const preview = (over = {}) => ({ data: { channel: 'email', matched: 12, noAddress: 2, optedOut: 1, eligible: 9, limit: 10000, tooLarge: false, ...over } });
const report = (over = {}) => ({
  data: {
    campaign: campaign({ status: 'running' }),
    audience: { matched: 12, eligible: 9, skipped: 3 },
    execution: { pending: 3, processing: 0, done: 6, skipped: 3, messages: 6 },
    delivery: { queued: 0, sent: 2, delivered: 2, read: 1, failed: 1, bounced: 0, simulated: 0 },
    skipped: { opted_out: 1, no_address: 2 },
    failures: [{ code: '403', message: 'Domain not verified', count: 1 }],
    outcome: { messaged: 6, replied: 2, stages: [{ stageKey: 'new', category: 'open', count: 5 }, { stageKey: 'won', category: 'won', count: 1 }], won: 1, siteVisits: { leads: 2, scheduled: 2, completed: 1 }, bookings: { leads: 1, count: 1, valueMinor: 500000000, revenueMinor: 100000000 } },
    ...over,
  },
});

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}
const inRoutes = (ui, path) => (
  <>
    <Routes>
      <Route path={path} element={ui} />
      <Route path="*" element={<Where />} />
    </Routes>
  </>
);

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u2', name: 'Meera Joshi' }] });
  communicationsApi.templates.mockResolvedValue({ data: [] });
  campaignsApi.audiencePreview.mockResolvedValue(preview());
  campaignsApi.capacity.mockResolvedValue({ data: { channel: 'email', connected: true, mode: 'simulated', ratePerMinute: 100, dailyLimit: null, remainingToday: null, domain: null } });
});

describe('CampaignsPage', () => {
  it('lists campaigns with status, audience and progress, and filters on the server', async () => {
    campaignsApi.list.mockResolvedValue({
      data: [
        campaign({ status: 'running', totals: { matched: 12, eligible: 10, skipped: 2 }, progress: { pending: 5, processing: 0, done: 5, skipped: 2 }, startedAt: '2026-11-17T07:00:00.000Z', waitingReason: 'The daily email limit (2) is reached. Sending continues tomorrow.' }),
        campaign({ id: 'c2', name: 'Plot launch', channel: 'whatsapp', status: 'paused', pausedReason: 'The provider refused 5 messages in a row' }),
      ],
      meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
    });
    renderWithProviders(<CampaignsPage />);
    expect(await screen.findByRole('link', { name: 'Diwali offer' })).toHaveAttribute('href', '/communications/campaigns/c1');
    expect(screen.getByText('10 of 12 will be messaged')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Diwali offer progress' })).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText(/daily email limit \(2\) is reached/)).toBeInTheDocument();
    expect(screen.getByText('The provider refused 5 messages in a row')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New campaign/ })).toHaveAttribute('href', '/communications/campaigns/new');

    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'paused');
    await waitFor(() => expect(campaignsApi.list).toHaveBeenLastCalledWith({ status: 'paused', channel: '', page: 1, limit: 20 }));
  });

  it('shows an empty state, and hides New campaign without campaign:manage', async () => {
    campaignsApi.list.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
    renderWithProviders(<CampaignsPage />, { permissions: ['campaign:view'] });
    expect(await screen.findByText('No campaigns yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /New campaign/ })).not.toBeInTheDocument();
  });
});

describe('CampaignEditorPage', () => {
  it('walks through basics, audience, message and review, saving a draft each step, then starts it', async () => {
    campaignsApi.create.mockResolvedValue({ data: campaign() });
    campaignsApi.update.mockResolvedValue({ data: campaign() });
    campaignsApi.start.mockResolvedValue({ data: campaign({ status: 'running' }) });
    renderWithProviders(inRoutes(<CampaignEditorPage />, '/communications/campaigns/new'), { route: '/communications/campaigns/new' });

    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Give the campaign a name');
    await userEvent.type(screen.getByLabelText(/Campaign name/), 'Diwali offer');
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));

    // Audience: the live count, and what is left out
    expect(await screen.findByText('Will be messaged')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('12')).toBeInTheDocument());
    expect(screen.getByText('Left out: no email address')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Hot'));
    await userEvent.type(screen.getByLabelText(/City/), 'Pune, Mumbai');
    await waitFor(() => expect(campaignsApi.audiencePreview).toHaveBeenLastCalledWith({ channel: 'email', audience: { priorities: ['hot'], cities: ['Pune', 'Mumbai'] } }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    expect(campaignsApi.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Diwali offer', channel: 'email' }));

    // Message: needs a subject and a body
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add a subject');
    await userEvent.click(screen.getByLabelText(/Subject/));
    await userEvent.paste('Festival offer for {{firstName}}');
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Write the email');
    await userEvent.type(screen.getByLabelText(/^Message/), 'Hello from us');
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    await waitFor(() => expect(campaignsApi.update).toHaveBeenLastCalledWith('c1', expect.objectContaining({ subject: 'Festival offer for {{firstName}}', bodyText: 'Hello from us', editor: 'text', audience: { priorities: ['hot'], cities: ['Pune', 'Mumbai'] } })));

    // Review: preview with the unsubscribe footer, then start
    expect(await screen.findByTitle('Email preview, desktop')).toBeInTheDocument();
    expect(screen.getByText(/Subject: Festival offer for Riya/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start sending now' }));
    await waitFor(() => expect(campaignsApi.start).toHaveBeenCalledWith('c1'));
    expect(await screen.findByTestId('where')).toHaveTextContent(/\/communications\/campaigns$/);
  });

  it('sends a test copy and shows the provider’s answer, schedules for later, and shows a refusal from the server', async () => {
    campaignsApi.get.mockResolvedValue({ data: campaign({ subject: 'Hi', bodyText: 'Body', totals: { matched: 3, eligible: 3, skipped: 0 } }) });
    campaignsApi.update.mockResolvedValue({ data: campaign() });
    campaignsApi.testSend.mockResolvedValue({ data: { status: 'simulated', sent: false, message: 'Simulated mode is on, so nothing was sent.' } });
    campaignsApi.schedule.mockRejectedValue(Object.assign(new Error('Email is not connected.'), { status: 409 }));
    renderWithProviders(inRoutes(<CampaignEditorPage />, '/communications/campaigns/:campaignId/edit'), { route: '/communications/campaigns/c1/edit' });
    await screen.findByLabelText(/Campaign name/);
    for (let i = 0; i < 3; i += 1) await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    await screen.findByTitle('Email preview, desktop');

    await userEvent.type(screen.getByLabelText('Test email address'), 'me@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send test' }));
    expect(await screen.findByText('Simulated mode is on, so nothing was sent.')).toBeInTheDocument();
    expect(campaignsApi.testSend).toHaveBeenCalledWith('c1', 'me@example.com');

    const input = screen.getByLabelText('Or schedule it');
    await userEvent.type(input, '2030-01-01T10:00');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    expect(await screen.findByText('Email is not connected.')).toBeInTheDocument();
    expect(screen.queryByTestId('where')).not.toBeInTheDocument(); // stayed on the page
  });

  it('offers Save and next, Save draft and Cancel in that order, and goes back through a finished step', async () => {
    campaignsApi.create.mockResolvedValue({ data: campaign() });
    renderWithProviders(inRoutes(<CampaignEditorPage />, '/communications/campaigns/new'), { route: '/communications/campaigns/new' });
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names.slice(-3)).toEqual(['Save and next', 'Save draft', 'Cancel']);
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Campaign name/), 'Diwali offer');
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    await userEvent.click(await screen.findByRole('button', { name: '1. Basics' }));
    expect(screen.getByLabelText(/Campaign name/)).toHaveValue('Diwali offer');
  });

  it('asks for an approved WhatsApp template for a WhatsApp campaign', async () => {
    communicationsApi.templates.mockResolvedValue({ data: [{ id: 't1', name: 'Visit reminder', channel: 'whatsapp', body: 'Hi {{firstName}}, see {{project}}', whatsappTemplateName: 'visit_reminder', language: 'en', approval: { status: 'approved' }, active: true }, { id: 't2', name: 'Plain', channel: 'whatsapp', body: 'x', whatsappTemplateName: null, active: true }] });
    campaignsApi.get.mockResolvedValue({ data: campaign({ channel: 'whatsapp', subject: null, bodyText: '' }) });
    campaignsApi.update.mockResolvedValue({ data: campaign() });
    renderWithProviders(inRoutes(<CampaignEditorPage />, '/communications/campaigns/:campaignId/edit'), { route: '/communications/campaigns/c1/edit' });
    await screen.findByLabelText(/Campaign name/);
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose an approved WhatsApp template');
    const select = screen.getByLabelText(/WhatsApp template/);
    expect(within(select).queryByRole('option', { name: 'Plain' })).not.toBeInTheDocument(); // no approved template name
    await userEvent.selectOptions(select, 't1');
    expect(screen.getByText('Hi Riya, see Green Valley Residency')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    await waitFor(() => expect(campaignsApi.update).toHaveBeenLastCalledWith('c1', expect.objectContaining({ channel: 'whatsapp', templateId: 't1' })));
  });

  it('will not open a campaign that has already started', async () => {
    campaignsApi.get.mockResolvedValue({ data: campaign({ status: 'running' }) });
    renderWithProviders(inRoutes(<CampaignEditorPage />, '/communications/campaigns/:campaignId/edit'), { route: '/communications/campaigns/c1/edit' });
    expect(await screen.findByText('This campaign can no longer be edited')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the campaign' })).toHaveAttribute('href', '/communications/campaigns/c1');
  });
});

describe('CampaignDetailPage', () => {
  const open = (over = {}, options) => {
    campaignsApi.get.mockResolvedValue({ data: campaign({ status: 'running', totals: { matched: 12, eligible: 9, skipped: 3 }, progress: { pending: 3, processing: 0, done: 6, skipped: 3 }, startedAt: '2026-11-17T07:00:00.000Z', ...over }) });
    campaignsApi.report.mockResolvedValue(report());
    campaignsApi.outcomes.mockResolvedValue({ data: [{ leadId: 'l9', leadName: 'Ravi Kumar', leadCode: 'LD-000009', reason: 'failed', detail: 'Domain not verified', code: '403', communicationId: 'm1' }], meta: { page: 1, limit: 10, total: 1, totalPages: 1 } });
    renderWithProviders(inRoutes(<CampaignDetailPage />, '/communications/campaigns/:campaignId'), { route: '/communications/campaigns/c1', ...options });
  };

  it('reports progress, what the provider said, what failed and what the messaged leads did next', async () => {
    open();
    expect(await screen.findByRole('heading', { name: 'Diwali offer' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Campaign progress' })).toHaveAttribute('aria-valuenow', '67');
    const delivery = (await screen.findByText('Delivery report')).closest('.card');
    expect(await within(delivery).findByText('Messages created')).toBeInTheDocument();
    expect(within(delivery).getByText('Delivered').nextElementSibling).toHaveTextContent('2');
    expect(within(delivery).getByText(/only when the provider reports them/)).toBeInTheDocument();
    expect(within(delivery).getByText('Domain not verified')).toBeInTheDocument();

    const failures = screen.getByText('Failure report').closest('.card');
    expect(await within(failures).findByRole('link', { name: /Ravi Kumar/ })).toHaveAttribute('href', '/leads/l9');
    expect(within(failures).getByText('Domain not verified')).toBeInTheDocument();
    await userEvent.click(within(failures).getByRole('tab', { name: 'Skipped' }));
    await waitFor(() => expect(campaignsApi.outcomes).toHaveBeenLastCalledWith('c1', { kind: 'skipped', page: 1, limit: 10 }));

    const results = (await screen.findByText('What the messaged leads did next')).closest('.card');
    expect(await within(results).findByText('Replied')).toBeInTheDocument();
    expect(within(results).getByText('33% of messaged')).toBeInTheDocument();
    expect(within(results).getByText(/Revenue received/)).toBeInTheDocument();
    expect(within(results).getByText('New / Initial')).toBeInTheDocument();
  });

  it('pauses, and cancels only after confirmation', async () => {
    campaignsApi.change.mockResolvedValue({ data: campaign() });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(campaignsApi.change).toHaveBeenCalledWith('c1', 'pause'));
    expect(await screen.findByText('Campaign paused.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel campaign' }));
    expect(campaignsApi.change).toHaveBeenCalledTimes(1);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot be recalled/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel campaign' }));
    await waitFor(() => expect(campaignsApi.change).toHaveBeenLastCalledWith('c1', 'cancel'));
  });

  it('shows why a campaign is paused, and offers resume', async () => {
    open({ status: 'paused', pausedReason: 'The provider refused 5 messages in a row, so the campaign was paused.' });
    expect(await screen.findByRole('alert')).toHaveTextContent('refused 5 messages in a row');
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
  });

  it('gives a viewer no controls, and leaves out figures the viewer may not see', async () => {
    campaignsApi.get.mockResolvedValue({ data: campaign({ status: 'running', totals: { matched: 12, eligible: 9, skipped: 3 }, progress: { pending: 3, processing: 0, done: 6, skipped: 3 } }) });
    campaignsApi.report.mockResolvedValue(report({ outcome: { messaged: 6, replied: 2, stages: [], won: 0, siteVisits: null, bookings: null } }));
    campaignsApi.outcomes.mockResolvedValue({ data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } });
    renderWithProviders(inRoutes(<CampaignDetailPage />, '/communications/campaigns/:campaignId'), { route: '/communications/campaigns/c1', permissions: ['campaign:view'] });
    await screen.findByRole('heading', { name: 'Diwali offer' });
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel campaign' })).not.toBeInTheDocument();
    const results = (await screen.findByText('What the messaged leads did next')).closest('.card');
    expect(await within(results).findByText('Replied')).toBeInTheDocument();
    expect(within(results).queryByText('Site visits')).not.toBeInTheDocument();
    expect(within(results).queryByText('Bookings')).not.toBeInTheDocument();
  });

  it('says plainly when the campaign does not exist', async () => {
    campaignsApi.get.mockRejectedValue(Object.assign(new Error('Campaign not found'), { status: 404 }));
    campaignsApi.report.mockRejectedValue(Object.assign(new Error('x'), { status: 404 }));
    renderWithProviders(inRoutes(<CampaignDetailPage />, '/communications/campaigns/:campaignId'), { route: '/communications/campaigns/zzz' });
    expect(await screen.findByText('Campaign not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to campaigns' })).toHaveAttribute('href', '/communications/campaigns');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });
});

describe('CampaignEditorPage: sending capacity on the review step', () => {
  const toReview = async () => {
    campaignsApi.get.mockResolvedValue({ data: campaign({ subject: 'Hi', bodyText: 'Body', totals: { matched: 3, eligible: 3, skipped: 0 } }) });
    campaignsApi.update.mockResolvedValue({ data: campaign() });
    renderWithProviders(inRoutes(<CampaignEditorPage />, '/communications/campaigns/:campaignId/edit'), { route: '/communications/campaigns/c1/edit' });
    await screen.findByLabelText(/Campaign name/);
    for (let i = 0; i < 3; i += 1) await userEvent.click(screen.getByRole('button', { name: 'Save and next' }));
    return screen.findByLabelText('Sending capacity');
  };
  const cap = (over) => campaignsApi.capacity.mockResolvedValue({ data: { channel: 'email', connected: true, mode: 'live', ratePerMinute: 100, dailyLimit: 1000, remainingToday: 1000, domain: null, ...over } });

  it('shows the speed and how long the send will take, and says when nothing is really sent', async () => {
    campaignsApi.audiencePreview.mockResolvedValue(preview({ eligible: 450 }));
    const box = await toReview();
    expect(within(box).getByText(/Speed: 100 per minute · about 5 minutes for 450/)).toBeInTheDocument();
    expect(within(box).getByText(/Simulated mode: nothing will really be sent/)).toBeInTheDocument();
  });

  it('shows the daily limit and spreads a big audience over several days', async () => {
    cap({ remainingToday: 300 });
    campaignsApi.audiencePreview.mockResolvedValue(preview({ eligible: 2500 }));
    const box = await toReview();
    expect(await within(box).findByText(/Daily limit: 1000 · 300 left today/)).toBeInTheDocument();
    expect(within(box).getByText(/continues over about 4 days/)).toBeInTheDocument();
  });

  it('blocks starting or scheduling from a domain Resend has not verified, and says why', async () => {
    cap({ domain: { checked: true, name: 'acme.test', status: 'pending', message: 'The domain acme.test is "pending" in Resend, not verified.' } });
    const box = await toReview();
    expect(await within(box).findByRole('alert')).toHaveTextContent(/not verified.*Verify it in Resend/);
    expect(screen.getByRole('button', { name: 'Start sending now' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled();
  });

  it('only notes that it could not check the domain when the key cannot read domains, and still allows sending', async () => {
    cap({ domain: { checked: false, name: 'acme.test', status: null, message: 'The API key may only send email, so the domain could not be checked.' } });
    const box = await toReview();
    expect(await within(box).findByText(/may only send email/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start sending now' })).toBeEnabled();
  });

  it('warns when the channel is not connected', async () => {
    cap({ connected: false, mode: null, ratePerMinute: null, dailyLimit: null, remainingToday: null });
    const box = await toReview();
    expect(await within(box).findByRole('alert')).toHaveTextContent('Email is not connected');
  });
});
