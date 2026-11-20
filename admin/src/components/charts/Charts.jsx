import { useState } from 'react';
import Card from 'react-bootstrap/Card';
import { CHART_COLORS } from './chartColors';
import { EmptyState } from '@/components/ui';
import './Charts.css';

/**
 * Horizontal bars, one row per item `{ key, name, count, color? }`. The number is always printed beside the
 * bar, so the chart never relies on colour or length alone.
 */
export function BarList({ title, items, emptyText = 'No data for this period.', total }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const sum = total ?? items.reduce((s, i) => s + i.count, 0);
  return (
    <Card body className="crm-chart">
      <h2 className="crm-chart__title">{title}</h2>
      {sum === 0 ? (
        <EmptyState compact title={emptyText} />
      ) : (
        <ul className="crm-chart__list crm-chart__list--spaced" aria-label={title}>
          {items.map((item) => (
            <li key={item.key ?? item.name}>
              <div className="crm-chart__row">
                <span>{item.name}</span>
                <span className="crm-mono">{item.count}</span>
              </div>
              <div className="progress crm-bar" aria-hidden="true">
                <div
                  className="progress-bar crm-bar__fill"
                  style={{ '--crm-bar-size': `${(item.count / max) * 100}%`, '--crm-bar-color': item.color }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Daily counts as bars. `days` is `[{ date: 'YYYY-MM-DD', count }]`. */
export function TrendBars({ title, days, height = 96 }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((s, d) => s + d.count, 0);
  const barWidth = 100 / Math.max(days.length, 1);
  return (
    <Card body className="crm-chart">
      <div className="crm-chart__head">
        <h2 className="crm-chart__title crm-chart__title--flush">{title}</h2>
        <span className="crm-chart__meta">{total} total</span>
      </div>
      {total === 0 ? (
        <EmptyState compact title="No leads in this period." />
      ) : (
        <svg
          role="img"
          aria-label={`${title}: ${total} in ${days.length} days, peak ${max} on one day`}
          viewBox={`0 0 100 ${height / 4}`}
          preserveAspectRatio="none"
          height={height}
          className="crm-trend"
        >
          {days.map((d, i) => {
            const h = (d.count / max) * (height / 4 - 1);
            return (
              <rect
                key={d.date}
                x={i * barWidth + barWidth * 0.15}
                width={barWidth * 0.7}
                y={height / 4 - h}
                height={h}
                rx="0.4"
                fill="var(--crm-accent)"
              >
                <title>{`${d.date}: ${d.count}`}</title>
              </rect>
            );
          })}
        </svg>
      )}
      <div className="crm-chart__row crm-chart__row--axis">
        <span>{days[0]?.date}</span>
        <span>{days.at(-1)?.date}</span>
      </div>
    </Card>
  );
}


/**
 * Funnel: each stage is a band whose width follows its count, widest first. The numbers are also listed beside it
 * (an accessible list), so the shape is never the only way to read the data.
 * Items are `{ key, name, count, color? }` in pipeline order.
 * Hover or focus a band (or its row) to light it up and fade the others. `subtitle` adds a line under the title, and
 * `showSteps` prints, under each row, how much of the stage before it carries on.
 */
export function FunnelChart({ title, subtitle, items, showSteps = false, emptyText = 'No data for this period.' }) {
  const [active, setActive] = useState(null);
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((s, i) => s + i.count, 0);
  const rowHeight = 14;
  // Every band is a trapezoid: its top edge is its own width, its bottom edge is the next stage's width.
  const width = (count) => Math.max((count / max) * 100, 14);
  return (
    <Card body className="crm-chart">
      <h2 className={`crm-chart__title${subtitle ? ' crm-chart__title--flush' : ''}`}>{title}</h2>
      {subtitle ? <p className="crm-chart__sub">{subtitle}</p> : null}
      {total === 0 ? (
        <EmptyState compact title={emptyText} />
      ) : (
        <div className={`crm-funnel${active != null ? ' has-active' : ''}`}>
          <svg viewBox={`0 0 100 ${items.length * rowHeight}`} preserveAspectRatio="none" className="crm-funnel__svg" role="img" aria-label={`${title}: ${items.map((i) => `${i.name} ${i.count}`).join(', ')}`}>
            {items.map((item, i) => {
              const top = width(item.count);
              const bottom = i < items.length - 1 ? width(items[i + 1].count) : top * 0.6;
              const y = i * rowHeight;
              const points = [
                [50 - top / 2, y],
                [50 + top / 2, y],
                [50 + bottom / 2, y + rowHeight - 0.6],
                [50 - bottom / 2, y + rowHeight - 0.6],
              ];
              return (
                <polygon
                  key={item.key ?? item.name}
                  className={`crm-funnel__band${active === i ? ' is-active' : ''}`}
                  style={{ '--crm-i': i }}
                  points={points.map((p) => p.join(',')).join(' ')}
                  fill={item.color ?? CHART_COLORS[i % CHART_COLORS.length]}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                >
                  <title>{`${item.name}: ${item.count}`}</title>
                </polygon>
              );
            })}
          </svg>
          <ul className="crm-funnel__list crm-chart__list" aria-label={title} onMouseLeave={() => setActive(null)}>
            {items.map((item, i) => (
              <li
                key={item.key ?? item.name}
                className={`crm-funnel__item${active === i ? ' is-active' : ''}`}
                style={{ '--crm-i': i }}
                tabIndex={0}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <span>{item.name}</span>
                <span className="crm-mono">{item.count}</span>
                {showSteps && i > 0 ? (
                  <span className="crm-funnel__step">
                    {items[i - 1].count > 0 ? `${Math.round((item.count / items[i - 1].count) * 100)}% of ${items[i - 1].name}` : '—'}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Donut with the total in the middle and a legend of name, count and share. Items are `{ key?, name, count }`. */
export function DonutChart({ title, items, totalLabel = 'Total', emptyText = 'No data for this period.', colors = CHART_COLORS }) {
  const [active, setActive] = useState(null);
  const total = items.reduce((s, i) => s + i.count, 0);
  const radius = 15.9155; // circumference = 100, so dash lengths read directly as percentages
  const colorOf = (item, i) => item.color ?? colors[i % colors.length];
  // Where each slice starts, as a running sum of the shares before it (computed up front so render stays pure).
  const starts = items.map((_, i) => items.slice(0, i).reduce((s, x) => s + (x.count / (total || 1)) * 100, 0));
  const shown = active != null ? items[active] : null;
  return (
    <Card body className="crm-chart">
      <h2 className="crm-chart__title">{title}</h2>
      {total === 0 ? (
        <EmptyState compact title={emptyText} />
      ) : (
        <div className="crm-donut">
          <div className="crm-donut__ring">
            <svg viewBox="0 0 42 42" role="img" aria-label={`${title}: ${items.map((i) => `${i.name} ${i.count}`).join(', ')}`}>
              <circle cx="21" cy="21" r={radius} fill="none" stroke="var(--crm-border, #e5e7eb)" strokeWidth="5" />
              {items.map((item, i) => {
                const share = (item.count / total) * 100;
                if (!item.count) return null;
                return (
                  <circle
                    key={item.key ?? item.name}
                    className={`crm-donut__slice${active === i ? ' is-active' : ''}${active != null && active !== i ? ' is-dim' : ''}`}
                    style={{ '--crm-i': i }}
                    cx="21"
                    cy="21"
                    r={radius}
                    fill="none"
                    stroke={colorOf(item, i)}
                    strokeWidth="5"
                    strokeDasharray={`${share} ${100 - share}`}
                    strokeDashoffset={25 - starts[i]}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(null)}
                  >
                    <title>{`${item.name}: ${item.count} (${Math.round(share)}%)`}</title>
                  </circle>
                );
              })}
            </svg>
            <div className="crm-donut__center" aria-hidden="true">
              <strong className="crm-mono">{shown ? shown.count : total}</strong>
              <span>{shown ? shown.name : totalLabel}</span>
            </div>
          </div>
          <ul className="crm-donut__legend crm-chart__list" aria-label={title} onMouseLeave={() => setActive(null)}>
            {items.map((item, i) => (
              <li
                key={item.key ?? item.name}
                className={`crm-donut__item${active === i ? ' is-active' : ''}`}
                style={{ '--crm-i': i }}
                tabIndex={0}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <span className="crm-donut__dot" style={{ '--crm-dot': colorOf(item, i) }} aria-hidden="true" />
                <span className="crm-grow">{item.name}</span>
                <span className="crm-mono">{item.count}</span>
                <span className="crm-chart__meta">({Math.round((item.count / total) * 100)}%)</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
