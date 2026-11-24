import { useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { FileEarmark, Paperclip, Upload, X } from 'react-bootstrap-icons';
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
 * Files to send with a message, picked from the lead's own file list (or uploaded there first). The server sends the
 * stored file itself, so what is attached is exactly what is on the lead.
 */
export function AttachPicker({ leadId, value, onChange, channel = 'email', compact = false }) {
  const max = MAX_FILES_BY_CHANNEL[channel] ?? MAX_FILES;
  const permissions = useAuthStore((s) => s.permissions);
  const files = useLeadAttachments(leadId);
  const upload = useUploadAttachment();
  const input = useRef(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState(false);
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
      setPicking(true);
    } catch (err) {
      setError(err.message);
    }
  }

  const chosen = value.length;
  const canUpload = can(permissions, 'lead:update');
  const hint = channel === 'whatsapp' ? 'Only one file, sent with your message as its caption' : `You can attach up to ${max} files, 10 MB in total`;
  const selected = list.filter((f) => value.includes(f.id));
  const showList = !compact || picking || chosen > 0;

  function openAttach() {
    if (!list.length && canUpload) {
      input.current?.click();
      return;
    }
    setPicking((open) => !open);
  }

  const uploadControl = canUpload ? (
    <>
      <input ref={input} type="file" accept={ACCEPT} hidden onChange={handleFile} aria-label="Upload a file to attach" />
      {compact ? null : (
        <Button size="sm" className="crm-attach__upload" icon={<Upload aria-hidden />} onClick={() => input.current?.click()} loading={upload.isPending}>
          Upload a file
        </Button>
      )}
    </>
  ) : null;

  if (compact) {
    const attachTitle = !list.length
      ? 'Upload a file to this lead'
      : picking
        ? 'Hide files'
        : channel === 'whatsapp'
          ? 'Choose one file (sent as the message caption)'
          : `Choose up to ${max} files`;
    const caption = !list.length
      ? 'No files on this lead yet'
      : channel === 'whatsapp'
        ? '1 file max'
        : `Up to ${max} files · 10 MB`;

    return (
      <fieldset className="crm-attach crm-attach--compact">
        <legend className="visually-hidden">Attachments</legend>
        <span className="visually-hidden">{hint}</span>

        <div className="crm-attach__toolbar">
          {canUpload ? uploadControl : null}
          <Button
            size="sm"
            variant="link"
            className={`crm-attach__upload${picking ? ' is-open' : ''}${chosen ? ' has-files' : ''}`}
            icon={<Paperclip aria-hidden />}
            onClick={openAttach}
            loading={upload.isPending}
            aria-expanded={list.length ? picking : undefined}
            title={attachTitle}
          >
            Attach{chosen ? ` · ${chosen}` : ''}
          </Button>
          {selected.map((f) => (
            <button
              key={f.id}
              type="button"
              className="crm-attach__chip"
              onClick={() => toggle(f.id)}
              title={`Remove ${f.name}`}
            >
              <FileEarmark aria-hidden />
              <span className="crm-attach__chip-name">{f.name}</span>
              <X aria-hidden />
              <span className="visually-hidden">Remove {f.name}</span>
            </button>
          ))}
        </div>

        {!chosen && !picking ? <p className="crm-attach__caption">{caption}</p> : null}

        {showList && list.length ? (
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
        ) : null}

        {showList && list.length && canUpload ? (
          <button type="button" className="crm-attach__add-more" onClick={() => input.current?.click()} disabled={upload.isPending}>
            <Upload aria-hidden /> Upload another
          </button>
        ) : null}

        {error ? (
          <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
            {error}
          </div>
        ) : null}
      </fieldset>
    );
  }

  return (
    <fieldset className="crm-attach">
      <legend className="visually-hidden">Attachments</legend>
      <div className="crm-attach__head">
        <div className="crm-attach__title">
          <Paperclip aria-hidden className="crm-attach__icon" />
          <div className="crm-attach__titles">
            <span className="crm-strong">Attachments</span>
            <span className="crm-small crm-muted">{hint}</span>
          </div>
        </div>
        <div className="crm-attach__tools">
          {uploadControl}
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
