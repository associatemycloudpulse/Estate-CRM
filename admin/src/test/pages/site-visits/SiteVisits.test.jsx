import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups } from '@/test/fixtures';
import { pagedMeta, visit } from '@/test/fixtures2';
import { renderWithProviders } from '@/test/render';
import { InstallmentsPage } from '@/pages/payments/InstallmentsPage';
import { PaymentsPage } from '@/pages/payments/PaymentsPage';
import { instalment } from '@/test/fixtures2';
import { SiteVisitsPage } from '@/pages/site-visits/SiteVisitsPage';

vi.mock('@/features/site-visits/api/site-visits.api', () => ({
  siteVisitsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), confirm: vi.fn(), reschedule: vi.fn(), cancel: vi.fn(), noShow: vi.fn(), complete: vi.fn() },
}));
vi.mock('@/features/projects/api/projects.api', () => ({ projectsApi: { options: vi.fn() } }));
vi.mock('@/features/properties/api/properties.api', () => ({ propertiesApi: { list: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), userOptions: vi.fn() } }));
vi.mock('@/features/payments/api/payments.api', () => ({ paymentsApi: { list: vi.fn(), summary: vi.fn(), transactions: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { siteVisitsApi } = await import('@/features/site-visits/api/site-visits.api');
const { projectsApi } = await import('@/features/projects/api/projects.api');
const { propertiesApi } = await import('@/features/properties/api/properties.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { paymentsApi } = await import('@/features/payments/api/payments.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const past = () => new Date(Date.now() - 3_600_000).toISOString();
const future = () => new Date(Date.now() + 86_400_000).toISOString(); // never a fixed date: a fixed one slips into the past

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  projectsApi.options.mockResolvedValue({ data: [{ id: 'p1', name: 'Green Valley', city: 'Gurugram' }] });
  propertiesApi.list.mockResolvedValue({ data: [{ id: 'u1', title: 'A-101', unitNumber: 'A-101', status: 'available' }], meta: pagedMeta(1) });
  leadsApi.list.mockResolvedValue({ data: [lead()], meta: pagedMeta(1) });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u2', name: 'Rohan' }] });
  siteVisitsApi.list.mockResolvedValue({ data: [visit()], meta: pagedMeta(1) });
});

describe('SiteVisitsPage (Part 11)', () => {
  it('opens on Upcoming, shows visits, and requests the right bucket per tab', async () => {
    renderWithProviders(<SiteVisitsPage />);
    expect(await screen.findByText('SV-000001')).toBeInTheDocument();
    expect(siteVisitsApi.list).toHaveBeenCalledWith(expect.objectContaining({ bucket: 'upcoming', page: 1, limit: 10 }));
    siteVisitsApi.list.mockResolvedValue({ data: [], meta: pagedMeta(0) });
    await userEvent.click(screen.getByRole('tab', { name: 'Past' }));
    expect(await screen.findByText('No past visits yet')).toBeInTheDocument();
    expect(siteVisitsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ bucket: 'past' }));
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'completed');
    await waitFor(() => expect(siteVisitsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'completed' })));
  });

  it('shows forbidden and error states', async () => {
    siteVisitsApi.list.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    const a = renderWithProviders(<SiteVisitsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
    a.unmount();
    siteVisitsApi.list.mockRejectedValueOnce(new ApiError('boom', { status: 500 }));
    renderWithProviders(<SiteVisitsPage />);
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it('offers only the actions that fit the status: no-show only after the time has passed', async () => {
    siteVisitsApi.list.mockResolvedValue({
      data: [
        visit({ id: 'v1', visitCode: 'SV-1', scheduledAt: future() }),
        visit({ id: 'v2', visitCode: 'SV-2', status: 'confirmed', scheduledAt: past() }),
        visit({ id: 'v3', visitCode: 'SV-3', status: 'completed', outcome: { interestLevel: 'high' } }),
      ],
      meta: pagedMeta(3),
    });
    renderWithProviders(<SiteVisitsPage />);
    await screen.findByText('SV-1');
    const row = (code) => screen.getByText(code).closest('tr');
    expect(within(row('SV-1')).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    await userEvent.click(within(row('SV-1')).getByRole('button', { name: 'More actions for SV-1' }));
    expect(screen.queryByText('No-show', { selector: '.dropdown-item' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(within(row('SV-2')).queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument(); // already confirmed
    await userEvent.click(within(row('SV-2')).getByRole('button', { name: 'More actions for SV-2' }));
    expect(await screen.findByText('No-show', { selector: '.dropdown-item' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(within(row('SV-3')).queryByRole('button')).not.toBeInTheDocument(); // terminal
    expect(row('SV-3')).toHaveTextContent('Interest: high');
  });

  it('schedules a visit: lead, project, time, then sends ISO time and minutes', async () => {
    siteVisitsApi.create.mockResolvedValue({ data: visit() });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /schedule visit/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));
    expect(await within(dialog).findByText('Choose a lead')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose a project')).toBeInTheDocument();
    expect(siteVisitsApi.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search leads/i }), 'anita{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Anita Rao/ }));
    await within(dialog).findByRole('option', { name: 'Green Valley' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^project/i), 'p1');
    await userEvent.type(within(dialog).getByLabelText(/meeting point/i), 'Site gate');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^agent/i), 'u2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));

    await waitFor(() => expect(siteVisitsApi.create).toHaveBeenCalledTimes(1));
    const body = siteVisitsApi.create.mock.calls[0][0];
    expect(body).toMatchObject({ leadId: 'l1', projectId: 'p1', agentId: 'u2', durationMinutes: 60, meetingPoint: 'Site gate', force: false });
    expect(body.scheduledAt).toMatch(/Z$/);
    expect(await screen.findByText('Visit SV-000001 scheduled.')).toBeInTheDocument();
  });

  it('explains a slot conflict and resends with force when the user insists', async () => {
    siteVisitsApi.create
      .mockRejectedValueOnce(new ApiError('The agent already has visit SV-000009 at 2026-11-20 10:00.', { status: 409, code: 'SLOT_CONFLICT' }))
      .mockResolvedValueOnce({ data: visit() });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /schedule visit/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search leads/i }), 'anita{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Anita Rao/ }));
    await within(dialog).findByRole('option', { name: 'Green Valley' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^project/i), 'p1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));
    expect(await within(dialog).findByText(/already has visit SV-000009/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByLabelText('Schedule anyway'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));
    await waitFor(() => expect(siteVisitsApi.create).toHaveBeenCalledTimes(2));
    expect(siteVisitsApi.create.mock.calls[1][0].force).toBe(true);
  });

  it('confirms immediately, and reports a server error as a banner', async () => {
    siteVisitsApi.confirm.mockResolvedValueOnce({ data: visit({ status: 'confirmed' }) });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(siteVisitsApi.confirm).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('SV-000001 confirmed.')).toBeInTheDocument();
    siteVisitsApi.confirm.mockRejectedValueOnce(new ApiError('This visit is already cancelled.', { status: 409 }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('This visit is already cancelled.')).toBeInTheDocument();
  });

  it('reschedules and cancels only with a reason', async () => {
    siteVisitsApi.reschedule.mockResolvedValue({ data: visit() });
    siteVisitsApi.cancel.mockResolvedValue({ data: visit({ status: 'cancelled' }) });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions for SV-000001' }));
    await userEvent.click(await screen.findByText('Reschedule', { selector: '.dropdown-item' }));
    let dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
    expect(await within(dialog).findByText('Give a reason for rescheduling')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^reason/i), 'Customer travelling');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
    await waitFor(() => expect(siteVisitsApi.reschedule).toHaveBeenCalledTimes(1));
    expect(siteVisitsApi.reschedule.mock.calls[0][1]).toMatchObject({ reason: 'Customer travelling', force: false });

    await userEvent.click(await screen.findByRole('button', { name: 'More actions for SV-000001' }));
    await userEvent.click(await screen.findByText('Cancel', { selector: '.dropdown-item' }));
    dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel visit' }));
    expect(await within(dialog).findByText(/Give a reason/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Customer changed plans');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel visit' }));
    await waitFor(() => expect(siteVisitsApi.cancel).toHaveBeenCalledWith('v1', 'Customer changed plans'));
  });

  it('completes with the required outcome and an optional follow-up', async () => {
    siteVisitsApi.complete.mockResolvedValue({ data: { visit: visit({ status: 'completed' }), followUp: { id: 'f1' }, warning: null } });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark completed' }));
    expect(await within(dialog).findByText('Record the customer feedback')).toBeInTheDocument();
    expect(within(dialog).getByText('Choose the interest level')).toBeInTheDocument();
    expect(within(dialog).getByText('Record the next step')).toBeInTheDocument();
    expect(siteVisitsApi.complete).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText(/customer feedback/i), 'Liked the layout');
    await userEvent.selectOptions(within(dialog).getByLabelText(/interest level/i), 'high');
    await userEvent.type(within(dialog).getByLabelText(/next step/i), 'Send the payment plan');
    await userEvent.click(within(dialog).getByLabelText('Schedule a follow-up'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark completed' }));
    await waitFor(() => expect(siteVisitsApi.complete).toHaveBeenCalledTimes(1));
    const [id, body] = siteVisitsApi.complete.mock.calls[0];
    expect(id).toBe('v1');
    expect(body.outcome).toMatchObject({ feedback: 'Liked the layout', interestLevel: 'high', nextStep: 'Send the payment plan' });
    expect(body.followUp).toMatchObject({ type: 'call' });
    expect(await screen.findByText('Visit completed.')).toBeInTheDocument();
  });

  it('asks when the visit happened if it is completed before its scheduled time, and refuses a future time', async () => {
    siteVisitsApi.list.mockResolvedValue({ data: [visit({ scheduledAt: future() })], meta: pagedMeta(1) });
    siteVisitsApi.complete.mockResolvedValue({ data: { visit: visit({ status: 'completed' }), followUp: null, warning: null } });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    const dialog = await screen.findByRole('dialog');
    const when = within(dialog).getByLabelText(/when did the visit happen/i);
    await userEvent.type(within(dialog).getByLabelText(/customer feedback/i), 'Came early');
    await userEvent.selectOptions(within(dialog).getByLabelText(/interest level/i), 'high');
    await userEvent.type(within(dialog).getByLabelText(/next step/i), 'Call');
    fireEvent.change(when, { target: { value: '2999-01-01T10:00' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark completed' }));
    expect(await within(dialog).findByText('The visit time cannot be in the future')).toBeInTheDocument();
    expect(siteVisitsApi.complete).not.toHaveBeenCalled();
    fireEvent.change(when, { target: { value: '2020-01-01T10:00' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark completed' }));
    await waitFor(() => expect(siteVisitsApi.complete).toHaveBeenCalledTimes(1));
    expect(siteVisitsApi.complete.mock.calls[0][1].visitedAt).toBe(new Date('2020-01-01T10:00').toISOString());
  });

  it('surfaces a warning when the visit saved but the follow-up could not be scheduled', async () => {
    siteVisitsApi.complete.mockResolvedValue({ data: { visit: visit(), followUp: null, warning: 'The visit was saved, but the follow-up could not be scheduled: nope' } });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/customer feedback/i), 'Fine');
    await userEvent.selectOptions(within(dialog).getByLabelText(/interest level/i), 'low');
    await userEvent.type(within(dialog).getByLabelText(/next step/i), 'Wait');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark completed' }));
    expect(await screen.findByText(/could not be scheduled/)).toBeInTheDocument();
  });

  it('marks a missed visit as no-show after confirmation, and is read-only without sitevisit:manage', async () => {
    siteVisitsApi.list.mockResolvedValue({ data: [visit({ scheduledAt: past() })], meta: pagedMeta(1) });
    siteVisitsApi.noShow.mockResolvedValue({ data: visit({ status: 'no_show' }) });
    const a = renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions for SV-000001' }));
    await userEvent.click(await screen.findByText('No-show', { selector: '.dropdown-item' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Mark no-show' }));
    await waitFor(() => expect(siteVisitsApi.noShow).toHaveBeenCalledTimes(1));
    a.unmount();

    renderWithProviders(<SiteVisitsPage />, { permissions: ['sitevisit:view'] });
    await screen.findByText('SV-000001');
    expect(screen.queryByRole('button', { name: /schedule visit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
  });
});

describe('Payments pages (Part 12)', () => {
  const overdue = instalment({ id: 'i9', status: 'overdue', balanceMinor: 30_000_000, title: 'On agreement' });

  it('PaymentsPage shows money cards and the overdue list', async () => {
    paymentsApi.summary.mockResolvedValue({ data: { overdue: { count: 2, amountMinor: 80_000_000 }, dueNext30Days: { count: 3, amountMinor: 150_000_000 }, collectedLast30DaysMinor: 400_000_000 } });
    paymentsApi.list.mockResolvedValue({ data: [overdue], meta: pagedMeta(1) });
    renderWithProviders(<PaymentsPage />);
    expect(await screen.findByText('₹ 8 L')).toBeInTheDocument();
    expect(screen.getByText('2 instalment(s) past due')).toBeInTheDocument();
    expect(screen.getByText('₹ 40 L')).toBeInTheDocument();
    expect((await screen.findAllByText('On agreement')).length).toBeGreaterThan(0);
    expect(paymentsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'overdue', limit: 8 }));
    expect(paymentsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'pending', limit: 8 }));
    expect(screen.getByRole('link', { name: 'All instalments' })).toBeInTheDocument();
  });

  it('PaymentsPage shows a clear all-good state and handles errors', async () => {
    paymentsApi.summary.mockResolvedValue({ data: { overdue: { count: 0, amountMinor: 0 }, dueNext30Days: { count: 0, amountMinor: 0 }, collectedLast30DaysMinor: 0 } });
    paymentsApi.list.mockResolvedValue({ data: [], meta: pagedMeta(0) });
    const a = renderWithProviders(<PaymentsPage />);
    expect(await screen.findByText('Nothing overdue')).toBeInTheDocument();
    a.unmount();
    paymentsApi.summary.mockRejectedValueOnce(new ApiError('no', { status: 403 }));
    renderWithProviders(<PaymentsPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });

  it('InstallmentsPage filters by status and due date, and rejects an impossible range', async () => {
    paymentsApi.list.mockResolvedValue({ data: [overdue], meta: pagedMeta(1) });
    renderWithProviders(<InstallmentsPage />);
    expect(await screen.findByText('On agreement')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Filter by status'), 'paid');
    await waitFor(() => expect(paymentsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'paid', page: 1 })));
    await userEvent.type(screen.getByLabelText('Due from'), '2026-12-31');
    await userEvent.type(screen.getByLabelText('Due until'), '2026-01-01');
    expect(await screen.findByText('The start date must be before the end date.')).toBeInTheDocument();
  });

  it('InstallmentsPage shows an empty state', async () => {
    paymentsApi.list.mockResolvedValue({ data: [], meta: pagedMeta(0) });
    renderWithProviders(<InstallmentsPage />);
    expect(await screen.findByText('No instalments match')).toBeInTheDocument();
  });
});
