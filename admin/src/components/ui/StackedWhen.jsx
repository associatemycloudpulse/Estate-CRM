import { splitDateTime } from '@/lib/utils/format';

/** Date on the first line, time under it — keeps timestamp columns narrow and readable. */
export function StackedWhen({ value, className = '' }) {
  const { date, time } = splitDateTime(value);
  if (!date) return null;
  return (
    <span className={`crm-stage-when${className ? ` ${className}` : ''}`}>
      <span className="crm-stage-when__date">{date}</span>
      {time ? <span className="crm-stage-when__time">{time}</span> : null}
    </span>
  );
}
