import { describe, expect, it } from 'vitest';
import { apiParams, changeText, compactMoney, overdueText, pipelineFunnel, rangeText, readFilters } from '@/features/dashboard/dashboardFormat';

const q = (text) => new URLSearchParams(text);

describe('dashboard filters in the URL', () => {
  it('defaults to this month with no filters', () => {
    expect(readFilters(q(''))).toEqual({ period: 'month', ownerId: '', teamId: '', sourceId: '', from: '', to: '' });
  });

  it('keeps valid values and drops junk', () => {
    expect(readFilters(q('period=week&ownerId=u1&teamId=t1&sourceId=s1&from=2026-01-01')).period).toBe('week');
    expect(readFilters(q('period=week&from=2026-01-01')).from).toBe(''); // dates only matter for a custom range
    expect(readFilters(q('period=decade')).period).toBe('month');
    expect(readFilters(q('period=custom&from=10/03/2026&to=2026-03-14'))).toMatchObject({ from: '', to: '2026-03-14' });
  });

  it('builds the API query: custom needs both dates, in order', () => {
    expect(apiParams(readFilters(q('period=week&teamId=t1')))).toEqual({ period: 'week', ownerId: '', teamId: 't1', sourceId: '' });
    expect(readFilters(q('period=year')).period).toBe('month'); // year tab removed
    expect(apiParams(readFilters(q('period=custom')))).toBeNull();
    expect(apiParams(readFilters(q('period=custom&from=2026-03-10')))).toBeNull();
    expect(apiParams(readFilters(q('period=custom&from=2026-03-14&to=2026-03-10')))).toBeNull();
    expect(apiParams(readFilters(q('period=custom&from=2026-03-10&to=2026-03-14')))).toMatchObject({ period: 'custom', from: '2026-03-10', to: '2026-03-14' });
    expect(apiParams(readFilters(q('period=custom&from=2026-03-10&to=2026-03-10')))).not.toBeNull(); // one day is a valid range
  });
});

describe('changeText', () => {
  it('formats a percentage, a plain count, no change and "nothing to compare"', () => {
    expect(changeText({ change: 4, changePct: 12.5 })).toBe('+12.5%');
    expect(changeText({ change: -2, changePct: -25 })).toBe('−25%');
    expect(changeText({ change: 5, changePct: null })).toBe('+5'); // previous period was zero
    expect(changeText({ change: 1500, changePct: null })).toBe('+1,500');
    expect(changeText({ change: 0, changePct: 0 })).toBe('0%');
    expect(changeText({ change: null })).toBeNull();
    expect(changeText(undefined)).toBeNull();
  });
});

describe('compactMoney', () => {
  it('uses thousands, lakhs and crores for rupees', () => {
    expect(compactMoney(1_250_000_000)).toBe('₹ 1.25 Cr');
    expect(compactMoney(750_000_000)).toBe('₹ 75 L');
    expect(compactMoney(15_000_000)).toBe('₹ 1.5 L');
    expect(compactMoney(2_500_000)).toBe('₹ 25 K');
    expect(compactMoney(0)).toBe('₹ 0');
    expect(compactMoney(null)).toBe('—');
  });

  it('uses compact notation for other currencies', () => {
    expect(compactMoney(250_000_000, 'USD')).toMatch(/\$2\.5M/);
  });
});

describe('overdueText and rangeText', () => {
  it('describes how late a follow-up is', () => {
    expect(overdueText(0)).toBe('');
    expect(overdueText(45)).toBe('45 min overdue');
    expect(overdueText(200)).toBe('3 h overdue');
    expect(overdueText(60 * 24 * 3 + 30)).toBe('3 d overdue');
  });

  it('prints an inclusive range in the company time zone', () => {
    expect(rangeText('2026-10-31T18:30:00.000Z', '2026-11-30T18:30:00.000Z', 'Asia/Kolkata')).toBe('1 Nov – 30 Nov 2026');
    expect(rangeText('2020-03-09T18:30:00.000Z', '2020-03-14T18:30:00.000Z', 'Asia/Kolkata')).toBe('10 Mar – 14 Mar 2020');
  });
});

describe('pipelineFunnel', () => {
  const stage = (key, category, count) => ({ key, name: key, category, count, color: '#123456' });

  it('counts, for each stage on the way to a sale, the leads that reached it or went further', () => {
    const funnel = pipelineFunnel([stage('new', 'open', 10), stage('contacted', 'open', 6), stage('negotiation', 'open', 3), stage('won', 'won', 2), stage('lost', 'lost', 7), stage('cancelled', 'cancelled', 1)]);
    expect(funnel.map((f) => [f.key, f.count])).toEqual([['new', 21], ['contacted', 11], ['negotiation', 5], ['won', 2]]);
    expect(funnel[0].color).toBe('#123456');
  });

  it('never widens as it goes down, and leaves lost and cancelled leads out', () => {
    const counts = pipelineFunnel([stage('a', 'open', 0), stage('b', 'open', 4), stage('c', 'won', 0), stage('x', 'lost', 50)]).map((f) => f.count);
    expect(counts).toEqual([4, 4, 0]);
    expect(counts.every((c, i) => i === 0 || c <= counts[i - 1])).toBe(true);
  });

  it('copes with no stages', () => {
    expect(pipelineFunnel([])).toEqual([]);
    expect(pipelineFunnel(undefined)).toEqual([]);
  });
});
