import './StatTiles.css';

/**
 * A row of headline figures, the same on every page: change it here (or in StatTiles.css) and all of them follow.
 *
 * `items`: `[{ key?, label, value, hint?, icon?, tone? }]`. `tone` is 'accent' (default), 'good', 'bad' or 'warn'.
 * `label` names the list for screen readers (`aria-label`).
 */
export function StatTiles({ items, label, className = '' }) {
  return (
    <dl className={`crm-tiles ${className}`.trim()} aria-label={label}>
      {items.map((item) => (
        <div key={item.key ?? item.label} className={`crm-tiles__tile crm-tiles__tile--${item.tone ?? 'accent'}`}>
          <dt>{item.label}</dt>
          <dd className="crm-tiles__value">{item.value}</dd>
          {item.hint ? <dd className="crm-tiles__hint">{item.hint}</dd> : null}
          {item.icon ? (
            <dd className="crm-tiles__icon" aria-hidden="true">
              {item.icon}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
