import { useRef, useState } from 'react';
import { CloudArrowUp, FileEarmarkImage, FileEarmarkPdf, LockFill, Trash, Upload } from 'react-bootstrap-icons';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui';
import { documentsApi } from '@/features/media/api/media.api';
import { useDocuments, useRemoveDocument, useUploadDocument } from '@/features/media/hooks/useMedia';
import { formatDate, formatFileSize } from '@/lib/utils/format';
import './ProjectDocuments.css';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const KINDS = {
  brochure: { title: 'Brochure', hint: 'PDF, up to 10 MB. Up to 5 files.', accept: '.pdf,application/pdf', allowed: ['pdf'] },
  floor_plan: { title: 'Floor plans', hint: 'PDF, PNG, JPG or WebP, up to 10 MB each.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] },
  attachment: { title: 'Files', hint: 'PDF, PNG, JPG or WebP, up to 10 MB each.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] },
  id_proof: { title: 'ID proof', hint: 'PDF or image, up to 10 MB.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'], sensitive: true },
  agreement: { title: 'Agreement', hint: 'PDF, up to 10 MB.', accept: '.pdf,application/pdf', allowed: ['pdf'], sensitive: true },
  receipt_proof: { title: 'Payment proof', hint: 'Bank slip or screenshot of the payment. PDF or image, up to 10 MB.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] },
  booking_document: { title: 'Documents', heading: 'Booking papers', hint: 'Agreement, ID or payment proof. PDF, PNG, JPG or WebP, up to 10 MB each.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] },
};

const OWNER_WORD = { bookings: 'booking', customers: 'customer', 'site-visits': 'site visit', payments: 'payment' };

/** Opens a protected file: it needs the access token, so it is fetched as a blob and shown in a new tab. */
async function openFile(projectId, doc, owner) {
  const blob = await documentsApi.fileBlob(...(owner ? [projectId, doc.id, owner] : [projectId, doc.id]));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.download = doc.mimeType === 'application/pdf' ? '' : doc.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * One list of documents (a project's brochure or floor plans, or a booking's papers when `owner="bookings"`) with upload and
 * remove. Files can be dragged onto the block or chosen, several at a time. `projectId` is the owner's id. The server checks
 * the real file content.
 */
export function ProjectDocuments({ projectId, kind, canManage, readOnly = false, owner }) {
  const meta = KINDS[kind];
  const input = useRef(null);
  const list = useDocuments(projectId, kind, owner);
  const upload = useUploadDocument();
  const remove = useRemoveDocument();
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(null);
  const [dragging, setDragging] = useState(false);
  const canUpload = canManage && !readOnly;

  /** Why this file cannot be uploaded, or null. */
  function problemWith(file) {
    const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
    if (!meta.allowed.includes(ext)) return `"${file.name}" is not allowed. Allowed: ${meta.allowed.join(', ')}.`;
    if (file.size === 0) return `"${file.name}" is empty.`;
    if (file.size > MAX_DOCUMENT_BYTES) return `"${file.name}" is larger than ${formatFileSize(MAX_DOCUMENT_BYTES)}.`;
    return null;
  }

  /** Uploads one after another; a refused file does not stop the others, and every reason is shown. */
  async function addFiles(files) {
    setError('');
    const problems = [];
    for (const file of files) {
      const problem = problemWith(file);
      if (problem) problems.push(problem);
      else {
        try {
          await upload.mutateAsync({ id: projectId, kind, file, owner });
        } catch (err) {
          problems.push(err.message);
        }
      }
    }
    if (problems.length) setError(problems.join(' '));
  }

  function handleFile(event) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ''; // choosing the same file again must trigger the change again
    if (files.length) addFiles(files);
  }

  const carriesFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const dropHandlers = canUpload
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

  async function handleRemove() {
    try {
      await remove.mutateAsync({ id: projectId, kind, mediaId: removing.id, owner });
    } catch (err) {
      setError(err.message);
    }
    setRemoving(null);
  }

  const items = list.data?.data ?? [];
  let body;
  if (list.isLoading) body = <LoadingSkeleton count={1} label={`Loading ${meta.title.toLowerCase()}`} />;
  else if (list.isError) body = <ErrorState compact onRetry={() => list.refetch()} />;
  else if (!items.length) body = canUpload ? null : <EmptyState compact title={`No ${meta.title.toLowerCase()} yet`} />;
  else {
    body = (
      <ul className="crm-docs__list" aria-label={meta.title}>
        {items.map((d) => (
          <li key={d.id} className="crm-docs__row">
            <span className="crm-docs__name">
              <span className="crm-docs__icon">{d.mimeType?.startsWith('image/') ? <FileEarmarkImage aria-hidden /> : <FileEarmarkPdf aria-hidden />}</span>
              <button type="button" className="btn btn-link p-0 text-start" onClick={() => openFile(projectId, d, owner).catch((err) => setError(err.message))}>
                {d.name}
              </button>
            </span>
            <span className="crm-docs__meta">
              <span>{formatFileSize(d.size)}</span>
              <span>{formatDate(d.createdAt)}</span>
            </span>
            {canManage && !readOnly ? <Button size="sm" variant="link" aria-label={`Remove ${d.name}`} icon={<Trash />} onClick={() => setRemoving(d)} /> : null}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className={`crm-docs${dragging ? ' is-dragging' : ''}`} {...dropHandlers}>
      <div className="crm-docs__head">
        <h3 className="crm-docs__title">
          {meta.heading ?? meta.title}
          {meta.sensitive ? (
            <span className="crm-docs__lock" title="Only people with access to sensitive files can see these.">
              <LockFill aria-hidden /> Sensitive
            </span>
          ) : null}
          {items.length ? <span className="crm-docs__count">{items.length}</span> : null}
        </h3>
        {canUpload ? (
          <>
            <input ref={input} type="file" multiple accept={meta.accept} className="visually-hidden" aria-label={`Upload ${meta.title.toLowerCase()}`} onChange={handleFile} />
            <Button size="sm" icon={<Upload />} loading={upload.isPending} onClick={() => input.current?.click()}>
              Upload
            </Button>
          </>
        ) : null}
      </div>
      {error ? (
        <div className="alert alert-danger crm-alert-tight crm-flush" role="alert">
          {error}
        </div>
      ) : null}
      {body}
      {canUpload && !list.isLoading && !list.isError ? (
        // A mouse shortcut; the "Upload" button above is the one for keyboards and screen readers.
        <button type="button" className={`crm-docs__drop${items.length ? ' crm-docs__drop--slim' : ''}`} tabIndex={-1} aria-hidden="true" disabled={upload.isPending} onClick={() => input.current?.click()}>
          <CloudArrowUp className="crm-docs__drop-icon" />
          <span className="crm-docs__drop-text">
            {items.length ? null : <strong>{`No ${meta.title.toLowerCase()} yet`}</strong>}
            <span>
              {upload.isPending ? 'Uploading…' : dragging ? 'Drop to upload' : <>Drag and drop {items.length ? 'more ' : ''}here, or <u>browse</u></>}
            </span>
            {items.length ? null : <small>{meta.hint}</small>}
          </span>
        </button>
      ) : null}
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? 'file'}?`}
        description={`The file is removed from this ${OWNER_WORD[owner] ?? 'project'}. It is erased from storage after the retention period.`}
        confirmText="Remove"
        onClose={() => setRemoving(null)}
        onConfirm={handleRemove}
      />
    </div>
  );
}
