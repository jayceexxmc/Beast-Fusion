import { Router } from 'express';
import { GenerateFusionArtBody, GenerateFusionArtResponse } from '@workspace/api-zod';
import { GameError, miniUser } from '../lib/minigames-service';
import { logger } from '../lib/logger';
import {
  createFusionArtwork,
  fusionArtCacheKey,
  prepareFusionReferenceImage,
  type FusionArtReference,
} from '../lib/fusion-art-generation';
import { fusionArtRetryBalance, fusionArtRetryRpc, validStoreId } from '../lib/store-service';


const router = Router();


// Same shape as the per-router in-memory rate limiters used elsewhere in this
// codebase (see beast-store.ts): key -> { count, until } over a rolling window.
const rates = new Map<string, { count: number; until: number }>();
const FUSE_WINDOW_MS = 10 * 60_000;
const FUSE_MAX_PER_USER = 20;
const FUSE_MAX_PER_IP = 60;
function limited(key: string, limit: number) {
  const now = Date.now();
  if (rates.size > 1000) for (const [k, v] of rates) if (v.until < now) rates.delete(k);
  if (rates.size >= 2000 && !rates.has(key)) rates.delete(rates.keys().next().value!);
  const old = rates.get(key), value = old && old.until > now ? old : { count: 0, until: now + FUSE_WINDOW_MS };
  rates.set(key, value);
  return ++value.count > limit;
}

function storageConfig(): { base: string; key: string } {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new GameError('Supabase storage is not configured on this server.', 503);
  return { base, key };
}

router.get('/beast/fuse-art/retries', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  try {
    const userId = await miniUser(req.get('authorization') || '');
    res.json({ credits: await fusionArtRetryBalance(userId) });
  } catch (error) {
    if (error instanceof GameError) res.status(error.status).json({ error: error.message });
    else { req.log.warn('Artwork retry balance lookup failed'); res.status(503).json({ error: 'Could not check your artwork retry credits.' }); }
  }
});


type OwnedIngredient = {
  id: string;
  name: string;
  category: string;
  owner_id: string;
  copies: number;
  standalone_variant_id: string | null;
  shared_image_path: string | null;
};

async function ownedIngredientRows(
  base: string,
  key: string,
  userId: string,
  cardIds: string[],
  options: { allowVariants?: boolean; requireDuplicates?: boolean; requireAll?: boolean } = {},
): Promise<OwnedIngredient[]> {
  const query = new URLSearchParams({
    select: 'id,name,category,owner_id,copies,standalone_variant_id,shared_image_path',
    id: `in.(${cardIds.join(',')})`,
    owner_id: `eq.${userId}`,
    category: 'in.(Animal,Fusion)',
  });
  const response = await fetch(`${base}/rest/v1/cards?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new GameError('Could not verify ownership of the fusion ingredients.', 503);
  }
  const rows = await response.json() as OwnedIngredient[];
  const byId = new Map(rows.map(row => [row.id, row]));
  if (options.requireAll !== false && cardIds.some(id => !byId.has(id))) {
    throw new GameError('Choose ingredients that are still in your collection.', 403);
  }
  return cardIds.map(id => byId.get(id)).filter((row): row is OwnedIngredient => Boolean(row)).map(row => {
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80
      || !['Animal', 'Fusion'].includes(row.category ?? '')) {
      throw new GameError('The selected fusion ingredients are invalid.', 400);
    }
    if (row.standalone_variant_id && !options.allowVariants) {
      throw new GameError('Variants cannot be used as fusion ingredients.', 400);
    }
    if (options.requireDuplicates !== false && (!Number.isInteger(row.copies) || row.copies < 2)) {
      throw new GameError('Each ingredient needs a spare copy before it can be fused.', 400);
    }
    return row;
  });
}

function ingredientImagePath(row: OwnedIngredient): string | null {
  // Only send public/shared catalog art as a Cloudflare reference. image_path
  // can point to a player's private upload or crop and must never be shared.
  return row.shared_image_path;
}

async function loadIngredientReferences(
  base: string,
  key: string,
  ingredients: OwnedIngredient[],
): Promise<FusionArtReference[]> {
  const references = await Promise.all(ingredients.map(async (ingredient) => {
    const path = ingredientImagePath(ingredient);
    if (!path || path.startsWith('/') || path.includes('..') || path.includes('\\')
      || /^https?:/i.test(path) || path.includes('?') || path.includes('#')) return null;
    try {
      const response = await fetch(`${base}/storage/v1/object/card-art/${path.split('/').map(encodeURIComponent).join('/')}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        logger.warn({ status: response.status }, 'Fusion ingredient reference art was not available');
        return null;
      }
      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > 10 * 1024 * 1024) {
        logger.warn({ contentLength }, 'Fusion ingredient reference art exceeded the size limit');
        return null;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 10 * 1024 * 1024) return null;
      const prepared = await prepareFusionReferenceImage(bytes);
      return { animalName: ingredient.name.trim(), bytes: prepared };
    } catch (error) {
      logger.warn({ error: String(error) }, 'Fusion ingredient reference art could not be prepared');
      return null;
    }
  }));
  return references.filter((reference): reference is FusionArtReference => reference !== null);
}

async function ownedFusionParentIds(base: string, key: string, userId: string, cardId: string): Promise<string[]> {
  const query = new URLSearchParams({
    select: 'recipe',
    id: `eq.${cardId}`,
    owner_id: `eq.${userId}`,
    category: 'eq.Fusion',
    limit: '1',
  });
  const response = await fetch(`${base}/rest/v1/cards?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return [];
  const rows = await response.json() as { recipe?: { parents?: unknown } | null }[];
  const parents = rows[0]?.recipe?.parents;
  return Array.isArray(parents)
    ? parents.filter((id): id is string => typeof id === 'string' && validStoreId(id)).slice(0, 3)
    : [];
}


router.post('/beast/fuse-art', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const startedAt = Date.now();
  let artRequestId: string | undefined;
  try {
    const userId = await miniUser(req.get('authorization') || '');
    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (limited(`ip:${clientKey}`, FUSE_MAX_PER_IP) || limited(`user:${userId}`, FUSE_MAX_PER_USER)) {
      throw new GameError('Too many fusion art requests. Please wait a few minutes.', 429);
    }

    const parsed = GenerateFusionArtBody.safeParse(req.body);
    if (!parsed.success) throw new GameError('Choose two or three owned ingredients and a valid artwork request ID.', 400);
    const { parent_card_ids: parentCardIds, art_request_id: requestId } = parsed.data;
    if (new Set(parentCardIds).size !== parentCardIds.length) {
      throw new GameError('Choose two or three different ingredients.', 400);
    }
    artRequestId = requestId;

    const { base, key: serviceKey } = storageConfig();
    const ingredients = await ownedIngredientRows(base, serviceKey, userId, parentCardIds);
    const animals = ingredients.map(ingredient => ingredient.name.trim());
    const references = await loadIngredientReferences(base, serviceKey, ingredients);
    const key = fusionArtCacheKey(animals, references);
    if (key.split('+').some((part) => part.length === 0)) {
      throw new GameError('Each animal name must contain at least one letter or digit.', 400);
    }

    // Keep one shared generation per ingredient combination, then copy it to a
    // player-owned path so the existing fusion-create RPC can safely attach it.
    const playerImagePath = `${userId}/fusions/generated/${requestId}.jpg`;
    req.log.info({ artRequestId, ingredientCount: parentCardIds.length }, 'Fusion art request started');
    const { cached } = await createFusionArtwork(animals, playerImagePath, false, references);
    req.log.info({ artRequestId, cached, referenceCount: references.length, durationMs: Date.now() - startedAt }, 'Fusion art request completed');
    res.json(GenerateFusionArtResponse.parse({ image_path: playerImagePath, cached }));
  } catch (error) {
    if (error instanceof GameError) {
      req.log.warn({ artRequestId, status: error.status, durationMs: Date.now() - startedAt, message: error.message }, 'Fusion art request failed');
      res.status(error.status).json({ error: error.message });
    }
    else {
      req.log.warn({ artRequestId, durationMs: Date.now() - startedAt, error: String(error) }, 'Fusion art request failed');
      res.status(503).json({ error: 'Fusion art generation is temporarily unavailable.' });
    }
  }
});

router.post('/beast/fuse-art/retry', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  const startedAt = Date.now();
  let userId: string | undefined;
  let requestId: string | undefined;
  let cardId: string | undefined;
  let reserved = false;
  try {
    userId = await miniUser(req.get('authorization') || '');
    const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
    if (limited(`ip:${clientKey}`, FUSE_MAX_PER_IP) || limited(`user:${userId}`, FUSE_MAX_PER_USER)) {
      throw new GameError('Too many fusion art requests. Please wait a few minutes.', 429);
    }
    if (!validStoreId(req.body?.art_request_id) || !validStoreId(req.body?.card_id)) {
      throw new GameError('Choose a fusion and a valid artwork request ID.', 400);
    }
    requestId = req.body.art_request_id;
    cardId = req.body.card_id;
    const reservation = await fusionArtRetryRpc<{
      reserved?: boolean;
      already_completed?: boolean;
      image_path?: string;
      credits: number;
      card_name?: string;
      ingredients?: string[];
    }>('reserve', { user_id: userId, card_id: cardId, request_id: requestId });
    if (reservation.already_completed && reservation.image_path) {
      res.json({ image_path: reservation.image_path, credits: reservation.credits, cached: false, already_completed: true });
      return;
    }
    const ingredients = reservation.ingredients;
    if (!reservation.reserved || !Array.isArray(ingredients)) {
      throw new GameError('The artwork retry could not be reserved. Please try again.', 503);
    }
    reserved = true;
    const destinationPath = `${userId}/${cardId}/cloudflare-retries/${requestId}.jpg`;
    const { base, key: serviceKey } = storageConfig();
    const parentIds = await ownedFusionParentIds(base, serviceKey, userId!, cardId!);
    const parentRows = parentIds.length >= 2
      ? await ownedIngredientRows(base, serviceKey, userId!, parentIds, {
        allowVariants: true,
        requireDuplicates: false,
        requireAll: false,
      })
      : [];
    const references = await loadIngredientReferences(base, serviceKey, parentRows);
    req.log.info({ artRequestId: requestId, cardId }, 'Paid Fusion artwork retry started');
    const { cached } = await createFusionArtwork(ingredients, destinationPath, true, references);
    const completed = await fusionArtRetryRpc<{ image_path: string; credits: number; already_completed?: boolean }>(
      'complete', { user_id: userId, card_id: cardId, request_id: requestId, image_path: destinationPath });
    reserved = false;
    req.log.info({ artRequestId: requestId, durationMs: Date.now() - startedAt }, 'Paid Fusion artwork retry completed');
    res.json({ image_path: completed.image_path, credits: completed.credits, cached });
  } catch (error) {
    if (reserved && userId && requestId) {
      try { await fusionArtRetryRpc('release', { user_id: userId, request_id: requestId }); }
      catch { req.log.warn({ artRequestId: requestId }, 'Artwork retry credit release will be recovered after its reservation expires'); }
    }
    if (error instanceof GameError) {
      req.log.warn({ artRequestId: requestId, status: error.status, durationMs: Date.now() - startedAt, message: error.message }, 'Paid Fusion artwork retry failed');
      res.status(error.status).json({ error: error.message });
    } else {
      req.log.warn({ artRequestId: requestId, durationMs: Date.now() - startedAt, error: String(error) }, 'Paid Fusion artwork retry failed');
      res.status(503).json({ error: 'Fusion art generation is temporarily unavailable. Your retry credit will be returned.' });
    }
  }
});

export default router;
