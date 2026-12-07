import { Router } from 'express';
import {
  GetProfileCareShowcaseQueryParams,
  GetProfileCareShowcaseResponse,
} from '@workspace/api-zod';
import { GameError, miniRpc } from '../lib/minigames-service';

const router = Router();
type ArtBucket = 'card-art' | 'catalog-art' | 'discovery-art';
type CarePetRow = {
  level: number;
  xp: number;
  card: Record<string, unknown>;
  art: {
    image_path?: string | null;
    shared_image_path?: string | null;
    discovery_private_image_path?: string | null;
  };
};
const signedArt = new Map<string, { url: string; until: number }>();
const pendingArt = new Map<string, Promise<string | null>>();

function resolveArt(art: CarePetRow['art'], category?: unknown): { bucket: ArtBucket; path: string } | null {
  if (category === 'Fakimal') {
    const sharedImagePath = art.shared_image_path
      ?? (art.image_path?.startsWith('shared:') ? art.image_path.slice('shared:'.length) : null);
    return sharedImagePath ? { bucket: 'catalog-art', path: sharedImagePath } : null;
  }
  const privateDiscovery = art.discovery_private_image_path;
  if (privateDiscovery) return { bucket: 'discovery-art', path: privateDiscovery.replace(/^discovery:/, '') };
  const imagePath = art.image_path;
  if (imagePath?.startsWith('shared:')) return { bucket: 'catalog-art', path: imagePath.slice('shared:'.length) };
  if (imagePath?.startsWith('discovery:')) return { bucket: 'discovery-art', path: imagePath.slice('discovery:'.length) };
  if (imagePath) return { bucket: 'card-art', path: imagePath };
  if (art.shared_image_path) return { bucket: 'catalog-art', path: art.shared_image_path };
  return null;
}

async function signCareArt(bucket: ArtBucket, path: string): Promise<string | null> {
  const segments = path.split('/');
  if (!path || path.length > 1500 || path.startsWith('/') || segments.some((part) => !part || part === '.' || part === '..')) return null;
  const cacheKey = `${bucket}:${path}`;
  const cached = signedArt.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.url;
  const existing = pendingArt.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    const base = process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return null;
    try {
      const encoded = segments.map(encodeURIComponent).join('/');
      const response = await fetch(`${base}/storage/v1/object/sign/${bucket}/${encoded}`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 1800 }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return null;
      const body = await response.json() as { signedURL?: string };
      if (!body.signedURL?.startsWith(`/object/sign/${bucket}/`)) return null;
      const url = new URL(`/storage/v1${body.signedURL}`, base).href;
      if (signedArt.size >= 500) signedArt.delete(signedArt.keys().next().value!);
      signedArt.set(cacheKey, { url, until: Date.now() + 20 * 60_000 });
      return url;
    } catch {
      return null;
    }
  })();
  pendingArt.set(cacheKey, job);
  try { return await job; } finally { pendingArt.delete(cacheKey); }
}

router.get('/beast/profile-care-showcase', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'public, max-age=300, s-maxage=300, stale-while-revalidate=300');
  try {
    const query = GetProfileCareShowcaseQueryParams.safeParse({ profile_id: req.query.profile_id });
    if (!query.success) throw new GameError('Choose a valid player profile');
    const rows = await miniRpc<CarePetRow[]>('bf_profile_care_showcase', { p_profile: query.data.profile_id });
    const payload = await Promise.all(rows.map(async (pet) => {
      const target = pet.art ? resolveArt(pet.art, pet.card.category) : null;
      return {
        level: pet.level,
        xp: pet.xp,
        card: pet.card,
        art_url: target ? await signCareArt(target.bucket, target.path) : null,
      };
    }));
    res.json(GetProfileCareShowcaseResponse.parse({ pets: payload }));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      'Profile Care Den showcase request failed',
    );
    const unavailable = error instanceof GameError && error.message === 'Profile is unavailable';
    const status = unavailable ? 404 : error instanceof GameError ? error.status : 503;
    const message = unavailable ? 'This profile is unavailable.' :
      error instanceof GameError ? error.message : 'The Care Den profile showcase is temporarily unavailable.';
    res.status(status).json({ error: message });
  }
});

export default router;
