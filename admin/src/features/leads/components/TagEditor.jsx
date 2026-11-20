import { useId, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Button } from '@/components/ui';
import './TagEditor.css';

/** Chips with remove buttons plus an add field (with suggestions). `onChange(nextTags)` returns a promise. */
export function TagEditor({ tags, suggestions = [], editable, onChange }) {
  const listId = useId();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function commit(next) {
    setBusy(true);
    setError('');
    try {
      await onChange(next);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdd(event) {
    event.preventDefault();
    const tag = draft.trim();
    if (!tag) return;
    if (tag.length > 40) {
      setError('Tags can be at most 40 characters');
      return;
    }
    if (tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      setDraft('');
      return;
    }
    if (tags.length >= 20) {
      setError('A lead can have at most 20 tags');
      return;
    }
    await commit([...tags, tag]);
    setDraft('');
  }

  return (
    <div className="crm-stack crm-stack--sm">
      {tags.length === 0 ? <span className="crm-muted">No tags</span> : null}
      <ul className="crm-list crm-cluster" aria-label="Tags">
        {tags.map((tag) => (
          <li key={tag} className="badge crm-tag">
            {tag}
            {editable ? (
              <button
                type="button"
                className="btn-close crm-tag__remove"
                aria-label={`Remove tag ${tag}`}
                disabled={busy}
                onClick={() => commit(tags.filter((t) => t !== tag))}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <Form onSubmit={handleAdd} className="crm-cluster crm-cluster--nowrap" noValidate>
          <Form.Control
            size="sm"
            aria-label="Add a tag"
            placeholder="Add a tag"
            list={listId}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setError('');
            }}
            disabled={busy}
          />
          <datalist id={listId}>
            {suggestions
              .filter((s) => !tags.includes(s))
              .map((s) => (
                <option key={s} value={s} />
              ))}
          </datalist>
          <Button type="submit" variant="primary" loading={busy} disabled={!draft.trim()}>
            Add
          </Button>
        </Form>
      ) : null}
      {error ? (
        <div className="crm-small crm-danger" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
