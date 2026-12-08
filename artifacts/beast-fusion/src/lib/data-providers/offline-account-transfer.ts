import { OFFLINE_SCHEMA_VERSION } from './offline-schema';
import {
  MAX_OFFLINE_SAVE_ARCHIVE_BYTES,
  parseOfflineSaveArchive,
  type OfflineSaveArchive,
} from './offline-save-archive';

export const OFFLINE_ACCOUNT_TRANSFER_FORMAT = 'beast-fusion-account-transfer';
export const OFFLINE_ACCOUNT_TRANSFER_VERSION = 1;
export const MAX_OFFLINE_ACCOUNT_TRANSFER_BYTES = MAX_OFFLINE_SAVE_ARCHIVE_BYTES + 4_096;

export type OfflineAccountTransfer = {
  format: typeof OFFLINE_ACCOUNT_TRANSFER_FORMAT;
  formatVersion: typeof OFFLINE_ACCOUNT_TRANSFER_VERSION;
  accountDigest: string;
  transferId: string;
  exportedAt: string;
  archiveSha256: string;
  archive: OfflineSaveArchive;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function timestamp(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 64 || !Number.isFinite(Date.parse(value))) {
    throw new Error('The transfer package has an invalid export date.');
  }
  return value;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('The transfer package contains unsupported data.');
  return encoded;
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Secure transfer verification is unavailable on this device.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createOfflineAccountTransfer(
  sourceAccountId: string,
  inputArchive: unknown,
  options: { createId?: () => string; now?: () => string } = {},
): Promise<OfflineAccountTransfer> {
  if (typeof sourceAccountId !== 'string' || !sourceAccountId.trim()
    || sourceAccountId.length > 128 || sourceAccountId.includes('\0')) {
    throw new Error('The signed-in account could not be verified.');
  }
  const archive = parseOfflineSaveArchive(inputArchive, OFFLINE_SCHEMA_VERSION);
  const archiveSha256 = await sha256Hex(canonicalJson(archive));
  const transferId = (options.createId ?? (() => globalThis.crypto.randomUUID()))();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(transferId)) {
    throw new Error('The transfer package could not be assigned a valid transfer ID.');
  }
  return {
    format: OFFLINE_ACCOUNT_TRANSFER_FORMAT,
    formatVersion: OFFLINE_ACCOUNT_TRANSFER_VERSION,
    accountDigest: await sha256Hex(`beast-fusion-account:${sourceAccountId}`),
    transferId,
    exportedAt: timestamp((options.now ?? (() => new Date().toISOString()))()),
    archiveSha256,
    archive,
  };
}

export function parseOfflineAccountTransfer(input: unknown): OfflineAccountTransfer {
  let inputSize: number;
  try {
    inputSize = new TextEncoder().encode(JSON.stringify(input)).byteLength;
  } catch {
    throw new Error('The transfer package could not be read.');
  }
  if (inputSize > MAX_OFFLINE_ACCOUNT_TRANSFER_BYTES) {
    throw new Error('The account transfer package is too large.');
  }
  if (!isObject(input) || input.format !== OFFLINE_ACCOUNT_TRANSFER_FORMAT) {
    throw new Error('This is not a Beast Fusion account transfer package.');
  }
  const expectedKeys = ['accountDigest', 'archive', 'archiveSha256', 'exportedAt', 'format', 'formatVersion', 'transferId'];
  const keys = Object.keys(input).sort();
  const sortedExpectedKeys = expectedKeys.sort();
  if (keys.length !== sortedExpectedKeys.length || keys.some((key, index) => key !== sortedExpectedKeys[index])) {
    throw new Error('The transfer package contains unsupported data.');
  }
  if (input.formatVersion !== OFFLINE_ACCOUNT_TRANSFER_VERSION) {
    throw new Error('This account transfer version is not supported.');
  }
  if (typeof input.accountDigest !== 'string' || !/^[a-f0-9]{64}$/.test(input.accountDigest)) {
    throw new Error('The transfer package has an invalid account fingerprint.');
  }
  if (typeof input.archiveSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(input.archiveSha256)) {
    throw new Error('The transfer package has an invalid integrity check.');
  }
  if (typeof input.transferId !== 'string'
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.transferId)) {
    throw new Error('The transfer package has an invalid transfer ID.');
  }
  const archive = parseOfflineSaveArchive(input.archive, OFFLINE_SCHEMA_VERSION);
  return {
    format: OFFLINE_ACCOUNT_TRANSFER_FORMAT,
    formatVersion: OFFLINE_ACCOUNT_TRANSFER_VERSION,
    accountDigest: input.accountDigest,
    transferId: input.transferId,
    exportedAt: timestamp(input.exportedAt),
    archiveSha256: input.archiveSha256,
    archive,
  };
}

export async function verifyOfflineAccountTransfer(input: unknown): Promise<OfflineAccountTransfer> {
  const transfer = parseOfflineAccountTransfer(input);
  if (await sha256Hex(canonicalJson(transfer.archive)) !== transfer.archiveSha256) {
    throw new Error('The transfer package failed its integrity check.');
  }
  return transfer;
}
