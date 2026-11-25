import { useId, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { LayoutSidebarInset } from 'react-bootstrap-icons';
import './SideTabs.css';

const read = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage blocked: the sidebar just forgets its state
  }
};

/**
 * Tabs with a vertical sidebar of their own (for pages with many sections, such as Company settings).
 *
 * - Desktop: a persistent left list with an icon and a label per section. A toggle collapses it to icons only; the choice is
 *   remembered (`storageKey`). Below 992px it starts collapsed, and below 768px it becomes a dropdown.
 * - Same accessibility as Tabs: role=tablist / tab / tabpanel, arrow keys, Home / End.
 * - A section that has been opened stays mounted (hidden) when you move to another one, so a half-edited form is not lost.
 *
 * items: [{ key, label, icon?: Component, content }]
 */
export function SideTabs({ ariaLabel, items = [], activeKey, onChange, storageKey = 'crm.sidetabs', className = '' }) {
  const baseId = useId();
  const [collapsed, setCollapsed] = useState(() => {
    const saved = read(`${storageKey}.collapsed`);
    if (saved === 'true' || saved === 'false') return saved === 'true';
    return typeof window !== 'undefined' && window.innerWidth < 992;
  });
  const active = items.find((item) => item.key === activeKey) ?? items[0];
  // Sections opened so far. Only these are rendered, so nothing loads until it is first visited.
  const [opened, setOpened] = useState(() => new Set(active ? [active.key] : []));
  if (active && !opened.has(active.key)) setOpened(new Set([...opened, active.key]));

  function select(key) {
    onChange?.(key);
  }

  function toggle() {
    setCollapsed((was) => {
      write(`${storageKey}.collapsed`, String(!was));
      return !was;
    });
  }

  function onKeyDown(event) {
    const index = items.findIndex((item) => item.key === active?.key);
    let next;
    if (event.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (event.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    select(items[next].key);
    document.getElementById(`${baseId}-tab-${items[next].key}`)?.focus();
  }

  return (
    <div className={`crm-sidetabs${collapsed ? ' is-collapsed' : ''} ${className}`.trim()}>
      <nav className="crm-sidetabs__nav" aria-label={`${ariaLabel} navigation`}>
        <button
          type="button"
          className="crm-sidetabs__toggle"
          onClick={toggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sections menu' : 'Collapse sections menu'}
          title={collapsed ? 'Expand menu' : 'Collapse menu'}
        >
          <LayoutSidebarInset aria-hidden />
          <span className="crm-sidetabs__toggle-text">Sections</span>
        </button>
        <div role="tablist" aria-orientation="vertical" aria-label={ariaLabel} className="crm-sidetabs__list" onKeyDown={onKeyDown}>
          {items.map((item) => {
            const selected = item.key === active?.key;
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                id={`${baseId}-tab-${item.key}`}
                type="button"
                role="tab"
                aria-label={item.label}
                aria-selected={selected}
                aria-controls={`${baseId}-panel-${item.key}`}
                tabIndex={selected ? 0 : -1}
                title={collapsed ? item.label : undefined}
                className={`crm-sidetabs__tab${selected ? ' is-active' : ''}`}
                onClick={() => select(item.key)}
              >
                {Icon ? <Icon aria-hidden className="crm-sidetabs__icon" /> : null}
                <span className="crm-sidetabs__label" aria-hidden="true">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Phones: the same sections as a dropdown. */}
      <div className="crm-sidetabs__select">
        <Form.Select aria-label={`${ariaLabel} (menu)`} value={active?.key ?? ''} onChange={(event) => select(event.target.value)}>
          {items.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </Form.Select>
      </div>

      <div className="crm-sidetabs__panels">
        {items
          .filter((item) => opened.has(item.key) || item.key === active?.key)
          .map((item) => (
            <div
              key={item.key}
              id={`${baseId}-panel-${item.key}`}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${item.key}`}
              hidden={item.key !== active?.key}
              className="crm-sidetabs__panel"
            >
              {item.content}
            </div>
          ))}
      </div>
    </div>
  );
}
