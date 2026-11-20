import { useRef, useState } from 'react';
import { FileEarmarkPdf, Trash, Upload } from 'react-bootstrap-icons';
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
  id_proof: { title: 'ID proof', hint: 'Sensitive. Only people with access to sensitive files can see these. PDF or image, up to 10 MB.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'], sensitive: true },
  agreement: { title: 'Agreement', hint: 'Sensitive. Only people with access to sensitive files can see these. PDF, up to 10 MB.', accept: '.pdf,application/pdf', allowed: ['pdf'], sensitive: true },
  receipt_proof: { title: 'Payment proof', hint: 'Bank slip or screenshot of the payment. PDF or image, up to 10 MB.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] },
  booking_document: { title: 'Documents', hint: 'Agreement, ID or payment proof. PDF, PNG, JPG or WebP, up to 10 MB each.', accept: '.pdf,.png,.jpg,.jpeg,.webp', allowed: ['pdf', 'png', 'jpg', 'jpeg', 'webp'] },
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
 * remove. `projectId` is the owner's id. The server checks the real file content.
 */
export function ProjectDocuments({ projectId, kind, canManage, readOnly = false, owner }) {
  const meta = KINDS[kind];
  const input = useRef(null);
  const list = useDocuments(projectId, kind, owner);
  const upload = useUploadDocument();
  const remove = useRemoveDocument();
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(null);

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    setError('');
    if (!file) return;
    const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
    if (!meta.allowed.includes(ext)) return setError(`"${file.name}" is not allowed. Allowed: ${meta.allowed.join(', ')}.`);
    if (file.size === 0) return setError(`"${file.name}" is empty.`);
    if (file.size > MAX_DOCUMENT_BYTES) return setError(`"${file.name}" is larger than ${formatFileSize(MAX_DOCUMENT_BYTES)}.`);
    try {
      await upload.mutateAsync({ id: projectId, kind, file, owner });
    } catch (err) {
      setError(err.message);
    }
  }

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
  else if (!items.length) body = <EmptyState compact title={`No ${meta.title.toLowerCase()} yet`} description={canManage && !readOnly ? meta.hint : undefined} />;
  else {
    body = (
      <ul className="crm-docs__list" aria-label={meta.title}>
        {items.map((d) => (
          <li key={d.id} className="crm-docs__row">
            <span className="crm-docs__name">
              <FileEarmarkPdf aria-hidden />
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
    <div className="crm-stack crm-docs">
      <div className="crm-cluster crm-cluster--between">
        <h3 className="crm-card-title crm-flush">
          {meta.title}
          {meta.sensitive ? <span className="crm-small crm-muted"> · sensitive</span> : null}
        </h3>
        {canManage && !readOnly ? (
          <>
            <input ref={input} type="file" accept={meta.accept} className="visually-hidden" aria-label={`Upload ${meta.title.toLowerCase()}`} onChange={handleFile} />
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
