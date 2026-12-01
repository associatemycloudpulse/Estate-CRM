// What the Details column of the lead timeline says: labelled facts (With / Outcome / Due / To / Source) that never
// repeat the activity name or the type the icon already shows.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { LeadTimeline } from '@/features/leads/components/LeadTimeline';

vi.mock('@/features/leads/api/leads.api', () => ({ leadsApi: { activities: vi.fn(), addNote: vi.fn(), deleteNote: vi.fn() } }));
const { leadsApi } = await import('@/features/leads/api/leads.api');

const row = (id, type, summary, data) => ({ id, type, summary, data, visibility: 'team', actorName: 'Sales Manager', occurredAt: '2026-11-25T05:19:00.000Z' });

beforeEach(() => {
  vi.clearAllMocks();
  leadsApi.activities.mockResolvedValue({
    data: [
      row('a1', 'follow_up', 'Follow-up completed: Call Rohan Gupt — Customer is not interested'),
      row('a2', 'follow_up', 'Follow-up scheduled: Call Rohan Gupt on 2026-11-26 04:30', { dueAt: '2026-11-26T04:30:00.000Z' }),
      row('a3', 'assigned', 'Reassigned to Sales Manager', { from: 'u1', to: 'u2', kind: 'manual' }),
      row('a4', 'assigned', 'Assigned to Property Manager', { ownerId: 'u1' }),
      row('a5', 'assigned', 'Added to the Pune team queue', { teamId: 't1' }),
      row('a6', 'created', 'Lead created from Email'),
      row('a7', 'stage_changed', 'Stage changed from New to Contacted', { from: 'new', to: 'contacted' }),
      row('a8', 'follow_up', 'Outcome updated: Call Rohan Gupt — Not reachable or switched off'),
      row('a9', 'site_visit', 'Site visit SV-000021 completed — interest: high. Next: Send the payment plan'),
      row('a10', 'note', 'Wants a corner flat'),
      row('a11', 'priority_changed', 'Priority changed from not_assessed to hot'),
      row('a12', 'booking', 'Booking BK-000001 confirmed'),
      row('a13', 'stage_changed', 'Booking BK-000034 confirmed — lead is now Won'),
    ],
    meta: { total: 13 },
  });
});

const rows = async () => {
  renderWithProviders(<LeadTimeline leadId="l1" canAddNotes={false} />);
  await screen.findByText('Customer is not interested');
  await userEvent.click(screen.getByRole('button', { name: 'Load older activities' }));
  return within(screen.getByRole('list', { name: 'Activity' })).getAllByRole('listitem');
};
// The facts that say what happened; "Date and time" and "Performed by" are on every card.
const pairs = (card) =>
  [...card.querySelectorAll('.crm-activity__row')]
    .map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent.replace(/\s+/g, ' ').trim()])
    .filter(([label]) => label !== 'Date and time' && label !== 'Performed by');

describe('LeadTimeline details structure', () => {
  it('shows ten activities first, then older ones, each with who and when', async () => {
    renderWithProviders(<LeadTimeline leadId="l1" canAddNotes={false} />);
    const list = await screen.findByRole('list', { name: 'Activity' });
    expect(screen.getByText('13 activities')).toBeInTheDocument();
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    await userEvent.click(screen.getByRole('button', { name: 'Load older activities' }));
    const all = within(list).getAllByRole('listitem');
    expect(all).toHaveLength(13);
    expect(within(all[8]).getByRole('heading', { name: 'Site visit completed' })).toBeInTheDocument();
    expect(within(all[8]).getByText('Performed by')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load older activities' })).not.toBeInTheDocument();
  });

  it('shows the time a visit had before it was moved', async () => {
    leadsApi.activities.mockResolvedValue({
      data: [
        row('v2', 'site_visit', 'Site visit SV-1 rescheduled to 2026-12-17 06:30: Customer asked', { visitId: 'x' }),
        row('v1', 'site_visit', 'Site visit SV-1 scheduled for 2026-12-01 13:15', { visitId: 'x' }),
      ],
      meta: { total: 2 },
    });
    renderWithProviders(<LeadTimeline leadId="l1" canAddNotes={false} />);
    const [moved] = within(await screen.findByRole('list', { name: 'Activity' })).getAllByRole('listitem');
    expect(pairs(moved).map((p) => p[0])).toEqual(['Visit', 'Previous time', 'New time', 'Reason']);
    expect(within(moved).getByRole('link', { name: 'View details' })).toHaveAttribute('href', '/site-visits/x');
  });

  it('lays out a changed outcome the same way as a completed follow-up', async () => {
    const cells = await rows();
    expect(pairs(cells[7])).toEqual([['With', 'Rohan Gupt'], ['Outcome', 'Not reachable or switched off']]);
  });

  it('shows who a follow-up was with and what came of it, without the type word the icon shows', async () => {
    const cells = await rows();
    expect(pairs(cells[0])).toEqual([['With', 'Rohan Gupt'], ['Outcome', 'Customer is not interested']]);
    expect(pairs(cells[1]).map((p) => p[0])).toEqual(['With', 'Due']);
    expect(pairs(cells[1])[0]).toEqual(['With', 'Rohan Gupt']);
    expect(screen.queryByText(/Call Rohan Gupt/)).not.toBeInTheDocument();
  });

  it('names the person or queue for assignments under "To", with no stray "Due"', async () => {
    const cells = await rows();
    expect(pairs(cells[2])).toEqual([['To', 'Sales Manager']]);
    expect(pairs(cells[3])).toEqual([['To', 'Property Manager']]);
    expect(pairs(cells[4])).toEqual([['Team queue', 'Pune']]);
  });

  it('splits the other activities into labelled facts, so none is left as loose text', async () => {
    const cells = await rows();
    expect(pairs(cells[5])).toEqual([['Source', 'Email']]);
    expect(pairs(cells[6])).toEqual([['From', 'New'], ['To', 'Contacted']]);
    expect(pairs(cells[8])).toEqual([['Visit', 'SV-000021'], ['Interest', 'High'], ['Next step', 'Send the payment plan']]);
    expect(pairs(cells[9])).toEqual([['Note', 'Wants a corner flat']]);
    expect(pairs(cells[10])).toEqual([['From', 'Not assessed'], ['To', 'Hot']]);
    expect(pairs(cells[11])).toEqual([['Booking', 'BK-000001'], ['Status', 'Confirmed']]);
    expect(pairs(cells[12])).toEqual([['Booking', 'BK-000034'], ['Status', 'Confirmed'], ['Lead stage', 'Won']]);
  });
});
