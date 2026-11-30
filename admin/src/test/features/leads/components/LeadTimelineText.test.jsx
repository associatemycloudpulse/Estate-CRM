// What the Details column of the lead timeline says: labelled facts (With / Outcome / Due / To / Source) that never
// repeat the activity name or the type the icon already shows.
import { screen, within } from '@testing-library/react';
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
    ],
    meta: { total: 8 },
  });
});

const rows = async () => {
  renderWithProviders(<LeadTimeline leadId="l1" canAddNotes={false} />);
  await screen.findByText('Customer is not interested');
  return screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1]);
};
const pairs = (cell) => [...cell.querySelectorAll('.crm-timeline-table__details-row')].map((r) => [r.querySelector('dt').textContent, r.querySelector('dd').textContent.replace(/\s+/g, ' ').trim()]);

describe('LeadTimeline details structure', () => {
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

  it('labels the source of a new lead, and keeps other activities as written', async () => {
    const cells = await rows();
    expect(pairs(cells[5])).toEqual([['Source', 'Email']]);
    expect(cells[6]).toHaveTextContent('Stage changed from New to Contacted');
    expect(cells[6].querySelector('dt')).toBeNull(); // free text has no label
  });
});
