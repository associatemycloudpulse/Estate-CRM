import { useId, useState } from 'react';
import Card from 'react-bootstrap/Card';
import { ChevronDown, ChevronUp, Funnel } from 'react-bootstrap-icons';
import { Button } from '../ui/Button';
import './FilterPanel.css';

/**
 * Collapsible container for list filters. Children (the filter fields) are
 * laid out in a responsive 1–4 column grid.
 *
 * `activeCount` shows how many filters are applied. Pass `onApply` for
 * filters applied with a button (omit it when they apply instantly) and
 * `onReset` to offer "Clear all".
 */
export function FilterPanel({ children, title = 'Filters', activeCount = 0, onApply, onReset, applying = false, defaultOpen = true, className = '' }) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  function handleSubmit(event) {
    event.preventDefault();
    onApply?.();
  }

  return (
    <Card as="section" body aria-label={title} className={className}>
      <div className="crm-filter__bar">
        <button type="button" className="crm-filter-panel__toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
          <Funnel aria-hidden="true" />
          <span>{title}</span>
          {activeCount > 0 ? (
            <span className="crm-filter-panel__count" aria-label={`${activeCount} applied`}>
              {activeCount}
            </span>
          ) : null}
          {open ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
        {onReset && activeCount > 0 ? (
          <Button variant="link" size="sm" onClick={onReset}>
            Clear all
          </Button>
        ) : null}
      </div>
      {open ? (
        <form id={bodyId} onSubmit={handleSubmit}>
          <div className="crm-filter-panel__fields">{children}</div>
          {onApply ? (
            <div className="crm-filter__footer">
              <Button variant="primary" type="submit" loading={applying}>
                Apply filters
              </Button>
            </div>
          ) : null}
        </form>
      ) : null}
    </Card>
  );
}
