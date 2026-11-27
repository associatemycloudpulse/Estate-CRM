import { isoDay } from '@/features/reports/components/RangeFilter';

const parts = (iso) => iso.split('-').map(Number);
const DAY = 24 * 60 * 60 * 1000;

const FULL_DATE = /^[1-9]\d{3}-\d{2}-\d{2}$/;

/**
 * The period of the same length that ends the day before `from`: what this period is compared with. Null while either date
 * is still empty or half typed.
 */
export function previousRange({ from, to }) {
  if (!FULL_DATE.test(from ?? '') || !FULL_DATE.test(to ?? '') || from > to) return null;
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(to);
  const days = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / DAY) + 1;
  return { from: isoDay(new Date(y1, m1 - 1, d1 - days)), to: isoDay(new Date(y1, m1 - 1, d1 - 1)) };
}

/**
 * The change from the previous period, ready for a KPI card: `{ direction, text, good }`, or null when it cannot be known.
 * `kind` is 'count' (percentage change), 'points' (for rates) or 'time' (percentage change of minutes).
 * `goodWhen: 'down'` makes a fall the good news (lost leads, response time).
 */
export function kpiDelta(now, before, { kind = 'count', goodWhen = 'up' } = {}) {
  if (now == null || before == null) return null;
  const diff = now - before;
  if (diff === 0) return { direction: 'flat', text: 'No change', good: null };
  const direction = diff > 0 ? 'up' : 'down';
  let text;
  if (kind === 'points') text = `${Math.round(Math.abs(diff) * 10) / 10} pts`;
  else if (before === 0) text = 'New';
  else text = `${Math.round((Math.abs(diff) / before) * 100)}%`;
  return { direction, text, good: direction === goodWhen };
}
