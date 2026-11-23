import { useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FileEarmark, Folder, Paperclip, Upload } from 'react-bootstrap-icons';
import { Button } from '@/components/ui';
import { ACCEPT, MAX_BYTES } from '@/features/leads/components/AttachmentsPanel';
import { useLeadAttachments, useUploadAttachment } from '@/features/leads/hooks/useLeads';
import { can } from '@/lib/permissions/can';
import { formatFileSize } from '@/lib/utils/format';
import { useAuthStore } from '@/store/auth.store';
import './AttachPicker.css';

export const MAX_FILES = 5;
/** WhatsApp sends one file per message. */
export const MAX_FILES_BY_CHANNEL = { email: 5, whatsapp: 1 };

/**
 * Files to send with an email, picked from the lead's own file list (or uploaded there first). The server sends the
 * stored file itself, so what is attached is exactly what is on the lead.
 */
export function AttachPicker({ leadId, value, onChange, channel = 'email', compact = false }) {
  const max = MAX_FILES_BY_CHANNEL[channel] ?? MAX_FILES;
  const permissions = useAuthStore((s) => s.permissions);
  const files = useLeadAttachments(leadId);
  const upload = useUploadAttachment();
  const input = useRef(null);
  const [error, setError] = useState('');
  const list = files.data?.data ?? [];
  if (files.isError) return null; // no permission to see the lead's files: nothing to offer

  const toggle = (id) => {
    if (value.includes(id)) return onChange(value.filter((v) => v !== id));
    if (max === 1) return onChange([id]); // one file per message: choosing another replaces it
    if (value.length >= max) return setError(`At most ${max} files can be sent with one email.`);
    setError('');
    onChange([...value, id]);
  };

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (file.size === 0 || file.size > MAX_BYTES) return setError(`"${file.name}" must be between 1 byte and ${formatFileSize(MAX_BYTES)}.`);
    try {
      const res = await upload.mutateAsync({ id: leadId, file });
      if (res?.data?.id) onChange(max === 1 ? [res.data.id] : value.length < max ? [...value, res.data.id] : value);
    } catch (err) {
      setError(err.message);
    }
  }

  const chosen = value.length;
  const hint = channel === 'whatsapp' ? 'Only one file, sent with your message as its caption' : `You can attach up to ${max} files, 10 MB in total`;

  return (
    <fieldset className={`crm-attach${compact ? ' crm-attach--compact' : ''}`}>
      <legend className="visually-hidden">Attachments</legend>
      <div className="crm-attach__head">
        {compact ? (
          <span className="visually-hidden">{hint}</span>
        ) : (
          <div className="crm-attach__title">
            <Paperclip aria-hidden className="crm-attach__icon" />
            <div className="crm-attach__titles">
              <span className="crm-strong">Attachments</span>
              <span className="crm-small crm-muted">{hint}</span>
            </div>
          </div>
        )}
        <div className="crm-attach__tools">
          {can(permissions, 'lead:update') ? (
            <>
              <input ref={input} type="file" accept={ACCEPT} hidden onChange={handleFile} aria-label="Upload a file to attach" />
              <Button size="sm" className="crm-attach__upload" icon={compact ? <Paperclip aria-hidden /> : <Upload aria-hidden />} onClick={() => input.current?.click()} loading={upload.isPending}>
                {compact ? 'Attach' : 'Upload a file'}
              </Button>
            </>
          ) : null}
          {compact ? (
            <span className="crm-attach__chip" title={hint}>
              <Folder aria-hidden /> Lead files ({list.length})
            </span>
          ) : null}
          {chosen ? (
            <span className="crm-attach__count" aria-live="polite">
              {chosen} of {max} selected
            </span>
          ) : null}
        </div>
      </div>
      {list.length ? (
        <ul className="crm-attach__list">
          {list.map((f) => {
            const on = value.includes(f.id);
            return (
              <li key={f.id} className={`crm-attach__item ${on ? 'is-selected' : ''}`}>
                <Form.Check
                  type={max === 1 ? 'radio' : 'checkbox'}
                  name="attach-choice"
                  id={`attach-${f.id}`}
                  className="crm-attach__check"
                  label={
                    <span className="crm-attach__file">
                      <FileEarmark aria-hidden className="crm-attach__file-icon" />
                      <span className="crm-attach__name">{f.name}</span>
                      <span className="crm-attach__size">{formatFileSize(f.size)}</span>
                    </span>
                  }
                  aria-label={`${f.name} (${formatFileSize(f.size)})`}
                  checked={on}
                  onChange={() => toggle(f.id)}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="crm-attach__empty">
          <FileEarmark aria-hidden />
          <span>This lead has no files yet.</span>
        </div>
      )}
      {error ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {error}
        </div>
      ) : null}
    </fieldset>
  );
}
