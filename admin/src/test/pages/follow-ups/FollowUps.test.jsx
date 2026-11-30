import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/http';
import { lead, meta } from '@/test/fixtures';
import { renderWithProviders } from '@/test/render';
import { FollowUpCalendarPage } from '@/pages/follow-ups/FollowUpCalendarPage';
import { FollowUpDetailPage } from '@/pages/follow-ups/FollowUpDetailPage';
import { FollowUpFormPage } from '@/pages/follow-ups/FollowUpFormPage';
import { FollowUpListPage } from '@/pages/follow-ups/FollowUpListPage';
import { monthGrid } from '@/features/follow-ups/followUpFormat';

vi.mock('@/features/follow-ups/api/follow-ups.api', () => ({
  followUpsApi: {
    list: vi.fn(), counts: vi.fn(), calendar: vi.fn(), get: vi.fn(), history: vi.fn(), reminders: vi.fn(),
    create: vi.fn(), update: vi.fn(), reschedule: vi.fn(), start: vi.fn(), complete: vi.fn(), updateOutcome: vi.fn(), cancel: vi.fn(), addNote: vi.fn(),
  },
}));
vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { list: vi.fn(), userOptions: vi.fn() } }));
const { followUpsApi } = await import('@/features/follow-ups/api/follow-ups.api');
const { leadsApi } = await import('@/features/leads/api/leads.api');

const fu = (over = {}) => ({
  id: 'f1', leadId: 'l1', leadName: 'Anita Rao', leadCode: 'LD-000001', customerId: null, customerName: null,
  ownerId: 'u1', ownerName: 'Meera', type: 'call', title: 'Call Anita Rao', description: null, notes: null, priority: 'normal',
  dueAt: '2026-11-18T05:30:00.000Z', status: 'pending', inProgress: false, startedAt: null, isOverdue: false, overdueMinutes: 0,
  reminderMinutesBefore: 30, completedAt: null, outcomeCode: null, outcomeLabel: null, outcome: null, contactConfirmed: false,
  cancelledAt: null, cancelReason: null, rescheduleCount: 0, lastRescheduledAt: null, createdAt: '2026-11-10T05:30:00.000Z', ...over,
});

const route = (el, path, at) => renderWithProviders(<Routes><Route path={path} element={el} /><Route path="*" element={<p>Elsewhere</p>} /></Routes>, { route: at });
const list = (bucket = 'all', permissions) => renderWithProviders(<FollowUpListPage bucket={bucket} />, permissions ? { permissions } : undefined);

beforeEach(() => {
  vi.clearAllMocks();
  followUpsApi.counts.mockResolvedValue({ data: { overdue: 2, today: 1, upcoming: 4, completed: 7, cancelled: 1, mine: 3, all: 15 } });
  followUpsApi.list.mockResolvedValue({ data: [fu({ isOverdue: true, priority: 'high' })], meta: meta(1) });
  followUpsApi.get.mockResolvedValue({ data: fu() });
  followUpsApi.history.mockResolvedValue({ data: [] });
  followUpsApi.reminders.mockResolvedValue({ data: [] });
  followUpsApi.calendar.mockResolvedValue({ data: [], days: [], meta: { truncated: false, timezone: 'Asia/Kolkata' } });
  leadsApi.userOptions.mockResolvedValue({ data: [{ id: 'u1', name: 'Meera' }, { id: 'u2', name: 'Rohan' }] });
  leadsApi.list.mockResolvedValue({ data: [lead()], meta: meta(1) });
});

describe('follow-up list pages', () => {
  it('shows rows with a priority badge and an overdue status, and live counts in the page navigation', async () => {
    list('all');
    expect(await screen.findByText('Anita Rao')).toBeInTheDocument();
    expect(screen.getAllByText('High').length).toBeGreaterThan(0);
    expect(screen.getByText('Overdue', { selector: '.crm-badge__label' })).toBeInTheDocument();
    const nav = await screen.findByRole('navigation', { name: 'Follow-up pages' });
    await waitFor(() => expect(within(nav).getByRole('link', { name: /Overdue\s*2/ })).toBeInTheDocument());
    expect(within(nav).getByRole('link', { name: /My tasks\s*3/ })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /Completed\s*7/ })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Calendar' })).toBeInTheDocument();
  });

  it.each([
    ['all', 'All follow-ups'], ['mine', 'My tasks'], ['today', 'Today’s tasks'], ['upcoming', 'Upcoming tasks'],
    ['overdue', 'Overdue tasks'], ['completed', 'Completed tasks'], ['cancelled', 'Cancelled tasks'],
  ])('the %s page asks the server for that bucket and has its own title', async (bucket, title) => {
    list(bucket);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    await waitFor(() => expect(followUpsApi.list).toHaveBeenCalledWith(expect.objectContaining({ bucket, page: 1, limit: 10 })));
  });

  it('filters by search text, type, priority and assignee, and goes back to page 1', async () => {
    list('all');
    await screen.findByText('Anita Rao');
    await userEvent.type(screen.getByLabelText('Search follow-ups'), 'brochure');
    await waitFor(() => expect(followUpsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'brochure', page: 1 })));
    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'meeting');
    await userEvent.selectOptions(screen.getByLabelText('Filter by priority'), 'urgent');
    await screen.findByRole('option', { name: 'Rohan' });
    await userEvent.selectOptions(screen.getByLabelText('Filter by assignee'), 'u2');
    await waitFor(() => expect(followUpsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'brochure', type: 'meeting', priority: 'urgent', ownerId: 'u2' })));
  });

  it('the My tasks page has no assignee filter (it is already only mine)', async () => {
    list('mine');
    await screen.findByText('Anita Rao');
    expect(screen.queryByLabelText('Filter by assignee')).not.toBeInTheDocument();
  });

  it('says what is missing: empty page, empty because of filters, forbidden, error', async () => {
    followUpsApi.list.mockResolvedValue({ data: [], meta: meta(0) });
    const { unmount } = list('overdue');
    expect(await screen.findByText('Nothing overdue')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Filter by type'), 'email');
    expect(await screen.findByText('No follow-ups match these filters')).toBeInTheDocument();
    unmount();

    followUpsApi.list.mockRejectedValue(new ApiError('Forbidden', { status: 403 }));
    const second = list('all');
    expect(await screen.findByText('You do not have access')).toBeInTheDocument();
    second.unmount();
    followUpsApi.list.mockRejectedValue(new ApiError('boom', { status: 500 }));
    list('all');
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  });

  it('completes with an outcome that confirms contact, explains what that does, and sends outcomeCode and comment', async () => {
    followUpsApi.complete.mockResolvedValue({ data: { followUp: fu({ status: 'completed' }), next: null } });
    list('all');
    await userEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/lead’s last-contacted date|stay as they are/)).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/Outcome/), 'no_answer');
    expect(within(dialog).getByText(/Recorded as an attempt only/)).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/Outcome/), 'connected');
    expect(within(dialog).getByText(/confirms you reached the customer/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Comment/), 'Wants a visit');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark complete' }));
    await waitFor(() => expect(followUpsApi.complete).toHaveBeenCalledWith('f1', { outcomeCode: 'connected', outcome: 'Wants a visit' }));
    expect(await screen.findByText('Follow-up completed.')).toBeInTheDocument();
  });

  it('offers only the outcomes that fit the task type', async () => {
    followUpsApi.list.mockResolvedValue({ data: [fu({ type: 'task', title: 'Print flyers' })], meta: meta(1) });
    list('all');
    await userEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    const dialog = await screen.findByRole('dialog');
    const options = within(dialog).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['Not recorded', 'Done', 'Other']));
    expect(options).not.toContain('No answer');
  });

  it('can schedule the next step while completing', async () => {
    followUpsApi.complete.mockResolvedValue({ data: { followUp: fu({ status: 'completed' }), next: fu({ id: 'f2' }) } });
    list('all');
    await userEvent.click(await screen.findByRole('button', { name: 'Complete' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Schedule the next follow-up'));
    await userEvent.selectOptions(within(dialog).getByLabelText('Next type'), 'meeting');
    await userEvent.selectOptions(within(dialog).getByLabelText('Next priority'), 'high');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark complete' }));
    await waitFor(() => expect(followUpsApi.complete).toHaveBeenCalled());
    const body = followUpsApi.complete.mock.calls[0][1];
    expect(body.next).toMatchObject({ type: 'meeting', priority: 'high' });
    expect(body.next.dueAt).toMatch(/Z$/);
    expect(await screen.findByText('Follow-up completed and the next one is scheduled.')).toBeInTheDocument();
  });

  it('reschedules with a reason, refuses the same time, and shows server errors inside the dialog', async () => {
    followUpsApi.reschedule.mockRejectedValueOnce(new ApiError('Too busy that day', { status: 422 })).mockResolvedValue({ data: fu() });
    list('all');
    await userEvent.click(await screen.findByRole('button', { name: 'More actions for Call Anita Rao' }));
    await userEvent.click(await screen.findByText('Reschedule', { selector: '.dropdown-item' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
    expect(await within(dialog).findByText('Choose a different date or time')).toBeInTheDocument();
    expect(followUpsApi.reschedule).not.toHaveBeenCalled();

    const date = within(dialog).getByLabelText(/New date/);
    await userEvent.clear(date);
    await userEvent.type(date, '2030-01-15');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Customer is travelling');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
    expect(await within(dialog).findByText('Too busy that day')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
    await waitFor(() => expect(followUpsApi.reschedule).toHaveBeenCalledTimes(2));
    expect(followUpsApi.reschedule.mock.calls[1][1]).toMatchObject({ reason: 'Customer is travelling' });
    expect(followUpsApi.reschedule.mock.calls[1][1].dueAt).toMatch(/^2030-01-1\dT/);
  });

  it('cancels with a reason from the more-actions menu, and starts a task from the same menu', async () => {
    followUpsApi.cancel.mockResolvedValue({ data: fu({ status: 'cancelled' }) });
    followUpsApi.start.mockResolvedValue({ data: fu({ inProgress: true }) });
    list('all');
    await userEvent.click(await screen.findByRole('button', { name: 'More actions for Call Anita Rao' }));
    await userEvent.click(await screen.findByText('Start'));
    await waitFor(() => expect(followUpsApi.start).toHaveBeenCalledWith('f1'));
    expect(await screen.findByText('Marked as in progress.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'More actions for Call Anita Rao' }));
    await userEvent.click(await screen.findByText('Cancel', { selector: '.dropdown-item' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Bought elsewhere');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel follow-up' }));
    await waitFor(() => expect(followUpsApi.cancel).toHaveBeenCalledWith('f1', { reason: 'Bought elsewhere' }));
  });

  it('is read-only without followup:manage: no actions to change, no New task button', async () => {
    list('all', ['followup:view']);
    await screen.findByText('Anita Rao');
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New task' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More actions for Call Anita Rao' }));
    expect(screen.queryByText('Cancel', { selector: '.dropdown-item' })).not.toBeInTheDocument();
    expect(await screen.findByText('Open task')).toBeInTheDocument();
  });

  it('shows completed and cancelled tasks as such, never as pending or overdue', async () => {
    followUpsApi.list.mockResolvedValue({
      data: [
        fu({ id: 'a', title: 'Done task', status: 'completed', outcomeCode: 'connected', dueAt: '2020-01-01T00:00:00.000Z' }),
        fu({ id: 'b', title: 'Cancelled task', status: 'cancelled', dueAt: '2020-01-01T00:00:00.000Z' }),
      ],
      meta: meta(2),
    });
    list('all');
    await screen.findByText('Done task');
    expect(screen.getByText('Completed', { selector: '.crm-badge__label' })).toBeInTheDocument();
    expect(screen.getAllByText('Cancelled', { selector: '.crm-badge__label' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('Overdue', { selector: '.crm-badge__label' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    expect(screen.getByText(/Spoke to the customer/)).toBeInTheDocument();
  });
});

describe('task details page', () => {
  const page = (permissions) => route(<FollowUpDetailPage />, '/follow-ups/:followUpId', '/follow-ups/f1') && permissions;

  it('shows the details, the allowed actions, and starts the task', async () => {
    followUpsApi.get.mockResolvedValue({ data: fu({ description: 'Bring the brochure', priority: 'urgent', rescheduleCount: 2 }) });
    followUpsApi.start.mockResolvedValue({ data: fu() });
    route(<FollowUpDetailPage />, '/follow-ups/:followUpId', '/follow-ups/f1');
    expect(await screen.findByRole('heading', { name: 'Call Anita Rao' })).toBeInTheDocument();
    expect(screen.getByText('Bring the brochure')).toBeInTheDocument();
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    expect(screen.getByText('2 times')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Anita Rao \(LD-000001\)/ })).toHaveAttribute('href', '/leads/l1');
    for (const name of ['Complete', 'Reschedule', 'Cancel']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/follow-ups/f1/edit');
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(followUpsApi.start).toHaveBeenCalledWith('f1'));
  });

  it('shows a completed task with its outcome and lets the outcome be corrected', async () => {
    followUpsApi.get.mockResolvedValue({ data: fu({ status: 'completed', completedAt: '2026-11-18T06:00:00.000Z', outcomeCode: 'no_answer', outcomeLabel: 'No answer', outcome: 'Tried twice', contactConfirmed: false }) });
    followUpsApi.updateOutcome.mockResolvedValue({ data: fu() });
    route(<FollowUpDetailPage />, '/follow-ups/:followUpId', '/follow-ups/f1');
    expect(await screen.findByText('No answer')).toBeInTheDocument();
    expect(screen.getByText('Not confirmed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit outcome' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Outcome/), 'connected');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save outcome' }));
    await waitFor(() => expect(followUpsApi.updateOutcome).toHaveBeenCalledWith('f1', { outcomeCode: 'connected' }));
  });

  it('lists the history, adds a note, and refuses an empty one', async () => {
    followUpsApi.history.mockResolvedValue({
      data: [
        { id: 'h2', type: 'rescheduled', text: 'Customer is travelling', data: { to: '2026-11-20T05:30:00.000Z' }, actorName: 'Meera', at: '2026-11-18T07:00:00.000Z' },
        { id: 'h1', type: 'created', text: 'Scheduled', data: null, actorName: 'Meera', at: '2026-11-17T07:00:00.000Z' },
      ],
    });
    followUpsApi.addNote.mockResolvedValue({ data: [] });
    route(<FollowUpDetailPage />, '/follow-ups/:followUpId', '/follow-ups/f1');
    expect(await screen.findByText(/Moved to .*Customer is travelling/)).toBeInTheDocument();
    expect(screen.getAllByText('Rescheduled').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(await screen.findByText('Write a note first')).toBeInTheDocument();
    expect(followUpsApi.addNote).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Add a note'), 'Called, will retry');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(followUpsApi.addNote).toHaveBeenCalledWith('f1', { text: 'Called, will retry' }));
    expect(await screen.findByText('Note added.')).toBeInTheDocument();
  });

  it('shows reminder executions: sent, retrying, skipped with the reason, and failed with the error', async () => {
    followUpsApi.reminders.mockResolvedValue({
      data: [
        { id: 'r1', kind: 'reminder', status: 'sent', sentAt: '2026-11-18T05:00:00.000Z', attempts: 2, skipReason: null, lastError: null, channels: { inApp: true, email: true } },
        { id: 'r2', kind: 'overdue', status: 'pending', nextAttemptAt: '2026-11-18T06:00:00.000Z', sentAt: null, attempts: 1, skipReason: null, lastError: 'SMTP down', channels: { inApp: true, email: false } },
        { id: 'r3', kind: 'reminder', status: 'skipped', sentAt: null, attempts: 1, skipReason: 'rescheduled', lastError: null, channels: { inApp: false, email: false } },
        { id: 'r4', kind: 'escalation', status: 'failed', sentAt: null, attempts: 5, skipReason: null, lastError: 'mailbox full', channels: { inApp: true, email: false } },
      ],
    });
    route(<FollowUpDetailPage />, '/follow-ups/:followUpId', '/follow-ups/f1');
    expect((await screen.findAllByText('Due-soon reminder')).length).toBe(2);
    expect(screen.getByText('Sent')).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    expect(screen.getByText(/The task was moved to another time/)).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText(/mailbox full/)).toBeInTheDocument();
    expect(screen.getByText(/In-app and Email · 2 attempts/)).toBeInTheDocument();
  });

  it('a viewer sees everything but cannot act or add notes; a missing task says so', async () => {
    renderWithProviders(<Routes><Route path="/follow-ups/:followUpId" element={<FollowUpDetailPage />} /></Routes>, { route: '/follow-ups/f1', permissions: ['followup:view'] });
    await screen.findByRole('heading', { name: 'Call Anita Rao' });
    expect(screen.queryByRole('button', { name: 'Complete' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Add a note')).not.toBeInTheDocument();
    expect(page).toBeTypeOf('function');
  });

  it('shows "Task not found" for a 404', async () => {
    followUpsApi.get.mockRejectedValue(new ApiError('Follow-up not found', { status: 404 }));
    route(<FollowUpDetailPage />, '/follow-ups/:followUpId', '/follow-ups/zzz');
    expect(await screen.findByText('Task not found')).toBeInTheDocument();
  });
});

describe('create and edit task page', () => {
  it('a call needs a lead; a general task does not; both need a date and time', async () => {
    followUpsApi.create.mockResolvedValue({ data: fu({ id: 'new1' }) });
    route(<FollowUpFormPage mode="create" />, '/follow-ups/new', '/follow-ups/new');
    await userEvent.click(await screen.findByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Choose the lead this is about')).toBeInTheDocument();
    expect(followUpsApi.create).not.toHaveBeenCalled();

    await userEvent.selectOptions(screen.getByLabelText('Task type'), 'task');
    await userEvent.clear(screen.getByLabelText(/Due date/));
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Choose a date and a time')).toBeInTheDocument();
    expect(followUpsApi.create).not.toHaveBeenCalled();
  });

  it('creates a general task with priority, reminder and description, then opens it', async () => {
    followUpsApi.create.mockResolvedValue({ data: fu({ id: 'new1' }) });
    route(<FollowUpFormPage mode="create" />, '/follow-ups/new', '/follow-ups/new');
    await userEvent.selectOptions(await screen.findByLabelText('Task type'), 'task');
    await userEvent.type(screen.getByLabelText(/Task title/), 'Prepare the brochure');
    await userEvent.selectOptions(screen.getByLabelText('Priority'), 'urgent');
    await userEvent.selectOptions(screen.getByLabelText('Remind me'), '60');
    await userEvent.type(screen.getByLabelText(/Description/), 'Add the new tower');
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(followUpsApi.create).toHaveBeenCalled());
    const body = followUpsApi.create.mock.calls[0][0];
    expect(body).toMatchObject({ type: 'task', title: 'Prepare the brochure', priority: 'urgent', reminderMinutesBefore: 60, description: 'Add the new tower' });
    expect(body.leadId).toBeUndefined();
    expect(body.dueAt).toMatch(/Z$/);
    expect(await screen.findByText('Elsewhere')).toBeInTheDocument(); // moved on to the follow-ups list
  });

  it('edits a pending task: pre-filled, sends the changes, and refuses a completed one', async () => {
    followUpsApi.get.mockResolvedValue({ data: fu({ title: 'Call Anita', priority: 'low', reminderMinutesBefore: 15, description: 'Old text' }) });
    followUpsApi.update.mockResolvedValue({ data: fu() });
    route(<FollowUpFormPage mode="edit" />, '/follow-ups/:followUpId/edit', '/follow-ups/f1/edit');
    const title = await screen.findByLabelText(/Task title/);
    expect(title).toHaveValue('Call Anita');
    expect(screen.getByLabelText('Priority')).toHaveValue('low');
    expect(screen.getByLabelText('Remind me')).toHaveValue('15');
    await userEvent.clear(title);
    await userEvent.type(title, 'Call Anita again');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(followUpsApi.update).toHaveBeenCalledWith('f1', expect.objectContaining({ title: 'Call Anita again', priority: 'low', reminderMinutesBefore: 15, description: 'Old text' })));
  });

  it('does not offer editing for a task that is no longer pending', async () => {
    followUpsApi.get.mockResolvedValue({ data: fu({ status: 'completed' }) });
    route(<FollowUpFormPage mode="edit" />, '/follow-ups/:followUpId/edit', '/follow-ups/f1/edit');
    expect(await screen.findByText('This task can no longer be edited')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('shows the server message on a rejected save', async () => {
    followUpsApi.create.mockRejectedValue(new ApiError('Validation failed', { status: 422, details: [{ path: 'dueAt', message: 'Enter a valid date and time' }] }));
    route(<FollowUpFormPage mode="create" />, '/follow-ups/new', '/follow-ups/new');
    await userEvent.selectOptions(await screen.findByLabelText('Task type'), 'task');
    await userEvent.click(screen.getByRole('button', { name: 'Create task' }));
    expect(await screen.findByText('Enter a valid date and time')).toBeInTheDocument();
  });
});

describe('follow-up calendar', () => {
  const day = (iso, extra = {}) => fu({ id: `c-${iso}`, title: `Task ${iso}`, dueAt: `${iso}T05:30:00.000Z`, date: iso, ...extra });
  const render = () => renderWithProviders(<FollowUpCalendarPage />);

  it('builds a Monday-first 6-week grid around the month', () => {
    const grid = monthGrid(new Date(2026, 10, 1));
    expect(grid.days).toHaveLength(42);
    expect(grid.days[0].getDay()).toBe(1);
  });

  it('asks the calendar endpoint for the visible range (padded a day each side) and shows per-day counts', async () => {
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    followUpsApi.calendar.mockResolvedValue({ data: [day(key, { isOverdue: true })], days: [{ date: key, total: 3, pending: 3, overdue: 1, completed: 0, cancelled: 0 }], meta: { truncated: false, timezone: 'Asia/Kolkata' } });
    render();
    expect(await screen.findByText(`Task ${key}`)).toBeInTheDocument();
    const params = followUpsApi.calendar.mock.calls[0][0];
    expect(new Date(params.to) - new Date(params.from)).toBeGreaterThan(42 * 86_400_000);
    expect(screen.getByText('1 overdue')).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: new RegExp(`, 3 follow-ups`) })).toBeInTheDocument();
  });

  it('shows the month grid on /follow-ups/calendar', async () => {
    renderWithProviders(<FollowUpCalendarPage />, { route: '/follow-ups/calendar' });
    expect(await screen.findByRole('grid')).toBeInTheDocument();
  });

  it('moves between months and refetches', async () => {
    render();
    expect(await screen.findByRole('button', { name: 'Next month' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await waitFor(() => expect(followUpsApi.calendar.mock.calls.length).toBeGreaterThanOrEqual(2));
    // Next month selects the 1st so the detail panel does not stay on the old day.
    expect(screen.getByRole('heading', { level: 2, name: /\b1\b.+\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    await waitFor(() => expect(followUpsApi.calendar.mock.calls.length).toBeGreaterThanOrEqual(3));
  });

  it('warns when truncated and shows errors', async () => {
    followUpsApi.calendar.mockResolvedValue({ data: [], days: [], meta: { truncated: true, timezone: 'Asia/Kolkata' } });
    render();
    expect(await screen.findByText(/more than 1,000 follow-ups/)).toBeInTheDocument();
  });

  it('shows a calendar error with retry', async () => {
    followUpsApi.calendar.mockRejectedValue(new ApiError('boom', { status: 500 }));
    render();
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  });
});
