import { useMemo, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { formatDisplayDate, toIsoDate } from '@/lib/utils/format';
import './DateRangePicker.css';

function asDate(value) {
  if (value instanceof Date) return value;
  if (value && typeof value.toDate === 'function') return value.toDate();
  if (value && typeof value.valueOf === 'function') {
    const date = new Date(value.valueOf());
    if (!Number.isNaN(date.getTime())) return date;
  }
  return new Date(value);
}

function parseIso(value) {
  if (!value || typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : value;
}

/** Standard CRM date presets relative to `today`. */
export function getDefaultDatePresets(todayFn = () => new Date()) {
  const base = asDate(todayFn());
  const iso = (date) => toIsoDate(date);
  const startOfMonth = new Date(base.getFullYear(), base.getMonth(), 1);
  const lastMonthStart = new Date(base.getFullYear(), base.getMonth() - 1, 1);
  const lastMonthEnd = new Date(base.getFullYear(), base.getMonth(), 0);
  const daysAgo = (n) => new Date(base.getFullYear(), base.getMonth(), base.getDate() - n);

  return [
    { label: 'Today', range: () => ({ from: iso(base), to: iso(base) }) },
    { label: 'Yesterday', range: () => ({ from: iso(daysAgo(1)), to: iso(daysAgo(1)) }) },
    { label: 'Last 7 days', range: () => ({ from: iso(daysAgo(6)), to: iso(base) }) },
    { label: 'Last 30 days', range: () => ({ from: iso(daysAgo(29)), to: iso(base) }) },
    { label: 'This month', range: () => ({ from: iso(startOfMonth), to: iso(base) }) },
    { label: 'Last month', range: () => ({ from: iso(lastMonthStart), to: iso(lastMonthEnd) }) },
  ];
}

/**
 * Date range control. Values are YYYY-MM-DD strings; inputs show `DD MMM YYYY`.
 */
export function DateRangePicker({ ariaLabel, value, onChange, presets, disabled = false, className = '' }) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const from = parseIso(value?.from);
  const to = parseIso(value?.to);
  const presetList = useMemo(() => presets ?? getDefaultDatePresets(), [presets]);

  return (
    <div className={`crm-date-range ${className}`} role="group" aria-label={ariaLabel}>
      <div className="crm-date-range__fields">
        <Form.Control
          type="text"
          readOnly
          disabled={disabled}
          placeholder="Start date"
          value={from ? formatDisplayDate(from) : ''}
          onClick={() => !disabled && setPresetsOpen(true)}
          onFocus={() => !disabled && setPresetsOpen(true)}
        />
        <span className="crm-date-range__sep">–</span>
        <Form.Control
          type="text"
          readOnly
          disabled={disabled}
          placeholder="End date"
          value={to ? formatDisplayDate(to) : ''}
          onClick={() => !disabled && setPresetsOpen(true)}
          onFocus={() => !disabled && setPresetsOpen(true)}
        />
        {(from || to) && !disabled ? (
          <button
            type="button"
            className="crm-date-range__clear"
            aria-label="Clear"
            onClick={() => onChange?.(null)}
          >
            ×
          </button>
        ) : null}
      </div>
      {presetsOpen && !disabled ? (
        <div className="crm-date-range__presets">
          {presetList.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="crm-date-range__preset"
              onClick={() => {
                onChange?.(preset.range());
                setPresetsOpen(false);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
