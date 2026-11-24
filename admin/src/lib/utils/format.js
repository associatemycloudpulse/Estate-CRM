import { datePart } from '@/lib/utils/dateFormat';

/** 12-hour clock with AM/PM, e.g. `9:05 AM`. */
const TIME_DISPLAY = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

/** Formats an ISO date (YYYY-MM-DD) as `01 Nov 2026`. */
export function formatDisplayDate(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return '';
  return datePart(date);
}

/** Pads a Date to YYYY-MM-DD in local time. */
export function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function matchesAccept(file, accept = []) {
  if (!accept.length) return true;
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  return accept.some((rule) => {
    const normalized = rule.trim().toLowerCase();
    if (!normalized) return false;
    if (normalized.endsWith('/*')) {
      const prefix = normalized.slice(0, -1);
      return type.startsWith(prefix);
    }
    if (normalized.startsWith('.')) return name.endsWith(normalized);
    return type === normalized;
  });
}

/** Formats a time of day as 12-hour AM/PM, e.g. `9:05 AM`. */
export function formatTimeOfDay(value) {
  if (!value && value !== 0) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : TIME_DISPLAY.format(date);
}

/** Formats a full ISO timestamp in the company's date format, e.g. `01 Nov 2026, 9:05 AM`. */
export function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${datePart(date)}, ${formatTimeOfDay(date)}`;
}

/** Splits `formatDate` into `{ date, time }` so UIs can stack time under the date. */
export function splitDateTime(value) {
  const text = formatDate(value);
  if (!text) return { date: '', time: '' };
  const [date, ...rest] = text.split(', ');
  return { date, time: rest.join(', ') };
}
