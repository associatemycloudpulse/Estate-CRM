import { useState } from 'react';
import '@fontsource-variable/outfit';
import { ChevronExpand } from 'react-bootstrap-icons';
import { useCountUp, useGrown } from './insightsHooks';
import { isoDay, lastDays } from '@/features/reports/components/RangeFilter';
import './insights.css';

const color = (i) => `var(--ins-c${(i % 7) + 1})`;
const pctOf = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Page shell: the Insights layout. Colours come from the app-wide theme. */
export function InsightsShell({ children }) {
  return (
    <div className="ins">
      <div className="ins-stack">{children}</div>
    </div>
  );
}

const PRESETS = [
  [7, 'Last 7 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
];

/** Page title and actions (used by every Insights-styled page). The palette is chosen in Settings > Theme. */
export function InsightsHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="ins-stack" style={{ gap: '1rem' }}>
      <div className="ins-row ins-between">
        <div>
          {eyebrow ? <p className="ins-eyebrow">{eyebrow}</p> : null}
          <div className="ins-row" style={{ gap: '0.6rem' }}>
            <h1 className="ins-page-title">{title}</h1>
            <span className="ins-live">Live data</span>
          </div>
          <p className="ins-sub" style={{ fontSize: '0.88rem', color: 'var(--ins-text-2)' }}>{subtitle}</p>
        </div>
        <div className="ins-row">
          {actions}
        </div>
      </div>
    </div>
  );
}

/** Title, then From/To dates and quick periods (the Reports page). */
export function InsightsToolbar({ range, onRange, invalid, ...header }) {
  const today = isoDay(new Date());
  return (
    <div className="ins-stack" style={{ gap: '1rem' }}>
      <InsightsHeader {...header} />
      <div className="ins-row ins-between">
        <div className="ins-dates">
          <div className="ins-field">
            <label htmlFor="range-from">From</label>
            <input
              id="range-from"
              type="date"
              value={range.from}
              max={range.to && range.to < today ? range.to : today}
              onChange={(e) => onRange({ ...range, from: e.target.value })}
            />
          </div>
          <div className="ins-field">
            <label htmlFor="range-to">To</label>
            <input
              id="range-to"
              type="date"
              value={range.to}
              min={range.from || undefined}
              max={today}
              onChange={(e) => onRange({ ...range, to: e.target.value })}
            />
          </div>
        </div>
        <div className="ins-seg ins-seg--tf" role="group" aria-label="Quick periods">
          {PRESETS.map(([days, label]) => {
            const preset = lastDays(days);
            return (
              <button key={days} type="button" aria-pressed={preset.from === range.from && preset.to === range.to} onClick={() => onRange(preset)}>
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {invalid ? (
        <div className="ins-error" role="alert">
          The start date must be before the end date.
        </div>
      ) : null}
    </div>
  );
}

/** One headline number that counts up. `value` may be a number (animated) or text such as "1 h 35 min". */
export function KpiCard({ label, value, hint, icon, tone, delay = 0, onClick }) {
  const counted = useCountUp(typeof value === 'number' ? value : NaN);
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button', onClick } : {})}
      className={`ins-card ins-card--hover${onClick ? ' ins-card--button' : ''}`}
      style={{ animationDelay: `${delay}s` }}
    >
      <div className="ins-kpi__top">
        <span className="ins-kpi__label">{label}</span>
        <span className={`ins-kpi__icon${tone ? ` ins-kpi__icon--${tone}` : ''}`} aria-hidden>{icon}</span>
      </div>
      <div className="ins-kpi__value">{typeof value === 'number' ? counted : value}</div>
      {hint ? <p className="ins-kpi__hint">{hint}</p> : null}
    </Tag>
  );
}

/** Horizontal bars, one row per item `{ key, name, count }`; the number is always printed beside the bar. */
export function BarListCard({ title, subtitle, items, delay = 0.3, emptyText = 'No data for this period.' }) {
  const grown = useGrown(items.map((i) => i.count).join());
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((s, i) => s + i.count, 0);
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <h2 className="ins-title">{title}</h2>
      {subtitle ? <p className="ins-sub" style={{ marginBottom: '1rem' }}>{subtitle}</p> : null}
      {total === 0 ? (
        <p className="ins-empty">{emptyText}</p>
      ) : (
        <ul className="ins-losses" aria-label={title}>
          {items.map((item, i) => (
            <li key={item.key ?? item.name}>
              <div className="ins-losses__row">
                <span>{item.name}</span>
                <span className="ins-num" style={{ color: color(i) }}>{item.count}</span>
              </div>
              <div className="ins-track ins-track--thick" aria-hidden>
                <div className="ins-fill" style={{ width: grown ? `${(item.count / max) * 100}%` : '0%', background: color(i) }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A titled list card (latest leads, next follow-ups, conversations). Rows are supplied by the caller. */
export function FeedCard({ title, action, children, delay = 0.4 }) {
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between" style={{ marginBottom: '0.75rem' }}>
        <h2 className="ins-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Daily bars that grow in; hover or focus a day to read its count. `days` is `[{ date, count }]`. */
export function DailyBars({ title, days }) {
  const [active, setActive] = useState(null);
  const grown = useGrown(days.map((d) => d.count).join());
  const total = days.reduce((s, d) => s + d.count, 0);
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <section className="ins-card" style={{ animationDelay: '0.2s' }}>
      <div className="ins-row ins-between">
        <div>
          <h2 className="ins-title">{title}</h2>
          <p className="ins-sub">Hover or focus a day to see how many leads came in</p>
        </div>
        <div className="ins-row" style={{ gap: '1rem' }}>
          <span className="ins-row" style={{ gap: '0.4rem', fontSize: '0.75rem', fontWeight: 800 }}>
            <span className="ins-legend__dot" style={{ background: 'var(--ins-accent)', borderRadius: 3 }} /> New leads
          </span>
          <span className="ins-pill ins-num">{total} total</span>
        </div>
      </div>
      {total === 0 ? (
        <p className="ins-empty">No leads in this period.</p>
      ) : (
        <div className="ins-bars">
          <div className="ins-bars__tip" data-show={active != null} aria-hidden>
            {active != null ? (
              <>
                <span style={{ color: 'var(--ins-accent)' }}>{days[active].date}</span> · <strong>{days[active].count} leads</strong>
              </>
            ) : null}
          </div>
          <div className="ins-bars__plot" role="img" aria-label={`${title}: ${total} in ${days.length} days, peak ${max} on one day`}>
            {days.map((d, i) => (
              <div
                key={d.date}
                className="ins-bars__col"
                tabIndex={0}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                title={`${d.date}: ${d.count}`}
              >
                <div className="ins-bars__bar" style={{ height: grown ? `${d.count ? Math.max((d.count / max) * 92, 6) : 0}%` : '0%', transitionDelay: `${i * 18}ms` }} />
              </div>
            ))}
          </div>
          <div className="ins-bars__axis">
            <span>{days[0]?.date}</span>
            <span>{days.at(-1)?.date}</span>
          </div>
        </div>
      )}
    </section>
  );
}

/** Circular split with the total in the middle; hovering a slice or a legend row reads that slice out. */
export function SourceDonut({ title, items, delay = 0.25 }) {
  const [active, setActive] = useState(null);
  const total = items.reduce((s, i) => s + i.count, 0);
  const grown = useGrown(items.map((i) => i.count).join());
  const radius = 68;
  const circumference = 2 * Math.PI * radius;
  const starts = items.map((_, i) => items.slice(0, i).reduce((s, x) => s + x.count / (total || 1), 0));
  const current = active != null ? items[active] : null;
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between">
        <h2 className="ins-title">{title}</h2>
      </div>
      <div style={{ height: "1rem" }} />
      {total === 0 ? (
        <p className="ins-empty">No data for this period.</p>
      ) : (
        <div className="ins-donut">
          <div className="ins-donut__ring">
            <svg viewBox="0 0 180 180" role="img" aria-label={`${title}: ${items.map((i) => `${i.name} ${i.count}`).join(', ')}`}>
              <circle cx="90" cy="90" r={radius} fill="none" stroke="var(--ins-subtle)" strokeWidth="20" />
              {items.map((item, i) => {
                const share = item.count / total;
                return (
                  <circle
                    key={item.key ?? item.name}
                    className="ins-donut__seg"
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={color(i)}
                    strokeWidth={active === i ? 24 : 20}
                    strokeDasharray={grown ? `${share * circumference} ${circumference}` : `0 ${circumference}`}
                    strokeDashoffset={-starts[i] * circumference}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                  />
                );
              })}
            </svg>
            <div className="ins-donut__center" aria-hidden>
              <span className="ins-donut__total">{current ? current.count : total}</span>
              <span className="ins-donut__label">{current ? `${current.name} (${pctOf(current.count, total)}%)` : 'Total leads'}</span>
            </div>
          </div>
          <ul className="ins-legend" aria-label={title}>
            {items.map((item, i) => (
              <li key={item.key ?? item.name} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)}>
                <span className="ins-legend__name">
                  <span className="ins-legend__dot" style={{ background: color(i) }} />
                  <span>{item.name}</span>
                </span>
                <span className="ins-num">
                  {item.count} <span style={{ opacity: 0.65 }}>({pctOf(item.count, total)}%)</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** A shaded sphere with one headline figure. */
export function Orb({ value, label, text }) {
  return (
    <div className="ins-orb">
      <div className="ins-orb__ball ins-num">{value}</div>
      <div>
        <p className="ins-orb__label">{label}</p>
        <p className="ins-orb__text">{text}</p>
      </div>
    </div>
  );
}

/** One radial ring and bar per pipeline stage; every number is also printed, so colour is never the only cue. */
export function StageRings({ title, items, total }) {
  const grown = useGrown(items.map((i) => i.count).join());
  const r = 18;
  const circ = 2 * Math.PI * r;
  return (
    <ul className="ins-stages" aria-label={title}>
      {items.map((item, i) => {
        const pct = pctOf(item.count, total);
        return (
          <li key={item.key ?? item.name} className="ins-stage">
            <div className="ins-stage__ring" aria-hidden>
              <svg viewBox="0 0 44 44">
                <circle cx="22" cy="22" r={r} fill="none" stroke="var(--ins-subtle)" strokeWidth="4.5" />
                <circle
                  className="ins-ring"
                  cx="22"
                  cy="22"
                  r={r}
                  fill="none"
                  stroke={color(i)}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={grown ? circ - (pct / 100) * circ : circ}
                />
              </svg>
              <span className="ins-stage__pct ins-num">{pct}%</span>
            </div>
            <div className="ins-stage__body">
              <div className="ins-stage__head">
                <span>{item.name}</span>
                <span className="ins-stage__count ins-num" style={{ color: color(i) }}>{item.count}</span>
              </div>
              <div className="ins-track" aria-hidden>
                <div className="ins-fill" style={{ width: grown ? `${pct}%` : '0%', background: color(i) }} />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Spheres on top, stage rings below. */
export function PipelineCard({ title, subtitle = "Where this period's leads stand today", orbs, items, total, delay = 0.3 }) {
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between">
        <h2 className="ins-title">{title}</h2>
      </div>
      <p className="ins-sub">{subtitle}</p>
      {orbs?.length ? <div className="ins-orbs">{orbs.map((o) => <Orb key={o.label} {...o} />)}</div> : <div style={{ height: "1rem" }} />}
      {items.length ? <StageRings title={title} items={items} total={total} /> : <p className="ins-empty">No data for this period.</p>}
    </section>
  );
}

export function LossReasons({ title, items, totalLost, note, emptyText = 'No lost leads in this period.', delay = 0.4 }) {
  const grown = useGrown(items.map((i) => i.count).join());
  const total = items.reduce((s, i) => s + i.count, 0);
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <div className="ins-row ins-between">
        <h2 className="ins-title">{title}</h2>
        <span className="ins-pill ins-num" style={{ color: 'var(--ins-amber)' }}>{totalLost} total</span>
      </div>
      <p className="ins-sub" style={{ marginBottom: '1.25rem' }}>Objection breakdown to refine pricing and inventory</p>
      {total === 0 ? (
        <p className="ins-empty">{emptyText}</p>
      ) : (
        <ul className="ins-losses" aria-label={title}>
          {items.map((item) => {
            const pct = pctOf(item.count, total);
            return (
              <li key={item.key ?? item.name}>
                <div className="ins-losses__row">
                  <span>{item.name}</span>
                  <span className="ins-num" style={{ color: 'var(--ins-amber)' }}>{item.count} ({pct}%)</span>
                </div>
                <div className="ins-track ins-track--thick" aria-hidden>
                  <div className="ins-fill" style={{ width: grown ? `${pct}%` : '0%', background: 'var(--ins-amber)' }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {note ? (
        <div className="ins-note">
          <h3>Pipeline insight</h3>
          <p>{note}</p>
        </div>
      ) : null}
    </section>
  );
}

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((n) => n[0]).join('').toUpperCase();
const minutes = (m) => (m == null ? '—' : m < 60 ? `${m} min` : `${(m / 60).toFixed(1)} h`);
const SORTS = {
  leads: (a) => a.leads,
  response: (a) => a.avgFirstResponseMinutes ?? Infinity,
  contacted: (a) => a.contacted,
  won: (a) => a.won,
};

/** Agent leaderboard. Click a column heading to sort; the first click is best-first (fastest response, most of the rest). */
export function AgentTable({ title, agents, delay = 0.35 }) {
  const [sort, setSort] = useState({ key: 'won', asc: false });
  const grown = useGrown(agents.map((a) => a.conversionRate).join());
  const sorted = [...agents].sort((a, b) => (sort.asc ? 1 : -1) * (SORTS[sort.key](a) - SORTS[sort.key](b)));
  const head = (key, label, end) => (
    <th scope="col" className={end ? 'ins-end' : undefined} aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => setSort((s) => ({ key, asc: s.key === key ? !s.asc : key === 'response' }))}>
        {label} <ChevronExpand aria-hidden />
      </button>
    </th>
  );
  return (
    <section className="ins-card" style={{ animationDelay: `${delay}s` }}>
      <h2 className="ins-title">{title}</h2>
      <p className="ins-sub" style={{ marginBottom: '0.75rem' }}>Click a column heading to sort by speed or results</p>
      {agents.length === 0 ? (
        <p className="ins-empty">No assigned leads in this period.</p>
      ) : (
        <div className="ins-table-wrap">
          <table className="ins-table">
            <thead>
              <tr>
                <th scope="col">Advisor</th>
                {head('leads', 'Leads')}
                {head('response', 'Avg response')}
                {head('contacted', 'Contacted')}
                <th scope="col">Conversion</th>
                {head('won', 'Won', true)}
              </tr>
            </thead>
            <tbody>
              {sorted.map((a) => (
                <tr key={a.userId}>
                  <td>
                    <div className="ins-agent">
                      <span className="ins-agent__avatar" aria-hidden>{initials(a.name)}</span>
                      <div>
                        <div className="ins-agent__name">{a.name}</div>
                        {a.teamName ? <div className="ins-agent__team">{a.teamName}</div> : null}
                      </div>
                    </div>
                  </td>
                  <td>{a.leads}</td>
                  <td>
                    <span className="ins-chip" style={{ color: a.avgFirstResponseMinutes != null && a.avgFirstResponseMinutes <= 15 ? 'var(--ins-tertiary)' : 'var(--ins-accent)' }}>
                      {minutes(a.avgFirstResponseMinutes)}
                    </span>
                  </td>
                  <td>{a.contacted}</td>
                  <td>
                    <div className="ins-conv">
                      <div className="ins-track" aria-hidden>
                        <div className="ins-fill" style={{ width: grown ? `${Math.min(a.conversionRate, 100)}%` : '0%', background: 'var(--ins-accent)' }} />
                      </div>
                      <span style={{ fontSize: '0.75rem', width: '2.5rem', textAlign: 'right' }}>{a.conversionRate}%</span>
                    </div>
                  </td>
                  <td className="ins-end ins-money">{a.won}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
