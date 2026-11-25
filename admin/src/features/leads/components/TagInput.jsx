import { useId, useState } from 'react';
import Form from 'react-bootstrap/Form';
import './TagEditor.css';

const MAX_TAGS = 20;
const MAX_LENGTH = 40;

/**
 * Searchable multi-select for tags: type to filter the existing tags, press Enter (or comma) to add one, click a chip's
 * remove button to drop it. Duplicates are ignored regardless of case. `onChange(nextTags)` is synchronous.
 */
export function TagInput({ value, onChange, suggestions = [], disabled, id }) {
  const generated = useId();
  const listId = `${id ?? generated}-tags`;
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const has = (tag) => value.some((t) => t.toLowerCase() === tag.toLowerCase());
  const available = suggestions.filter((s) => !has(s));

  function add(raw) {
    const tag = raw.trim();
    if (!tag) return;
    if (tag.length > MAX_LENGTH) return setError(`Tags can be at most ${MAX_LENGTH} characters`);
    if (has(tag)) {
      setDraft('');
      return setError('');
    }
    if (value.length >= MAX_TAGS) return setError(`A lead can have at most ${MAX_TAGS} tags`);
    setError('');
    setDraft('');
    onChange([...value, suggestions.find((s) => s.toLowerCase() === tag.toLowerCase()) ?? tag]);
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault(); // Enter must not submit the whole form
      add(draft);
    } else if (event.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div className="crm-stack crm-stack--sm">
      {value.length ? (
        <ul className="crm-list crm-cluster" aria-label="Selected tags">
          {value.map((tag) => (
            <li key={tag} className="badge crm-tag">
              {tag}
              <button type="button" className="btn-close crm-tag__remove" aria-label={`Remove tag ${tag}`} disabled={disabled} onClick={() => onChange(value.filter((t) => t !== tag))} />
            </li>
          ))}
        </ul>
      ) : null}
      <Form.Control
        id={id}
        value={draft}
        disabled={disabled}
        list={listId}
        placeholder="Search or add a tag"
        aria-label="Tags"
        autoComplete="off"
        onChange={(event) => {
          const text = event.target.value;
          // Choosing a suggestion from the browser's list fills the whole tag; add it straight away.
          if (available.includes(text)) add(text);
          else setDraft(text);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => add(draft)}
      />
      <datalist id={listId}>
        {available.map((tag) => (
          <option key={tag} value={tag} />
        ))}
      </datalist>
      {error ? (
        <div className="text-danger crm-small" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
