import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { boardPreset } from '@/features/follow-ups/followUpFormat';
import { meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { FollowUpBoardPage } from '@/pages/follow-ups/FollowUpBoardPage';

vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({
  followUpsApi: { list: vi.fn(), counts: vi.fn(), reschedule: vi.fn(), complete: vi.fn(), assignees: vi.fn() },
}));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), userOptions: vi.fn() } }));
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');

const fu = (over = {}) => ({
  id: 'f1', leadId: 'l1', leadName: 'Anita Rao', leadCode: 'LD-000001', ownerId: 'u1', ownerName: 'Meera', type: 'call', title: 'Call Anita Rao',
  priority: 'high', dueAt: '2026-11-18T05:30:00.000Z', status: 'pending', completedAt: null, ...over,
});
const byBucket = {
  overdue: [fu()],
  today: [],
  upcoming: [],
  completed: [fu({ id: 'f2', title: 'Send brochure', status: 'completed', completedAt: '2026-11-17T05:30:00.000Z' })],
};
const dataTransfer = { setData: vi.fn(), getData: vi.fn() };
const column = (name) => screen.getByRole('listitem', { name: new RegExp(`^${name},`) });
const drag = async (to) => {
  const card = (await screen.findByText('Anita Rao', { selector: 'a' }, { timeout: 3000 }).catch(() => null))?.closest('li') ?? screen.getAllByText('Anita Rao')[0].closest('li');
  fireEvent.dragStart(card, { dataTransfer });
  fireEvent.dragOver(column(to), { dataTransfer });
  fireEvent.drop(column(to), { dataTransfer });
  return card;
};

beforeEach(() => {
  vi.clearAllMocks();
  followUpsApi.counts.mockResolvedValue({ data: {} });
  followUpsApi.list.mockImplementation(({ bucket }) => Promise.resolve({ data: byBucket[bucket], meta: meta(byBucket[bucket].length) }));
  leadsApi.userOptions.mockResolvedValue({ data: [] });
});

describe('follow-up board', () => {
  it('shows Overdue, Today, Upcoming and Completed columns, with only open tasks draggable', async () => {
    renderWithProviders(<FollowUpBoardPage />);
    await waitFor(() => expect(column('Overdue')).toHaveAccessibleName('Overdue, 1 tasks'));
    await waitFor(() => expect(within(column('Completed')).getByRole('listitem')).toHaveAttribute('draggable', 'false'));
    expect(within(column('Overdue')).getByRole('listitem')).toHaveAttribute('draggable', 'true');
    expect(within(column('Today')).getByText('Nothing else due today.')).toBeInTheDocument();
    expect(followUpsApi.list).toHaveBeenCalledWith(expect.objectContaining({ bucket: 'upcoming', limit: 20 }));
  });

  it('opens Complete when a task is dropped on Completed, and changes nothing by itself', async () => {
    renderWithProviders(<FollowUpBoardPage />);
    await waitFor(() => expect(within(column('Overdue')).getByRole('listitem')).toBeInTheDocument());
    await drag('Completed');
    expect(await screen.findByRole('dialog')).toHaveTextContent(/complete/i);
    expect(followUpsApi.complete).not.toHaveBeenCalled();
  });

  it('opens Reschedule when a task is dropped on Upcoming', async () => {
    renderWithProviders(<FollowUpBoardPage />);
    await waitFor(() => expect(within(column('Overdue')).getByRole('listitem')).toBeInTheDocument());
    await drag('Upcoming');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Reschedule: Call Anita Rao');
    expect(followUpsApi.reschedule).not.toHaveBeenCalled();
  });

  it('is view-only without followup:manage', async () => {
    renderWithProviders(<FollowUpBoardPage />, { permissions: ['followup:view'] });
    await waitFor(() => expect(within(column('Overdue')).getByRole('listitem')).toHaveAttribute('draggable', 'false'));
    expect(screen.queryByRole('combobox', { name: /actions for/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /new task/i })).not.toBeInTheDocument();
  });

  it('offers the same actions from a menu for keyboard and touch', async () => {
    renderWithProviders(<FollowUpBoardPage />);
    const menu = await screen.findByRole('combobox', { name: 'Actions for Call Anita Rao' });
    await userEvent.selectOptions(menu, 'reschedule');
    expect(await screen.findByRole('dialog')).toHaveTextContent('Reschedule: Call Anita Rao');
  });

  it('suggests tomorrow for Upcoming, and a later time today for Today', () => {
    const now = new Date(2026, 10, 26, 14, 20);
    expect(boardPreset('upcoming', new Date(2026, 10, 18, 11, 0).toISOString(), now)).toEqual({ date: '2026-11-27', time: '11:00' });
    expect(boardPreset('today', new Date(2026, 10, 30, 9, 0).toISOString(), now)).toEqual({ date: '2026-11-26', time: '15:00' });
    expect(boardPreset('today', now.toISOString(), new Date(2026, 10, 26, 23, 10))).toEqual({ date: '2026-11-26', time: '23:59' });
  });
});
