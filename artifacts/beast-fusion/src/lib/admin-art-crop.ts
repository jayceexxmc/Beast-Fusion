/** Pure square-crop geometry shared by the quick-art preview and the canvas rasterizer. */
export type CropState = { zoom: number; ox: number; oy: number };
export type DrawRect = { x: number; y: number; w: number; h: number };

export const OUTPUT_SIDE = 1024;
export const MAX_ZOOM = 4;

/** zoom 1 = cover (fills frame). Minimum zoom shows the whole image (contain). */
export function minZoom(w: number, h: number, frameAspect = 1): number {
  if (!(w > 0) || !(h > 0)) return 1;
  const frameHeight = 1 / frameAspect;
  const coverScale = Math.max(1 / w, frameHeight / h);
  const containScale = Math.min(1 / w, frameHeight / h);
  return containScale / coverScale;
}

export function clampZoom(zoom: number, w: number, h: number, frameAspect = 1): number {
  const lo = minZoom(w, h, frameAspect);
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(lo, zoom));
}

/** Offsets are fractions of the frame side. Image stays covering (when larger) or fully inside (when smaller). */
export function clampCrop(s: CropState, w: number, h: number, frameAspect = 1): CropState {
  const zoom = clampZoom(s.zoom, w, h, frameAspect);
  const frameHeight = 1 / frameAspect;
  const cover = Math.max(1 / w, frameHeight / h);
  const dw = w * cover * zoom, dh = h * cover * zoom;
  const mx = Math.abs(dw - 1) / 2, my = Math.abs(dh - frameHeight) / (2 * frameHeight);
  const c = (v: number, m: number) => (Number.isFinite(v) ? Math.min(m, Math.max(-m, v)) : 0);
  return { zoom, ox: c(s.ox, mx), oy: c(s.oy, my) };
}

export function drawRect(s: CropState, w: number, h: number, frameWidth: number, frameHeight = frameWidth): DrawRect {
  const frameAspect = frameWidth / frameHeight;
  const k = clampCrop(s, w, h, frameAspect);
  const scale = Math.max(frameWidth / w, frameHeight / h) * k.zoom;
  const dw = w * scale, dh = h * scale;
  return {
    x: (frameWidth - dw) / 2 + k.ox * frameWidth,
    y: (frameHeight - dh) / 2 + k.oy * frameHeight,
    w: dw,
    h: dh,
  };
}

export const fillCrop = (): CropState => ({ zoom: 1, ox: 0, oy: 0 });
export const fitCrop = (w: number, h: number, frameAspect = 1): CropState => ({ zoom: minZoom(w, h, frameAspect), ox: 0, oy: 0 });

/** Map the feature-image position sliders to the same geometry used for preview and export. */
export function cropAtPosition(x: number, y: number, zoom: number, w: number, h: number, frameAspect: number): CropState {
  const frameHeight = 1 / frameAspect;
  const centered = clampCrop({ zoom, ox: 0, oy: 0 }, w, h, frameAspect);
  const rect = drawRect(centered, w, h, 1, frameHeight);
  const maxX = Math.abs(rect.w - 1) / 2;
  const maxY = Math.abs(rect.h - frameHeight) / (2 * frameHeight);
  return clampCrop({
    zoom: centered.zoom,
    ox: (1 - Math.max(0, Math.min(100, x)) / 50) * maxX,
    oy: (1 - Math.max(0, Math.min(100, y)) / 50) * maxY,
  }, w, h, frameAspect);
}

/** Rasterize a cropped 1024px square. WebP is available for compact Commons imports. */
export async function rasterizeCrop(
  img: HTMLImageElement,
  s: CropState,
  side = OUTPUT_SIDE,
  mime: 'image/png' | 'image/webp' = 'image/png',
  frameAspect = 1,
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = Math.round(side / frameAspect);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image cropping is unavailable in this browser.');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const r = drawRect(s, img.naturalWidth, img.naturalHeight, canvas.width, canvas.height);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, r.x, r.y, r.w, r.h);
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob(
    (b) => (b ? res(b) : rej(new Error('Could not render the cropped image.'))),
    mime,
    mime === 'image/webp' ? 0.86 : undefined,
  ));
  if (blob.type !== mime) throw new Error(`${mime === 'image/webp' ? 'WebP' : 'PNG'} image export is not supported in this browser.`);
  return new File([blob], mime === 'image/webp' ? 'catalog-art.webp' : 'catalog-art.png', { type: mime });
}
