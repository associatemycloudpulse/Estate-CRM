import { useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { CloudArrowUp, Inbox } from 'react-bootstrap-icons';
import { Button, ErrorState, LoadingSkeleton } from '@/components/ui';
import { useDeleteAttachment, useLeadAttachments, useUploadAttachment } from '@/features/leads/hooks/useLeads';
import { downloadFile } from '@/lib/api/download';
import { formatDate, formatFileSize } from '@/lib/utils/format';
import './AttachmentsPanel.css';

export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt,.csv';
export const MAX_BYTES = 10 * 1024 * 1024;

/** Lead documents: upload (checked client-side too), authenticated download, remove. */
export function AttachmentsPanel({ leadId, canUpload, canAssign, canDelete = false, readOnly = false }) {
  const files = useLeadAttachments(leadId);
  const upload = useUploadAttachment();
  const remove = useDeleteAttachment();
  const input = useRef(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [dragging, setDragging] = useState(false);

  /** Why this file cannot be uploaded, or null. A dropped file skips the picker's type filter, so the type is checked here. */
  function problemWith(file) {
    const ext = file.name.includes('.') ? `.${file.name.split('.').pop().toLowerCase()}` : '';
    if (!ACCEPT.split(',').includes(ext)) return `"${file.name}" is not an allowed file type.`;
    if (file.size > MAX_BYTES) return `"${file.name}" is larger than ${formatFileSize(MAX_BYTES)}.`;
    if (file.size === 0) return `"${file.name}" is empty.`;
    return null;
  }

  /** Uploads one after another; a refused file does not stop the others, and every reason is shown. */
  async function addFiles(chosen) {
    setError('');
    const problems = [];
    for (const file of chosen) {
      const problem = problemWith(file);
      if (problem) problems.push(problem);
      else {
        try {
          await upload.mutateAsync({ id: leadId, file });
        } catch (err) {
          problems.push(err.message);
        }
      }
    }
    if (problems.length) setError(problems.join(' '));
  }

  function handleChange(event) {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = ''; // choosing the same file again must trigger the change again
    if (chosen.length) addFiles(chosen);
  }

  const mayUpload = canUpload && !readOnly;
  const carriesFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const dropHandlers = mayUpload
    ? {
        onDragOver: (event) => {
          if (!carriesFiles(event)) return;
          event.preventDefault();
          setDragging(true);
        },
        onDragLeave: (event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        },
        onDrop: (event) => {
          if (!carriesFiles(event)) return;
          event.preventDefault();
          setDragging(false);
          if (!upload.isPending) addFiles(Array.from(event.dataTransfer.files));
        },
      }
    : {};

  async function handleDownload(f) {
    setError('');
    setBusyId(f.id);
    try {
      await downloadFile(`/leads/${leadId}/attachments/${f.id}/download`, f.name);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemove(f) {
    setError('');
    try {
      await remove.mutateAsync({ id: leadId, attachmentId: f.id });
    } catch (err) {
      setError(err.message);
    }
  }

  let body;
  if (files.isLoading) body = <LoadingSkeleton count={2} label="Loading files" />;
  else if (files.isError) body = <ErrorState compact onRetry={() => files.refetch()} />;
  else if (!files.data.data.length) {
    // People who may upload get the drop area below instead, which says the same.
    body = mayUpload ? null : (
      <div className="crm-files__empty">
        <Inbox aria-hidden className="crm-files__empty-icon" />
        <div className="crm-files__empty-text">
          <strong>No files yet</strong>
          <span className="crm-muted">Upload agreements, ID proofs or brochures.</span>
        </div>
      </div>
    );
  }
  else {
    body = (
      <ul className="crm-files__list">
        {files.data.data.map((f) => (
          <li key={f.id} className="crm-files__row">
            <div className="crm-min-0">
              <div className="crm-strong crm-truncate">{f.name}</div>
              <div className="crm-small crm-muted">
                {formatFileSize(f.size)} · {f.uploadedByName ?? 'Unknown'} · {formatDate(f.createdAt)}
              </div>
            </div>
            <div className="crm-files__actions">
              <Button size="sm" onClick={() => handleDownload(f)} loading={busyId === f.id} aria-label={`Download ${f.name}`}>
                Download
              </Button>
              {canDelete && !readOnly && (f.isMine || canAssign) ? (
                <Button size="sm" variant="danger-outline" onClick={() => handleRemove(f)} aria-label={`Remove ${f.name}`}>
                  Remove
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={`crm-stack crm-files${dragging ? ' is-dragging' : ''}`} {...dropHandlers}>
      {mayUpload ? (
        <div className="crm-files__bar">
          <Form.Control
            ref={input}
            type="file"
            multiple
            accept={ACCEPT}
            className="crm-hidden"
            onChange={handleChange}
            aria-label="Choose a file to upload"
          />
          <div className="crm-files__hint">PDF, images, Word, Excel, text or CSV. Up to 10 MB.</div>
          <Button onClick={() => input.current?.click()} loading={upload.isPending}>
            Upload file
          </Button>
        </div>
      ) : null}
      {error ? (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      ) : null}
      {body}
      {mayUpload && !files.isLoading && !files.isError ? (
        // A mouse shortcut; the "Upload file" button above is the one for keyboards and screen readers.
        <button type="button" className="crm-files__drop" tabIndex={-1} aria-hidden="true" disabled={upload.isPending} onClick={() => input.current?.click()}>
          <CloudArrowUp className="crm-files__drop-icon" />
          <span className="crm-files__drop-text">
            {files.data.data.length ? null : <strong>No files yet</strong>}
            <span>
              {upload.isPending ? 'Uploading…' : dragging ? 'Drop to upload' : <>Drag and drop {files.data.data.length ? 'more files ' : 'files '}here, or <u>browse</u></>}
            </span>
          </span>
        </button>
      ) : null}
    </div>
  );
}
