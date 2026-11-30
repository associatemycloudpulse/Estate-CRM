import { describe, expect, it, vi } from 'vitest';
import { OUTPUT_PX, centerOffset, clamp, clampOffset, coverScale, cropRect, cropToBlob, zoomAroundCenter } from '@/lib/ui/avatarCrop';

const VIEW = 260;

describe('crop geometry', () => {
  it('covers the window with the shorter side of the picture', () => {
    expect(coverScale(1000, 500, VIEW)).toBeCloseTo(0.52); // a wide picture: height sets the scale
    expect(coverScale(500, 1000, VIEW)).toBeCloseTo(0.52); // a tall picture: width sets the scale
    expect(coverScale(260, 260, VIEW)).toBe(1);
    expect(coverScale(100, 100, VIEW)).toBe(2.6); // a small picture is enlarged
  });

  it('clamps a value', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(50, 0, 10)).toBe(10);
  });

  it('never lets the window leave the picture', () => {
    const scale = coverScale(1000, 500, VIEW); // displayed 520 x 260
    expect(clampOffset(50, 50, 1000, 500, scale, VIEW)).toEqual({ x: 0, y: 0 }); // dragged too far right/down
    expect(clampOffset(-9999, -9999, 1000, 500, scale, VIEW)).toEqual({ x: -260, y: 0 }); // too far left; no room vertically
    expect(clampOffset(-100, 0, 1000, 500, scale, VIEW)).toEqual({ x: -100, y: 0 }); // inside the limits: unchanged
  });

  it('centres the picture', () => {
    const scale = coverScale(1000, 500, VIEW);
    expect(centerOffset(1000, 500, scale, VIEW)).toEqual({ x: -130, y: 0 });
    expect(centerOffset(500, 1000, coverScale(500, 1000, VIEW), VIEW)).toEqual({ x: 0, y: -130 });
  });

  it('keeps the centre of the window on the same picture point when zooming', () => {
    const iw = 1000;
    const ih = 1000;
    const oldScale = coverScale(iw, ih, VIEW);
    const start = centerOffset(iw, ih, oldScale, VIEW);
    const centreBefore = { x: (VIEW / 2 - start.x) / oldScale, y: (VIEW / 2 - start.y) / oldScale };
    const newScale = oldScale * 2;
    const next = zoomAroundCenter({ ox: start.x, oy: start.y, oldScale, newScale, iw, ih, view: VIEW });
    expect((VIEW / 2 - next.x) / newScale).toBeCloseTo(centreBefore.x);
    expect((VIEW / 2 - next.y) / newScale).toBeCloseTo(centreBefore.y);
  });

  it('zooming back out re-clamps so no empty strip shows', () => {
    const iw = 800;
    const ih = 800;
    const big = coverScale(iw, ih, VIEW) * 3;
    const small = coverScale(iw, ih, VIEW);
    const edge = clampOffset(-9999, -9999, iw, ih, big, VIEW); // dragged to the bottom-right corner while zoomed in
    const out = zoomAroundCenter({ ox: edge.x, oy: edge.y, oldScale: big, newScale: small, iw, ih, view: VIEW });
    expect(out.x).toBeLessThanOrEqual(0);
    expect(out.x).toBeGreaterThanOrEqual(VIEW - iw * small);
  });

  it('turns the window into a source rectangle in the picture’s own pixels', () => {
    expect(cropRect({ ox: 0, oy: 0, scale: 0.26, view: VIEW })).toEqual({ sx: -0, sy: -0, size: 1000 });
    const r = cropRect({ ox: -130, oy: 0, scale: 0.52, view: VIEW });
    expect(r.sx).toBeCloseTo(250);
    expect(r.sy).toBeCloseTo(0);
    expect(r.size).toBeCloseTo(500);
  });
});

describe('cropToBlob', () => {
  const makeCanvas = (blob = new Blob(['x'], { type: 'image/jpeg' })) => {
    const calls = [];
    const context = { fillRect: vi.fn(), drawImage: vi.fn((...a) => calls.push(a)), set fillStyle(v) { calls.push(['fill', v]); }, imageSmoothingQuality: '' };
    const canvas = { width: 0, height: 0, getContext: () => context, toBlob: vi.fn((cb, type, quality) => cb(blob, type, quality)) };
    return { canvas, context, calls };
  };

  it('paints a white 512 px square from the chosen rectangle and returns a JPEG blob', async () => {
    const { canvas, context, calls } = makeCanvas();
    const image = {};
    const blob = await cropToBlob({ image, rect: { sx: 10, sy: 20, size: 300 }, createCanvas: () => canvas });
    expect(canvas.width).toBe(OUTPUT_PX);
    expect(canvas.height).toBe(OUTPUT_PX);
    expect(calls[0]).toEqual(['fill', '#ffffff']);
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, OUTPUT_PX, OUTPUT_PX);
    expect(context.drawImage).toHaveBeenCalledWith(image, 10, 20, 300, 300, 0, 0, OUTPUT_PX, OUTPUT_PX);
    expect(canvas.toBlob.mock.calls[0].slice(1)).toEqual(['image/jpeg', 0.92]);
    expect(blob).toBeInstanceOf(Blob);
  });

  it('fails clearly when the browser cannot draw or cannot encode', async () => {
    await expect(cropToBlob({ image: {}, rect: { sx: 0, sy: 0, size: 1 }, createCanvas: () => ({ getContext: () => null }) })).rejects.toThrow(/cannot crop/);
    const { canvas } = makeCanvas(null);
    await expect(cropToBlob({ image: {}, rect: { sx: 0, sy: 0, size: 1 }, createCanvas: () => canvas })).rejects.toThrow(/Could not create/);
  });
});
