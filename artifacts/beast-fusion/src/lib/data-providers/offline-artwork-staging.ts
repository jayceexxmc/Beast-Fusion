import { Directory, Filesystem } from '@capacitor/filesystem';
import type { SupabaseClient } from '@supabase/supabase-js';

export const OFFLINE_ARTWORK_MAX_FILE_BYTES = 12 * 1024 * 1024;
export const OFFLINE_ARTWORK_MAX_TOTAL_SOURCE_BYTES = 250 * 1024 * 1024;
export const OFFLINE_ARTWORK_MAX_FILES = 20_000;
export const OFFLINE_ARTWORK_MAX_PIXELS = 36_000_000;

export type OfflineArtworkFormat = 'webp' | 'jpeg' | 'png' | 'gif' | 'mp4';

export type OfflineArtworkManifestEntry = {
  sourcePath: string;
  localPath: string;
  format: OfflineArtworkFormat;
  mimeType: string;
  sourceBytes: number;
  storedBytes: number;
  sha256: string;
  optimized: boolean;
};

export type OfflineArtworkStageResult = {
  namespace: string;
  localPathBySourcePath: Record<string, string>;
  manifest: OfflineArtworkManifestEntry[];
  totalSourceBytes: number;
  totalStoredBytes: number;
};

export type OfflineArtworkFileStore = {
  write(path: string, base64: string): Promise<void>;
  read(path: string, mimeType: string): Promise<Blob>;
  remove(path: string): Promise<void>;
};

type DownloadArtwork = (sourcePath: string) => Promise<Blob>;
type OptimizeArtwork = (blob: Blob) => Promise<{ blob: Blob; optimized: boolean }>;

const defaultFileStore: OfflineArtworkFileStore = {
  async write(path, base64) {
    await Filesystem.writeFile({
      path,
      data: base64,
      directory: Directory.Data,
      recursive: true,
    });
  },
  async read(path, mimeType) {
    const result = await Filesystem.readFile({ path, directory: Directory.Data });
    if (result.data instanceof Blob) return result.data;
    if (typeof result.data !== 'string') throw new Error('A staged artwork file could not be verified.');
    const binary = atob(result.data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: mimeType });
  },
  async remove(path) {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  },
};

type DetectedArtwork = {
  format: OfflineArtworkFormat;
  mimeType: string;
  animated: boolean;
};

function bytesStartWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

function includesAscii(bytes: Uint8Array, text: string): boolean {
  const token = [...text].map((character) => character.charCodeAt(0));
  return bytes.some((_, offset) => token.every((code, index) => bytes[offset + index] === code));
}

async function detectArtworkFormat(blob: Blob): Promise<DetectedArtwork> {
  const bytes = new Uint8Array(await blob.slice(0, 128).arrayBuffer());
  if (bytesStartWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return {
      format: 'png',
      mimeType: 'image/png',
      animated: includesAscii(bytes, 'acTL'),
    };
  }
  if (bytesStartWith(bytes, [0xff, 0xd8, 0xff])) {
    return { format: 'jpeg', mimeType: 'image/jpeg', animated: false };
  }
  if (
    bytesStartWith(bytes, [0x52, 0x49, 0x46, 0x46])
    && bytesStartWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return {
      format: 'webp',
      mimeType: 'image/webp',
      animated: includesAscii(bytes, 'ANIM') || includesAscii(bytes, 'ANMF'),
    };
  }
  if (
    bytesStartWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61])
    || bytesStartWith(bytes, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return { format: 'gif', mimeType: 'image/gif', animated: true };
  }
  if (bytesStartWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    return { format: 'mp4', mimeType: 'video/mp4', animated: true };
  }
  throw new Error('An artwork file has an unsupported or unrecognized file format.');
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(''));
}

async function sha256Hex(blob: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Secure artwork verification is unavailable on this device.');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || blob.type !== 'image/webp') {
        reject(new Error('This device could not convert card artwork to WebP.'));
        return;
      }
      resolve(blob);
    }, 'image/webp', 0.84);
  });
}

export async function optimizeStaticArtwork(blob: Blob): Promise<{ blob: Blob; optimized: boolean }> {
  if (!globalThis.createImageBitmap || typeof document === 'undefined') {
    throw new Error('This device cannot prepare artwork for offline storage.');
  }

  const bitmap = await createImageBitmap(blob);
  try {
    if (
      bitmap.width < 1
      || bitmap.height < 1
      || bitmap.width * bitmap.height > OFFLINE_ARTWORK_MAX_PIXELS
    ) {
      throw new Error('An artwork image is too large to safely prepare for offline use.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) throw new Error('This device cannot prepare artwork for offline storage.');
    context.drawImage(bitmap, 0, 0);
    const webp = await canvasBlob(canvas);
    if (webp.size >= blob.size) return { blob, optimized: false };
    return { blob: webp, optimized: true };
  } finally {
    bitmap.close();
  }
}

function safeSourcePath(sourcePath: string): string {
  if (
    !sourcePath.trim()
    || sourcePath.length > 1_024
    || sourcePath.includes('\0')
    || sourcePath.startsWith('/')
    || sourcePath.includes('\\')
    || sourcePath.split('/').some((segment) => segment === '..')
    || /^https?:\/\//i.test(sourcePath)
  ) {
    throw new Error('An artwork reference has an invalid storage path.');
  }
  return sourcePath;
}

function resolveSupabaseArtworkPath(sourcePath: string): { bucket: string; objectPath: string } {
  const safePath = safeSourcePath(sourcePath);
  if (safePath.startsWith('shared:')) {
    return { bucket: 'catalog-art', objectPath: safePath.slice('shared:'.length) };
  }
  if (safePath.startsWith('discovery:')) {
    return { bucket: 'discovery-art', objectPath: safePath.slice('discovery:'.length) };
  }
  return { bucket: 'card-art', objectPath: safePath };
}

export function createSupabaseArtworkDownloader(db: SupabaseClient): DownloadArtwork {
  return async (sourcePath) => {
    const { bucket, objectPath } = resolveSupabaseArtworkPath(sourcePath);
    if (!objectPath.trim()) throw new Error('An artwork reference has an empty storage path.');
    const { data, error } = await db.storage.from(bucket).download(objectPath);
    if (error) throw new Error(`Artwork could not be downloaded for offline play: ${error.message}`);
    if (!(data instanceof Blob)) throw new Error('The artwork download did not return a valid file.');
    return data;
  };
}

export async function stageOfflineAccountArtwork(
  sourcePaths: string[],
  dependencies: {
    download: DownloadArtwork;
    fileStore?: OfflineArtworkFileStore;
    optimize?: OptimizeArtwork;
  },
  options: {
    namespace?: string;
    maxFileBytes?: number;
    maxTotalSourceBytes?: number;
    maxFiles?: number;
  } = {},
): Promise<OfflineArtworkStageResult> {
  const uniquePaths = [...new Set(sourcePaths.map(safeSourcePath))].sort();
  const maxFiles = options.maxFiles ?? OFFLINE_ARTWORK_MAX_FILES;
  const maxFileBytes = options.maxFileBytes ?? OFFLINE_ARTWORK_MAX_FILE_BYTES;
  const maxTotalSourceBytes = options.maxTotalSourceBytes ?? OFFLINE_ARTWORK_MAX_TOTAL_SOURCE_BYTES;
  if (uniquePaths.length > maxFiles) {
    throw new Error(`This account has more than ${maxFiles.toLocaleString()} artwork files to transfer.`);
  }
  const namespace = options.namespace ?? globalThis.crypto?.randomUUID?.();
  if (!namespace || !/^[a-z0-9-]{8,80}$/i.test(namespace)) {
    throw new Error('The artwork transfer could not be assigned a safe local folder.');
  }

  const fileStore = dependencies.fileStore ?? defaultFileStore;
  const optimize = dependencies.optimize ?? optimizeStaticArtwork;
  const localPathBySourcePath: Record<string, string> = {};
  const manifest: OfflineArtworkManifestEntry[] = [];
  const createdPaths: string[] = [];
  let totalSourceBytes = 0;
  let totalStoredBytes = 0;
  const contentPaths = new Map<string, string>();

  try {
    for (const sourcePath of uniquePaths) {
      const source = await dependencies.download(sourcePath);
      if (source.size < 1 || source.size > maxFileBytes) {
        throw new Error(`Artwork file ${sourcePath} exceeds the per-file transfer size limit.`);
      }
      totalSourceBytes += source.size;
      if (totalSourceBytes > maxTotalSourceBytes) {
        throw new Error('The account artwork is larger than the offline transfer size limit.');
      }

      const detected = await detectArtworkFormat(source);
      const converted = detected.animated
        ? { blob: source, optimized: false }
        : await optimize(source);
      if (converted.blob.size < 1 || converted.blob.size > maxFileBytes) {
        throw new Error(`Prepared artwork file ${sourcePath} exceeds the per-file transfer size limit.`);
      }
      const outputFormat = converted.optimized ? 'webp' : detected.format;
      const outputMimeType = converted.optimized ? 'image/webp' : detected.mimeType;
      const sha256 = await sha256Hex(converted.blob);
      const extension = outputFormat === 'jpeg' ? 'jpg' : outputFormat;
      const localPath = `offline-assets/${namespace}/${sha256}.${extension}`;
      const priorContentPath = contentPaths.get(sha256);
      if (!priorContentPath) {
        await fileStore.write(localPath, await blobToBase64(converted.blob));
        createdPaths.push(localPath);
        const storedBlob = await fileStore.read(localPath, outputMimeType);
        if (
          storedBlob.size !== converted.blob.size
          || await sha256Hex(storedBlob) !== sha256
        ) {
          throw new Error(`Artwork file ${sourcePath} did not pass local storage verification.`);
        }
        contentPaths.set(sha256, localPath);
        totalStoredBytes += converted.blob.size;
        if (totalStoredBytes > maxTotalSourceBytes) {
          throw new Error('The prepared artwork is larger than the offline transfer size limit.');
        }
      }
      const resolvedLocalPath = priorContentPath ?? localPath;
      localPathBySourcePath[sourcePath] = resolvedLocalPath;
      manifest.push({
        sourcePath,
        localPath: resolvedLocalPath,
        format: outputFormat,
        mimeType: outputMimeType,
        sourceBytes: source.size,
        storedBytes: converted.blob.size,
        sha256,
        optimized: converted.optimized,
      });
    }
  } catch (cause) {
    const cleanupFailures: string[] = [];
    for (const path of createdPaths.reverse()) {
      try {
        await fileStore.remove(path);
      } catch {
        cleanupFailures.push(path);
      }
    }
    if (cleanupFailures.length) {
      throw new Error(
        `${cause instanceof Error ? cause.message : 'Artwork could not be staged.'} Some temporary artwork files could not be removed.`,
      );
    }
    throw cause;
  }

  return {
    namespace,
    localPathBySourcePath,
    manifest,
    totalSourceBytes,
    totalStoredBytes,
  };
}

export async function removeStagedOfflineAccountArtwork(
  staged: OfflineArtworkStageResult,
  fileStore: OfflineArtworkFileStore = defaultFileStore,
): Promise<void> {
  const uniquePaths = [...new Set(staged.manifest.map((entry) => entry.localPath))];
  const failures: string[] = [];
  for (const path of uniquePaths.reverse()) {
    try {
      await fileStore.remove(path);
    } catch {
      failures.push(path);
    }
  }
  if (failures.length) {
    throw new Error(`Could not remove ${failures.length} temporary offline artwork file(s).`);
  }
}
