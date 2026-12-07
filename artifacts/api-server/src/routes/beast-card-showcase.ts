import { Router, type Request, type Response } from 'express';
import {
  CreateCardShowcaseListingBody,
  CreateCardShowcaseListingResponse,
  GetCardShowcaseResponse,
  GetCardShowcaseQueryParams,
  LikeCardShowcaseListingResponse,
  RemoveCardShowcaseListingResponse,
} from '@workspace/api-zod';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';

const router = Router();
type ShowcaseArtCard = { shared_image_path?: string | null; [key: string]: unknown };
type ShowcaseEntry = { card?: ShowcaseArtCard | null; [key: string]: unknown };
type ShowcaseDbPage = {
  entries: ShowcaseEntry[];
  my_listing?: ShowcaseEntry | null;
  [key: string]: unknown;
};
type ShowcaseMutation = {
  status?: string;
  listing_id?: string;
  card_id?: string | null;
  listed_at?: string | null;
  expires_at?: string | null;
  likes_count?: number | null;
  liker_rewards?: { coins: number; medals: number; gems: number } | null;
  owner_rewards?: { coins: number; medals: number; gems: number } | null;
};

const signedArt = new Map<string, { url: string; until: number }>();
const pendingArt = new Map<string, Promise<string | null>>();

async function signArt(bucket: 'catalog-art' | 'card-art', pathValue: string | null | undefined, ownerId?: string): Promise<string | null> {
  const path = pathValue?.trim();
  if (!path || path.length > 1500) return null;
  const segments = path.split('/');
  if (path.startsWith('/') || segments.some((part) => !part || part === '.' || part === '..')) return null;
  if (bucket === 'catalog-art' && path.startsWith('shared:')) return signArt(bucket, path.slice('shared:'.length));
  if (bucket === 'card-art' && (!ownerId || segments[0]?.toLowerCase() !== ownerId.toLowerCase())) return null;
  const key = `${bucket}:${path}`;
  const cached = signedArt.get(key);
  if (cached && cached.until > Date.now()) return cached.url;
  const existing = pendingArt.get(key);
  if (existing) return existing;

  const job = (async () => {
    const base = process.env.VITE_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !serviceKey) return null;
    try {
      const encoded = segments.map(encodeURIComponent).join('/');
      const response = await fetch(`${base}/storage/v1/object/sign/${bucket}/${encoded}`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn: 1800 }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return null;
      const body = await response.json() as { signedURL?: string };
      if (!body.signedURL?.startsWith(`/object/sign/${bucket}/`)) return null;
      const url = new URL(`/storage/v1${body.signedURL}`, base).href;
      if (signedArt.size >= 500) signedArt.delete(signedArt.keys().next().value!);
      signedArt.set(key, { url, until: Date.now() + 20 * 60_000 });
      return url;
    } catch {
      return null;
    }
  })();
  pendingArt.set(key, job);
  try {
    return await job;
  } finally {
    pendingArt.delete(key);
  }
}

async function signShowcaseArt(path: string | null | undefined) {
  return signArt('catalog-art', path);
}

async function signOwnerCardArt(path: string | null | undefined, ownerId: string) {
  return signArt('card-art', path, ownerId);
}

async function publicCard(card: ShowcaseArtCard | null | undefined, ownerId: string, isOwner: boolean) {
  if (!card) return null;
  const { shared_image_path, owner_image_path, ...safeCard } = card;
  const artUrl = isOwner
    ? await signOwnerCardArt(typeof owner_image_path === 'string' ? owner_image_path : null, ownerId)
    : null;
  return { ...safeCard, art_url: artUrl ?? await signShowcaseArt(shared_image_path) };
}

async function publicEntry(entry: ShowcaseEntry, viewerId: string, isOwnListing = false) {
  const ownerId = typeof entry.owner_id === 'string' ? entry.owner_id : viewerId;
  const isOwner = isOwnListing || ownerId === viewerId || entry.is_mine === true;
  return { ...entry, card: await publicCard(entry.card, ownerId, isOwner) };
}

function responseFromMutation(result: ShowcaseMutation) {
  return {
    status: result.status,
    listing_id: result.listing_id,
    card_id: result.card_id ?? null,
    listed_at: result.listed_at ?? null,
    expires_at: result.expires_at ?? null,
    likes_count: result.likes_count ?? null,
    liker_rewards: result.liker_rewards ?? null,
    owner_rewards: result.owner_rewards ?? null,
  };
}

function sendError(req: Request, res: Response, error: unknown, fallback: string) {
  if (!(error instanceof GameError)) {
    req.log.warn(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      'Card showcase request failed',
    );
  }
  const status = error instanceof GameError ? error.status : 503;
  const message = error instanceof GameError ? error.message : fallback;
  res.status(status).json({ error: message });
}

router.get('/beast/card-showcase', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const authorization = req.get('authorization') || '';
    const viewerId = await miniUser(authorization);
    const parsedQuery = GetCardShowcaseQueryParams.safeParse({
      sort: req.query.sort,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : req.query.page,
      page_size: typeof req.query.page_size === 'string' ? Number(req.query.page_size) : req.query.page_size,
      seed: typeof req.query.seed === 'string' ? Number(req.query.seed) : req.query.seed,
    });
    if (!parsedQuery.success) throw new GameError('Choose valid card showcase filters');
    const { sort, page, page_size, seed } = parsedQuery.data;
    const result = await miniRpc<ShowcaseDbPage>('bf_card_showcase_page', {
      p_sort: sort,
      p_page: page,
      p_page_size: page_size,
      p_seed: seed,
    }, authorization);
    const [entries, myListing] = await Promise.all([
      Promise.all((result.entries ?? []).map(entry => publicEntry(entry, viewerId))),
      result.my_listing ? publicEntry(result.my_listing, viewerId, true) : Promise.resolve(null),
    ]);
    res.json(GetCardShowcaseResponse.parse({ ...result, entries, my_listing: myListing }));
  } catch (error) {
    sendError(req, res, error, 'The card showcase is temporarily unavailable. Please try again.');
  }
});

router.post('/beast/card-showcase/listings', async (req, res): Promise<void> => {
  try {
    const authorization = req.get('authorization') || '';
    await miniUser(authorization);
    const body = CreateCardShowcaseListingBody.safeParse(req.body);
    if (!body.success) throw new GameError('Choose a card from your collection');
    const result = await miniRpc<ShowcaseMutation>('bf_card_showcase_list', {
      p_card: body.data.card_id,
      p_request_id: body.data.request_id,
    }, authorization);
    res.status(201).json(CreateCardShowcaseListingResponse.parse(responseFromMutation(result)));
  } catch (error) {
    sendError(req, res, error, 'Your card could not be listed. Please try again.');
  }
});

router.delete('/beast/card-showcase/listings/:listing_id', async (req, res): Promise<void> => {
  try {
    const authorization = req.get('authorization') || '';
    await miniUser(authorization);
    const listingId = String(req.params.listing_id || '');
    if (!/^[a-f0-9-]{36}$/i.test(listingId)) throw new GameError('Choose a valid card listing');
    const result = await miniRpc<ShowcaseMutation>('bf_card_showcase_remove', {
      p_listing: listingId,
    }, authorization);
    res.json(RemoveCardShowcaseListingResponse.parse(responseFromMutation(result)));
  } catch (error) {
    sendError(req, res, error, 'This card listing could not be removed. Please try again.');
  }
});

router.post('/beast/card-showcase/listings/:listing_id/likes', async (req, res): Promise<void> => {
  try {
    const authorization = req.get('authorization') || '';
    await miniUser(authorization);
    const listingId = String(req.params.listing_id || '');
    if (!/^[a-f0-9-]{36}$/i.test(listingId)) throw new GameError('Choose a valid card listing');
    const result = await miniRpc<ShowcaseMutation>('bf_card_showcase_like', {
      p_listing: listingId,
    }, authorization);
    res.json(LikeCardShowcaseListingResponse.parse(responseFromMutation(result)));
  } catch (error) {
    sendError(req, res, error, 'This card could not be liked. Please try again.');
  }
});

export default router;
