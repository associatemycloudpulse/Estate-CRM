import { datePart } from '@/lib/utils/dateFormat';
import { splitDateTime } from '@/lib/utils/format';

/** A list-row timestamp: the time for today's messages, the date for older ones. */
export function shortWhen(value, now = new Date()) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return '';
  return d.toDateString() === now.toDateString() ? splitDateTime(value).time : datePart(d);
}
