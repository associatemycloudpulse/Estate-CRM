import { useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Inbox } from 'react-bootstrap-icons';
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

  async function handleChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (file.size > MAX_BYTES) {
      setError(`"${file.name}" is larger than ${formatFileSize(MAX_BYTES)}.`);
      return;
    }
    if (file.size === 0) {
      setError(`"${file.name}" is empty.`);
      return;
    }
    try {
      await upload.mutateAsync({ id: leadId, file });
    } catch (err) {
      setError(err.message);
    }
  }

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
    body = (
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
    <div className="crm-stack crm-files">
      {canUpload && !readOnly ? (
        <div className="crm-files__bar">
          <Form.Control
            ref={input}
            type="file"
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
    </div>
  );
}
