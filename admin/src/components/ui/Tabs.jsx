import { useId, useState } from 'react';
import './Tabs.css';

function formatCount(count) {
  if (count == null) return null;
  return count > 99 ? '99+' : String(count);
}

/**
 * Accessible tab list + panels.
 */
export function Tabs({ ariaLabel, items = [], activeKey, defaultActiveKey, onChange, className = '' }) {
  const baseId = useId();
  const firstEnabled = items.find((item) => !item.disabled)?.key ?? items[0]?.key;
  const [uncontrolled, setUncontrolled] = useState(defaultActiveKey ?? firstEnabled);
  const controlled = activeKey !== undefined;
  const current = controlled ? activeKey : uncontrolled;

  function select(key) {
    const item = items.find((entry) => entry.key === key);
    if (!item || item.disabled) return;
    if (!controlled) setUncontrolled(key);
    onChange?.(key);
  }

  function onKeyDown(event) {
    const enabled = items.filter((item) => !item.disabled);
    const index = enabled.findIndex((item) => item.key === current);
    if (index < 0) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(current);
      return;
    }

    let nextIndex;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % enabled.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + enabled.length) % enabled.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = enabled.length - 1;
    else return;

    event.preventDefault();
    const nextKey = enabled[nextIndex].key;
    select(nextKey);
    document.getElementById(`${baseId}-tab-${nextKey}`)?.focus();
  }

  const activeItem = items.find((item) => item.key === current) ?? items.find((item) => !item.disabled);

  return (
    <div className={`crm-tabs ${className}`}>
      <div role="tablist" aria-label={ariaLabel} className="crm-tabs__list" onKeyDown={onKeyDown}>
        {items.map((item) => {
          const selected = item.key === activeItem?.key;
          const countLabel = formatCount(item.count);
          const accessibleName = countLabel ? `${item.label}, ${countLabel}` : item.label;
          return (
            <button
              key={item.key}
              id={`${baseId}-tab-${item.key}`}
              type="button"
              role="tab"
              aria-label={accessibleName}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${item.key}`}
              aria-disabled={item.disabled || undefined}
              disabled={item.disabled}
              tabIndex={selected ? 0 : -1}
              className={`crm-tabs__tab ${selected ? 'is-active' : ''}`}
              onClick={() => select(item.key)}
            >
              <span aria-hidden="true">{item.label}</span>
              {countLabel ? (
                <span className="crm-tabs__count" aria-hidden="true">
                  {countLabel}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {activeItem ? (
        <div
          id={`${baseId}-panel-${activeItem.key}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeItem.key}`}
          className="crm-tabs__panel"
        >
          {activeItem.content}
        </div>
      ) : null}
    </div>
  );
}
