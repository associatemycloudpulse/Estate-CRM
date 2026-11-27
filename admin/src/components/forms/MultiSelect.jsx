import { useId } from 'react';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import { X } from 'react-bootstrap-icons';
import './MultiSelect.css';

/**
 * A dropdown for choosing several things. Closed, it looks like any other select and says what is chosen; open, it lists
 * the options with ticks and stays open while they are ticked. The chosen ones are repeated below as removable tags.
 *
 * `options` is `[{ id, name }]`, `value` the chosen ids. `emptyText` is what an empty choice means ("All projects").
 * Extra props (the aria attributes from FormField) go to the button; its name is the field's label plus what is chosen.
 */
export function MultiSelect({ label, options, value, onChange, emptyText = 'Choose…', idPrefix = 'multi', 'aria-labelledby': labelledBy, ...rest }) {
  const summaryId = useId();
  const chosen = options.filter((o) => value.includes(o.id));
  const summary = !chosen.length ? emptyText : chosen.length === 1 ? chosen[0].name : `${chosen.length} selected`;
  const toggle = (id) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div className="crm-multi">
      <Dropdown autoClose="outside">
        <Dropdown.Toggle {...rest} as="button" type="button" bsPrefix="form-select" className="crm-multi__toggle" aria-label={labelledBy ? undefined : `${label}: ${summary}`} aria-labelledby={labelledBy ? `${labelledBy} ${summaryId}` : undefined}>
          <span id={summaryId} className={chosen.length ? undefined : 'crm-muted'}>{summary}</span>
        </Dropdown.Toggle>
        <Dropdown.Menu className="crm-multi__menu">
          {options.map((o) => (
            <Form.Check key={o.id} type="checkbox" id={`${idPrefix}-${o.id}`} className="crm-multi__option" label={o.name} checked={value.includes(o.id)} onChange={() => toggle(o.id)} />
          ))}
        </Dropdown.Menu>
      </Dropdown>
      {chosen.length ? (
        <ul className="crm-multi__tags" aria-label={`Chosen ${label.toLowerCase()}`}>
          {chosen.map((o) => (
            <li key={o.id}>
              <button type="button" className="crm-multi__tag" onClick={() => toggle(o.id)} aria-label={`Remove ${o.name}`}>
                <span>{o.name}</span>
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
