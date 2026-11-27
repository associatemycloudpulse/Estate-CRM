import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { EmptyState, StatTiles } from '@/components/ui';
import { CountUp } from '@/components/ui/CountUp';
import './DashboardCharts.css';

/** "2026-03-14" -> "14 Mar", "2026-03" -> "Mar 2026". */
export function bucketLabel(key) {
  const parts = key.split('-').map(Number);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return parts.length === 3 ? `${parts[2]} ${names[parts[1] - 1]}` : `${names[parts[1] - 1]} ${parts[0]}`;
}

/** Chart drawing space: 100 wide, HEIGHT tall, stretched to the card. */
const HEIGHT = 40;

/**
 * Leads created per day (or per month for long ranges) as a line graph over its shaded area, with the previous period
 * as a dashed line. Pointing at or focusing a day reads it out. The numbers are also in a data table, so the graph is
 * never the only way to read them.
 */
export function CreationTrend({ title, points }) {
  const [active, setActive] = useState(null);
  const max = Math.max(1, ...points.map((p) => Math.max(p.count, p.previous ?? 0)));
  const total = points.reduce((s, p) => s + p.count, 0);
  const previousTotal = points.reduce((s, p) => s + (p.previous ?? 0), 0);
  const busiest = points.reduce((top, p) => (p.count > (top?.count ?? 0) ? p : top), null);
  const slot = 100 / Math.max(points.length, 1);
  const x = (i) => i * slot + slot / 2;
  const y = (n) => HEIGHT - 1 - (n / max) * (HEIGHT - 4);
  const line = (pick) => points.map((p, i) => `${x(i)},${y(pick(p))}`).join(' ');
  const shown = active != null ? points[active] : null;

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
          <StatTiles
            className="crm-chart__tiles"
            items={[
              { label: 'This period', value: <CountUp to={total} /> },
              { label: 'Previous', value: <CountUp to={previousTotal} /> },
              { label: 'Busiest', value: busiest ? busiest.count : '—', hint: busiest ? bucketLabel(busiest.key) : null },
            ]}
          />
          <p className="crm-trend__read">
            {shown
              ? `${bucketLabel(shown.key)}: ${shown.count} lead${shown.count === 1 ? '' : 's'}${shown.previous != null ? ` (before: ${shown.previous})` : ''}`
              : 'Point at the graph to read a day.'}
          </p>
          <div
            className="crm-trend__plot"
            role="img"
            aria-label={`${title}: ${total} leads this period against ${previousTotal} in the previous period`}
            onMouseLeave={() => setActive(null)}
          >
            {/* The key restarts the drawing animation whenever the numbers change. */}
            <svg key={line((p) => p.count)} viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
              {[0.25, 0.5, 0.75].map((f) => (
                <line key={f} className="crm-trend__grid" x1="0" x2="100" y1={y(max * f)} y2={y(max * f)} />
              ))}
              <polygon className="crm-trend__area" points={`${x(0)},${HEIGHT - 1} ${line((p) => p.count)} ${x(points.length - 1)},${HEIGHT - 1}`} />
              {previousTotal ? <polyline className="crm-trend__previous" points={line((p) => p.previous ?? 0)} /> : null}
              <polyline className="crm-trend__line" points={line((p) => p.count)} pathLength="1" />
            </svg>
            {/* Dots are placed over the graph, so stretching it never squashes them. */}
            {points.map((p, i) =>
              p.count || active === i ? (
                <span key={p.key} className={`crm-trend__dot${active === i ? ' is-active' : ''}`} style={{ left: `${x(i)}%`, top: `${(y(p.count) / HEIGHT) * 100}%` }} />
              ) : null,
            )}
            {active != null ? <span className="crm-trend__cursor" style={{ left: `${x(active)}%` }} /> : null}
            <div className="crm-trend__cols">
              {points.map((p, i) => (
                <span key={p.key} tabIndex={0} title={`${bucketLabel(p.key)}: ${p.count}`} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} />
              ))}
            </div>
          </div>
          <div className="crm-chart__row crm-chart__row--axis">
            <span>{bucketLabel(points[0].key)}</span>
            <span>{bucketLabel(points.at(-1).key)}</span>
          </div>
          <ul className="crm-dash-chart__legend" aria-hidden="true">
            <li>
              <span className="crm-dash-chart__swatch crm-dash-chart__swatch--now" /> This period
            </li>
            <li>
              <span className="crm-dash-chart__swatch crm-dash-chart__swatch--before" /> Previous period (dashed)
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

/** Share as a percentage with at most one decimal. */
const share = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/**
 * Conversion: the overall rate up front, then one bar per day (or month) for the leads created, filled from the bottom by
 * the part that converted. Pointing at or focusing a bar reads that bucket out.
 */
export function ConversionTrend({ title, points }) {
  const [active, setActive] = useState(null);
  const created = points.reduce((s, p) => s + p.created, 0);
  const converted = points.reduce((s, p) => s + p.converted, 0);
  const rated = points.filter((p) => p.rate != null);
  const max = Math.max(1, ...points.map((p) => p.created));
  const rate = share(converted, created);
  const best = rated.reduce((top, p) => (p.converted > 0 && (!top || p.rate > top.rate) ? p : top), null);
  const shown = active != null ? points[active] : null;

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
          <StatTiles
            className="crm-chart__tiles"
            items={[
              { label: 'Conversion rate', value: <CountUp to={Math.round(rate)} format={(n) => `${n === Math.round(rate) ? rate : n}%`} /> },
              { label: 'Converted', value: <CountUp to={converted} /> },
              { label: 'Best', value: best ? `${best.rate}%` : '—', hint: best ? bucketLabel(best.key) : null },
            ]}
          />
          <p className="crm-conv__read">
            {shown
              ? `${bucketLabel(shown.key)}: ${shown.converted} of ${shown.created} converted${shown.rate == null ? '' : ` (${shown.rate}%)`}`
              : 'Point at a bar to read that day.'}
          </p>
          <div
            className="crm-conv__plot"
            role="img"
            aria-label={`${title}: ${converted} converted, ${created} created${rated.length ? `, highest rate ${Math.max(...rated.map((p) => p.rate))}%` : ''}`}
            onMouseLeave={() => setActive(null)}
          >
            {points.map((p, i) => (
              <div
                key={p.key}
                className={`crm-conv__col${active === i ? ' is-active' : ''}`}
                style={{ '--crm-i': i }}
                tabIndex={0}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                title={`${bucketLabel(p.key)}: ${p.converted} of ${p.created}`}
              >
                {p.created ? (
                  <span className="crm-conv__bar" style={{ height: `${Math.max((p.created / max) * 100, 8)}%` }}>
                    <span className="crm-conv__won" style={{ height: `${Math.min(share(p.converted, p.created), 100)}%` }} />
                  </span>
                ) : (
                  <span className="crm-conv__none" />
                )}
              </div>
            ))}
          </div>
          <div className="crm-chart__row crm-chart__row--axis">
            <span>{bucketLabel(points[0].key)}</span>
            <span>{bucketLabel(points.at(-1).key)}</span>
          </div>
          <ul className="crm-dash-chart__legend" aria-hidden="true">
            <li>
              <span className="crm-dash-chart__swatch crm-dash-chart__swatch--now" /> Converted
            </li>
            <li>
              <span className="crm-dash-chart__swatch crm-dash-chart__swatch--before" /> Not converted
            </li>
          </ul>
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
