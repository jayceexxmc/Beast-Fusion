import type { FusionCreateInput } from './fusion-db';

const DB_NAME = 'beast-fusion-local-drafts';
const STORE_NAME = 'fusion-drafts';
const DB_VERSION = 1;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_DRAFT_BYTES = 16 * 1024 * 1024;
const MAX_TEXT_BYTES = 32 * 1024;
const userQueues = new Map<string, Promise<unknown>>();

export type StoredFusionPending = {
  input: FusionCreateInput;
  generateArtWithCloudflare?: boolean;
  file: Blob | null;
  fileName: string | null;
  fileType: string | null;
  uploaded: boolean;
  submitted: boolean;
  artRequestId?: ReturnType<Crypto['randomUUID']>;
  cloudflareArtPrompt?: string;
};

export type FusionDraft = {
  first: string;
  second: string;
  third: string;
  name: string;
  fusedElement: string;
  secondElement: string;
  thirdElement?: string;
  mythicUpgrade?: boolean;
  generateArtWithCloudflare?: boolean;
  cloudflareArtPrompt?: string;
  power: number;
  artFile: Blob | null;
  artFileName: string | null;
  artFileType: string | null;
  pending: StoredFusionPending | null;
};

type StoredDraft = FusionDraft & { userId: string; updatedAt: number };

function openDraftDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Saved fusion drafts are unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open saved fusion drafts.'));
    request.onblocked = () => reject(new Error('Saved fusion drafts are blocked by another open app tab. Close the other tab and retry.'));
  });
}

function withStore<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDraftDb().then(db => new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const request = operation(transaction.objectStore(STORE_NAME));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error ?? new Error('Could not access the saved fusion draft.'));
    transaction.oncomplete = () => { db.close(); resolve(result!); };
    transaction.onerror = () => { db.close(); reject(transaction.error ?? new Error('Could not save the fusion draft.')); };
    transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('Could not save the fusion draft.')); };
  }));
}

function queueUserOperation<T>(userId: string, operation: () => Promise<T>): Promise<T> {
  const previous = userQueues.get(userId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  userQueues.set(userId, current);
  void current.then(
    () => { if (userQueues.get(userId) === current) userQueues.delete(userId); },
    () => { if (userQueues.get(userId) === current) userQueues.delete(userId); },
  );
  return current;
}

function validateDraft(draft: FusionDraft) {
  if (!draft || typeof draft !== 'object') throw new Error('Fusion draft is invalid.');
  if (![draft.first, draft.second, draft.third].every(value => typeof value === 'string' && value.length <= 80)) {
    throw new Error('Fusion draft ingredients are invalid.');
  }
  if (typeof draft.name !== 'string' || draft.name.length > 32 || !['Air', 'Water', 'Earth'].includes(draft.fusedElement)
    || (draft.secondElement !== '' && !['Air', 'Water', 'Earth'].includes(draft.secondElement))
    || (draft.thirdElement !== undefined && draft.thirdElement !== '' && !['Air', 'Water', 'Earth'].includes(draft.thirdElement))
    || (draft.mythicUpgrade !== undefined && typeof draft.mythicUpgrade !== 'boolean')
    || (draft.generateArtWithCloudflare !== undefined && typeof draft.generateArtWithCloudflare !== 'boolean')
    || (draft.cloudflareArtPrompt !== undefined && (typeof draft.cloudflareArtPrompt !== 'string' || draft.cloudflareArtPrompt.length > 500))
    || !Number.isInteger(draft.power) || draft.power < 0 || draft.power > 10) {
    throw new Error('Fusion draft details are invalid.');
  }
  const imageBlobs = [draft.artFile, draft.pending?.file].filter((blob): blob is Blob => blob instanceof Blob);
  if (imageBlobs.some(blob => blob.size > MAX_IMAGE_BYTES
    || !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type))) {
    throw new Error('Fusion draft photo is invalid or exceeds 8 MB.');
  }
  if (draft.pending) {
    const { input, uploaded, submitted, artRequestId, cloudflareArtPrompt } = draft.pending;
    if (!input || typeof input.requestId !== 'string' || input.requestId.length > 80
      || !Array.isArray(input.parents) || input.parents.length < 2 || input.parents.length > 3
      || !['Air', 'Water', 'Earth'].includes(input.element) || !Number.isInteger(input.power)
      || (input.tertiaryElement != null && !['Air', 'Water', 'Earth'].includes(input.tertiaryElement))
       || (input.mythicUpgrade !== undefined && typeof input.mythicUpgrade !== 'boolean')
      || (input.complexAbilityId !== undefined && (typeof input.complexAbilityId !== 'string' || input.complexAbilityId.length > 80))
       || (draft.pending.generateArtWithCloudflare !== undefined && typeof draft.pending.generateArtWithCloudflare !== 'boolean')
        || (cloudflareArtPrompt !== undefined && (typeof cloudflareArtPrompt !== 'string' || cloudflareArtPrompt.length > 500))
      || (artRequestId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(artRequestId))
      || input.power < 0 || input.power > 10 || typeof uploaded !== 'boolean' || typeof submitted !== 'boolean') {
      throw new Error('Pending fusion request is invalid.');
    }
  }
  const textSize = new Blob([JSON.stringify({
    ...draft,
    artFile: null,
    pending: draft.pending ? { ...draft.pending, file: null } : null,
  })]).size;
  const imageSize = imageBlobs.reduce((sum, blob) => sum + blob.size, 0);
  if (textSize > MAX_TEXT_BYTES || imageSize > MAX_DRAFT_BYTES) {
    throw new Error('Fusion draft exceeds the local storage limit.');
  }
}

export function hasFusionDraftContent(draft: FusionDraft): boolean {
  return Boolean(draft.first || draft.second || draft.third || draft.name || draft.power
    || draft.fusedElement !== 'Air' || draft.secondElement || draft.thirdElement || draft.mythicUpgrade
    || draft.generateArtWithCloudflare === false || draft.artFile || draft.pending);
}

export async function readFusionDraft(userId: string): Promise<FusionDraft | null> {
  if (!userId) return null;
  const record = await withStore<StoredDraft | undefined>('readonly', store => store.get(userId));
  if (!record || record.userId !== userId) return null;
  const { userId: _userId, updatedAt: _updatedAt, cloudflareArtPrompt: _legacyPrompt, ...draft } = record;
  if (draft.pending) {
    const { cloudflareArtPrompt: _legacyPendingPrompt, ...pending } = draft.pending;
    draft.pending = pending;
  }
  validateDraft(draft);
  return draft;
}

export async function writeFusionDraft(userId: string, draft: FusionDraft): Promise<void> {
  if (!userId) throw new Error('Sign in to save a fusion draft.');
  validateDraft(draft);
  if (!hasFusionDraftContent(draft)) return clearFusionDraft(userId);
  if (draft.pending && draft.pending.file && draft.pending.file.size > MAX_IMAGE_BYTES) {
    throw new Error('Prepared fusion photo exceeds 8 MB.');
  }
  const record: StoredDraft = { ...draft, userId, updatedAt: Date.now() };
  await queueUserOperation(userId, () => withStore<IDBValidKey>('readwrite', store => store.put(record)).then(() => undefined));
}

export async function clearFusionDraft(userId: string): Promise<void> {
  if (!userId) return;
  await queueUserOperation(userId, () => withStore<undefined>('readwrite', store => store.delete(userId)));
}
