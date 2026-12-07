const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10] as const;
const MAX_APNG_BYTES = 8 * 1024 * 1024;
const MIN_DURATION_MS = 300;
const MAX_DURATION_MS = 8000;
const MAX_FRAMES = 240;

function readUint32(bytes: Uint8Array, offset: number) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false);
}

function writeUint32(bytes: Uint8Array, offset: number, value: number) {
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, false);
}

function crc32(bytes: Uint8Array, start: number, end: number) {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export type PreparedApng = { file: File; durationMs: number; frames: number };

/** Validates an APNG, makes its play count exactly one, and reports its total frame duration. */
export async function prepareApng(file: File): Promise<PreparedApng> {
  if (file.size < 1 || file.size > MAX_APNG_BYTES) throw new Error('APNG files must be smaller than 8 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
    throw new Error('Choose a valid animated PNG (APNG) file.');
  }

  let offset: number = PNG_SIGNATURE.length;
  let frameCount = 0;
  let declaredFrames = 0;
  let durationMs = 0;
  let animationControl: { dataOffset: number; crcOffset: number } | null = null;
  let foundEnd = false;
  while (offset + 12 <= bytes.length) {
    const chunkLength = readUint32(bytes, offset);
    const typeOffset = offset + 4;
    const dataOffset = offset + 8;
    const crcOffset = dataOffset + chunkLength;
    const nextOffset = crcOffset + 4;
    if (nextOffset > bytes.length) throw new Error('The APNG file is incomplete or damaged.');
    const type = String.fromCharCode(...bytes.subarray(typeOffset, typeOffset + 4));

    if (type === 'acTL') {
      if (chunkLength !== 8 || animationControl) throw new Error('The APNG animation header is invalid.');
      declaredFrames = readUint32(bytes, dataOffset);
      animationControl = { dataOffset, crcOffset };
    } else if (type === 'fcTL') {
      if (chunkLength !== 26) throw new Error('The APNG frame data is invalid.');
      frameCount++;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const delayNumerator = view.getUint16(dataOffset + 20, false);
      const rawDenominator = view.getUint16(dataOffset + 22, false);
      const delayDenominator = rawDenominator || 100;
      durationMs += delayNumerator > 0 ? delayNumerator * 1000 / delayDenominator : 100;
    } else if (type === 'IEND') {
      foundEnd = true;
      break;
    }
    offset = nextOffset;
  }

  if (!foundEnd || !animationControl || declaredFrames < 2 || frameCount < 2 || frameCount !== declaredFrames) {
    throw new Error('Choose a valid animated PNG (APNG) file.');
  }
  if (frameCount > MAX_FRAMES || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
    throw new Error('APNG effects must contain at most 240 frames and last 0.3 to 8 seconds.');
  }

  // acTL: frame count (4 bytes), play count (4 bytes). A play count of 1 prevents looping.
  writeUint32(bytes, animationControl.dataOffset + 4, 1);
  const chunkStart = animationControl.dataOffset - 4;
  writeUint32(bytes, animationControl.crcOffset, crc32(bytes, chunkStart, animationControl.crcOffset));

  const safeName = file.name.replace(/\.(png|apng)$/i, '').slice(0, 160) || 'card-particle';
  return {
    file: new File([bytes], `${safeName}.apng`, { type: 'image/apng', lastModified: file.lastModified }),
    durationMs: Math.round(durationMs),
    frames: frameCount,
  };
}
