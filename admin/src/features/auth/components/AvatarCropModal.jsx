import { useEffect, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';
import { Modal } from '@/components/ui';
import { OUTPUT_PX, ZOOM_MAX, ZOOM_MIN, centerOffset, clampOffset, coverScale, cropRect, cropToBlob, zoomAroundCenter } from '@/lib/ui/avatarCrop';
import './AvatarCropModal.css';

/** Size of the crop window in CSS pixels. Small enough for a 320px phone screen inside a dialog. */
export const VIEW = 260;
const NUDGE = 12;

/**
 * Square crop for a profile photo. The person drags the picture (or uses the arrow keys) and zooms with the slider;
 * the circle shows how it will look as an avatar. "Use photo" crops to a 512 px square and hands the blob to `onApply`.
 * Mount only while a file is chosen.
 */
export function AvatarCropModal({ file, onClose, onApply }) {
  const [image, setImage] = useState(null); // the loaded <img>
  const [loadError, setLoadError] = useState('');
  const [zoom, setZoom] = useState(ZOOM_MIN);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const drag = useRef(null);

  // Load the chosen file. The blob URL is created and released inside one effect, so it never leaks.
  // The cancelled flag matters: React runs effects twice in development (and may re-run them), and the first run's picture
  // is torn down before it finishes loading. Its late "error" or "load" must not touch the screen.
  useEffect(() => {
    let cancelled = false;
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const scale = coverScale(img.naturalWidth, img.naturalHeight, VIEW);
      setUrl(objectUrl);
      setImage(img);
      setOffset(centerOffset(img.naturalWidth, img.naturalHeight, scale, VIEW));
    };
    img.onerror = () => {
      if (!cancelled) setLoadError('This file could not be read as an image. Choose a PNG, JPG or WebP photo.');
    };
    img.src = objectUrl;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  const iw = image?.naturalWidth ?? 1;
  const ih = image?.naturalHeight ?? 1;
  const base = coverScale(iw, ih, VIEW);
  const scale = base * zoom;

  function onPointerDown(event) {
    if (!image) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  }

  function onPointerMove(event) {
    if (!drag.current) return;
    setOffset(clampOffset(drag.current.ox + event.clientX - drag.current.x, drag.current.oy + event.clientY - drag.current.y, iw, ih, scale, VIEW));
  }

  function endDrag() {
    drag.current = null;
  }

  function onKeyDown(event) {
    // The arrows move the photo the same way dragging does: Right pushes the picture to the right.
    const step = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] }[event.key];
    if (!step || !image) return;
    event.preventDefault();
    setOffset((o) => clampOffset(o.x + step[0], o.y + step[1], iw, ih, scale, VIEW));
  }

  function changeZoom(next) {
    const newScale = base * next;
    setOffset((o) => zoomAroundCenter({ ox: o.x, oy: o.y, oldScale: scale, newScale, iw, ih, view: VIEW }));
    setZoom(next);
  }

  async function handleApply() {
    if (!image) return;
    setError('');
    try {
      const blob = await cropToBlob({ image, rect: cropRect({ ox: offset.x, oy: offset.y, scale, view: VIEW }), output: OUTPUT_PX });
      await onApply(blob);
    } catch (err) {
      setError(err?.message || 'Could not save the photo. Try again.');
    }
  }

  return (
    <Modal open title="Crop your photo" description="Drag the photo into place. The circle shows how it will look." onClose={onClose} onSubmit={handleApply} submitText="Use photo" submitDisabled={!image}>
      {loadError ? (
        <div className="alert alert-danger" role="alert">
          {loadError}
        </div>
      ) : (
        <div className="crm-crop">
          <div
            className="crm-crop__viewport"
            role="img"
            aria-label="Photo crop area. Drag, or use the arrow keys, to move the photo."
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKeyDown}
          >
            {image ? (
              <img
                className="crm-crop__img"
                src={url}
                alt=""
                draggable={false}
                style={{ '--crop-x': `${offset.x}px`, '--crop-y': `${offset.y}px`, '--crop-w': `${iw * scale}px`, '--crop-h': `${ih * scale}px` }}
              />
            ) : (
              <span className="crm-crop__loading">Loading…</span>
            )}
            <span className="crm-crop__ring" aria-hidden="true" />
          </div>
          <Form.Label htmlFor="crm-crop-zoom" className="crm-crop__zoom-label">
            Zoom
          </Form.Label>
          <Form.Range id="crm-crop-zoom" min={ZOOM_MIN} max={ZOOM_MAX} step={0.01} value={zoom} disabled={!image} onChange={(e) => changeZoom(Number(e.target.value))} aria-valuetext={`${Math.round(zoom * 100)} percent`} />
        </div>
      )}
      {error ? (
        <div className="alert alert-danger crm-flush" role="alert">
          {error}
        </div>
      ) : null}
    </Modal>
  );
}
