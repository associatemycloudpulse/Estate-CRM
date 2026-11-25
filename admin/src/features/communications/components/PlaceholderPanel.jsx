import { useState } from 'react';
import { Check2, Clipboard, PlusLg } from 'react-bootstrap-icons';
import { FROM_RECORDS, PLACEHOLDER_GROUPS, PLACEHOLDER_LABELS } from '@/features/communications/placeholders';
import './TemplateFormModal.css';

/**
 * Variable picker. Each supported {{variable}} is a chip: clicking it calls `onInsert('{{key}}')` (the form puts it at the
 * cursor in the message); the separate clipboard button copies the same text. `unknown` lists variables typed in the
 * message that are not supported, so the author sees the problem before saving.
 */
export function PlaceholderPanel({ onInsert, unknown = [], disabled = false }) {
  const [copied, setCopied] = useState('');

  async function copy(token) {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(token);
      setTimeout(() => setCopied((now) => (now === token ? '' : now)), 1500);
    } catch {
      setCopied(''); // clipboard blocked: inserting with a click still works
    }
  }

  return (
    <section className="crm-ph" aria-label="Placeholders">
      <div className="crm-ph__head">
        <h3 className="crm-ph__title">Available Placeholders</h3>
        <p className="crm-small crm-muted crm-flush">Click any variable to insert it at the cursor position in your message.</p>
      </div>
      <div className="crm-ph__groups">
        {PLACEHOLDER_GROUPS.map((group) => (
          <div key={group.id} className="crm-ph__group">
            <div className="crm-ph__label">{group.label}</div>
            <ul className="crm-ph__chips">
              {group.keys.map((key) => {
                const token = `{{${key}}}`;
                const fromRecord = FROM_RECORDS.includes(key);
                return (
                  <li key={key} className="crm-ph__chip">
                    <button
                      type="button"
                      className="crm-ph__insert"
                      disabled={disabled}
                      onClick={() => onInsert(token)}
                      title={`${PLACEHOLDER_LABELS[key]}${fromRecord ? " (from the lead's related records)" : ''}`}
                      aria-label={`Insert ${token}`}
                    >
                      <PlusLg aria-hidden className="crm-ph__plus" />
                      <span className="crm-ph__token">{token}</span>
                    </button>
                    <button type="button" className="crm-ph__copy" onClick={() => copy(token)} aria-label={`Copy ${token}`} title="Copy variable">
                      {copied === token ? <Check2 aria-hidden /> : <Clipboard aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <p className="crm-small crm-muted crm-ph__note">
        Visit, booking and payment variables are populated from the lead’s related records. If a required record is unavailable, message sending is skipped.
      </p>
      {unknown.length ? (
        <div className="alert alert-warning crm-alert-tight crm-small crm-flush" role="alert">
          Unknown placeholder{unknown.length === 1 ? '' : 's'}: {unknown.map((u) => `{{${u}}}`).join(', ')}. {unknown.length === 1 ? 'It is' : 'They are'} left exactly as typed and will not be accepted when you save.
        </div>
      ) : null}
    </section>
  );
}
