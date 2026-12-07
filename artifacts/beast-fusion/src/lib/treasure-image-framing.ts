export const TREASURE_FRAME_ASPECT = 4 / 3;

export type TreasureFrame = {
  x: number;
  y: number;
  zoom: number;
};

export type TreasureCropRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Calculate the source rectangle for a 4:3 crop, with x/y representing its center. */
export function treasureCropRect(
  sourceWidth: number,
  sourceHeight: number,
  frame: TreasureFrame,
): TreasureCropRect {
  if (!Number.isFinite(sourceWidth) || !Number.isFinite(sourceHeight) || sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('Treasure artwork has invalid image dimensions.');
  }
  const baseWidth = Math.min(sourceWidth, sourceHeight * TREASURE_FRAME_ASPECT);
  const baseHeight = baseWidth / TREASURE_FRAME_ASPECT;
  const zoom = clamp(Number.isFinite(frame.zoom) ? frame.zoom : 1, 1, 3);
  const width = baseWidth / zoom;
  const height = baseHeight / zoom;
  const left = (sourceWidth - width) * clamp(frame.x / 100, 0, 1);
  const top = (sourceHeight - height) * clamp(frame.y / 100, 0, 1);
  return { left, top, width, height };
}

export async function frameTreasureImage(source: Blob, frame: TreasureFrame): Promise<File> {
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;
  let image: HTMLImageElement | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(source);
    } else {
      objectUrl = URL.createObjectURL(source);
      image = new Image();
      await new Promise<void>((resolve, reject) => {
        image!.onload = () => resolve();
        image!.onerror = () => reject(new Error('Could not read this treasure image.'));
        image!.src = objectUrl!;
      });
    }

    const sourceWidth = bitmap?.width ?? image?.naturalWidth ?? 0;
    const sourceHeight = bitmap?.height ?? image?.naturalHeight ?? 0;
    const crop = treasureCropRect(sourceWidth, sourceHeight, frame);
    const outputWidth = Math.max(1, Math.min(2048, Math.round(crop.width)));
    const outputHeight = Math.max(1, Math.round(outputWidth / TREASURE_FRAME_ASPECT));
    const canvas = document.createElement('canvas');
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not prepare the framed treasure image.');
    if (bitmap) {
      context.drawImage(bitmap, crop.left, crop.top, crop.width, crop.height, 0, 0, outputWidth, outputHeight);
    } else if (image) {
      context.drawImage(image, crop.left, crop.top, crop.width, crop.height, 0, 0, outputWidth, outputHeight);
    } else {
      throw new Error('Could not read this treasure image.');
    }

    const output = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not export the framed treasure image.')), 'image/png');
    });
    return new File([output], 'treasure-framed.png', { type: 'image/png' });
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
