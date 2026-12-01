import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadDetailPage } from '@/pages/leads/LeadDetailPage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: {
    get: vi.fn(),
    update: vi.fn(),
    activities: vi.fn(),
    duplicates: vi.fn(),
    assignments: vi.fn(),
    tags: vi.fn(),
    userOptions: vi.fn(),
    addNote: vi.fn(),
    deleteNote: vi.fn(),
  },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({ followUpsApi: { list: vi.fn() } }));
vi.mock('@/features/site-visits/api/site-visits.api', () => ({ siteVisitsApi: { list: vi.fn() } }));
vi.mock('@/features/bookings/api/bookings.api', () => ({ bookingsApi: { list: vi.fn() } }));
vi.mock('@/features/communications/api/communications.api', () => ({
  communicationsApi: {
    messages: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }),
    markRead: vi.fn().mockResolvedValue({ data: { marked: 0 } }),
    templates: vi.fn().mockResolvedValue({ data: [] }),
    send: vi.fn(),
  },
}));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');
const { siteVisitsApi } = await import('@/features/site-visits/api/site-visits.api');
const { bookingsApi } = await import('@/features/bookings/api/bookings.api');

const renderPage = (options = {}) =>
  renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadDetailPage />} />
    </Routes>,
    { route: '/leads/l1', ...options },
  );

const full = (over = {}) =>
  lead({
    ownerId: 'u1',
    ownerName: 'Meera',
    teamName: 'Closers',
    assignedAt: '2026-11-17T07:00:00.000Z',
    createdByName: 'Admin',
    campaignName: 'Diwali Push',
    lastContactedAt: '2026-11-16T05:00:00.000Z',
    nextFollowUpAt: '2026-11-20T05:00:00.000Z',
    location: { city: 'Gurugram', locality: 'Sector 54', preferredLocations: ['Golf Course Road', 'Sector 65'] },
    requirement: {
      purpose: 'buy',
      propertyTypes: ['apartment', 'villa'],
      configuration: '3 BHK',
      minAreaSqFt: 1200,
      maxAreaSqFt: 1800,
      budgetMinMinor: 5_000_000,
      budgetMaxMinor: 9_000_000,
      timeline: 'immediate',
      notes: 'Park facing',
    },
    ...over,
  });

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.duplicates.mockResolvedValue({ data: [] });
  leadsApi.assignments.mockResolvedValue({ data: [] });
  leadsApi.tags.mockResolvedValue({ data: [] });
  leadsApi.userOptions.mockResolvedValue({ data: [] });
  leadsApi.get.mockResolvedValue({ data: full() });
  leadsApi.activities.mockResolvedValue({
    data: [
      { id: 'a1', type: 'created', summary: 'Lead created from Website', actorName: 'Admin', occurredAt: '2026-11-17T05:00:00.000Z' },
      { id: 'a2', type: 'note', summary: 'Team can see this', visibility: 'team', isMine: true, actorName: 'Me', occurredAt: '2026-11-17T06:00:00.000Z' },
      { id: 'a3', type: 'note', summary: 'Only I can see this', visibility: 'private', isMine: true, actorName: 'Me', occurredAt: '2026-11-17T06:30:00.000Z' },
    ],
    meta: meta(3),
  });
  followUpsApi.list.mockResolvedValue({
    data: [
      { id: 'f1', leadId: 'l1', type: 'call', title: 'Call back', status: 'pending', isOverdue: true, dueAt: '2026-11-15T05:00:00.000Z' },
      { id: 'f2', leadId: 'l1', type: 'call', title: 'Send brochure', status: 'pending', isOverdue: false, dueAt: '2026-11-20T05:00:00.000Z' },
    ],
    meta: meta(2),
  });
  siteVisitsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
  bookingsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
});

describe('LeadDetailPage profile (Part 4)', () => {
  it('shows the contact and the full property requirement', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Contact' });
    expect(screen.getByText('+919811100001')).toBeInTheDocument();
    expect(screen.getByText('anita@test.local')).toBeInTheDocument();
    expect(screen.getByText('Sector 54')).toBeInTheDocument();
    expect(screen.getByText('Apartment, Villa')).toBeInTheDocument();
    expect(screen.getByText('Golf Course Road')).toBeInTheDocument(); // each preferred area is its own chip
    expect(screen.getByText('Sector 65')).toBeInTheDocument();
    expect(screen.getByText('3 BHK')).toBeInTheDocument();
    expect(screen.getByText('1200 – 1800 sq ft')).toBeInTheDocument();
    expect(screen.getByText('Additional requirements')).toBeInTheDocument();
    expect(screen.getByText('Park facing')).toBeInTheDocument();
  });

  it('shows ownership: agent, team, assigned date, creator and source with campaign', async () => {
    renderPage();
    const card = (await screen.findByRole('heading', { name: 'Ownership' })).closest('.card');
    expect(within(card).getByText('Meera')).toBeInTheDocument();
    expect(within(card).getByText('Closers')).toBeInTheDocument();
    expect(within(card).getByText('Created by')).toBeInTheDocument();
    expect(within(card).getByText('Admin')).toBeInTheDocument();
    expect(within(card).getByText(/Campaign: Diwali Push/)).toBeInTheDocument();
    const status = screen.getByRole('heading', { name: 'Status and lead temperature' }).closest('.card');
    expect(within(status).getByText('Stage')).toBeInTheDocument();
    expect(within(status).getByText('Lead temperature')).toBeInTheDocument();
  });

  it('summarises follow-ups: next, last contact, pending and overdue', async () => {
    renderPage();
    const summary = await screen.findByLabelText('Follow-up summary');
    expect(within(summary).getByText('Next follow-up')).toBeInTheDocument();
    expect(within(summary).getByText('Last contacted')).toBeInTheDocument();
    const counts = await screen.findByLabelText('Follow-up counts');
    await waitFor(() => expect(within(counts).getByText('2')).toBeInTheDocument());
    expect(within(counts).getByText('Pending')).toBeInTheDocument();
    expect(within(counts).getByText('Overdue')).toBeInTheDocument();
    expect(within(counts).getByText('1')).toBeInTheDocument();
  });

  it('keeps private notes out of the activity timeline and in their own panel', async () => {
    renderPage();
    const timeline = (await screen.findByRole('heading', { name: 'Activity timeline' })).closest('.card');
    expect(await within(timeline).findByText('Team can see this')).toBeInTheDocument();
    expect(within(timeline).queryByText('Only I can see this')).not.toBeInTheDocument();
    const privateCard = screen.getByRole('heading', { name: 'Internal private notes' }).closest('.card');
    expect(within(privateCard).getByText('Only I can see this')).toBeInTheDocument();
    expect(within(privateCard).queryByText('Team can see this')).not.toBeInTheDocument();
  });

  it('labels the messages card as communication history, with related visits and bookings', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Communication history' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Site visits' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bookings' })).toBeInTheDocument();
    await waitFor(() => expect(siteVisitsApi.list).toHaveBeenCalledWith(expect.objectContaining({ leadId: 'l1' })));
    await waitFor(() => expect(bookingsApi.list).toHaveBeenCalledWith(expect.objectContaining({ leadId: 'l1' })));
  });

  it('hides private-note and site-visit panels’ composers for read-only users', async () => {
    renderPage({ permissions: ['lead:view'] });
    await screen.findByRole('heading', { name: 'Internal private notes' });
    expect(screen.queryByPlaceholderText(/add a private note/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Site visits' })).not.toBeInTheDocument();
  });

  it('does not show the Follow-ups card, or an error in its place, to a role without followup:view', async () => {
    renderPage({ permissions: ['lead:view'] });
    await screen.findByRole('heading', { name: 'Ownership' });
    expect(screen.queryByRole('heading', { name: 'Follow-ups' })).not.toBeInTheDocument();
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
  });

  it('shows the Follow-ups card to a role with followup:view', async () => {
    renderPage({ permissions: ['lead:view', 'followup:view'] });
    expect(await screen.findByRole('heading', { name: 'Follow-ups' })).toBeInTheDocument();
  });

  it('opens straight in edit mode from the list row action (?edit=1)', async () => {
    renderPage({ route: '/leads/l1?edit=1' });
    expect(await screen.findByLabelText(/customer name/i)).toHaveValue('Anita Rao');
    expect(screen.getByRole('button', { name: /save changes/i })).toBeInTheDocument();
    // The campaign is now picked from the acquisition campaigns; an older free-text name is shown, not lost.
    expect(screen.getByLabelText(/^campaign/i)).toHaveValue('');
    expect(screen.getByText(/Currently recorded as "Diwali Push"|No active campaigns/)).toBeInTheDocument();
    expect(screen.getByLabelText(/minimum area/i)).toHaveValue('1200');
    // The form takes one property type; a lead saved with several shows the first.
    expect(screen.getByLabelText(/property type/i)).toHaveValue('apartment');
  });

  it('ignores ?edit=1 without lead:update', async () => {
    renderPage({ route: '/leads/l1?edit=1', permissions: ['lead:view'] });
    await screen.findByRole('heading', { name: 'Contact' });
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument();
  });

  it('does not send masked contact details back when saving an edit', async () => {
    leadsApi.get.mockResolvedValue({ data: full({ phone: '+91XXXXXX0001', email: 'a***@test.local', contactMasked: true }) });
    leadsApi.update.mockResolvedValue({ data: full(), warnings: [] });
    renderPage({ route: '/leads/l1?edit=1' });
    const save = await screen.findByRole('button', { name: /save changes/i });
    expect(save).toBeDisabled(); // nothing changed yet, only Cancel works
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await userEvent.type(screen.getByLabelText(/^city/i), 'x');
    expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() => expect(leadsApi.update).toHaveBeenCalledTimes(1));
    const body = leadsApi.update.mock.calls[0][1];
    expect(body).not.toHaveProperty('phone');
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('altPhone');
  });
});
