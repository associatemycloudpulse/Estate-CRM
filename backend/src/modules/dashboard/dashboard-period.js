// Date maths for the dashboard: periods (today / week / month / year / custom), the previous equivalent period and the
// chart buckets. Everything is calendar-aware in the company's time zone, so "this month" starts at local midnight.
import { dayBounds } from '../../utils/timezone.js';

const DAY = 24 * 60 * 60 * 1000;
export const PERIODS = ['today', 'week', 'month', 'year', 'custom'];
export const MAX_CUSTOM_DAYS = 366;
/** Ranges up to this many days chart per day, longer ones per month. */
export const DAILY_BUCKET_MAX_DAYS = 92;

const pad = (n) => String(n).padStart(2, '0');
const key = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;

/** Local calendar parts (year, month 1-12, day, weekday 0=Sunday) of an instant in `timeZone`. */
export function localParts(date, timeZone) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(date)
    .split('-')
    .map(Number);
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** The instant a local calendar date (y, m, d) begins in `timeZone`. Month and day may overflow (m = 13, d = 0 ...). */
export function zonedStart(y, m, d, timeZone) {
  const target = new Date(Date.UTC(y, m - 1, d)); // normalises overflow
  const wanted = key({ y: target.getUTCFullYear(), m: target.getUTCMonth() + 1, d: target.getUTCDate() });
  let probe = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate(), 12);
  for (let i = 0; i < 3; i += 1) {
    const got = key(localParts(new Date(probe), timeZone));
    if (got === wanted) break;
    probe += got > wanted ? -DAY : DAY;
  }
  return dayBounds(new Date(probe), timeZone).start;
}

const parseDay = (text) => {
  const [y, m, d] = text.split('-').map(Number);
  return { y, m, d };
};

/**
 * Resolves a period to `{ from, to }` (to exclusive) plus the previous equivalent window.
 *
 * "Equivalent" compares like with like: this week so far against the same span of last week, this month so far against
 * the same days of last month, and so on. A finished custom range is compared with the range of equal length before it.
 */
export function resolvePeriod({ period = 'month', from, to }, timeZone, now = new Date()) {
  const t = localParts(now, timeZone);
  let start;
  let end; // full period end (exclusive)
  let prevStart;
  let label;

  if (period === 'today') {
    start = zonedStart(t.y, t.m, t.d, timeZone);
    end = zonedStart(t.y, t.m, t.d + 1, timeZone);
    prevStart = zonedStart(t.y, t.m, t.d - 1, timeZone);
    label = 'Today';
  } else if (period === 'week') {
    const sinceMonday = (t.weekday + 6) % 7; // weeks start on Monday
    start = zonedStart(t.y, t.m, t.d - sinceMonday, timeZone);
    end = zonedStart(t.y, t.m, t.d - sinceMonday + 7, timeZone);
    prevStart = zonedStart(t.y, t.m, t.d - sinceMonday - 7, timeZone);
    label = 'This week';
  } else if (period === 'month') {
    start = zonedStart(t.y, t.m, 1, timeZone);
    end = zonedStart(t.y, t.m + 1, 1, timeZone);
    prevStart = zonedStart(t.y, t.m - 1, 1, timeZone);
    label = 'This month';
  } else if (period === 'year') {
    start = zonedStart(t.y, 1, 1, timeZone);
    end = zonedStart(t.y + 1, 1, 1, timeZone);
    prevStart = zonedStart(t.y - 1, 1, 1, timeZone);
    label = 'This year';
  } else {
    const a = parseDay(from);
    const b = parseDay(to);
    start = zonedStart(a.y, a.m, a.d, timeZone);
    end = zonedStart(b.y, b.m, b.d + 1, timeZone); // the end date is included
    prevStart = new Date(start.getTime() - (end.getTime() - start.getTime()));
    label = 'Custom range';
  }

  // Compare the elapsed part of an unfinished period with the same span of the previous one.
  const upTo = Math.min(now.getTime(), end.getTime());
  const elapsed = Math.max(upTo - start.getTime(), 0);
  const prevEnd = new Date(Math.min(prevStart.getTime() + elapsed, start.getTime()));
  return {
    period,
    label,
    from: start,
    to: end,
    previous: { from: prevStart, to: prevEnd },
    days: Math.max(Math.round((end.getTime() - start.getTime()) / DAY), 1),
  };
}

/** Local day keys (YYYY-MM-DD) from `from` up to (not including) `to`. */
export function dayKeys(from, to, timeZone) {
  const out = [];
  let { y, m, d } = localParts(from, timeZone);
  for (let i = 0; i < 400; i += 1) {
    const startOfDay = zonedStart(y, m, d, timeZone);
    if (startOfDay >= to) break;
    out.push(key({ y, m, d }));
    d += 1;
    const next = new Date(Date.UTC(y, m - 1, d));
    ({ y, m, d } = { y: next.getUTCFullYear(), m: next.getUTCMonth() + 1, d: next.getUTCDate() });
  }
  return out;
}

/** Local month keys (YYYY-MM) from `from` up to (not including) `to`. */
export function monthKeys(from, to, timeZone) {
  const out = [];
  let { y, m } = localParts(from, timeZone);
  for (let i = 0; i < 40; i += 1) {
    if (zonedStart(y, m, 1, timeZone) >= to) break;
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** How a range is charted: per day for up to ~3 months, per month beyond. */
export function bucketFor(days) {
  return days <= DAILY_BUCKET_MAX_DAYS
    ? { unit: 'day', format: '%Y-%m-%d', keys: dayKeys }
    : { unit: 'month', format: '%Y-%m', keys: monthKeys };
}

/** Change of a figure against the previous period. `changePct` is null when there is nothing to compare with. */
export function compare(value, previous) {
  if (previous == null) return { value, previous: null, change: null, changePct: null, direction: null };
  const change = value - previous;
  return {
    value,
    previous,
    change,
    changePct: previous === 0 ? null : Math.round((change / previous) * 1000) / 10,
    direction: change > 0 ? 'up' : change < 0 ? 'down' : 'flat',
  };
}
