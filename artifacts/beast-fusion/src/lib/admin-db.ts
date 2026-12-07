import { useCallback, useEffect, useState } from 'react';
import { requireDb, CATALOG_ART_BUCKET, type ElementType, type Rarity } from './beast-db';
import { createAsyncCache } from './performance';
import { catalogMemoryRpc } from './catalog-memory-api';
import type { CardRecord } from './beast-db';
import type { CosmeticDefinition } from './cosmetics-db';
import type { PixabayArtSearchResponse } from '@workspace/api-client-react';
import { moderatePlayerText } from './profanity-check';
import {
  FAKIMAL_ART_TYPES,
  STILL_ART_TYPES,
  validateCustomTrophyArt,
  validateCustomVoucherArt,
  validateFakimalArt,
} from './art-upload-validation';

export {
  CUSTOM_TROPHY_ART_TYPES,
  CUSTOM_TROPHY_ART_MAX_BYTES,
  CUSTOM_VOUCHER_ART_TYPES,
  CUSTOM_VOUCHER_ART_MAX_BYTES,
  FAKIMAL_ART_MAX_BYTES,
  FAKIMAL_ART_TYPES,
  validateCustomTrophyArt,
  validateCustomVoucherArt,
  validateFakimalArt,
} from './art-upload-validation';

export type AdminPlayer = { id: string; username: string; avatar_url: string | null; level: number; total_xp: number; coins: number; food: number; fusion_cells: number; collection_size: number; copies: number; created_at: string };
export type AdminPlayersPage = { players: AdminPlayer[]; total: number; page: number; page_size: number };
export type AdminAdjustment = { id: string; actor_id: string; actor_username: string; target_id: string; action: string; reason: string; created_at: string; before: Record<string, unknown>; after: Record<string, unknown>; payload: Record<string, unknown> };
export type AdminPlayerDetail = { player: AdminPlayer; cards: CardRecord[]; cards_total: number; page: number; page_size: number; audit: AdminAdjustment[]; cosmetic_catalog: CosmeticDefinition[]; cosmetics: (CosmeticDefinition & { copies: number; equipped: number })[] };
export type AdminGiftOptions = {
  coin_shields: number;
  supporter_until: string | null;
  avatar_cosmetics: { type: 'border' | 'hat'; key: string; name: string }[];
  owned_avatar_cosmetics: { type: 'border' | 'hat'; key: string }[];
  username_effect: string | null;
  temporary_username_effect: string | null;
  temporary_username_effect_until: string | null;
  username_effects: { key: string; name: string; owned: boolean; equipped: boolean }[];
};
export type AdminAdjustmentPayload = {
  target_id: string; request_id: string; reason: string; coins?: number; food?: number; fusion_cells?: number;
  username?: string; source?: 'owned' | 'catalog'; card_id?: string; identity?: string; copies?: number;
  cosmetic_key?: string; cosmetic_type?: 'border' | 'hat'; effect_key?: string;
  duration?: 'permanent' | '30_days'; quantity?: number;
};
export type CatalogPresentation = {
  art_only: boolean; total_animals: number; illustrated_animals: number; updated_at: string;
  crates: { key: string; name: string; available: boolean; catalog_size: number; unavailable_reason: string | null }[];
};
export function adminCatalogPresentation(artOnly?: boolean) {
  return rpc<CatalogPresentation>('bf_admin_catalog_presentation', artOnly === undefined ? {} : { p_art_only: artOnly });
}
export function adminPlayers(search: string, page: number) {
  return rpc<AdminPlayersPage>('bf_admin_players', { p_search: search, p_page: Math.max(0, page - 1) });
}
export function adminPlayerDetail(id: string, search = '', page = 1) {
  return rpc<AdminPlayerDetail>('bf_admin_player_detail', { p_uid: id, p_search: search, p_page: Math.max(0, page - 1) });
}
export function adminPlayerGiftOptions(id: string) {
  return rpc<AdminGiftOptions>('bf_admin_player_gift_options', { p_uid: id });
}
export function adminPlayerSupporterGrant(id: string, requestId: string, reason: string) {
  return rpc<{ expires_at: string; already_applied: boolean }>(
    'bf_supporter_admin_grant',
    { p_uid: id, p_request: requestId, p_reason: reason },
  );
}
export async function adminPlayerAdjust(action: 'grant_resources' | 'remove_resources' | 'grant_card' | 'grant_cosmetic' | 'grant_coin_shields' | 'grant_avatar_cosmetic' | 'grant_username_effect' | 'rename', payload: AdminAdjustmentPayload) {
  if (action === 'rename' && payload.username?.trim()) {
    await moderatePlayerText('username', payload.username.trim());
  }
  return rpc<{ player: AdminPlayer; adjustment: AdminAdjustment; already_applied: boolean }>('bf_admin_player_adjust', { p_action: action, p_payload: payload });
}
export function adminRaffleTicketGift(targetId: string, quantity: number, requestId: string, reason: string) {
  return rpc<{ week_start: string; quantity: number; already_applied: boolean }>(
    'bf_weekly_raffle_admin_gift',
    { p_uid: targetId, p_quantity: quantity, p_request: requestId, p_reason: reason },
  );
}

export type AdminKind = 'animal' | 'fusion' | 'starter';
export type AdminCatalogEntry = {
  id: string; identity: string; name: string; element: ElementType; secondary_element: ElementType | null;
  power: number; rarity: Rarity | string; art_seed: number | null; shared_image_path: string | null; category: string;
  retired?: boolean; exclusive?: boolean; created_at?: string; art_uploaded_at?: string | null;
  species?: string | null; scientific_name?: string | null; complex_ability_id?: string | null;
};
export type AdminCatalogPage = { entries: AdminCatalogEntry[]; total: number };
export type AdminFakimal = {
  id: string; name: string; element: ElementType; secondary_element: ElementType | null; tertiary_element: ElementType | null;
  power: number; rarity: Rarity; complex_ability_id: string;
  image_path: string | null; still_image_path: string | null; animated_image_path: string | null;
  created_at: string; updated_at: string;
};
export type AdminFakimalPage = { entries: AdminFakimal[]; total: number; used_ability_ids: string[] };
export const ADMIN_PAGE_SIZE = 40;
export const ART_TYPES = [...STILL_ART_TYPES];
export const VARIANT_ART_TYPES = [...ART_TYPES, 'image/gif', 'video/mp4'];
export const ART_MAX_BYTES = 8 * 1024 * 1024;
export type ArtSourceProvider = 'wikimedia_commons' | 'inaturalist' | 'pixabay';
export type ArtCreditProvider = ArtSourceProvider | 'mote';
export type CommonsAttribution = {
  source_provider?: ArtCreditProvider;
  file_title: string;
  artist: string | null;
  license_name: string;
  license_url: string;
  source_page_url: string;
  source_image_url: string;
  imported_at?: string;
  replace_existing?: boolean;
};
export type CommonsArtEntry = {
  id: string;
  identity: string;
  name: string;
  species: string;
  scientific_name: string | null;
  element: ElementType;
  rarity: Rarity | string;
  power: number;
  complex_ability_id?: string | null;
  exclusive?: boolean;
  shared_image_path: string | null;
  attribution: CommonsAttribution | null;
};
export type CommonsArtPage = { entries: CommonsArtEntry[]; total: number };

async function adminPixabayRequest(path: 'search' | 'image', body: Record<string, unknown>, signal?: AbortSignal) {
  const { data, error } = await requireDb().auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again before searching Pixabay.');
  const response = await fetch(`/api/beast/admin/art-import/pixabay/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(payload?.error || `Pixabay request failed (${response.status}).`);
  }
  return response;
}

export async function adminPixabayArtSearch(query: string, page: number, signal?: AbortSignal) {
  const response = await adminPixabayRequest('search', { query, page }, signal);
  return await response.json() as PixabayArtSearchResponse;
}

export async function adminPixabayArtImage(url: string, signal?: AbortSignal) {
  const response = await adminPixabayRequest('image', { url }, signal);
  return response.blob();
}

const catalogPages = createAsyncCache<string, AdminCatalogPage>(60_000, 120);
let catalogCacheUser: string | null = null;
let catalogAuthListening = false;
export function invalidateAdminCatalog() { catalogPages.clear(); }
function watchCatalogAccount() {
  // beast-db and the art helpers import this module too; subscribe lazily to
  // avoid reading the Supabase client during circular module initialization.
  if (catalogAuthListening) return;
  catalogAuthListening = true;
  requireDb().auth.onAuthStateChange((_event, session) => {
    const user = session?.user.id ?? null;
    if (user !== catalogCacheUser) {
      catalogCacheUser = user;
      invalidateAdminCatalog();
    }
  });
}
const CATALOG_WRITES = new Set([
  'bf_admin_action', 'bf_admin_update_card', 'bf_admin_retire_card',
  'bf_admin_create_animal', 'bf_admin_update_animal', 'bf_admin_commons_art_apply',
  'bf_admin_variant_art_apply', 'bf_admin_catalog_presentation',
]);

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  // An interrupted write may already have committed. Invalidate on both sides,
  // including failures, and prevent an older in-flight read repopulating the cache.
  const writingCatalog = CATALOG_WRITES.has(name) &&
    (name !== 'bf_admin_catalog_presentation' || 'p_art_only' in args);
  if (writingCatalog) invalidateAdminCatalog();
  try {
    const { data, error } = await requireDb().rpc(name, args);
    if (error) {
      if (error.code === '42501') invalidateAdminCatalog();
      const setup = /function .* does not exist|could not find the function|schema cache/i.test(error.message);
      throw new Error(setup ? `${error.message}. The admin catalog SQL is not installed yet.` : error.message);
    }
    return data as T;
  } finally {
    if (writingCatalog) invalidateAdminCatalog();
  }
}

async function cachedCatalog(name: string, args: Record<string, unknown>): Promise<AdminCatalogPage> {
  watchCatalogAccount();
  const { data, error } = await requireDb().auth.getSession();
  if (error) throw error;
  const user = data.session?.user.id;
  if (!user) throw new Error('Sign in again before opening the admin catalog.');
  if (catalogCacheUser !== user) {
    catalogCacheUser = user;
    invalidateAdminCatalog();
  }
  const result = await catalogPages.get(JSON.stringify([user, name, args]), async () => {
    if (name !== 'bf_admin_catalog' && name !== 'bf_admin_catalog_filtered_sorted' &&
        name !== 'bf_admin_removed_catalog') {
      throw new Error('Unknown catalog request.');
    }
    const response = await catalogMemoryRpc(name, args);
    if (response.error) throw new Error(response.error.message);
    return response.data as AdminCatalogPage;
  });
  if (catalogCacheUser !== user) throw new Error('Account changed. Reopen the admin catalog.');
  return result;
}

export type AdminCrateBonusDrop = {
  kind: string;
  key: string;
  label: string;
  quantity: number;
  chance_basis_points: number;
};
export type AdminCrateRewardOption = {
  kind: string;
  key: string;
  label: string;
  category: string;
  image_path: string | null;
};
export type AdminCrateExclusiveOption = {
  id: string;
  name: string;
  element: string;
  power: number;
  rarity: string;
  image_path: string | null;
  exclusive: boolean;
  retired: boolean;
  eligible: boolean;
};
export type AdminCrate = {
  key: string;
  name: string;
  element: ElementType | null;
  cost_multiplier: number;
  fixed_cost: number | null;
  rarity_weights: number[] | null;
  card_count: number;
  guaranteed_new_cards: number;
  guaranteed_duplicate_cards: number;
  duplicate_chance: number;
  bonus_copy_chance: number;
  food_min: number;
  food_max: number;
  fusion_cell_chance: number;
  coins_min: number;
  coins_max: number;
  bonus_drops: AdminCrateBonusDrop[];
  exclusive_card_ids: string[];
  image_path: string | null;
  closed_image_path: string | null;
  open_image_path: string | null;
  pack_closed_image_path: string | null;
  pack_open_image_path: string | null;
  enabled: boolean;
  fusion_only?: boolean;
  offer?: {
    key: string;
    name: string;
    cost: number;
    card_count: number;
    catalog_size: number;
    element: ElementType | null;
    available: boolean;
    unavailable_reason: string | null;
    reward_only?: boolean;
  };
};
export type AdminCrateCatalog = {
  crates: AdminCrate[];
  reward_options: AdminCrateRewardOption[];
  exclusive_options?: AdminCrateExclusiveOption[];
};
export type AdminCrateSave = Omit<AdminCrate, 'offer' | 'fixed_cost' | 'cost_multiplier'> & { cost: number };
export type AdminCrateSaveReceipt = { saved_key: string; crate: Omit<AdminCrate, 'offer'> };
export function adminCrateCatalog() {
  return rpc<AdminCrateCatalog>('bf_admin_crate_catalog_overview');
}
export function adminCrateOffer(key: string) {
  return rpc<NonNullable<AdminCrate['offer']>>('bf_admin_crate_offer', { p_key: key });
}
export function adminSaveCrate(payload: AdminCrateSave) {
  return rpc<AdminCrateSaveReceipt>('bf_admin_save_crate', {
    p_payload: { ...payload, _response_version: 2 },
  });
}
export function adminArchiveCrate(key: string, enabled: boolean) {
  return rpc<{ key: string; enabled: boolean }>('bf_admin_crate_archive_v2', { p_key: key, p_enabled: enabled });
}

/* ---- shared admin status, so unlocking in Settings updates nav instantly ---- */
let cached: { userId: string; admin: boolean } | null = null;
const listeners = new Set<() => void>();
function publish(userId: string, admin: boolean) { cached = { userId, admin }; listeners.forEach((l) => l()); }

export async function fetchAdminStatus(): Promise<boolean> {
  const res = await rpc<{ admin?: boolean } | null>('bf_admin_status');
  return Boolean(res?.admin);
}
export function useAdminStatus(userId: string | undefined | null) {
  const [, force] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const check = useCallback(async () => {
    if (!userId) return;
    setLoading(true); setError('');
    try { publish(userId, await fetchAdminStatus()); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); publish(userId, false); }
    finally { setLoading(false); }
  }, [userId]);
  useEffect(() => { if (userId && cached?.userId !== userId) void check(); }, [userId, check]);
  const admin = !!userId && cached?.userId === userId && cached.admin;
  return { admin, loading: loading || (!!userId && cached?.userId !== userId && !error), error, recheck: check };
}

export async function unlockAdmin(password: string, userId: string): Promise<void> {
  const { data } = await requireDb().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again before unlocking admin access.');
  let res: Response;
  try {
    res = await fetch('/api/beast/admin/unlock', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ password }),
    });
  } catch { throw new Error('Could not reach the admin service. Check your connection and try again.'); }
  if (res.status === 401) throw new Error('That password was not accepted, or your session expired.');
  if (res.status === 429) throw new Error('Too many attempts. Wait a few minutes before trying again.');
  if (res.status === 503) throw new Error('Admin unlock is not configured on the server.');
  if (!res.ok) throw new Error(`Admin unlock failed (${res.status}).`);
  const body = await res.json().catch(() => null) as { admin?: boolean } | null;
  if (!body?.admin) throw new Error('The server did not grant admin access.');
  publish(userId, await fetchAdminStatus().catch(() => true));
}

export function adminCatalog(kind: AdminKind, search: string, page: number, removed = false) {
  return cachedCatalog(removed ? 'bf_admin_removed_catalog' : 'bf_admin_catalog', { p_kind: kind, p_search: search, p_page: Math.max(0, page - 1) });
}
export function adminCatalogFiltered(kind: AdminKind, search: string, page: number, removed = false, element: ElementType | null = null, rarity: Rarity | null = null, sortBy: 'name' | 'newest' | 'newest_art' = 'name') {
  return cachedCatalog('bf_admin_catalog_filtered_sorted', {
    p_kind: kind,
    p_search: search,
    p_page: Math.max(0, page - 1),
    p_retired: removed,
    p_element: element,
    p_rarity: rarity,
    p_sort: sortBy,
  });
}
export type AdminBfaCropEdit = {
  edit_id: number;
  card_name: string;
  actor_name: string;
  actor_id: string;
  created_at: string;
  old_crop: { x: number; y: number; zoom: number } | null;
  new_crop: { x: number; y: number; zoom: number };
};
export function adminBfaCropHistory(identity: string, offset = 0, limit = 50) {
  return rpc<{ entries: AdminBfaCropEdit[]; total: number }>('bf_bfa_art_crop_history', {
    p_identity: identity, p_offset: offset, p_limit: limit,
  });
}
export async function adminFakimalCatalog(search = '', page = 0, pageSize = 40) {
  const result = await catalogMemoryRpc('bf_admin_fakimal_catalog', {
    p_action: 'list',
    p_payload: { search, page, page_size: pageSize },
  });
  if (result.error) throw new Error(result.error.message);
  return result.data as AdminFakimalPage;
}
export function adminFakimalCreate(payload: {
  name: string; element: ElementType; secondary_element: ElementType | null; tertiary_element: ElementType | null;
  power: number; rarity: Rarity; complex_ability_id: string; request_id: string;
}) {
  return rpc<AdminFakimal>('bf_admin_fakimal_catalog', { p_action: 'create', p_payload: payload });
}
export function adminFakimalUpdate(payload: {
  id: string; name?: string; element?: ElementType; secondary_element?: ElementType | null; tertiary_element?: ElementType | null;
  power?: number; rarity?: Rarity; complex_ability_id?: string;
  image_path?: string | null; still_image_path?: string | null; animated_image_path?: string | null;
}) {
  return rpc<AdminFakimal>('bf_admin_fakimal_catalog', { p_action: 'update', p_payload: payload });
}
export function adminUpdateCard(identity: string, element: ElementType, power: number, rarity: Rarity) {
  return rpc<{ ok: boolean; updated_cards: number }>('bf_admin_update_card', { p_identity: identity, p_element: element, p_power: power, p_rarity: rarity });
}
export function adminRetireCard(identity: string, retired: boolean) {
  return rpc<{ ok: boolean; retired: boolean }>('bf_admin_retire_card', { p_identity: identity, p_retired: retired });
}
type ActionResult = { ok: boolean; id?: string; identity?: string };
export function adminCreateAnimal(payload: { name: string; element: ElementType; power: number; rarity: Rarity; species?: string; exclusive?: boolean; complex_ability_id?: string }) {
  return rpc<ActionResult>('bf_admin_create_animal', { p_payload: payload });
}
export function adminUpdateAnimal(identity: string, payload: {
  element: ElementType | null; power: number | null; rarity: Rarity | null; exclusive: boolean; updateStats: boolean;
  complexAbilityId?: string | null;
}) {
  return rpc<{ ok: boolean; updated_cards: number; exclusive: boolean; complex_ability_id?: string | null; ability_cards_updated?: number }>('bf_admin_update_animal', {
    p_identity: identity,
    p_element: payload.element,
    p_power: payload.power,
    p_rarity: payload.rarity,
    p_exclusive: payload.exclusive,
    p_update_stats: payload.updateStats,
    p_complex_ability_id: payload.complexAbilityId ?? null,
  });
}
export function adminRename(identity: string, name: string) {
  return rpc<ActionResult>('bf_admin_action', { p_action: 'rename', p_payload: { identity, name } });
}
export function adminSetArt(identity: string, image_path: string | null) {
  return rpc<ActionResult>('bf_admin_action', { p_action: 'set_art', p_payload: { identity, image_path } });
}
export function adminCommonsArtCatalog(search: string, page: number, missingOnly: boolean) {
  return rpc<CommonsArtPage>('bf_admin_commons_art_catalog', {
    p_search: search,
    p_page: Math.max(0, page - 1),
    p_missing_only: missingOnly,
  });
}
export function adminCommonsArtRandomBatch(search: string, limit: number, exclude: string[]) {
  return rpc<CommonsArtPage>('bf_admin_commons_art_random_batch', {
    p_search: search, p_limit: limit, p_exclude: exclude,
  });
}
export function adminCommonsArtRandomReplacementBatch(search: string, limit: number, exclude: string[]) {
  return rpc<CommonsArtPage>('bf_admin_commons_art_random_replace_batch', {
    p_search: search, p_limit: limit, p_exclude: exclude,
  });
}
export function adminApplyCommonsArt(identity: string, image_path: string, attribution: Omit<CommonsAttribution, 'imported_at'>) {
  return rpc<{ ok: boolean; identity: string; image_path: string; already_applied?: boolean }>(
    'bf_admin_commons_art_apply',
    { p_identity: identity, p_image_path: image_path, p_attribution: attribution },
  );
}
export function adminApplyVariantSourceArt(id: string, image_path: string, attribution: Omit<CommonsAttribution, 'imported_at'>) {
  return rpc<unknown>('bf_admin_variant_art_apply', { p_variant_id: id, p_image_path: image_path, p_attribution: attribution });
}

export function validateArt(file: File): string | null {
  if (!ART_TYPES.includes(file.type)) return 'Use a PNG, JPEG, or WebP image.';
  if (file.size > ART_MAX_BYTES) return 'Shared art must be 8 MB or smaller.';
  return null;
}
export function validateVariantArt(file: File): string | null {
  if (!VARIANT_ART_TYPES.includes(file.type)) return 'Use a PNG, JPEG, WebP, GIF, or MP4 video for a variant.';
  if (file.size > ART_MAX_BYTES) return 'Variant art must be 8 MB or smaller.';
  return null;
}
async function containsAnimation(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (file.type === 'image/png' && text(0, 8) === '\x89PNG\r\n\x1a\n') {
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const chunkLength = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
      if (text(offset + 4, 4) === 'acTL') return true;
      if (chunkLength > bytes.length - offset - 12) break;
      offset += 12 + chunkLength;
    }
  }
  if (file.type === 'image/webp' && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    for (let offset = 12; offset + 8 <= bytes.length;) {
      const chunk = text(offset, 4);
      const chunkLength = (bytes[offset + 4] | (bytes[offset + 5] << 8) | (bytes[offset + 6] << 16) | (bytes[offset + 7] << 24)) >>> 0;
      if (chunk === 'ANIM' || chunk === 'ANMF' || (chunk === 'VP8X' && (bytes[offset + 8] & 0x02) !== 0)) return true;
      if (chunkLength > bytes.length - offset - 8) break;
      offset += 8 + chunkLength + (chunkLength & 1);
    }
  }
  return false;
}
/** Uploads to catalog-art as catalog/{uuid}.{ext}; returns the bucket-relative path. */
export async function uploadSharedArt(file: File): Promise<string> {
  const err = validateArt(file); if (err) throw new Error(err);
  if (await containsAnimation(file)) throw new Error('Animated art is not accepted for shared catalog artwork.');
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `catalog/${crypto.randomUUID()}.${ext}`;
  const { error } = await requireDb().storage.from(CATALOG_ART_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw error;
  return path;
}
/** Admin-only Fakimal artwork; GIF and MP4 are kept in their original animated form. */
export async function uploadFakimalArt(file: File): Promise<string> {
  const err = validateFakimalArt(file); if (err) throw new Error(err);
  if (file.type === 'image/gif') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(0, 6).arrayBuffer()));
    if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('The selected file is not a valid GIF.');
  } else if (file.type === 'video/mp4') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(4, 8).arrayBuffer()));
    if (signature !== 'ftyp') throw new Error('The selected file is not a valid MP4 video.');
  } else if (await containsAnimation(file)) {
    throw new Error('Animated PNG and WebP are not supported for Fakimal art; use a still image, GIF, or MP4.');
  }
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `catalog/${crypto.randomUUID()}.${ext}`;
  const { error } = await requireDb().storage.from(CATALOG_ART_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw error;
  return path;
}
/** Downloads existing shared catalog art into the crop dialog without changing its storage object. */
export async function downloadCatalogArtForCrop(path: string, name: string): Promise<File> {
  const storagePath = path.startsWith('shared:') ? path.slice('shared:'.length) : path;
  if (!storagePath || storagePath.startsWith('/') || storagePath.split('/').includes('..')) {
    throw new Error('This shared catalog image cannot be cropped.');
  }
  const { data, error } = await requireDb().storage.from(CATALOG_ART_BUCKET).download(storagePath);
  if (error || !data) throw error ?? new Error('The shared catalog image could not be opened for cropping.');
  const extension = storagePath.split('.').pop()?.toLowerCase() ?? '';
  const contentTypes: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
  };
  const type = contentTypes[extension];
  if (!type) throw new Error('Only PNG, JPG, or WebP shared catalog images can be cropped.');
  const safeName = name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'trophy-art';
  return new File([data], `${safeName}.${extension}`, { type });
}
/** Animated GIF and MP4 are accepted only by variant uploads; other shared art stays still. */
export async function uploadVariantArt(file: File): Promise<string> {
  const err = validateVariantArt(file); if (err) throw new Error(err);
  if (file.type === 'image/gif') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(0, 6).arrayBuffer()));
    if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('The selected file is not a valid GIF.');
  } else if (file.type === 'video/mp4') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(4, 8).arrayBuffer()));
    if (signature !== 'ftyp') throw new Error('The selected file is not a valid MP4 video.');
  } else if (await containsAnimation(file)) {
    throw new Error('Animated PNG and WebP are not supported for variant art; use a still image, GIF, or MP4.');
  }
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `catalog/${crypto.randomUUID()}.${ext}`;
  const { error } = await requireDb().storage.from(CATALOG_ART_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw error;
  return path;
}
/** Player artwork for custom-card vouchers; GIF is confined to this and variant uploads. */
export async function uploadCustomVoucherArt(file: File): Promise<string> {
  const err = validateCustomVoucherArt(file); if (err) throw new Error(err);
  if (file.type === 'image/gif') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(0, 6).arrayBuffer()));
    if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('The selected file is not a valid GIF.');
  } else if (file.type === 'video/mp4') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(4, 8).arrayBuffer()));
    if (signature !== 'ftyp') throw new Error('The selected file is not a valid MP4 video.');
  } else if (await containsAnimation(file)) {
    throw new Error('Only GIF and MP4 animation are supported for custom-card art; use a still image otherwise.');
  }
  const db = requireDb();
  const { data, error: userError } = await db.auth.getUser();
  if (userError) throw userError;
  if (!data.user) throw new Error('Sign in again before uploading custom-card art.');
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `custom-cards/${data.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db.storage.from(CATALOG_ART_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw error;
  return path;
}
/** Player-submitted trophy art uses its own owner-scoped folder for review. */
export async function uploadCustomTrophyArt(file: File): Promise<string> {
  const err = validateCustomTrophyArt(file); if (err) throw new Error(err);
  if (file.type === 'image/gif') {
    const signature = String.fromCharCode(...new Uint8Array(await file.slice(0, 6).arrayBuffer()));
    if (signature !== 'GIF87a' && signature !== 'GIF89a') throw new Error('The selected file is not a valid GIF.');
  } else if (await containsAnimation(file)) {
    throw new Error('Only GIF animation is supported for trophy art; use a still PNG or WebP otherwise.');
  }
  const db = requireDb();
  const { data, error: userError } = await db.auth.getUser();
  if (userError) throw userError;
  if (!data.user) throw new Error('Sign in again before uploading trophy art.');
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `custom-trophies/${data.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await db.storage.from(CATALOG_ART_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw error;
  return path;
}
/** Only used to clean up a freshly uploaded object whose save failed. Never removes prior shared art. */
export async function discardFreshUpload(path: string) {
  await requireDb().storage.from(CATALOG_ART_BUCKET).remove([path]).catch(() => undefined);
}
