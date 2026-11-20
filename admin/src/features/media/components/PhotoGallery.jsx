import { useEffect, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Button, EmptyState, ErrorState, LoadingSkeleton, StatusBadge } from '@/components/ui';
import { mediaApi } from '@/features/media/api/media.api';
import { usePhotos, useRemovePhoto, useSetCover, useUploadPhoto } from '@/features/media/hooks/useMedia';
import { formatFileSize } from '@/lib/utils/format';
import './PhotoGallery.css';

export const PHOTO_ACCEPT = '.png,.jpg,.jpeg,.webp';
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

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

  async function run(action) {
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size === 0) return setError(`"${file.name}" is empty.`);
    if (file.size > MAX_PHOTO_BYTES) return setError(`"${file.name}" is larger than ${formatFileSize(MAX_PHOTO_BYTES)}.`);
    return run(() => upload.mutateAsync({ kind, id: ownerId, file }));
  }

  let body;
  if (photos.isLoading) body = <LoadingSkeleton count={2} label="Loading photos" />;
  else if (photos.isError) body = <ErrorState compact onRetry={() => photos.refetch()} />;
  else if (!photos.data.data.length) body = <EmptyState compact title="No photos yet" description="The first photo you add becomes the cover." />;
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

  return (
    <div className="crm-stack">
      {canManage && !readOnly ? (
        <div>
          <Form.Control ref={input} type="file" accept={PHOTO_ACCEPT} className="crm-hidden" onChange={handleChange} aria-label="Choose a photo to upload" />
          <Button onClick={() => input.current?.click()} loading={upload.isPending}>
            Add photo
          </Button>
          <div className="crm-hint">PNG, JPG or WebP. Up to 5 MB, 20 photos at most.</div>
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
