export const PERIOD_TABS = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'custom', label: 'Custom' },
];

const PERIOD_IDS = PERIOD_TABS.map((p) => p.id);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Filters as they live in the URL: only valid values survive, so a hand-edited link cannot break the page. */
export function readFilters(searchParams) {
  const get = (key) => searchParams.get(key) ?? '';
  const period = PERIOD_IDS.includes(get('period')) ? get('period') : 'month';
  const filters = { period, ownerId: get('ownerId'), teamId: get('teamId'), sourceId: get('sourceId'), from: '', to: '' };
  if (period === 'custom') {
    filters.from = DAY.test(get('from')) ? get('from') : '';
    filters.to = DAY.test(get('to')) ? get('to') : '';
  }
  return filters;
}

/** The query sent to the API; a custom range is only sent once both dates are chosen and in order. */
export function apiParams(filters) {
  const { period, ownerId, teamId, sourceId, from, to } = filters;
  const base = { ownerId, teamId, sourceId };
  if (period !== 'custom') return { period, ...base };
  if (!from || !to || from > to) return null;
  return { period, from, to, ...base };
}

/** "+12.5%" for a percentage change, "+4" when the previous value was zero, "0%" when nothing changed. */
export function changeText(metric) {
  if (!metric || metric.change == null) return null;
  if (metric.change === 0) return '0%';
  const sign = metric.change > 0 ? '+' : '−';
  if (metric.changePct != null) return `${sign}${Math.abs(metric.changePct)}%`;
  return `${sign}${Math.abs(metric.change).toLocaleString('en-IN')}`;
}

export { compactMoney } from '@/lib/utils/money';

/** "3 h 20 min" style label for how long a follow-up is overdue. */
export function overdueText(minutes) {
  if (!minutes || minutes < 1) return '';
  if (minutes < 60) return `${minutes} min overdue`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h overdue`;
  const days = Math.floor(hours / 24);
  return `${days} d overdue`;
}

/** "12 Mar – 14 Mar 2026" for the period shown in the comparison caption. */
export function rangeText(from, toExclusive, timeZone = 'Asia/Kolkata') {
  const fmt = (d, withYear) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) }).format(d);
  const start = new Date(from);
  const end = new Date(new Date(toExclusive).getTime() - 1);
  return `${fmt(start, false)} – ${fmt(end, true)}`;
}

/**
 * Sales funnel from the stage counts: for each stage on the way to a sale (the open stages in order, then Won), how many leads
 * reached it or went further. Lost and cancelled leads are left out, because where they would have stopped is not recorded.
 * Input is `[{ key, name, color?, category, count }]` in pipeline order (the dashboard's stage chart).
 */
export function pipelineFunnel(stages) {
  const path = (stages ?? []).filter((s) => s.category === 'open' || s.category === 'won');
  return path.map((s, i) => ({ key: s.key, name: s.name, color: s.color, count: path.slice(i).reduce((sum, x) => sum + x.count, 0) }));
}
