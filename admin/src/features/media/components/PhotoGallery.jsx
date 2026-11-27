import { useEffect, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Images } from 'react-bootstrap-icons';
import { Button, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { mediaApi } from '@/features/media/api/media.api';
import { usePhotos, useRemovePhoto, useSetCover, useUploadPhoto } from '@/features/media/hooks/useMedia';
import { formatFileSize, matchesAccept } from '@/lib/utils/format';
import './PhotoGallery.css';

export const PHOTO_ACCEPT = '.png,.jpg,.jpeg,.webp';
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTOS = 20; // the server's limit for one project or property

/**
 * One photo. The file route needs the access token, so the image is fetched with it and shown from a
 * temporary object URL (revoked when the photo goes away) instead of a plain <img src> to the API.
 */
function Photo({ kind, ownerId, photo }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url = null;
    let cancelled = false;
    mediaApi
      .fileBlob(kind, ownerId, photo.id)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [kind, ownerId, photo.id]);

  if (failed) return <div className="crm-gallery__frame crm-center-all crm-small crm-muted">Could not load</div>;
  if (!src) return <div className="crm-gallery__frame" aria-busy="true" />;
  return (
    <div className="crm-gallery__frame">
      <img className="crm-gallery__img" src={src} alt={photo.caption || photo.name} />
    </div>
  );
}

/** Photos of a project or property: upload (checked client-side too), choose the cover, remove. */
export function PhotoGallery({ kind, ownerId, canManage, readOnly = false }) {
  const photos = usePhotos(kind, ownerId);
  const upload = useUploadPhoto();
  const setCover = useSetCover();
  const remove = useRemovePhoto();
  const input = useRef(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  async function run(action) {
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    }
  }

  /** Uploads the photos one after another. A file that cannot be taken is named; the others still go. */
  async function addFiles(files) {
    if (!files.length || upload.isPending) return;
    setError('');
    const refused = [];
    let room = MAX_PHOTOS - (photos.data?.data.length ?? 0);
    for (const file of files) {
      if (!matchesAccept(file, PHOTO_ACCEPT.split(','))) refused.push(`"${file.name}" is not a PNG, JPG or WebP photo.`);
      else if (file.size === 0) refused.push(`"${file.name}" is empty.`);
      else if (file.size > MAX_PHOTO_BYTES) refused.push(`"${file.name}" is larger than ${formatFileSize(MAX_PHOTO_BYTES)}.`);
      else if (room <= 0) refused.push(`"${file.name}" was not added: ${MAX_PHOTOS} photos at most.`);
      else {
        try {
          await upload.mutateAsync({ kind, id: ownerId, file });
          room -= 1;
        } catch (err) {
          refused.push(err.message);
        }
      }
      setError(refused.join(' '));
    }
  }

  function handleChange(event) {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    return addFiles(files);
  }

  const canEdit = canManage && !readOnly;
  const carriesFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  const dropHandlers = canEdit
    ? {
        onDragOver: (event) => {
          if (!carriesFiles(event)) return;
          event.preventDefault(); // otherwise the browser opens the file instead
          setDragging(true);
        },
        onDragLeave: (event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        },
        onDrop: (event) => {
          if (!carriesFiles(event)) return;
          event.preventDefault();
          setDragging(false);
          addFiles([...event.dataTransfer.files]);
        },
      }
    : {};

  let body;
  if (photos.isLoading) body = <LoadingSkeleton count={2} label="Loading photos" />;
  else if (photos.isError) body = <ErrorState compact onRetry={() => photos.refetch()} />;
  else if (!photos.data.data.length) body = canEdit ? null : <EmptyState compact title="No photos yet" />;
  else {
    body = (
      <ul className="crm-gallery crm-list">
        {photos.data.data.map((p) => (
          <li key={p.id} className="crm-gallery__item">
            <div className="crm-relative">
              <Photo kind={kind} ownerId={ownerId} photo={p} />
              {p.isCover ? (
                <span className="crm-gallery__badge">
                  <StatusBadge tone="info" dot={false}>
                    Cover
                  </StatusBadge>
                </span>
              ) : null}
            </div>
            {canManage && !readOnly ? (
              <div className="crm-gallery__actions">
                {!p.isCover ? (
                  <Button size="sm" onClick={() => run(() => setCover.mutateAsync({ kind, id: ownerId, mediaId: p.id }))} aria-label={`Make ${p.name} the cover`}>
                    Make cover
                  </Button>
                ) : null}
                <Button size="sm" variant="danger-outline" onClick={() => run(() => remove.mutateAsync({ kind, id: ownerId, mediaId: p.id }))} aria-label={`Remove ${p.name}`}>
                  Remove
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    );
  }

  const empty = photos.data?.data.length === 0;

  return (
    <div className="crm-stack" {...dropHandlers}>
      {canEdit ? (
        <div className={`crm-dropzone${dragging ? ' is-dragging' : ''}`}>
          <Form.Control ref={input} type="file" multiple accept={PHOTO_ACCEPT} className="crm-hidden" onChange={handleChange} aria-label="Choose a photo to upload" />
          <Images className="crm-dropzone__icon" aria-hidden="true" />
          <div className="crm-dropzone__text">
            {empty ? <strong>No photos yet</strong> : null}
            <span>{dragging ? 'Drop the photos to add them' : 'Drag and drop photos here, or'}</span>
          </div>
          <Button variant="primary" onClick={() => input.current?.click()} loading={upload.isPending}>
            Add photo
          </Button>
          <div className="crm-hint">PNG, JPG or WebP. Up to 5 MB each, {MAX_PHOTOS} photos at most. The first photo becomes the cover.</div>
        </div>
      ) : null}
      {error ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {error}
        </div>
      ) : null}
      {body}
    </div>
  );
}
