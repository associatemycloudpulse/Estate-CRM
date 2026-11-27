import { useState } from 'react';
import { bucketLabel } from '@/features/dashboard/components/DashboardCharts';
import { compactMoney } from '@/lib/utils/money';
import { useCountUp, useGrown, useReplay } from './insightsHooks';
import './insights.css';

// The Insights extras: revenue over time, follow-up activity, target achievement and leads by location.
// They follow the rest of the Insights kit: bars and areas grow in, a hover or keyboard focus reads one value out, and
// every number is also written as text (a tooltip line, a label or a table), so colour and shape are never the only cue.
// Motion switches itself off for people who asked for reduced motion (see insightsHooks).

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const pluralise = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ------------------------------------------------------------------------------------------- revenue area */

/** A smooth path through the points: each step leaves and arrives horizontally, so it never overshoots a value. */
function smoothPath(points) {
  return points.reduce((d, [x, y], i) => {
    if (i === 0) return `M ${x} ${y}`;
    const [px, py] = points[i - 1];
    const mid = (px + x) / 2;
    return `${d} C ${mid} ${py} ${mid} ${y} ${x} ${y}`;
  }, '');
}

/**
 * Money received (payments minus refunds) per day, or per month for a long range, as a filled area that draws in from the
 * left. Hover or focus a point to read it out. Voided money is already left out by the server.
 */
export function RevenueArea({ title, revenue, currency = 'INR', delay = 0.2 }) {
  const [active, setActive] = useState(null);
  const series = revenue.series;
  const grown = useGrown(series.map((p) => p.amountMinor).join());
  const values = series.map((p) => p.amountMinor);
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const span = hi - lo || 1;
  // Points sit in the middle of their column, so the hover columns line up with them.
  const x = (i) => ((i + 0.5) / series.length) * 100;
  const y = (v) => (1 - (v - lo) / span) * 100;
  const points = series.map((p, i) => [x(i), y(p.amountMinor)]);
  const line = smoothPath(points);
  const area = `${line} L ${points.at(-1)[0]} ${y(0)} L ${points[0][0]} ${y(0)} Z`;
  const best = series.reduce((b, p) => (p.amountMinor > (b?.amountMinor ?? -Infinity) ? p : b), null);
  const current = active != null ? series[active] : null;

  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between">
        <div>
          <h2 className="ins-title">{title}</h2>
          <p className="ins-sub">Payments received minus refunds. Hover or focus a {revenue.bucket === 'month' ? 'month' : 'day'} to read it</p>
        </div>
        <div className="ins-row" style={{ gap: '0.5rem' }}>
          <span className="ins-pill ins-pill--accent ins-num">{compactMoney(revenue.totalMinor, currency)} received</span>
          <span className="ins-pill ins-num">{pluralise(revenue.transactions, 'payment')}</span>
        </div>
      </div>

      {revenue.transactions === 0 ? (
        <p className="ins-empty">No payments were recorded in this period.</p>
      ) : (
        <>
          <div className="ins-bars">
            <div className="ins-bars__tip" data-show={active != null} aria-hidden>
              {current ? (
                <>
                  <span style={{ color: 'var(--ins-accent)' }}>{bucketLabel(current.key)}</span> · <strong>{compactMoney(current.amountMinor, currency)}</strong>
                  {current.count ? ` · ${pluralise(current.count, 'payment')}` : ''}
                </>
              ) : null}
            </div>
            <div className="ins-area" role="img" aria-label={`${title}: ${compactMoney(revenue.totalMinor, currency)} in ${series.length} ${revenue.bucket === 'month' ? 'months' : 'days'}${best ? `, best ${bucketLabel(best.key)} with ${compactMoney(best.amountMinor, currency)}` : ''}`}>
              <svg className="ins-area__svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden style={{ clipPath: grown ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)' }}>
                <defs>
                  <linearGradient id="ins-area-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--ins-accent)" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="var(--ins-accent)" stopOpacity="0.03" />
                  </linearGradient>
                </defs>
                {lo < 0 ? <line x1="0" x2="100" y1={y(0)} y2={y(0)} className="ins-area__zero" /> : null}
                <path d={area} fill="url(#ins-area-fill)" />
                <path d={line} className="ins-area__line" />
              </svg>
              {active != null ? (
                <>
                  <span className="ins-area__cursor" style={{ left: `${x(active)}%` }} aria-hidden />
                  <span className="ins-area__dot" style={{ left: `${x(active)}%`, top: `${y(series[active].amountMinor)}%` }} aria-hidden />
                </>
              ) : null}
              <div className="ins-area__cols">
                {series.map((p, i) => (
                  <div
                    key={p.key}
                    className="ins-area__col"
                    tabIndex={0}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    title={`${bucketLabel(p.key)}: ${compactMoney(p.amountMinor, currency)}`}
                  />
                ))}
              </div>
            </div>
            <div className="ins-bars__axis">
              <span>{bucketLabel(series[0].key)}</span>
              <span>{bucketLabel(series.at(-1).key)}</span>
            </div>
          </div>
          <details className="ins-data">
            <summary>View data</summary>
            <div className="ins-table-wrap ins-scroll" tabIndex={0} role="region" aria-label={`${title} data table`}>
              <table className="ins-table" aria-label={`${title} data`}>
                <thead>
                  <tr>
                    <th scope="col">{revenue.bucket === 'month' ? 'Month' : 'Day'}</th>
                    <th scope="col" className="ins-end">Payments</th>
                    <th scope="col" className="ins-end">Refunds</th>
                    <th scope="col" className="ins-end">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {series.map((p) => (
                    <tr key={p.key}>
                      <td>{bucketLabel(p.key)}</td>
                      <td className="ins-end">{compactMoney(p.paymentsMinor, currency)}</td>
                      <td className="ins-end">{p.refundsMinor ? compactMoney(p.refundsMinor, currency) : '—'}</td>
                      <td className="ins-end ins-money">{compactMoney(p.amountMinor, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------ follow-up heatmap */

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hourLabel = (h) => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`;

/** "9am-12pm" for slot 3 of 3-hour slots. */
const slotRange = (slot, hours) => `${hourLabel(slot * hours)}–${hourLabel((slot + 1) * hours)}`;

/**
 * Follow-ups by weekday (rows) and time of day (columns). A darker cell means more follow-ups fell due then; the number is
 * written in the cell. Hover or focus a cell to see how many of them were completed.
 */
export function ActivityHeatmap({ title, activity, delay = 0.25 }) {
  const [active, setActive] = useState(null);
  const slots = Math.round(24 / activity.slotHours);
  const byCell = new Map(activity.cells.map((c) => [`${c.day}-${c.slot}`, c]));
  const max = Math.max(1, ...activity.cells.map((c) => c.total));
  const busiest = activity.cells.reduce((b, c) => (c.total > (b?.total ?? 0) ? c : b), null);
  const shown = active ? byCell.get(active) : null;
  const [shownDay, shownSlot] = active ? active.split('-').map(Number) : [];

  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between">
        <div>
          <h2 className="ins-title">{title}</h2>
          <p className="ins-sub">When follow-ups fall due. Darker means more</p>
        </div>
        <span className="ins-pill ins-num">
          {activity.total} due · {activity.completed} done
        </span>
      </div>

      {activity.total === 0 ? (
        <p className="ins-empty">No follow-ups were due in this period.</p>
      ) : (
        <>
          <p className="ins-heat__read" aria-live="polite">
            {active ? (
              <>
                <strong>{WEEKDAYS[shownDay]}</strong> {slotRange(shownSlot, activity.slotHours)} ·{' '}
                {shown ? `${pluralise(shown.total, 'follow-up')}, ${shown.completed} completed (${pct(shown.completed, shown.total)}%)` : 'no follow-ups'}
              </>
            ) : busiest ? (
              <>
                Busiest: <strong>{WEEKDAYS[busiest.day]}</strong> {slotRange(busiest.slot, activity.slotHours)} with {pluralise(busiest.total, 'follow-up')}
              </>
            ) : null}
          </p>
          <div className="ins-heat" style={{ '--ins-heat-cols': slots }} role="group" aria-label={`${title}: ${activity.total} follow-ups by weekday and time of day`}>
            <span className="ins-heat__corner" aria-hidden />
            {Array.from({ length: slots }, (_, s) => (
              <span key={s} className="ins-heat__col" aria-hidden>
                {hourLabel(s * activity.slotHours)}
              </span>
            ))}
            {WEEKDAYS.map((name, d) => (
              <HeatRow key={name} name={name} day={d} slots={slots} hours={activity.slotHours} byCell={byCell} max={max} active={active} onActive={setActive} />
            ))}
          </div>
          <div className="ins-heat__legend" aria-hidden>
            <span>Fewer</span>
            <span className="ins-heat__scale" />
            <span>More</span>
          </div>
        </>
      )}
    </section>
  );
}

function HeatRow({ name, day, slots, hours, byCell, max, active, onActive }) {
  return (
    <>
      <span className="ins-heat__row" aria-hidden>
        {name.slice(0, 3)}
      </span>
      {Array.from({ length: slots }, (_, slot) => {
        const key = `${day}-${slot}`;
        const cell = byCell.get(key);
        const ratio = cell ? cell.total / max : 0;
        return (
          <span
            key={key}
            className={`ins-heat__cell${active === key ? ' is-active' : ''}${cell ? '' : ' is-empty'}`}
            style={{
              '--ins-i': day * slots + slot,
              background: cell ? `color-mix(in srgb, var(--ins-accent) ${Math.round(18 + ratio * 72)}%, var(--ins-subtle))` : undefined,
              color: ratio > 0.55 ? '#fff' : undefined,
            }}
            tabIndex={0}
            role="img"
            aria-label={`${name} ${slotRange(slot, hours)}: ${cell ? `${pluralise(cell.total, 'follow-up')}, ${cell.completed} completed` : 'none'}`}
            onMouseEnter={() => onActive(key)}
            onMouseLeave={() => onActive(null)}
            onFocus={() => onActive(key)}
            onBlur={() => onActive(null)}
          >
            {cell ? cell.total : ''}
          </span>
        );
      })}
    </>
  );
}

/* ----------------------------------------------------------------------------------------- target gauges */

const GAUGE_LENGTH = Math.PI * 40; // half circle of radius 40

/** How a result is described in words as well as colour: on track (80% or more), needs attention (50 to 79), behind. */
function band(percent) {
  if (percent == null) return { word: 'Nothing due', tone: 'none' };
  if (percent >= 80) return { word: 'On track', tone: 'good' };
  if (percent >= 50) return { word: 'Needs attention', tone: 'mid' };
  return { word: 'Behind', tone: 'low' };
}

function Gauge({ label, hint, percent, detail }) {
  const grown = useGrown(String(percent));
  const counted = useCountUp(percent == null ? NaN : Math.round(percent));
  const { word, tone } = band(percent);
  const filled = percent == null ? 0 : (percent / 100) * GAUGE_LENGTH;
  const { progress, replaying, replay } = useReplay();
  return (
    <li className={`ins-gauge ins-gauge--${tone}${replaying ? ' is-replaying' : ''}`} tabIndex={0} onMouseEnter={replay} onFocus={replay}>
      <div className="ins-gauge__dial" role="img" aria-label={`${label}: ${percent == null ? 'nothing was due' : `${Math.round(percent)} percent, ${word}`}`}>
        <svg viewBox="0 0 100 56" aria-hidden>
          <path d="M 10 50 A 40 40 0 0 1 90 50" className="ins-gauge__track" />
          <path d="M 10 50 A 40 40 0 0 1 90 50" className="ins-gauge__fill" strokeDasharray={`${grown ? filled * progress : 0} ${GAUGE_LENGTH}`} />
        </svg>
        <span className="ins-gauge__value ins-num">{percent == null ? '—' : `${replaying ? Math.round(percent * progress) : counted}%`}</span>
      </div>
      <p className="ins-gauge__label">{label}</p>
      <p className="ins-gauge__detail ins-num">{detail}</p>
      <span className="ins-gauge__word">{word}</span>
      <p className="ins-gauge__hint">{hint}</p>
    </li>
  );
}

/**
 * Three gauges: money collected against what was due, follow-ups completed against follow-ups due, and site visits
 * completed against visits scheduled. The "target" is what was actually due or scheduled in the period, so nothing is invented.
 * A gauge for a module the person may not view is not shown.
 */
export function TargetGauges({ title, targets, currency = 'INR', delay = 0.25 }) {
  const gauges = [
    targets.collection && {
      key: 'collection',
      label: 'Payments collected',
      percent: targets.collection.percent,
      detail: `${compactMoney(targets.collection.achieved, currency)} of ${compactMoney(targets.collection.target, currency)}`,
      hint: `${pluralise(targets.collection.count, 'instalment')} due in this period`,
    },
    {
      key: 'followUps',
      label: 'Follow-ups completed',
      percent: targets.followUps.percent,
      detail: `${targets.followUps.achieved} of ${targets.followUps.target}`,
      hint: 'Follow-ups that fell due in this period',
    },
    targets.siteVisits && {
      key: 'siteVisits',
      label: 'Site visits completed',
      percent: targets.siteVisits.percent,
      detail: `${targets.siteVisits.achieved} of ${targets.siteVisits.target}`,
      hint: 'Visits scheduled in this period',
    },
  ].filter(Boolean);

  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <h2 className="ins-title">{title}</h2>
      <p className="ins-sub">Done against what was due. 80% or more is on track</p>
      <ul className="ins-gauges" aria-label={title}>
        {gauges.map(({ key, ...g }) => (
          <Gauge key={key} {...g} />
        ))}
      </ul>
    </section>
  );
}

/* ----------------------------------------------------------------------------------------- location tiles */

/**
 * Leads by city as tiles: a bigger, darker tile means more leads. It is a tile map, not a geographic map (leads carry a
 * city name, not coordinates). Leads with no city and cities beyond the top few are counted underneath, so the total adds up.
 */
export function LocationTiles({ title, locations, delay = 0.3 }) {
  const total = locations.total;
  const max = Math.max(1, ...locations.items.map((i) => i.count));
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between">
        <div>
          <h2 className="ins-title">{title}</h2>
          <p className="ins-sub">Where leads came from. Bigger and darker means more leads</p>
        </div>
        <span className="ins-pill ins-num">{pluralise(total, 'lead')}</span>
      </div>
      {locations.items.length === 0 ? (
        <p className="ins-empty">{total ? 'None of the leads in this period has a city recorded.' : 'No leads in this period.'}</p>
      ) : (
        <ul className="ins-tiles" aria-label={title}>
          {locations.items.map((item, i) => (
            <li
              key={item.name}
              className="ins-tile"
              tabIndex={0}
              style={{
                '--ins-i': i,
                flexGrow: Math.max(Math.round(Math.sqrt(item.count) * 10), 10),
                background: `color-mix(in srgb, var(--ins-accent) ${Math.round(14 + (item.count / max) * 66)}%, var(--ins-subtle))`,
                color: item.count / max > 0.55 ? '#fff' : undefined,
              }}
            >
              <span className="ins-tile__name">{item.name}</span>
              <span className="ins-tile__count ins-num">{item.count}</span>
              <span className="ins-tile__meta">
                {pct(item.count, total)}% of leads{item.won ? ` · ${item.won} won` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {locations.otherCount || locations.unspecified ? (
        <p className="ins-tiles__rest">
          {locations.otherCount ? <span>{pluralise(locations.otherLocations, 'other place')}: {locations.otherCount}</span> : null}
          {locations.unspecified ? <span>No city recorded: {locations.unspecified}</span> : null}
        </p>
      ) : null}
    </section>
  );
}
