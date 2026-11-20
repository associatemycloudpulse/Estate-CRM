import Form from 'react-bootstrap/Form';
import { Button } from '@/components/ui';

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** `{ from, to }` (YYYY-MM-DD) covering the last `days` days, today included. */
export function lastDays(days, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  return { from: isoDay(from), to: isoDay(now) };
}

const PRESETS = [
  [7, 'Last 7 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
];

/** From/to date inputs plus quick presets. `value` is `{ from, to }`; invalid ranges are flagged inline. */
export function RangeFilter({ value, onChange }) {
  const invalid = value.from && value.to && value.from > value.to;
  const today = isoDay(new Date());
  return (
    <div className="crm-stack crm-stack--sm">
      <div className="crm-cluster crm-cluster--bottom">
        <Form.Group controlId="range-from">
          <Form.Label className="crm-small crm-mb-1">From</Form.Label>
          <Form.Control
            type="date"
            value={value.from}
            max={value.to && value.to < today ? value.to : today}
            onChange={(e) => onChange({ ...value, from: e.target.value })}
          />
        </Form.Group>
        <Form.Group controlId="range-to">
          <Form.Label className="crm-small crm-mb-1">To</Form.Label>
          <Form.Control
            type="date"
            value={value.to}
            min={value.from || undefined}
            max={today}
            onChange={(e) => onChange({ ...value, to: e.target.value })}
          />
        </Form.Group>
        <div className="crm-cluster">
          {PRESETS.map(([days, label]) => (
            <Button key={days} size="sm" onClick={() => onChange(lastDays(days))}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      {invalid ? (
        <div className="crm-small crm-danger" role="alert">
          The start date must be before the end date.
        </div>
      ) : null}
    </div>
  );
}

export const rangeIsValid = (v) => !(v.from && v.to && v.from > v.to);
