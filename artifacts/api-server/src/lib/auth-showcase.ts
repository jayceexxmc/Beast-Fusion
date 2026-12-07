import { randomInt } from 'node:crypto';
import type { AuthShowcase, AuthShowcaseCard } from '@workspace/api-zod';

type CatalogRow = {
  id?: string;
  identity?: string;
  name: string;
  element: string;
  secondary_element?: string | null;
  tertiary_element?: string | null;
  power: number;
  rarity: string;
};
type SharedRow = {
  identity: string;
  name: string | null;
  element: string | null;
  power: number | null;
  rarity: string | null;
  image_path: string;
  retired: boolean;
};
export type ShowcaseCandidate = Omit<AuthShowcaseCard, 'image_url'> & { image_path: string };
const rarities = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'] as const;
const MAX_SHOWCASE_CARDS = 144;
const MAX_SHOWCASE_FUSIONS = Math.floor(MAX_SHOWCASE_CARDS * 2 / 3);

/** Only approved catalog-art files, never a player's original/private upload. */
export function showcasePool(shared: SharedRow[], animals: CatalogRow[], fusions: CatalogRow[]): ShowcaseCandidate[] {
  // Both admin uploads (catalog/...) and approved player submissions
  // (reviewer UUID/...) live in catalog-art. Only paths referenced by the
  // active shared-default record are eligible, never discovery-art/card-art.
  const defaults = new Map(shared.filter(row => row.retired === false
    && /^(catalog|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/[a-z0-9-]+\.(webp|png|jpe?g)$/i.test(row.image_path)).map(row => [row.identity, row]));
  const result: ShowcaseCandidate[] = [];
  for (const [category, rows] of [['Fusion', fusions], ['Animal', animals]] as const) {
    for (const row of rows) {
      const identity = category === 'Fusion' ? row.identity : `animal:${row.id}`;
      const art = identity ? defaults.get(identity) : undefined;
      if (!identity || !art) continue;
      const rarity = (art.rarity || row.rarity).toLowerCase().replace(/^mythic$/, 'mythical');
      if (!rarities.includes(rarity as typeof rarities[number])) continue;
      result.push({
        id: identity, name: art.name || row.name, category,
        rarity: rarity as AuthShowcaseCard['rarity'],
        element: art.element || row.element,
        secondary_element: row.secondary_element ?? null,
        tertiary_element: row.tertiary_element ?? null,
        power: art.power ?? row.power, image_path: art.image_path,
      });
    }
  }
  return result;
}

function shuffled<T>(rows: T[]): T[] {
  const result = [...rows];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Include every available rarity, then aim for two Fusions per Animal.
 * Keep the sample smaller when public Fusions are scarce, rather than
 * diluting them with dozens of Animals or inventing unapproved artwork.
 */
export function sampleShowcase(pool: ShowcaseCandidate[]): ShowcaseCandidate[] {
  const candidates = shuffled(pool);
  const chosen = new Map<string, ShowcaseCandidate>();
  for (const rarity of rarities) {
    const card = candidates.find(card => card.rarity === rarity && card.category === 'Fusion')
      ?? candidates.find(card => card.rarity === rarity);
    if (card) chosen.set(card.id, card);
  }
  for (const card of candidates.filter(card => card.category === 'Fusion')) {
    if ([...chosen.values()].filter(card => card.category === 'Fusion').length >= MAX_SHOWCASE_FUSIONS) break;
    chosen.set(card.id, card);
  }
  const fusionCount = [...chosen.values()].filter(card => card.category === 'Fusion').length;
  const maxAnimals = fusionCount ? Math.max(chosen.size - fusionCount, Math.ceil(fusionCount / 2)) : MAX_SHOWCASE_CARDS;
  for (const card of candidates.filter(card => card.category === 'Animal')) {
    if (chosen.size >= MAX_SHOWCASE_CARDS || chosen.size - fusionCount >= maxAnimals) break;
    chosen.set(card.id, card);
  }
  return shuffled([...chosen.values()]);
}

let cache: { until: number; value: AuthShowcase } | undefined;
let pending: Promise<AuthShowcase> | undefined;
let retryAfter = 0;

export async function loadAuthShowcase(): Promise<AuthShowcase> {
  if (cache && cache.until > Date.now()) return cache.value;
  if (pending) return pending;
  if (Date.now() < retryAfter) throw new Error('Catalog showcase cooling down');
  pending = (async () => {
    const base = process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) throw new Error('Catalog showcase is not configured');
    const headers = { apikey: key, Authorization: `Bearer ${key}` };
    async function rows<T>(table: string, select: string, filters: Record<string, string> = {}): Promise<T[]> {
      const result: T[] = [];
      // Bounded, paginated metadata reads; shared across all anonymous visitors.
      for (let offset = 0; offset < 6000; offset += 1000) {
        const query = new URLSearchParams({ select, ...filters, order: table === 'bf_animal_catalog' ? 'id' : 'identity', limit: '1000', offset: String(offset) });
        const response = await fetch(`${base}/rest/v1/${table}?${query}`, { headers, signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('Public catalog metadata unavailable');
        const page = await response.json() as T[];
        if (!Array.isArray(page)) throw new Error('Unexpected catalog response');
        result.push(...page);
        if (page.length < 1000) break;
      }
      return result;
    }
    const [shared, animals, fusions] = await Promise.all([
      rows<SharedRow>('bf_shared_defaults', 'identity,name,element,power,rarity,image_path,retired', { retired: 'eq.false', image_path: 'not.is.null' }),
      rows<CatalogRow>('bf_animal_catalog', 'id,name,element,power,rarity'),
      rows<CatalogRow>('bf_discoveries', 'identity,name,element,secondary_element,tertiary_element,power,rarity', { kind: 'eq.fusion' }),
    ]);
    const chosen = sampleShowcase(showcasePool(shared, animals, fusions));
    if (!chosen.length) throw new Error('No approved catalog artwork is available');
    const signing = await fetch(`${base}/storage/v1/object/sign/catalog-art`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: [...new Set(chosen.map(card => card.image_path))], expiresIn: 3600 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!signing.ok) throw new Error('Catalog artwork unavailable');
    const signed = await signing.json() as { path: string; signedURL?: string; error?: string }[];
    if (!Array.isArray(signed)) throw new Error('Unexpected catalog artwork response');
    const urls = new Map(signed.filter(row => !row.error && row.signedURL?.startsWith('/object/sign/catalog-art/'))
      .map(row => [row.path, new URL(`/storage/v1${row.signedURL}`, base).href]));
    const cards = chosen.flatMap(({ image_path, ...card }) => {
      const image_url = urls.get(image_path);
      return image_url ? [{ ...card, image_url }] : [];
    });
    if (!cards.length) throw new Error('Catalog artwork could not be signed');
    const value = { cards };
    cache = { until: Date.now() + 5 * 60_000, value };
    return value;
  })().catch(error => {
    retryAfter = Date.now() + 10_000;
    throw error;
  }).finally(() => { pending = undefined; });
  return pending;
}
