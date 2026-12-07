import { requireDb } from './beast-db';
import { isUncertainFusionMutationError, retryFusionNetwork } from './fusion-network';
import { validateFusionArtFile } from './fusion-art-file';
import type { FusionArtRequest, FusionArtResponse } from '@workspace/api-client-react';

export class ArtworkSaveUncertainError extends Error {
  constructor(cause?: unknown) {
    super('The connection was interrupted and the save could not be confirmed. Your photo was kept; refresh and check your art before trying again.');
    this.name = 'ArtworkSaveUncertainError';
    if (cause !== undefined) (this as Error & { cause?: unknown }).cause = cause;
  }
}

/**
 * Personal card/profile updates are idempotent. If their response is lost,
 * read the saved row before reporting failure or considering upload cleanup.
 */
export async function saveArtworkWithReconciliation(
  write: () => PromiseLike<{ error: unknown | null }>,
  isSaved: () => Promise<boolean>,
): Promise<void> {
  try {
    const { error } = await write();
    if (error) throw error;
  } catch (error) {
    let saved: boolean;
    try {
      saved = await isSaved();
    } catch (readError) {
      if (isUncertainFusionMutationError(error)) throw new ArtworkSaveUncertainError(readError);
      throw error;
    }
    if (saved) return;
    if (isUncertainFusionMutationError(error)) throw new ArtworkSaveUncertainError(error);
    throw error;
  }
}

/** Resize large phone images before sending them; preserve transparency in WebP. */
export async function prepareFusionArt(file: File): Promise<File> {
  file = await validateFusionArtFile(file);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch { throw new Error('This photo could not be opened. Try exporting it as a JPEG or PNG.'); }
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo processing is unavailable in this browser.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not prepare the photo. Try a smaller image.')), 'image/webp', 0.88));
    // Avoid increasing small files unless resizing is necessary.
    return scale === 1 && blob.size >= file.size ? file : new File([blob], 'fusion-art.webp', { type: blob.type });
  } finally { URL.revokeObjectURL(url); }
}

export async function uploadFusionArt(path: string, file: File, onRetry?: (attempt: number) => void) {
  await retryFusionNetwork(async () => {
    // Stable unique paths plus upsert make a retry after a lost upload response safe.
    const { error } = await requireDb().storage.from('card-art').upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: true });
    if (error) throw error;
  }, onRetry);
}

/**
 * Remove only account-owned artwork after confirming no card or profile still
 * points at it. Fail closed if the reference check cannot be completed.
 */
export async function removePersonalArtworkIfUnreferenced(path: string | null, ownerId: string): Promise<boolean> {
  if (!path || path.startsWith('http') || !path.startsWith(`${ownerId}/`)) return false;
  const db = requireDb();
  const [cardRefs, profileRefs] = await Promise.all([
    db.from('cards').select('id').eq('image_path', path).limit(1),
    db.from('profiles').select('id').eq('avatar_url', path).limit(1),
  ]);
  if (cardRefs.error) throw cardRefs.error;
  if (profileRefs.error) throw profileRefs.error;
  if (cardRefs.data?.length || profileRefs.data?.length) return false;
  const { error } = await db.storage.from('card-art').remove([path]);
  if (error) throw error;
  return true;
}

/**
 * Save a player's crop of shared Cloudflare founder art as a private card copy.
 * The shared original remains available to every other player and can be
 * restored by removing this personal copy.
 */
export async function savePersonalCloudflareFusionCrop(
  card: { id: string; owner_id: string; image_path: string | null },
  file: File,
): Promise<string> {
  const prepared = await prepareFusionArt(file);
  const extension = prepared.type === 'image/jpeg' ? 'jpg' : prepared.type.split('/')[1] || 'webp';
  const path = `${card.owner_id}/${card.id}/cloudflare-crops/${crypto.randomUUID()}.${extension}`;
  let uploaded = false;

  try {
    await uploadFusionArt(path, prepared);
    uploaded = true;
    await saveArtworkWithReconciliation(
      () => requireDb().from('cards').update({ image_path: path, crop_x: 50, crop_y: 50 })
        .eq('id', card.id).eq('owner_id', card.owner_id),
      async () => {
        const { data, error } = await requireDb().from('cards')
          .select('image_path,crop_x,crop_y').eq('id', card.id).eq('owner_id', card.owner_id).maybeSingle();
        if (error) throw error;
        return data?.image_path === path && data.crop_x === 50 && data.crop_y === 50;
      },
    );
    uploaded = false;
  } catch (error) {
    if (uploaded && !(error instanceof ArtworkSaveUncertainError)) {
      try { await removePersonalArtworkIfUnreferenced(path, card.owner_id); }
      catch (cleanupError) { console.warn('Could not clean up an unreferenced Cloudflare art crop.', cleanupError); }
    }
    throw error;
  }

  if (card.image_path && card.image_path !== path) {
    try { await removePersonalArtworkIfUnreferenced(card.image_path, card.owner_id); }
    catch (cleanupError) { console.warn('Could not remove replaced, unreferenced card art.', cleanupError); }
  }
  return path;
}

/** Save an owner's replacement fusion art without changing shared artwork. */
export async function savePersonalFusionArtworkUpload(
  card: { id: string; owner_id: string; image_path: string | null },
  file: File,
): Promise<string> {
  const prepared = await prepareFusionArt(file);
  const extension = prepared.type === 'image/jpeg' ? 'jpg' : prepared.type.split('/')[1] || 'webp';
  const path = `${card.owner_id}/${card.id}/personal-uploads/${crypto.randomUUID()}.${extension}`;
  let uploaded = false;

  try {
    await uploadFusionArt(path, prepared);
    uploaded = true;
    await saveArtworkWithReconciliation(
      () => requireDb().from('cards').update({
        image_path: path,
        crop_x: 50,
        crop_y: 50,
        crop_zoom: 1,
      }).eq('id', card.id).eq('owner_id', card.owner_id),
      async () => {
        const { data, error } = await requireDb().from('cards')
          .select('image_path,crop_x,crop_y,crop_zoom')
          .eq('id', card.id).eq('owner_id', card.owner_id).maybeSingle();
        if (error) throw error;
        return data?.image_path === path
          && data.crop_x === 50
          && data.crop_y === 50
          && Number(data.crop_zoom) === 1;
      },
    );
    uploaded = false;
  } catch (error) {
    if (uploaded && !(error instanceof ArtworkSaveUncertainError)) {
      try { await removePersonalArtworkIfUnreferenced(path, card.owner_id); }
      catch (cleanupError) { console.warn('Could not clean up an unreferenced personal fusion upload.', cleanupError); }
    }
    throw error;
  }

  const previousPersonalPath = card.image_path
    && [
      `${card.owner_id}/${card.id}/personal-uploads/`,
      `${card.owner_id}/${card.id}/uploaded/`,
      `${card.owner_id}/${card.id}/cloudflare-crops/`,
    ].some(prefix => card.image_path!.startsWith(prefix));
  if (previousPersonalPath && card.image_path !== path) {
    try { await removePersonalArtworkIfUnreferenced(card.image_path, card.owner_id); }
    catch (cleanupError) { console.warn('Could not remove replaced, unreferenced fusion artwork.', cleanupError); }
  }
  return path;
}

export type GeneratedFusionArt = { imagePath: string; cached: boolean };

/**
 * Request AI-generated fusion art for the given ingredient animals from the
 * runtime endpoint. Uses the same /api fetch pattern as the other beast
 * endpoints (relative URL plus the bearer token from the Supabase session).
 */
export async function requestGeneratedFusionArt(
  parentCardIds: string[],
  artRequestId: string,
): Promise<GeneratedFusionArt> {
  const db = requireDb();
  const { data, error } = await db.auth.getSession();
  if (error) throw new Error(error.message);
  const session = data.session;
  const token = session?.access_token;
  const userId = session?.user.id;
  if (!token || !userId) throw new Error("Sign in again to generate fusion art.");
  const input: FusionArtRequest = {
    parent_card_ids: parentCardIds,
    art_request_id: artRequestId,
  };
  let response: Response;
  try {
    response = await fetch("/api/beast/fuse-art", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(135_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error("Cloudflare artwork request timed out after about 2 minutes.");
    }
    throw error;
  }
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as { error?: unknown } | null;
    throw new Error(typeof failure?.error === 'string' ? failure.error : "Fusion art generation is temporarily unavailable.");
  }
  const body = (await response.json()) as FusionArtResponse;
  if (typeof body.image_path !== "string" || !body.image_path.startsWith(`${userId}/fusions/`) || typeof body.cached !== 'boolean') {
    throw new Error("Fusion art generation returned an unexpected response.");
  }
  return { imagePath: body.image_path, cached: body.cached };
}

export async function loadFusionArtRetryCredits(): Promise<number> {
  const { data, error } = await requireDb().auth.getSession();
  if (error) throw new Error(error.message);
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again to check artwork retry credits.');
  const response = await fetch('/api/beast/fuse-art/retries', {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null) as { credits?: unknown; error?: unknown } | null;
  if (!response.ok || !body || !Number.isInteger(body.credits) || Number(body.credits) < 0) {
    throw new Error(typeof body?.error === 'string' ? body.error : 'Could not check artwork retry credits.');
  }
  return Number(body.credits);
}

export async function requestFusionArtRetry(
  cardId: string,
  artRequestId: string,
): Promise<{ imagePath: string; credits: number }> {
  const db = requireDb();
  const { data, error } = await db.auth.getSession();
  if (error) throw new Error(error.message);
  const token = data.session?.access_token;
  const userId = data.session?.user.id;
  if (!token || !userId) throw new Error('Sign in again to generate fusion art.');
  const response = await fetch('/api/beast/fuse-art/retry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      card_id: cardId,
      art_request_id: artRequestId,
    }),
    signal: AbortSignal.timeout(135_000),
  });
  const body = await response.json().catch(() => null) as { image_path?: unknown; credits?: unknown; error?: unknown } | null;
  const expectedPrefix = `${userId}/${cardId}/cloudflare-retries/`;
  if (!response.ok) {
    throw new Error(typeof body?.error === 'string' ? body.error : 'Fusion art generation is temporarily unavailable.');
  }
  if (typeof body?.image_path !== 'string' || !body.image_path.startsWith(expectedPrefix)
    || !Number.isInteger(body.credits) || Number(body.credits) < 0) {
    throw new Error('Fusion art generation returned an unexpected response.');
  }
  return { imagePath: body.image_path, credits: Number(body.credits) };
}
