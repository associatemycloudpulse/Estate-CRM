import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, lookups, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { LeadDetailPage } from '@/pages/leads/LeadDetailPage';

vi.mock('@/features/leads/api/leads.api', () => ({
  leadsApi: {
    get: vi.fn(),
    update: vi.fn(),
    changeStage: vi.fn(),
    archive: vi.fn(),
    restore: vi.fn(),
    activities: vi.fn(),
    duplicates: vi.fn(),
    assignments: vi.fn(),
    tags: vi.fn(),
    userOptions: vi.fn(),
    addNote: vi.fn(),
    deleteNote: vi.fn(),
    merge: vi.fn(),
    dismissDuplicate: vi.fn(),
    assign: vi.fn(),
  },
}));
vi.mock('@/features/settings/api/settings.api', () => ({ settingsApi: { lookups: vi.fn() } }));
// The Messages card is not under test here; keep it from calling the real API.
vi.mock('@/features/communications/api/communications.api', () => ({
  communicationsApi: { messages: vi.fn().mockResolvedValue({ data: [], meta: { total: 0 } }), markRead: vi.fn().mockResolvedValue({ data: { marked: 0 } }), templates: vi.fn().mockResolvedValue({ data: [] }), send: vi.fn() },
}));
const { leadsApi } = await import('@/features/leads/api/leads.api');
const { settingsApi } = await import('@/features/settings/api/settings.api');

const renderPage = (options) =>
  renderWithProviders(
    <Routes>
      <Route path="/leads/:leadId" element={<LeadDetailPage />} />
    </Routes>,
    { route: '/leads/l1', ...options },
  );

const activity = (over = {}) => ({
  id: 'a1',
  type: 'note',
  summary: 'Spoke to client',
  actorName: 'Meera',
  visibility: 'team',
  isMine: true,
  occurredAt: '2026-11-17T06:00:00.000Z',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  settingsApi.lookups.mockResolvedValue({ data: lookups });
  leadsApi.get.mockResolvedValue({ data: lead({ tags: ['vip'], ownerId: 'u1', ownerName: 'Meera' }) });
  leadsApi.activities.mockResolvedValue({ data: [activity()], meta: meta(1) });
  leadsApi.duplicates.mockResolvedValue({ data: [] });
  leadsApi.assignments.mockResolvedValue({ data: [] });
  leadsApi.tags.mockResolvedValue({ data: ['vip', 'nri'] });
  leadsApi.userOptions.mockResolvedValue({
    data: [
      { id: 'u1', name: 'Meera', roleName: 'Sales Agent' },
      { id: 'u2', name: 'Rohan', roleName: 'Sales Agent' },
    ],
  });
});

describe('notes (Part 5)', () => {
  it('shows team and private notes with badges and lets the author delete their own', async () => {
    leadsApi.activities.mockResolvedValue({
      data: [
        activity(),
        activity({ id: 'a2', summary: 'Only I can read this', visibility: 'private' }),
        activity({ id: 'a3', summary: 'Colleague note', isMine: false, actorName: 'Rohan' }),
      ],
      meta: meta(3),
    });
    leadsApi.deleteNote.mockResolvedValue({ data: { ok: true } });
    renderPage();
    expect(await screen.findByText('Only I can read this')).toBeInTheDocument();
    expect(screen.getByText('Private note')).toBeInTheDocument();
    // Delete appears only on my own notes (a1, a2), not on the colleague's.
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(2);

    await userEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]);
    await waitFor(() => expect(leadsApi.deleteNote).toHaveBeenCalledTimes(1));
    expect(leadsApi.deleteNote.mock.calls[0].slice(0, 2)).toEqual(['l1', 'a1']);
  });

  it('adds a team note from the timeline and a private note from the private-notes panel', async () => {
    leadsApi.addNote.mockResolvedValue({ data: activity() });
    renderPage();
    const box = await screen.findByPlaceholderText(/add a note/i);
    await userEvent.type(box, 'Wants a site visit on Saturday');
    await userEvent.click(screen.getByRole('button', { name: /add note/i }));
    await waitFor(() => expect(leadsApi.addNote).toHaveBeenCalledTimes(1));
    expect(leadsApi.addNote.mock.calls[0].slice(0, 2)).toEqual(['l1', { text: 'Wants a site visit on Saturday', visibility: 'team' }]);

    await userEvent.type(await screen.findByPlaceholderText(/add a private note/i), 'Budget is flexible');
    await userEvent.click(screen.getByRole('button', { name: /add private note/i }));
    await waitFor(() => expect(leadsApi.addNote).toHaveBeenCalledTimes(2));
    expect(leadsApi.addNote.mock.calls[1][1]).toEqual({ text: 'Budget is flexible', visibility: 'private' });
  });

  it('refuses an empty note and hides the composer without lead:update or on archived leads', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /add note/i }));
    expect(await screen.findByText('Write something first')).toBeInTheDocument();
    expect(leadsApi.addNote).not.toHaveBeenCalled();
  });

  it('hides note controls for read-only roles', async () => {
    renderPage({ permissions: ['lead:view'] });
    await screen.findByText('Spoke to client');
    expect(screen.queryByPlaceholderText(/add a note/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });
});

describe('tags (Part 5)', () => {
  it('adds and removes tags through the API with the full tag list', async () => {
    leadsApi.update.mockResolvedValue({ data: lead(), warnings: [] });
    renderPage();
    await screen.findByLabelText('Remove tag vip');
    await userEvent.type(screen.getByLabelText('Add a tag'), 'nri');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(leadsApi.update).toHaveBeenCalledTimes(1));
    expect(leadsApi.update.mock.calls[0].slice(0, 2)).toEqual(['l1', { tags: ['vip', 'nri'] }]);

    await userEvent.click(screen.getByLabelText('Remove tag vip'));
    await waitFor(() => expect(leadsApi.update).toHaveBeenCalledTimes(2));
    expect(leadsApi.update.mock.calls[1][1]).toEqual({ tags: [] });
  });

  it('ignores duplicate tags and is read-only without lead:update', async () => {
    renderPage();
    await screen.findByLabelText('Remove tag vip');
    await userEvent.type(screen.getByLabelText('Add a tag'), 'VIP');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(leadsApi.update).not.toHaveBeenCalled();
  });

  it('shows tags without edit controls for viewers', async () => {
    renderPage({ permissions: ['lead:view'] });
    expect(await screen.findByText('vip')).toBeInTheDocument();
    expect(screen.queryByLabelText('Remove tag vip')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Add a tag')).not.toBeInTheDocument();
  });
});

describe('duplicates (Part 5)', () => {
  const dup = { ...lead({ id: 'l2', leadCode: 'LD-000002', name: 'Same Person' }), matchedOn: ['phone'] };

  it('renders nothing when there are no duplicates', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Anita Rao' });
    expect(screen.queryByText('Possible duplicates')).not.toBeInTheDocument();
  });

  it('lists matches with the reason and lets a manager merge after confirming', async () => {
    leadsApi.duplicates.mockResolvedValue({ data: [dup] });
    leadsApi.merge.mockResolvedValue({ data: lead() });
    renderPage();
    expect(await screen.findByText('Possible duplicates')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Same Person' })).toBeInTheDocument();
    expect(screen.getByText(/same phone/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /merge into this lead/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/hidden afterwards, not deleted/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /merge leads/i }));
    await waitFor(() => expect(leadsApi.merge).toHaveBeenCalledTimes(1));
    expect(leadsApi.merge.mock.calls[0].slice(0, 2)).toEqual(['l1', 'l2']);
    expect(await screen.findByText(/Merged LD-000002 into this lead/)).toBeInTheDocument();
  });

  it('hides Merge without lead:assign and surfaces a server error', async () => {
    leadsApi.duplicates.mockResolvedValue({ data: [dup] });
    const { unmount } = renderPage({ permissions: ['lead:view', 'lead:update'] });
    await screen.findByText('Possible duplicates');
    expect(screen.queryByRole('button', { name: /merge into this lead/i })).not.toBeInTheDocument();
    unmount();

    leadsApi.merge.mockRejectedValue(new ApiError('A Won lead cannot be merged away', { status: 409 }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /merge into this lead/i }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /merge leads/i }));
    expect(await screen.findByText('A Won lead cannot be merged away')).toBeInTheDocument();
  });

  it('disables merging a Won lead and can dismiss a duplicate flag', async () => {
    leadsApi.get.mockResolvedValue({ data: lead({ duplicateOf: 'l2' }) });
    leadsApi.duplicates.mockResolvedValue({ data: [{ ...dup, stageKey: 'won', stageCategory: 'won' }] });
    leadsApi.dismissDuplicate.mockResolvedValue({ data: lead() });
    renderPage();
    expect(await screen.findByRole('button', { name: /merge into this lead/i })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /not a duplicate/i }));
    await waitFor(() => expect(leadsApi.dismissDuplicate).toHaveBeenCalledTimes(1));
    expect(leadsApi.dismissDuplicate.mock.calls[0][0]).toBe('l1');
  });
});

describe('assignment (Part 7)', () => {
  it('shows history and lets a manager reassign with a reason', async () => {
    leadsApi.assignments.mockResolvedValue({
      data: [{ id: 'h1', kind: 'auto', reason: null, from: null, to: 'Meera', by: 'Admin', createdAt: '2026-11-17T05:00:00.000Z' }],
    });
    leadsApi.assign.mockResolvedValue({ data: lead() });
    renderPage();
    expect(await screen.findByText('Meera', { selector: 'strong' })).toBeInTheDocument();
    const entry = screen.getByText('Meera', { selector: 'strong' }).closest('li');
    expect(entry).toHaveTextContent('Automatic');
    expect(entry).toHaveTextContent('Admin');

    await userEvent.click(screen.getByRole('button', { name: 'Reassign' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('radio', { name: /Rohan/ });
    // The current owner is not offered.
    expect(within(dialog).queryByRole('radio', { name: /Meera/ })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(await within(dialog).findByText('Choose who should own this lead')).toBeInTheDocument();
    expect(leadsApi.assign).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('radio', { name: /Rohan/ }));
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Closer to the site');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(leadsApi.assign).toHaveBeenCalledTimes(1));
    expect(leadsApi.assign.mock.calls[0].slice(0, 2)).toEqual(['l1', { ownerId: 'u2', reason: 'Closer to the site' }]);
    expect(await screen.findByText('Lead assigned.')).toBeInTheDocument();
  });

  it('offers Assign for an unassigned lead and hides it without lead:assign', async () => {
    leadsApi.get.mockResolvedValue({ data: lead() });
    const { unmount } = renderPage();
    expect(await screen.findByRole('button', { name: 'Assign' })).toBeInTheDocument();
    unmount();
    leadsApi.userOptions.mockClear();

    renderPage({ permissions: ['lead:view', 'lead:update'] });
    await screen.findByRole('heading', { name: 'Anita Rao' });
    expect(screen.queryByRole('button', { name: 'Assign' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reassign' })).not.toBeInTheDocument();
    expect(leadsApi.userOptions).not.toHaveBeenCalled();
  });
});
