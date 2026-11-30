import { describe, expect, it } from 'vitest';
import { moveLeadInBoard } from '@/features/leads/pipelineBoard';

const column = (key, category, leads = [], extra = {}) => ({
  stage: { key, category },
  total: leads.length,
  valueMinor: category === 'open' ? leads.reduce((n, l) => n + (l.requirement?.budgetMaxMinor ?? 0), 0) : 0,
  stalledCount: leads.filter((l) => l.stalled).length,
  leads,
  ...extra,
});
const lead = (id, budget, extra = {}) => ({ id, name: id, stageKey: 'new', stageCategory: 'open', requirement: { budgetMaxMinor: budget }, ...extra });
const board = () => ({
  data: {
    perColumn: 20,
    columns: [column('new', 'open', [lead('a', 500, { stalled: true }), lead('b', 300)]), column('contacted', 'open', [lead('c', 200, { stageKey: 'contacted' })]), column('lost', 'lost')],
    summary: { total: 3, openLeads: 3, pipelineValueMinor: 1000, stalled: 1 },
  },
});

describe('moveLeadInBoard', () => {
  it('moves the card to the top of the target stage and updates every total', () => {
    const next = moveLeadInBoard(board(), 'a', 'contacted', new Date('2026-11-25T06:00:00Z'));
    const [from, to] = next.data.columns;
    expect(from.leads.map((l) => l.id)).toEqual(['b']);
    expect(to.leads.map((l) => l.id)).toEqual(['a', 'c']);
    expect(to.leads[0]).toMatchObject({ stageKey: 'contacted', stalled: false, daysInStage: 0, stageEnteredAt: '2026-11-25T06:00:00.000Z' });
    expect([from.total, to.total]).toEqual([1, 2]);
    expect([from.valueMinor, to.valueMinor]).toEqual([300, 700]);
    expect(from.stalledCount).toBe(0); // the stalled lead left, and its stage clock restarts
    expect(next.data.summary).toMatchObject({ openLeads: 3, pipelineValueMinor: 1000, stalled: 0 });
  });

  it('takes a lead out of the pipeline value when it moves to a lost stage', () => {
    const next = moveLeadInBoard(board(), 'b', 'lost');
    expect(next.data.columns[2]).toMatchObject({ total: 1, valueMinor: 0 });
    expect(next.data.summary).toMatchObject({ openLeads: 2, pipelineValueMinor: 700 });
  });

  it('does not change the original board, and ignores leads or stages it does not hold', () => {
    const original = board();
    moveLeadInBoard(original, 'a', 'contacted');
    expect(original.data.columns[0].leads).toHaveLength(2);
    expect(moveLeadInBoard(original, 'missing', 'contacted')).toBe(original);
    expect(moveLeadInBoard(original, 'a', 'nowhere')).toBe(original);
    expect(moveLeadInBoard(original, 'a', 'new')).toBe(original);
  });

  it('keeps a column within its per-column limit', () => {
    const b = board();
    b.data.perColumn = 2;
    expect(moveLeadInBoard(b, 'a', 'contacted').data.columns[1].leads.map((l) => l.id)).toEqual(['a', 'c']);
    b.data.perColumn = 1;
    expect(moveLeadInBoard(b, 'a', 'contacted').data.columns[1].leads.map((l) => l.id)).toEqual(['a']);
  });
});

describe('own stage moves', () => {
  it('remembers a moved lead for a few seconds only', async () => {
    const { isOwnMove, rememberOwnMove } = await import('@/features/leads/pipelineBoard');
    rememberOwnMove('x1', 1000);
    expect(isOwnMove('x1', 2000)).toBe(true);
    expect(isOwnMove('x1', 1000 + 8001)).toBe(false);
    expect(isOwnMove('never-moved', 2000)).toBe(false);
  });
});
