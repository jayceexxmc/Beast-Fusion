import { requireDb } from '@/lib/beast-db';
import type { CosmeticKind } from '@/lib/cosmetics-db';

export type DailySpinnerCard = {
  id: string;
  name: string;
  element: string;
  secondary_element?: string | null;
  tertiary_element?: string | null;
  power: number;
  rarity: string;
  complex_ability_id?: string | null;
  category?: 'Animal' | 'Fusion' | string | null;
  species?: string | null;
  scientific_name?: string | null;
  art_seed?: number | null;
  image_path?: string | null;
  shared_name?: string | null;
  shared_image_path?: string | null;
  variant_id?: string | null;
  standalone_variant_id?: string | null;
  variant_label?: string | null;
  crop_x?: number | null;
  crop_y?: number | null;
};

export type VariantCardLookup = {
  id: string;
  label: string;
  parent_identity: string | null;
  parent_name: string;
  image_path?: string | null;
  effective_stats?: {
    element: string;
    secondary_element?: string | null;
    tertiary_element?: string | null;
    power: number;
    rarity: string;
    category?: 'Animal' | 'Fusion';
  } | null;
  standalone_stats?: {
    element: string;
    secondary_element?: string | null;
    tertiary_element?: string | null;
    power: number;
    rarity: string;
    category?: 'Animal' | 'Fusion';
  } | null;
};

export type DailySpinnerReward =
  | { kind: 'card'; category: string; rarity: string; card: DailySpinnerCard; is_new?: boolean }
  | { kind: 'variant'; category: 'variant'; variant: VariantCardLookup & { founder_username?: string | null } }
  | { kind: 'cosmetic'; category: 'cosmetic'; item: { key: string; kind: CosmeticKind; name: string; symbol: string; image_path?: string | null } }
  | { kind: 'coins'; category: 'coins_1000' | 'coins_5000' | 'coins_10000'; quantity: number }
  | { kind: 'variant_token'; category: 'variant'; quantity: number };
export type DailySpinnerVariant = Extract<DailySpinnerReward, { kind: 'variant' }>['variant'];

export type DailySpinnerReceipt = {
  request_id: string;
  claimed_at: string;
  next_at: string;
  reward: DailySpinnerReward;
  already_applied?: boolean;
};

export type DailySpinnerState = {
  server_time: string;
  available: boolean;
  eligible: boolean;
  next_at: string | null;
  last_claim: DailySpinnerReceipt | null;
  card_pool_counts: Record<'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic', number>;
  cosmetic_pool_count: number;
  unavailable_reason: string | null;
  variant_fallback: string;
};

async function spinnerRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message || 'The spinner service is temporarily unavailable.');
  return data as T;
}

export function loadDailySpinner(): Promise<DailySpinnerState> {
  return spinnerRpc<DailySpinnerState>('bf_daily_spinner_state');
}

export function claimDailySpinner(requestId: string): Promise<DailySpinnerReceipt> {
  return spinnerRpc<DailySpinnerReceipt>('bf_daily_spinner_claim', { p_request: requestId });
}

/** Prefer the player's separate variant card, with a base-card fallback for accounts not yet on the standalone-card migration. */
export async function loadOwnedVariantCard(userId: string, variant: VariantCardLookup): Promise<DailySpinnerCard> {
  const db = requireDb();
  let { data, error } = await db.from('cards').select('*').eq('owner_id', userId).eq('standalone_variant_id', variant.id).maybeSingle();
  if (error && !variant.parent_identity) throw new Error(error.message || 'The standalone variant card could not be loaded.');
  if (error) { data = null; error = null; }
  if (!data) {
    const legacy = await db.from('cards').select('*').eq('owner_id', userId).eq('variant_id', variant.id).maybeSingle();
    if (!legacy.error) data = legacy.data;
    else if (!variant.parent_identity) throw new Error(legacy.error.message || 'The variant card could not be loaded.');
  }
  if (!data && variant.parent_identity) {
    let query = db.from('cards').select('*').eq('owner_id', userId);
    if (variant.parent_identity.startsWith('animal:')) query = query.eq('source_catalog_id', variant.parent_identity.slice('animal:'.length));
    else query = query.eq('discovery_identity', variant.parent_identity);
    const fallback = await query.order('created_at', { ascending: true }).limit(1).maybeSingle();
    data = fallback.data; error = fallback.error;
  }
  if (error) throw new Error(error.message || 'The variant card could not be loaded.');
  if (!data) throw new Error('The variant was awarded, but its playable card could not be found.');

  const base = data as Record<string, unknown>;
  const stats = variant.effective_stats ?? variant.standalone_stats;
  return {
    id: String(base.id),
    name: String(base.name || (variant.parent_identity ? `${variant.parent_name} · ${variant.label}` : variant.label)),
    element: String(base.element || stats?.element || 'Earth'),
    secondary_element: (base.secondary_element as string | null) ?? stats?.secondary_element ?? null,
    tertiary_element: (base.tertiary_element as string | null) ?? stats?.tertiary_element ?? null,
    power: Number(base.power ?? stats?.power ?? 0),
    rarity: String(base.rarity || stats?.rarity || 'common'),
    complex_ability_id: (base.complex_ability_id as string | null) ?? null,
    category: String(base.category || stats?.category || 'Animal'),
    species: (base.species as string | null) ?? null,
    scientific_name: (base.scientific_name as string | null) ?? null,
    art_seed: (base.art_seed as number | null) ?? null,
    image_path: null,
    shared_image_path: variant.image_path ?? (base.shared_image_path as string | null) ?? null,
    variant_id: (base.variant_id as string | null) ?? variant.id,
    standalone_variant_id: (base.standalone_variant_id as string | null) ?? variant.id,
    variant_label: variant.label,
    crop_x: (base.crop_x as number | null) ?? 50,
    crop_y: (base.crop_y as number | null) ?? 50,
  };
}

export const loadDailySpinnerVariantCard = loadOwnedVariantCard;
