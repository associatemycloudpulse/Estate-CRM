import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups } from '@/test/fixtures';
import { pagedMeta, visit } from '@/test/fixtures2';
import { renderWithProviders } from '@/test/render';
import { FollowUpCalendarPage } from '@/pages/follow-ups/FollowUpCalendarPage';
import { SiteVisitCalendarPage } from '@/pages/site-visits/SiteVisitCalendarPage';
import { SiteVisitDetailPage } from '@/pages/site-visits/SiteVisitDetailPage';
import { SiteVisitSchedulePage } from '@/pages/site-visits/SiteVisitSchedulePage';
import { SiteVisitsPage } from '@/pages/site-visits/SiteVisitsPage';

vi.mock('@/features/site-visits/api/site-visits.api', () => ({
  siteVisitsApi: {
    list: vi.fn(), calendar: vi.fn(), schedule: vi.fn(), get: vi.fn(), history: vi.fn(), create: vi.fn(), update: vi.fn(), saveFeedback: vi.fn(),
    confirm: vi.fn(), reschedule: vi.fn(), cancel: vi.fn(), noShow: vi.fn(), complete: vi.fn(),
  },
}));
vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({
  followUpsApi: { list: vi.fn(), counts: vi.fn(), calendar: vi.fn(), get: vi.fn(), create: vi.fn(), complete: vi.fn(), reschedule: vi.fn(), cancel: vi.fn(), reopen: vi.fn(), history: vi.fn(), reminders: vi.fn(), addNote: vi.fn(), update: vi.fn(), ownerOptions: vi.fn() },
}));
vi.mock('@/features/projects/api/projects.api', () => ({ projectsApi: { options: vi.fn() } }));
vi.mock('@/features/properties/api/properties.api', () => ({ propertiesApi: { list: vi.fn() } }));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), userOptions: vi.fn() } }));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
const { siteVisitsApi } = await import('@/features/site-visits/api/site-visits.api');
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');
const { projectsApi } = await import('@/features/projects/api/projects.api');
const { propertiesApi } = await import('@/features/properties/api/properties.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const todayAt = (h) => {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};
const onToday = (over) => visit({ date: todayKey(), scheduledAt: todayAt(10), endsAt: todayAt(11), ...over });

const detailRoute = (permissions) =>
  renderWithProviders(
    <Routes>
      <Route path="/site-visits/:visitId" element={<SiteVisitDetailPage />} />
    </Routes>,
    { route: '/site-visits/v1', permissions },
  );

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  projectsApi.options.mockResolvedValue({ data: [{ id: 'p1', name: 'Green Valley', city: 'Gurugram' }] });
  propertiesApi.list.mockResolvedValue({ data: [], meta: pagedMeta(0) });
  leadsApi.list.mockResolvedValue({ data: [lead()], meta: pagedMeta(1) });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u2', name: 'Rohan' }] });
  siteVisitsApi.list.mockResolvedValue({ data: [visit()], meta: pagedMeta(1) });
  siteVisitsApi.calendar.mockResolvedValue({ data: [], days: [], meta: { truncated: false } });
  siteVisitsApi.schedule.mockResolvedValue({ data: [], meta: { truncated: false } });
  siteVisitsApi.history.mockResolvedValue({ data: [] });
  followUpsApi.counts.mockResolvedValue({ data: { all: 0, mine: 0, today: 0, upcoming: 0, overdue: 0, completed: 0, cancelled: 0 } });
  followUpsApi.calendar.mockResolvedValue({ data: [], days: [], meta: { truncated: false } });
});

describe('visit form: purpose, notes and contact', () => {
  it('sends the new fields when scheduling', async () => {
    siteVisitsApi.create.mockResolvedValue({ data: visit() });
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /schedule visit/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search leads/i }), 'anita{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Anita Rao/ }));
    await within(dialog).findByRole('option', { name: 'Green Valley' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^project/i), 'p1');
    await userEvent.selectOptions(within(dialog).getByLabelText(/purpose of visit/i), 'family_visit');
    await userEvent.type(within(dialog).getByLabelText(/^notes/i), 'Bring brochure');
    await userEvent.type(within(dialog).getByLabelText(/who will visit/i), 'Mrs Rao');
    await userEvent.type(within(dialog).getByLabelText(/contact phone/i), '98765 43210');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));
    await waitFor(() => expect(siteVisitsApi.create).toHaveBeenCalledTimes(1));
    expect(siteVisitsApi.create.mock.calls[0][0]).toMatchObject({ purpose: 'family_visit', notes: 'Bring brochure', contactName: 'Mrs Rao', contactPhone: '98765 43210' });
  });

  it('refuses a malformed contact phone before sending', async () => {
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /schedule visit/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/contact phone/i), '88888855');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));
    expect(await within(dialog).findByText(/Enter a 10-digit mobile number/)).toBeInTheDocument();
    expect(siteVisitsApi.create).not.toHaveBeenCalled();
  });

  it('explains a customer who is already booked then', async () => {
    siteVisitsApi.create.mockRejectedValueOnce(new ApiError('This lead already has visit SV-000004 at 2026-11-20 10:00. Reschedule that one instead.', { status: 409, code: 'LEAD_ALREADY_BOOKED' }));
    renderWithProviders(<SiteVisitsPage />);
    await userEvent.click(await screen.findByRole('button', { name: /schedule visit/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('searchbox', { name: /search leads/i }), 'anita{Enter}');
    await userEvent.click(await within(dialog).findByRole('button', { name: /Anita Rao/ }));
    await within(dialog).findByRole('option', { name: 'Green Valley' });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^project/i), 'p1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule visit' }));
    expect(await within(dialog).findByText(/already has visit SV-000004/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Schedule anyway')).not.toBeInTheDocument(); // cannot be forced
  });
});

describe('Site visit details', () => {
  it('shows every field, the history, and the actions of an open visit', async () => {
    siteVisitsApi.get.mockResolvedValue({ data: visit({ purpose: 'negotiation', notes: 'Price talk', contactName: 'Mrs Rao', unitNumber: 'A-101', propertyId: 'u1' }) });
    siteVisitsApi.history.mockResolvedValue({ data: [
      { kind: 'rescheduled', at: '2026-11-18T10:00:00Z', byName: 'Meera', detail: 'Moved: customer asked' },
      { kind: 'scheduled', at: '2026-11-17T10:00:00Z', byName: 'Meera', detail: 'Scheduled for 2026-11-20 10:30' },
    ] });
    detailRoute();
    expect(await screen.findByRole('heading', { name: /SV-000001/ })).toBeInTheDocument();
    for (const text of ['Anita Rao', 'Mrs Rao', 'Green Valley', 'Unit A-101', 'Site gate', 'Meera', 'Price negotiation', 'Price talk']) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    const history = await screen.findByRole('list', { name: 'Visit history' });
    expect(within(history).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Rescheduled'),
      expect.stringContaining('Scheduled'),
    ]);
    expect(within(history).getByText('Moved: customer asked')).toBeInTheDocument();
    for (const name of ['Edit details', 'Confirm', 'Complete', 'Reschedule', 'Cancel']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });

  it('keeps a cancelled visit readable but offers no actions, and says why', async () => {
    siteVisitsApi.get.mockResolvedValue({ data: visit({ status: 'cancelled', cancelReason: 'Customer changed plans' }) });
    siteVisitsApi.history.mockResolvedValue({ data: [{ kind: 'cancelled', at: '2026-11-18T10:00:00Z', byName: 'Meera', detail: 'Customer changed plans' }] });
    detailRoute();
    expect(await screen.findByText(/This visit was cancelled: Customer changed plans/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    expect(await screen.findByText('Cancelled', { selector: 'span' })).toBeInTheDocument();
  });

  it('shows the feedback of a completed visit and lets it be corrected', async () => {
    const done = visit({ status: 'completed', outcome: { attendees: 2, feedback: 'Liked the view', objections: 'Price', interestLevel: 'medium', nextStep: 'Send quote' } });
    siteVisitsApi.get.mockResolvedValue({ data: done });
    siteVisitsApi.saveFeedback.mockResolvedValue({ data: done });
    detailRoute();
    expect(await screen.findByText('Liked the view')).toBeInTheDocument();
    expect(screen.getByText('Send quote')).toBeInTheDocument();
    expect(screen.getByText('Medium')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit feedback' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(/customer feedback/i)).toHaveValue('Liked the view');
    await userEvent.selectOptions(within(dialog).getByLabelText(/interest level/i), 'high');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save feedback' }));
    await waitFor(() => expect(siteVisitsApi.saveFeedback).toHaveBeenCalledTimes(1));
    expect(siteVisitsApi.saveFeedback).toHaveBeenCalledWith('v1', expect.objectContaining({ interestLevel: 'high', feedback: 'Liked the view', nextStep: 'Send quote' }));
    expect(siteVisitsApi.saveFeedback.mock.calls[0][1].outcome).toBeUndefined(); // sent flat, not wrapped
    expect(await screen.findByText('Feedback saved.')).toBeInTheDocument();
  });

  it('edits the details and sends them', async () => {
    siteVisitsApi.get.mockResolvedValue({ data: visit() });
    siteVisitsApi.update.mockResolvedValue({ data: visit({ notes: 'Park the car at gate 2' }) });
    detailRoute();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^notes/i), 'Park the car at gate 2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(siteVisitsApi.update).toHaveBeenCalledTimes(1));
    expect(siteVisitsApi.update).toHaveBeenCalledWith('v1', expect.objectContaining({ notes: 'Park the car at gate 2', purpose: 'first_visit' }));
    expect(await screen.findByText('Visit updated.')).toBeInTheDocument();
  });

  it('hides every change for read-only users, and shows not-found cleanly', async () => {
    siteVisitsApi.get.mockResolvedValue({ data: visit() });
    const a = detailRoute(['sitevisit:view']);
    await screen.findByRole('heading', { name: /SV-000001/ });
    expect(screen.queryByRole('button', { name: 'Edit details' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    a.unmount();
    siteVisitsApi.get.mockRejectedValue(new ApiError('nope', { status: 404 }));
    detailRoute();
    expect(await screen.findByText('Visit not found')).toBeInTheDocument();
  });
});

describe('Site visit calendar', () => {
  it('asks for the month, draws the visit on its day and lists it when the day is picked', async () => {
    siteVisitsApi.calendar.mockResolvedValue({ data: [onToday({ visitCode: 'SV-CAL' })], days: [{ date: todayKey(), total: 1 }], meta: { truncated: false } });
    renderWithProviders(<SiteVisitCalendarPage />);
    expect(await screen.findByText('SV-CAL')).toBeInTheDocument();
    const params = siteVisitsApi.calendar.mock.calls[0][0];
    expect(new Date(params.to) > new Date(params.from)).toBe(true);
    expect(screen.getByRole('gridcell', { name: new RegExp(`${new Date().getDate()} .*1 visits`) })).toBeInTheDocument();
  });

  it('moves a rescheduled visit to its new day on the next load', async () => {
    siteVisitsApi.calendar.mockResolvedValue({ data: [onToday({ visitCode: 'SV-MOVE' })], days: [{ date: todayKey(), total: 1 }], meta: { truncated: false } });
    renderWithProviders(<SiteVisitCalendarPage />);
    await screen.findByText('SV-MOVE');
    siteVisitsApi.calendar.mockResolvedValue({ data: [], days: [], meta: { truncated: false } });
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByText('No visits on this day.')).toBeInTheDocument();
  });

  it('shows the month grid without week or filter controls', async () => {
    siteVisitsApi.calendar.mockResolvedValue({ data: [onToday()], days: [{ date: todayKey(), total: 1 }], meta: { truncated: false } });
    renderWithProviders(<SiteVisitCalendarPage />);
    await screen.findByText('SV-000001');
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Week' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Filter by status')).not.toBeInTheDocument();
  });

  it('shows errors and a forbidden state', async () => {
    siteVisitsApi.calendar.mockRejectedValue(new ApiError('no', { status: 403 }));
    renderWithProviders(<SiteVisitCalendarPage />);
    expect(await screen.findByText(/do not have access/i)).toBeInTheDocument();
  });
});

describe('Agent-wise schedule', () => {
  it('groups visits under each agent by day, with counts and a link to each visit', async () => {
    siteVisitsApi.schedule.mockResolvedValue({
      data: [
        { agentId: 'u1', agentName: 'Meera', total: 2, upcoming: 1, completed: 1, visits: [onToday({ id: 'v1', visitCode: 'SV-A' }), onToday({ id: 'v2', visitCode: 'SV-B', status: 'completed', outcome: { interestLevel: 'high' } })] },
        { agentId: 'u2', agentName: 'Rohan', total: 1, upcoming: 1, completed: 0, visits: [onToday({ id: 'v3', visitCode: 'SV-C', agentId: 'u2', agentName: 'Rohan', leadName: 'Vikram Shah' })] },
      ],
      meta: { truncated: false },
    });
    renderWithProviders(<SiteVisitSchedulePage />);
    const meera = await screen.findByLabelText('Schedule of Meera');
    expect(within(meera).getByText(/2 visits · 1 open · 1 completed/)).toBeInTheDocument();
    expect(within(meera).getByRole('link', { name: 'SV-A' })).toHaveAttribute('href', '/site-visits/v1');
    const rohan = screen.getByLabelText('Schedule of Rohan');
    expect(within(rohan).getByRole('link', { name: 'Vikram Shah' })).toBeInTheDocument();
  });

  it('leaves out the visits of the padding days around the week, from the list and from the counts', async () => {
    const outside = (over) => visit({ date: '2020-01-01', ...over });
    siteVisitsApi.schedule.mockResolvedValue({
      data: [
        { agentId: 'u1', agentName: 'Meera', total: 2, upcoming: 1, completed: 1, visits: [onToday({ id: 'v1', visitCode: 'SV-IN' }), outside({ id: 'v2', visitCode: 'SV-OUT', status: 'completed' })] },
        { agentId: 'u2', agentName: 'Rohan', total: 1, upcoming: 1, completed: 0, visits: [outside({ id: 'v3', visitCode: 'SV-OLD' })] },
      ],
      meta: { truncated: false },
    });
    renderWithProviders(<SiteVisitSchedulePage />);
    const meera = await screen.findByLabelText('Schedule of Meera');
    expect(within(meera).getByText(/1 visit · 1 open · 0 completed/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'SV-OUT' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Schedule of Rohan')).not.toBeInTheDocument();
  });

  it('asks for the chosen agent and week only, and explains an empty week', async () => {
    renderWithProviders(<SiteVisitSchedulePage />);
    expect(await screen.findByText('No visits this week')).toBeInTheDocument();
    await userEvent.selectOptions(await screen.findByLabelText('Filter by agent'), 'u2');
    await waitFor(() => expect(siteVisitsApi.schedule).toHaveBeenLastCalledWith(expect.objectContaining({ agentId: 'u2' })));
    const before = siteVisitsApi.schedule.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Next week' }));
    await waitFor(() => expect(siteVisitsApi.schedule.mock.calls.length).toBeGreaterThan(before));
  });

  it('hides the agent filter from people who cannot assign leads', async () => {
    renderWithProviders(<SiteVisitSchedulePage />, { permissions: ['sitevisit:view'] });
    await screen.findByText('No visits this week');
    expect(screen.queryByLabelText('Filter by agent')).not.toBeInTheDocument();
  });
});

describe('Follow-up calendar shows site visits', () => {
  it('draws visits beside follow-ups on the month grid', async () => {
    siteVisitsApi.calendar.mockResolvedValue({ data: [onToday({ visitCode: 'SV-FU' })], days: [{ date: todayKey(), total: 1 }], meta: { truncated: false } });
    renderWithProviders(<FollowUpCalendarPage />);
    expect(await screen.findByText('Site visits')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Visit · Anita Rao/ })).toHaveAttribute('href', '/site-visits/v1');
  });

  it('never asks for visits when the user may not see them', async () => {
    renderWithProviders(<FollowUpCalendarPage />, { permissions: ['followup:view', 'followup:manage'] });
    await screen.findByRole('grid');
    expect(siteVisitsApi.calendar).not.toHaveBeenCalled();
  });
});
