import { useId, useRef, useState } from 'react';
import { ArrowClockwise, FileEarmark, Trash, Upload } from 'react-bootstrap-icons';
import { formatFileSize, matchesAccept } from '@/lib/utils/format';
import { Button, IconButton } from '../ui/Button';
import './FileUpload.css';

export { formatFileSize, matchesAccept };

function acceptSummary(accept = []) {
  if (!accept.length) return 'Any file type';
  const parts = accept.map((rule) => {
    if (rule === 'image/*') return 'image';
    if (rule.startsWith('.')) return rule.slice(1).toUpperCase();
    return rule;
  });
  return `${parts.join(', ')} files`;
}

function createItem(file) {
  return {
    id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
    name: file.name,
    size: file.size,
    type: file.type,
    status: 'ready',
    file,
  };
}

/**
 * Drag-and-drop / file picker with validation and status list.
 */
export function FileUpload({
  ariaLabel,
  value = [],
  onChange,
  onReject,
  onRetry,
  accept = [],
  maxSizeMb,
  maxFiles,
  disabled = false,
  className = '',
}) {
  const inputId = useId();
  const inputRef = useRef(null);
  const [rejectMessages, setRejectMessages] = useState([]);
  const [dragging, setDragging] = useState(false);

  const limits = [
    accept.length ? acceptSummary(accept) : null,
    maxSizeMb ? `up to ${maxSizeMb} MB each` : null,
    maxFiles ? `max ${maxFiles} files` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  function commit(files) {
    if (disabled || !files?.length) return;
    const rejected = [];
    const accepted = [];
    const existing = value ?? [];
    const room = maxFiles == null ? Number.POSITIVE_INFINITY : Math.max(0, maxFiles - existing.length);

    for (const file of files) {
      if (!matchesAccept(file, accept)) {
        rejected.push({ file, reason: 'This file type is not allowed' });
        continue;
      }
      if (maxSizeMb != null && file.size > maxSizeMb * 1024 * 1024) {
        rejected.push({ file, reason: `Larger than ${maxSizeMb} MB` });
        continue;
      }
      accepted.push(file);
    }

    let nextAccepted = accepted;
    if (maxFiles === 1) {
      nextAccepted = accepted.slice(0, 1);
      const next = nextAccepted.map(createItem);
      onChange?.(next);
    } else {
      const kept = nextAccepted.slice(0, room);
      const overflow = nextAccepted.slice(room);
      for (const file of overflow) {
        rejected.push({ file, reason: `Only ${maxFiles} files can be attached` });
      }
      onChange?.([...existing, ...kept.map(createItem)]);
    }

    const messages = rejected.map((entry) => `${entry.file.name} was not added: ${entry.reason}.`);
    setRejectMessages(messages);
    if (rejected.length) onReject?.(rejected);
    if (inputRef.current) inputRef.current.value = '';
  }

  function removeItem(id) {
    onChange?.((value ?? []).filter((item) => item.id !== id));
    inputRef.current?.focus();
  }

  return (
    <div className={`crm-upload ${className}`}>
      <div
        className={`crm-upload__zone ${dragging ? 'is-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          commit(Array.from(event.dataTransfer.files || []));
        }}
      >
        <Upload aria-hidden="true" />
        <div>
          <label htmlFor={inputId} className="crm-upload__label">
            {ariaLabel}
          </label>
          {limits ? (
            <p className="crm-upload__hint" id={`${inputId}-desc`}>
              {limits}
            </p>
          ) : null}
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          className="visually-hidden"
          aria-describedby={limits ? `${inputId}-desc` : undefined}
          accept={accept.join(',')}
          multiple={maxFiles !== 1}
          disabled={disabled}
          onChange={(event) => commit(Array.from(event.target.files || []))}
        />
        <Button variant="default" disabled={disabled} onClick={() => inputRef.current?.click()} tabIndex={-1}>
          Choose files
        </Button>
      </div>

      {rejectMessages.length ? (
        <div className="crm-upload__alert" role="alert">
          {rejectMessages.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      ) : null}

      {value?.length ? (
        <ul className="crm-upload__list" aria-label="Attached files">
          {value.map((item) => (
            <li key={item.id} className="crm-upload__item">
              <FileEarmark aria-hidden="true" />
              <div className="crm-grow">
                <div className="crm-upload__name">{item.name}</div>
                <div className="crm-upload__meta">
                  {formatFileSize(item.size)}
                  {item.status === 'uploading' ? ` · Uploading ${item.progress ?? 0}%` : null}
                  {item.status === 'done' ? ' · Uploaded' : null}
                  {item.status === 'error' ? ` · ${item.error || 'Upload failed'}` : null}
                </div>
              </div>
              {item.status === 'error' && onRetry ? (
                <IconButton
                  label={`Try uploading ${item.name} again`}
                  icon={<ArrowClockwise />}
                  disabled={disabled}
                  onClick={() => onRetry(item)}
                />
              ) : null}
              <IconButton
                label={`Remove ${item.name}`}
                icon={<Trash />}
                disabled={disabled}
                onClick={() => removeItem(item.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
