import { useEffect, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { DatePicker } from '@/components/forms/DatePicker';
import { Button } from '@/components/ui';
import { isoDay } from '@/features/reports/components/RangeFilter';

export const PERIODS = [
  ['today', 'Today'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['custom', 'Custom range'],
];

export const emptyFilters = () => {
  const today = isoDay(new Date());
  return { period: 'month', from: today, to: today, ownerId: '', teamId: '', projectId: '', sourceId: '', campaign: '', compare: true };
};

export const customInvalid = (f) => f.period === 'custom' && (!f.from || !f.to || f.from > f.to);

/** Query parameters for the API: only what is set, and the dates only for a custom range. */
export function toParams(f) {
  const p = { period: f.period, compare: String(f.compare) };
  if (f.period === 'custom') {
    p.from = f.from;
    p.to = f.to;
  }
  for (const k of ['ownerId', 'teamId', 'projectId', 'sourceId', 'campaign']) if (f[k]) p[k] = f[k];
  return p;
}

const Pick = ({ label, value, onChange, options, all }) => (
  <Form.Group className="rh-field">
    <Form.Label className="crm-small crm-mb-1">{label}</Form.Label>
    <Form.Select size="sm" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      <option value="">{all}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </Form.Select>
  </Form.Group>
);

/** Period, filters, comparison switch and export. `value` is the filter state; `onChange` receives the next state. */
export function ReportFilters({ value, onChange, agents, teams, projects, sources, canExport, onExport, exporting }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const invalid = customInvalid(value);
  const today = isoDay(new Date());
  // The campaign is typed text: apply it when the person pauses, not on every key.
  const [campaign, setCampaign] = useState(value.campaign);
  // When the filter is changed from outside (a reset, a saved view), the text box follows it. Done while rendering, which
  // is how React wants a state that mirrors a prop to be kept in step, instead of setting state inside an effect.
  const [shown, setShown] = useState(value.campaign);
  if (shown !== value.campaign) {
    setShown(value.campaign);
    setCampaign(value.campaign);
  }
  useEffect(() => {
    if (campaign === value.campaign) return undefined;
    const timer = setTimeout(() => set({ campaign: campaign.trim() }), 450);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign]);

  return (
    <div className="rh-filters">
      <div className="rh-filters__row">
        <div className="rh-seg" role="group" aria-label="Period">
          {PERIODS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={value.period === key} className={value.period === key ? 'is-on' : undefined} onClick={() => set({ period: key })}>
              {label}
            </button>
          ))}
        </div>
        {value.period === 'custom' ? (
          <div className="rh-dates">
            <Form.Group className="rh-field">
              <Form.Label className="crm-small crm-mb-1">From</Form.Label>
              <DatePicker size="sm" aria-label="From date" value={value.from} max={value.to && value.to < today ? value.to : today} onChange={(from) => set({ from })} />
            </Form.Group>
            <Form.Group className="rh-field">
              <Form.Label className="crm-small crm-mb-1">To</Form.Label>
              <DatePicker size="sm" aria-label="To date" value={value.to} min={value.from || undefined} max={today} onChange={(to) => set({ to })} />
            </Form.Group>
          </div>
        ) : null}
        <Form.Check type="switch" id="rh-compare" className="rh-compare" label="Compare with previous period" checked={value.compare} onChange={(e) => set({ compare: e.target.checked })} />
        {canExport ? (
          <div className="rh-export" role="group" aria-label="Export this report">
            {['csv', 'xlsx', 'pdf'].map((fmt) => (
              <Button key={fmt} size="sm" disabled={invalid || exporting} loading={exporting === fmt} onClick={() => onExport(fmt)}>
                {fmt.toUpperCase()}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="rh-filters__row">
        {agents ? <Pick label="Agent" all="All agents" value={value.ownerId} onChange={(v) => set({ ownerId: v })} options={agents} /> : null}
        <Pick label="Team" all="All teams" value={value.teamId} onChange={(v) => set({ teamId: v })} options={teams} />
        <Pick label="Project" all="All projects" value={value.projectId} onChange={(v) => set({ projectId: v })} options={projects} />
        <Pick label="Source" all="All sources" value={value.sourceId} onChange={(v) => set({ sourceId: v })} options={sources} />
        <Form.Group className="rh-field">
          <Form.Label className="crm-small crm-mb-1">Campaign</Form.Label>
          <Form.Control size="sm" value={campaign} maxLength={120} placeholder="Any campaign" autoComplete="off" aria-label="Campaign" onChange={(e) => setCampaign(e.target.value)} />
        </Form.Group>
        <Button size="sm" onClick={() => onChange(emptyFilters())}>
          Reset
        </Button>
      </div>
      {invalid ? (
        <div className="crm-small crm-danger" role="alert">
          Choose a start date that is not after the end date.
        </div>
      ) : null}
    </div>
  );
}
