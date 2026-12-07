import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { shareAsync } from 'expo-sharing';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { isLocalSave, saveLocalSave, type LocalSave } from './local-save';

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const MAX_BACKUP_BYTES = 250 * 1024 * 1024;

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!;
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    output += BASE64[a >> 2];
    output += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? '=' : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    output += c === undefined ? '=' : BASE64[c & 63];
    if (output.length >= 8192) {
      chunks.push(output);
      output = '';
    }
  }
  if (output) chunks.push(output);
  return chunks.join('');
}

function base64ToBytes(value: string): Uint8Array {
  const cleaned = value.replace(/[^A-Za-z0-9+/=]/g, '');
  const output = new Uint8Array(Math.floor((cleaned.length * 3) / 4));
  let outputIndex = 0;
  for (let index = 0; index < cleaned.length; index += 4) {
    const a = BASE64.indexOf(cleaned[index] ?? '');
    const b = BASE64.indexOf(cleaned[index + 1] ?? '');
    const c = cleaned[index + 2] === '=' ? 0 : BASE64.indexOf(cleaned[index + 2] ?? '');
    const d = cleaned[index + 3] === '=' ? 0 : BASE64.indexOf(cleaned[index + 3] ?? '');
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new Error('This backup file is damaged.');
    output[outputIndex++] = (a << 2) | (b >> 4);
    if (cleaned[index + 2] !== '=') output[outputIndex++] = ((b & 15) << 4) | (c >> 2);
    if (cleaned[index + 3] !== '=') output[outputIndex++] = ((c & 3) << 6) | d;
  }
  return output.subarray(0, outputIndex);
}

function validateZipArchive(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minimum = Math.max(0, bytes.length - 65_557);
  let endRecord = -1;
  for (let offset = bytes.length - 22; offset >= minimum; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endRecord = offset;
      break;
    }
  }
  if (endRecord < 0) throw new Error('This is not a valid Beast Fusion backup archive.');

  const entryCount = view.getUint16(endRecord + 10, true);
  let centralOffset = view.getUint32(endRecord + 16, true);
  if (entryCount < 1 || entryCount > 50_000 || centralOffset === 0xffffffff) {
    throw new Error('The backup archive structure is not supported.');
  }

  let expandedBytes = 0;
  const paths = new Set<string>();
  for (let index = 0; index < entryCount; index += 1) {
    if (centralOffset + 46 > bytes.length || view.getUint32(centralOffset, true) !== 0x02014b50) {
      throw new Error('The backup archive directory is damaged.');
    }
    const flags = view.getUint16(centralOffset + 8, true);
    const uncompressedSize = view.getUint32(centralOffset + 24, true);
    const nameLength = view.getUint16(centralOffset + 28, true);
    const extraLength = view.getUint16(centralOffset + 30, true);
    const commentLength = view.getUint16(centralOffset + 32, true);
    const nameStart = centralOffset + 46;
    const nameEnd = nameStart + nameLength;
    if (flags & 1 || nameEnd + extraLength + commentLength > bytes.length) {
      throw new Error('The backup archive contains an unsupported entry.');
    }
    let name = '';
    for (let byte = nameStart; byte < nameEnd; byte += 1) name += String.fromCharCode(bytes[byte]!);
    if (name !== 'save.json' && !/^artwork\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif)$/i.test(name)) {
      throw new Error('The backup contains an unexpected file path.');
    }
    if (paths.has(name)) throw new Error('The backup contains duplicate files.');
    paths.add(name);
    expandedBytes += uncompressedSize;
    if (expandedBytes > MAX_BACKUP_BYTES) {
      throw new Error('The uncompressed backup is larger than 250 MB.');
    }
    centralOffset = nameEnd + extraLength + commentLength;
  }
  if (!paths.has('save.json')) throw new Error('This is not a Beast Fusion backup.');
}

export async function exportLocalBackup(save: LocalSave): Promise<void> {
  const files: Record<string, Uint8Array> = {};
  const backupSave: LocalSave = {
    ...save,
    cards: save.cards.map((card) => ({ ...card, local_art_uri: null })),
  };
  files['save.json'] = strToU8(JSON.stringify(backupSave));

  let totalBytes = files['save.json']!.length;
  for (const card of save.cards) {
    const uri = card.local_art_uri;
    if (typeof uri !== 'string' || !uri.startsWith('file://')) continue;
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const bytes = base64ToBytes(base64);
    totalBytes += bytes.length;
    if (totalBytes > MAX_BACKUP_BYTES) {
      throw new Error('This backup is larger than 250 MB. Free up space before exporting it.');
    }
    const suffix = uri.split('.').pop()?.toLowerCase() ?? 'jpg';
    const ext = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(suffix) ? suffix : 'jpg';
    files[`artwork/${card.id}.${ext}`] = bytes;
  }

  const archive = zipSync(files, { level: 1 });
  if (archive.length > MAX_BACKUP_BYTES) {
    throw new Error('This backup is larger than 250 MB. Free up space before exporting it.');
  }
  if (!FileSystem.cacheDirectory) throw new Error('This device has no writable backup folder.');
  const uri = `${FileSystem.cacheDirectory}beast-fusion-${Date.now()}.bfa-backup.zip`;
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(archive), {
    encoding: FileSystem.EncodingType.Base64,
  });
  await shareAsync(uri, {
    mimeType: 'application/zip',
    dialogTitle: 'Save your Beast Fusion offline backup',
  });
}

export async function importLocalBackup(): Promise<LocalSave | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/zip', 'application/x-zip-compressed'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  if (typeof asset.size === 'number' && asset.size > MAX_BACKUP_BYTES) {
    throw new Error('This backup is larger than 250 MB. Choose a smaller backup file.');
  }

  const base64 = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const archiveBytes = base64ToBytes(base64);
  validateZipArchive(archiveBytes);
  const archive = unzipSync(archiveBytes);
  const saveFile = archive['save.json'];
  if (!saveFile) throw new Error('This is not a Beast Fusion backup.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(saveFile));
  } catch {
    throw new Error('The save data in this backup could not be read.');
  }
  if (!isLocalSave(parsed)) throw new Error('This backup version is not supported by this app.');
  const save = parsed;

  const artworkDir = `${FileSystem.documentDirectory}beast-fusion/artwork/restored/`;
  await FileSystem.makeDirectoryAsync(artworkDir, { intermediates: true });
  const artworkByCard = new Map<string, [string, Uint8Array]>();
  for (const [path, bytes] of Object.entries(archive)) {
    const filename = path.split('/').pop() ?? '';
    const cardId = filename.match(/^([0-9a-f-]{36})\.(jpg|jpeg|png|webp|gif)$/i)?.[1];
    if (cardId) artworkByCard.set(cardId, [path, bytes]);
  }
  const restoredCards = save.cards.map((card) => {
    const entry = artworkByCard.get(card.id);
    if (!entry) return { ...card, local_art_uri: null };
    const [path, bytes] = entry;
    const filename = path.split('/').pop();
    if (!filename || !/^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif)$/i.test(filename)) {
      throw new Error('The backup contains an invalid artwork path.');
    }
    const uri = `${artworkDir}${filename}`;
    return { ...card, local_art_uri: uri, _restore_uri: uri, _restore_bytes: bytes };
  });

  const readyCards: LocalSave['cards'] = [];
  for (const card of restoredCards) {
    const uri = (card as typeof card & { _restore_uri?: string })._restore_uri;
    const bytes = (card as typeof card & { _restore_bytes?: Uint8Array })._restore_bytes;
    if (!uri || !bytes) {
      readyCards.push(card);
      continue;
    }
    await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), {
      encoding: FileSystem.EncodingType.Base64,
    });
    const { _restore_uri: _uri, _restore_bytes: _bytes, ...clean } = card as typeof card & {
      _restore_uri: string;
      _restore_bytes: Uint8Array;
    };
    readyCards.push(clean);
  }
  const restored: LocalSave = { ...save, cards: readyCards };
  await saveLocalSave(restored);
  return restored;
}
