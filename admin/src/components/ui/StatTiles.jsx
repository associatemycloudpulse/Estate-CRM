import './StatTiles.css';

/**
 * A row of headline figures, the same on every page: change it here (or in StatTiles.css) and all of them follow.
 *
 * `items`: `[{ key?, label, value, hint?, icon?, tone? }]`. `tone` is 'accent' (default), 'good', 'bad' or 'warn'.
 * `label` names the list for screen readers (`aria-label`).
 * Give an item `onClick` (and `active` while its filter is applied) to make the whole tile a button.
 */
export function StatTiles({ items, label, className = '' }) {
  return (
    <dl className={`crm-tiles ${className}`.trim()} aria-label={label}>
      {items.map((item) => (
        <div
          key={item.key ?? item.label}
          className={`crm-tiles__tile crm-tiles__tile--${item.tone ?? 'accent'}${item.onClick ? ' crm-tiles__tile--link' : ''}${item.active ? ' is-active' : ''}`}
        >
          <dt>{item.label}</dt>
          <dd className="crm-tiles__value">{item.value}</dd>
          {item.hint ? <dd className="crm-tiles__hint">{item.hint}</dd> : null}
          {item.icon ? (
            <dd className="crm-tiles__icon" aria-hidden="true">
              {item.icon}
            </dd>
          ) : null}
          {item.onClick ? (
            <dd>
              <button type="button" className="crm-tiles__open" aria-label={`Show ${item.label}`} aria-pressed={Boolean(item.active)} onClick={item.onClick} />
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}
