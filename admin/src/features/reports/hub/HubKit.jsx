import Card from 'react-bootstrap/Card';
import Table from 'react-bootstrap/Table';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui';
import { formatMoney } from '@/lib/utils/money';
import './reportHub.css';

export const dash = '—';
export const pctText = (v) => (v == null ? dash : `${v}%`);
export const numText = (v) => (v == null ? dash : Number(v).toLocaleString('en-IN'));
export const money = (minor, currency) => (minor == null ? dash : formatMoney(minor, currency));
export const minutesText = (m) => {
  if (m == null) return dash;
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${Math.round(m % 60)} min` : `${Math.round(h / 24)} days`;
};

/** Change against the previous equivalent period. Shows nothing when there is nothing to compare with. */
export function Delta({ m, goodWhen = 'up', format = numText }) {
  if (!m || m.previous == null) return null;
  const flat = m.direction === 'flat';
  const word = m.changePct == null ? `${m.change > 0 ? '+' : ''}${format(m.change)}` : `${m.change > 0 ? '+' : ''}${m.changePct}%`;
  const good = m.direction === goodWhen;
  return (
    <span className={`rh-delta ${flat ? 'is-flat' : good ? 'is-good' : 'is-bad'}`} title={`Previous period: ${format(m.previous)}`}>
      {flat ? '= same' : `${m.direction === 'up' ? '▲' : '▼'} ${word}`} <span className="rh-delta__vs">vs {format(m.previous)}</span>
    </span>
  );
}

/** One headline figure. `measure` is `{ value, previous, ... }` when it has a comparison, or a plain value. */
export function Kpi({ label, measure, value, hint, format = numText, goodWhen = 'up' }) {
  const isMeasure = measure && typeof measure === 'object';
  const shown = isMeasure ? measure.value : (value ?? measure);
  return (
    <Card body className="rh-kpi">
      <span className="rh-kpi__label">{label}</span>
      <span className={`rh-kpi__value${typeof shown === 'string' ? ' is-text' : ''}`}>{format(shown)}</span>
      {isMeasure ? <Delta m={measure} goodWhen={goodWhen} format={format} /> : null}
      {hint ? <span className="rh-kpi__hint">{hint}</span> : null}
    </Card>
  );
}

export const KpiRow = ({ children }) => <div className="rh-kpis">{children}</div>;

/** A titled card with a simple table. `columns` are `{ key, label, align?, render? }`. */
export function ReportTable({ title, note, columns, rows, empty = 'No data for this selection.', foot }) {
  return (
    <Card body className="rh-card">
      <div className="rh-card__head">
        <h3 className="rh-card__title">{title}</h3>
        {note ? <span className="rh-card__note">{note}</span> : null}
      </div>
      {rows.length ? (
        <div className="table-responsive crm-table--scroll-wrap rh-scroll">
          <Table size="sm" hover className="crm-table crm-table--scroll rh-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={c.align === 'end' ? 'is-num' : undefined}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key ?? r.id ?? r.name ?? i}>
                  {columns.map((c) => (
                    <td key={c.key} className={c.align === 'end' ? 'is-num' : undefined}>
                      {c.render ? c.render(r) : (r[c.key] ?? dash)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      ) : (
        <EmptyState compact title={empty} />
      )}
      {foot}
    </Card>
  );
}

/** Loading / error / content for one report query. */
export function ReportState({ query, children }) {
  if (query.isLoading) return <LoadingSkeleton count={5} label="Loading report" />;
  if (query.isError) {
    return (
      <ErrorState
        kind={query.error?.status === 403 ? 'forbidden' : 'error'}
        description={query.error?.status === 422 ? query.error.message : undefined}
        onRetry={() => query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  return <div className={`rh-body${query.isPlaceholderData ? ' is-refreshing' : ''}`}>{children(query.data.data)}</div>;
}

export const periodLine = (r) => {
  const fmt = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${r.label}: ${fmt(r.from)} to ${fmt(new Date(new Date(r.to).getTime() - 1))}`;
};
