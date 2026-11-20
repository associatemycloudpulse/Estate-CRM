import Card from 'react-bootstrap/Card';
import { EmptyState } from '@/components/ui';
import './DashboardCharts.css';

/** "2026-03-14" -> "14 Mar", "2026-03" -> "Mar 2026". */
export function bucketLabel(key) {
  const parts = key.split('-').map(Number);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return parts.length === 3 ? `${parts[2]} ${names[parts[1] - 1]}` : `${names[parts[1] - 1]} ${parts[0]}`;
}

const HEIGHT = 40;

/**
 * Leads created per day (or per month for long ranges) as bars, with the previous period behind them as a lighter
 * bar at the same position. The numbers are also in a data table, so the chart is never the only way to read them.
 */
export function CreationTrend({ title, points }) {
  const max = Math.max(1, ...points.map((p) => Math.max(p.count, p.previous ?? 0)));
  const total = points.reduce((s, p) => s + p.count, 0);
  const previousTotal = points.reduce((s, p) => s + (p.previous ?? 0), 0);
  const slot = 100 / Math.max(points.length, 1);
  const y = (n) => HEIGHT - (n / max) * (HEIGHT - 1);
  return (
    <Card body className="crm-chart">
      <div className="crm-chart__head">
        <h2 className="crm-chart__title crm-chart__title--flush">{title}</h2>
        <span className="crm-chart__meta">
          {total} now · {previousTotal} before
        </span>
      </div>
      {total === 0 && previousTotal === 0 ? (
        <EmptyState compact title="No leads in this period." />
      ) : (
        <>
          <svg
            role="img"
            aria-label={`${title}: ${total} leads this period against ${previousTotal} in the previous period`}
            viewBox={`0 0 100 ${HEIGHT}`}
            preserveAspectRatio="none"
            className="crm-dash-chart__svg"
          >
            {points.map((p, i) => (
              <g key={p.key}>
                {p.previous ? <rect x={i * slot + slot * 0.1} width={slot * 0.8} y={y(p.previous)} height={HEIGHT - y(p.previous)} className="crm-dash-chart__previous" /> : null}
                <rect x={i * slot + slot * 0.22} width={slot * 0.56} y={y(p.count)} height={HEIGHT - y(p.count)} className="crm-dash-chart__bar">
                  <title>{`${bucketLabel(p.key)}: ${p.count}${p.previous != null ? ` (before: ${p.previous})` : ''}`}</title>
                </rect>
              </g>
            ))}
          </svg>
          <div className="crm-chart__row crm-chart__row--axis">
            <span>{bucketLabel(points[0].key)}</span>
            <span>{bucketLabel(points.at(-1).key)}</span>
          </div>
          <ul className="crm-dash-chart__legend" aria-hidden="true">
            <li>
              <span className="crm-dash-chart__swatch crm-dash-chart__swatch--now" /> This period
            </li>
            <li>
              <span className="crm-dash-chart__swatch crm-dash-chart__swatch--before" /> Previous period
            </li>
          </ul>
          <details className="crm-dash-chart__data">
            <summary>View data</summary>
            <div className="crm-dash-chart__scroll" tabIndex={0} role="region" aria-label={`${title} data table`}>
            <table className="table table-sm crm-table" aria-label={`${title} data`}>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Leads</th>
                  <th scope="col">Previous</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.key}>
                    <td>{bucketLabel(p.key)}</td>
                    <td>{p.count}</td>
                    <td>{p.previous ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </details>
        </>
      )}
    </Card>
  );
}

/**
 * Conversion: leads converted per bucket as a line of the converted share of leads created that day or month.
 * A bucket with no leads created has no rate, so the line breaks there instead of dropping to a misleading zero.
 */
export function ConversionTrend({ title, points }) {
  const created = points.reduce((s, p) => s + p.created, 0);
  const converted = points.reduce((s, p) => s + p.converted, 0);
  const rated = points.filter((p) => p.rate != null);
  const max = Math.max(10, ...rated.map((p) => p.rate));
  const slot = 100 / Math.max(points.length, 1);
  const x = (i) => i * slot + slot / 2;
  const y = (rate) => HEIGHT - (rate / max) * (HEIGHT - 4) - 2;

  // Runs of consecutive buckets that have a rate, drawn as separate lines.
  const runs = [];
  points.forEach((p, i) => {
    if (p.rate == null) return;
    const last = runs.at(-1);
    if (last && last.end === i - 1) {
      last.items.push([x(i), y(p.rate)]);
      last.end = i;
    } else runs.push({ items: [[x(i), y(p.rate)]], end: i });
  });

  return (
    <Card body className="crm-chart">
      <div className="crm-chart__head">
        <h2 className="crm-chart__title crm-chart__title--flush">{title}</h2>
        <span className="crm-chart__meta">
          {converted} converted of {created} created
        </span>
      </div>
      {created === 0 && converted === 0 ? (
        <EmptyState compact title="No conversions in this period." />
      ) : (
        <>
          <svg
            role="img"
            aria-label={`${title}: ${converted} converted, ${created} created${rated.length ? `, highest rate ${Math.max(...rated.map((p) => p.rate))}%` : ''}`}
            viewBox={`0 0 100 ${HEIGHT}`}
            preserveAspectRatio="none"
            className="crm-dash-chart__svg"
          >
            {runs.map((run) =>
              run.items.length > 1 ? <polyline key={run.end} points={run.items.map((p) => p.join(',')).join(' ')} className="crm-dash-chart__line" /> : null,
            )}
            {points.map((p, i) =>
              p.rate == null ? null : (
                <circle key={p.key} cx={x(i)} cy={y(p.rate)} r="0.9" className="crm-dash-chart__dot">
                  <title>{`${bucketLabel(p.key)}: ${p.rate}% (${p.converted} of ${p.created})`}</title>
                </circle>
              ),
            )}
          </svg>
          <div className="crm-chart__row crm-chart__row--axis">
            <span>{bucketLabel(points[0].key)}</span>
            <span>{bucketLabel(points.at(-1).key)}</span>
          </div>
          <details className="crm-dash-chart__data">
            <summary>View data</summary>
            <div className="crm-dash-chart__scroll" tabIndex={0} role="region" aria-label={`${title} data table`}>
            <table className="table table-sm crm-table" aria-label={`${title} data`}>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Created</th>
                  <th scope="col">Converted</th>
                  <th scope="col">Rate</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.key}>
                    <td>{bucketLabel(p.key)}</td>
                    <td>{p.created}</td>
                    <td>{p.converted}</td>
                    <td>{p.rate == null ? '—' : `${p.rate}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </details>
        </>
      )}
    </Card>
  );
}
