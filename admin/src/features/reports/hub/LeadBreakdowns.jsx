// The four breakdowns of the Leads report. Each uses the picture that suits its question: a table for sources, columns
// for the ordered stages, one split bar for the few priorities, and a ranking for the reasons leads were lost.
import Card from 'react-bootstrap/Card';
import { PRIORITY_COLORS, STAGE_COLORS } from '@/components/charts/chartColors';
import { EmptyState } from '@/components/ui';
import { useReorder } from '@/lib/ui/useReorder';
import './LeadBreakdowns.css';

const sum = (items) => items.reduce((s, i) => s + i.count, 0);
const share = (count, total) => (total > 0 ? Math.round((count / total) * 100) : 0);
/** A column's size against the largest stage, never so small that a non-empty one disappears. */
const barSize = (count, max) => (count ? Math.max((count / max) * 100, 4) : 0);
/** Where a card remembers the order a person gave its items. */
const orderKey = (name) => `crm.reportOrder.${name}`;
/** Largest first, without touching the original list. */
const ranked = (items) => [...items].sort((a, b) => b.count - a.count);

function Panel({ title, total, unit = 'leads', emptyText, order, children }) {
  return (
    <Card body className="rh-break">
      <div className="rh-break__head">
        <h3 className="rh-break__title">{title}</h3>
        <span className="rh-break__tools">
          {order.custom ? (
            <button type="button" className="rh-break__reset" onClick={order.reset} aria-label={`Reset the order of ${title}`}>
              Reset order
            </button>
          ) : null}
          <span className="rh-break__total">
            {total} {unit}
          </span>
        </span>
      </div>
      {total === 0 ? (
        <EmptyState compact title={emptyText} />
      ) : (
        <>
          {children}
          <p className="rh-break__hint">Drag to rearrange, or use Alt + arrow keys.</p>
        </>
      )}
    </Card>
  );
}

/** Sources as a table: exact numbers, with each source's share drawn beside them. */
export function SourceTable({ title, items, emptyText }) {
  const total = sum(items);
  const order = useReorder(orderKey('source'), ranked(items));
  return (
    <Panel title={title} total={total} emptyText={emptyText} order={order}>
      <div className="rh-break__scroll">
        <table className="rh-break__table" aria-label={title}>
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col" className="is-num">Leads</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {order.ordered.map((item) => (
              <tr key={item.key} className="rh-drag" {...order.itemProps(item.key)}>
                <th scope="row">{item.name}</th>
                <td className="is-num">{item.count}</td>
                <td>
                  <span className="rh-break__share">
                    <span className="rh-break__track" aria-hidden="true">
                      <span style={{ width: `${share(item.count, total)}%` }} />
                    </span>
                    <span className="rh-break__pct">{share(item.count, total)}%</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/** Stages in pipeline order as columns. */
export function StageColumns({ title, items, emptyText }) {
  const total = sum(items);
  const max = Math.max(1, ...items.map((i) => i.count));
  // A stage keeps its colour wherever it is moved to.
  const colorOf = new Map(items.map((item, i) => [item.key, STAGE_COLORS[i % STAGE_COLORS.length]]));
  const order = useReorder(orderKey('stage'), items);
  return (
    <Panel title={title} total={total} emptyText={emptyText} order={order}>
      <ol className="rh-columns" aria-label={title}>
        {order.ordered.map((item) => (
          <li key={item.key} className="rh-columns__col rh-drag" {...order.itemProps(item.key)} title={`${item.name}: ${item.count} (${share(item.count, total)}%)`}>
            <span className="rh-columns__name">{item.name}</span>
            <span className="rh-columns__count">{item.count}</span>
            <span className="rh-columns__track" aria-hidden="true">
              <span style={{ height: `${barSize(item.count, max)}%`, '--stage-share': `${barSize(item.count, max)}%`, background: colorOf.get(item.key) }} />
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/** A few groups that make up a whole: one split bar, then a tile for each. */
export function PrioritySplit({ title, items, emptyText }) {
  const total = sum(items);
  const colorOf = (item) => PRIORITY_COLORS[item.key] ?? 'var(--crm-accent)';
  const order = useReorder(orderKey('priority'), items);
  return (
    <Panel title={title} total={total} emptyText={emptyText} order={order}>
      <div className="rh-split">
        <div className="rh-split__bar" aria-hidden="true">
          {order.ordered.map((item) =>
            item.count ? <span key={item.key} style={{ flexGrow: item.count, background: colorOf(item) }} title={`${item.name}: ${item.count}`} /> : null,
          )}
        </div>
        <ul className="rh-split__tiles" aria-label={title}>
          {order.ordered.map((item) => (
            <li key={item.key} className="rh-drag" style={{ '--split': colorOf(item) }} {...order.itemProps(item.key)}>
              <span className="rh-split__name">{item.name}</span>
              <span className="rh-split__count">{item.count}</span>
              <span className="rh-split__pct">{share(item.count, total)}% of leads</span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

/** Reasons, the most common first, each with its place, count and a bar. */
export function ReasonRanking({ title, items, total, emptyText }) {
  const list = ranked(items);
  const max = Math.max(1, ...list.map((i) => i.count));
  const order = useReorder(orderKey('lostReason'), list);
  return (
    <Panel title={title} total={total} unit="lost" emptyText={emptyText} order={order}>
      <ol className="rh-rank" aria-label={title}>
        {order.ordered.map((item, i) => (
          <li key={item.key} className="rh-drag" {...order.itemProps(item.key)}>
            <span className="rh-rank__place" aria-hidden="true">{i + 1}</span>
            <span className="rh-rank__name">{item.name}</span>
            <span className="rh-rank__count">
              {item.count} <small>({share(item.count, total)}%)</small>
            </span>
            <span className="rh-rank__track" aria-hidden="true">
              <span style={{ width: `${(item.count / max) * 100}%` }} />
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
