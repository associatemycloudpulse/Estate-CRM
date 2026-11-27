import { formatTimeOfDay } from '@/lib/utils/format';

export const FOLLOW_UP_TYPES = [
  ['call', 'Call'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'Email'],
  ['meeting', 'Meeting'],
  ['site_visit', 'Site visit'],
  ['task', 'Task'],
];

export const typeLabel = (value) => FOLLOW_UP_TYPES.find(([v]) => v === value)?.[1] ?? value;

// The words a default title starts with ("Call Rohan Gupt"), per task type.
const TYPE_WORDS = { call: /^call\s+/i, whatsapp: /^whats\s?app\s+/i, email: /^e-?mail\s+/i, meeting: /^meeting\s+/i, site_visit: /^(?:site\s+)?visit\s+/i };

/**
 * A title for use NEXT TO the type icon: "Call Rohan Gupt" becomes "Rohan Gupt", because the phone icon already says "Call".
 * Only a leading type word is removed, and never when nothing would be left. The saved title is not changed.
 */
export function titleWithoutType(title, type) {
  const text = String(title ?? '');
  const rest = TYPE_WORDS[type] ? text.replace(TYPE_WORDS[type], '') : text;
  return rest.trim() ? rest : text;
}

const pad = (n) => String(n).padStart(2, '0');

/** ISO string -> value for <input type="datetime-local"> in the browser's timezone. */
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** datetime-local value -> ISO string (UTC), or null when blank/invalid. */
export function fromLocalInput(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** A sensible default: tomorrow at 10:00 local time. */
export function defaultDueInput(now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(10, 0, 0, 0);
  return toLocalInput(d.toISOString());
}

export function localDayKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatTime(iso) {
  return formatTimeOfDay(iso);
}

/** The 6-week grid (Monday first) that covers the month containing `anchor`. */
export function monthGrid(anchor) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const days = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 42), days };
}

/* ------------------------------------------------------------ Part 06: priority, outcomes, history */

export const FOLLOW_UP_PRIORITIES = [
  ['low', 'Low'],
  ['normal', 'Normal'],
  ['high', 'High'],
  ['urgent', 'Urgent'],
];
export const priorityLabel = (value) => FOLLOW_UP_PRIORITIES.find(([v]) => v === value)?.[1] ?? value;
/** Badge tone per priority. */
export const PRIORITY_TONE = { low: 'info', normal: 'neutral', high: 'warning', urgent: 'danger' };

/**
 * What can happen when a task is done. `contact: true` means the outcome CONFIRMS the customer was reached, which is
 * the only thing that updates the lead's last-contacted date. Mirrors backend/src/modules/follow-ups/follow-up.constants.js
 * (a backend test keeps the two lists identical).
 */
export const FOLLOW_UP_OUTCOMES = {
  connected: { label: 'Spoke to the customer', contact: true },
  interested: { label: 'Customer is interested', contact: true },
  not_interested: { label: 'Customer is not interested', contact: true },
  callback_requested: { label: 'Customer asked for a callback', contact: true },
  replied: { label: 'Customer replied', contact: true },
  meeting_held: { label: 'Meeting took place', contact: true },
  no_answer: { label: 'No answer', contact: false },
  busy: { label: 'Line was busy', contact: false },
  not_reachable: { label: 'Not reachable or switched off', contact: false },
  voicemail: { label: 'Left a voicemail', contact: false },
  wrong_number: { label: 'Wrong number', contact: false },
  message_sent: { label: 'Message sent, no reply yet', contact: false },
  meeting_missed: { label: 'Customer did not turn up', contact: false },
  done: { label: 'Done', contact: false },
  other: { label: 'Other', contact: false },
};

/** The outcomes that make sense for each kind of task, in the order they are shown. */
export const OUTCOMES_BY_TYPE = {
  call: ['connected', 'interested', 'not_interested', 'callback_requested', 'no_answer', 'busy', 'not_reachable', 'voicemail', 'wrong_number', 'other'],
  whatsapp: ['replied', 'interested', 'not_interested', 'message_sent', 'not_reachable', 'other'],
  email: ['replied', 'interested', 'not_interested', 'message_sent', 'other'],
  meeting: ['meeting_held', 'interested', 'not_interested', 'callback_requested', 'meeting_missed', 'other'],
  site_visit: ['meeting_held', 'interested', 'not_interested', 'callback_requested', 'meeting_missed', 'other'],
  task: ['done', 'other'],
};
export const outcomeLabel = (code) => FOLLOW_UP_OUTCOMES[code]?.label ?? code ?? '';
export const confirmsContact = (code) => Boolean(code && FOLLOW_UP_OUTCOMES[code]?.contact);

export const REMINDER_OPTIONS = [
  [0, 'At the due time'],
  [15, '15 minutes before'],
  [30, '30 minutes before'],
  [60, '1 hour before'],
  [120, '2 hours before'],
  [1440, '1 day before'],
];

export const HISTORY_LABEL = {
  created: 'Created',
  updated: 'Edited',
  rescheduled: 'Rescheduled',
  reassigned: 'Reassigned',
  started: 'Started',
  completed: 'Completed',
  outcome_updated: 'Outcome updated',
  cancelled: 'Cancelled',
  note: 'Note',
};

export const REMINDER_KIND_LABEL = { reminder: 'Due-soon reminder', overdue: 'Overdue notice', escalation: 'Escalation to manager' };
export const REMINDER_STATUS = {
  pending: { label: 'Waiting', tone: 'info' },
  processing: { label: 'Sending', tone: 'info' },
  sent: { label: 'Sent', tone: 'success' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'danger' },
};
export const SKIP_REASON = {
  not_pending: 'The task was already done or cancelled',
  rescheduled: 'The task was moved to another time',
  owner_inactive: 'The assignee is no longer active',
  lead_archived: 'The lead is archived',
  reminder_changed: 'The reminder time was changed',
  already_due: 'The task became due first',
  no_longer_needed: 'The assignee caught up',
  deleted: 'The task no longer exists',
  migrated: 'Sent before this record was kept',
};

/** ISO -> { date: 'YYYY-MM-DD', time: 'HH:mm' } in the browser's timezone, for separate date and time inputs. */
export function splitDateTime(iso) {
  const local = toLocalInput(iso);
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

/** Separate date and time inputs -> ISO string (UTC), or null when either is blank or invalid. */
export function joinDateTime(date, time) {
  return date && time ? fromLocalInput(`${date}T${time}`) : null;
}

/** Local day key (YYYY-MM-DD) of a Date. */
export const dayKeyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The 7 days (Monday first) of the week containing `anchor`. */
export function weekDays(anchor) {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7), days };
}

/** Start/end (exclusive) of the local day, and of `count` days from it. */
export function dayRange(anchor, count = 1) {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + count) };
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Today as yyyy-mm-dd in the browser's local time: the earliest date a schedule picker may allow. */
export function todayInput(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Right now as yyyy-mm-ddThh:mm in local time: the earliest value a date-time picker may allow. */
export function nowInput(now = new Date()) {
  return `${todayInput(now)}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

/** True when a picker value is earlier than the minimum. Empty values are not "past". */
export const isBefore = (value, min) => Boolean(value) && value < min;

/**
 * The date and time Reschedule starts with when a card is dropped on a board column: Today means the next full hour
 * (never past midnight); Upcoming means tomorrow at the task's usual time.
 */
export function boardPreset(column, dueAt, now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  if (column === 'today') return { date: dayOf(now), time: now.getHours() >= 23 ? '23:59' : `${two(now.getHours() + 1)}:00` };
  const due = new Date(dueAt);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { date: dayOf(tomorrow), time: `${two(due.getHours())}:${two(due.getMinutes())}` };
}
