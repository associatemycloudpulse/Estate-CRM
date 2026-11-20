// Geometry for the square profile-photo cropper. Kept as plain functions so the maths can be tested without a browser.
//
// Picture: iw x ih pixels. Window: a `view` x `view` square. The picture is shown at `scale` (its pixels per screen
// pixel) with its top-left corner at (ox, oy) relative to the window. The picture must always cover the window, so
// the offsets are clamped between `view - displayed size` and 0.

export const OUTPUT_PX = 512;
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;

/** Smallest scale at which the picture still covers the whole window (zoom 1). */
export const coverScale = (iw, ih, view) => Math.max(view / iw, view / ih);

export const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** Keeps the window inside the picture: no empty strip may show. */
export function clampOffset(ox, oy, iw, ih, scale, view) {
  return {
    x: clamp(ox, Math.min(view - iw * scale, 0), 0),
    y: clamp(oy, Math.min(view - ih * scale, 0), 0),
  };
}

/** The offsets that centre the picture in the window. */
export const centerOffset = (iw, ih, scale, view) => clampOffset((view - iw * scale) / 2, (view - ih * scale) / 2, iw, ih, scale, view);

/** Changes the scale while keeping the point in the middle of the window where it is. */
export function zoomAroundCenter({ ox, oy, oldScale, newScale, iw, ih, view }) {
  const centerX = (view / 2 - ox) / oldScale; // the picture point under the window's centre
  const centerY = (view / 2 - oy) / oldScale;
  return clampOffset(view / 2 - centerX * newScale, view / 2 - centerY * newScale, iw, ih, newScale, view);
}

/** The square of the original picture (in its own pixels) that the window currently shows. */
export function cropRect({ ox, oy, scale, view }) {
  return { sx: -ox / scale, sy: -oy / scale, size: view / scale };
}

/**
 * Draws the visible square into a canvas of `output` pixels and returns it as a JPEG blob.
 * `image` is any drawable (an <img> or ImageBitmap). The background is filled white first, so a transparent PNG does
 * not turn black in JPEG.
 */
export function cropToBlob({ image, rect, output = OUTPUT_PX, type = 'image/jpeg', quality = 0.92, createCanvas = () => document.createElement('canvas') }) {
  return new Promise((resolve, reject) => {
    const canvas = createCanvas();
    canvas.width = output;
    canvas.height = output;
    const context = canvas.getContext('2d');
    if (!context) return reject(new Error('This browser cannot crop images'));
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, output, output);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, rect.sx, rect.sy, rect.size, rect.size, 0, 0, output, output);
    return canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the cropped photo'))), type, quality);
  });
}
