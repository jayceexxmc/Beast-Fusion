import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { discoveryArtState, withDiscoveryAppearance, type ArtStatus } from './discovery-art-db';
import { cosmeticsState, withCosmetics, type CardCosmetics } from './cosmetics-db';
import { createAsyncCache } from './performance';
import { createAuthFetch } from './auth-request';
import { fetchAllPostgrestPages } from './postgrest-pagination';
import { displayAnimalName } from './animal-name-display';
import { cardDisplayArtPath, SHARED_ART_PREFIX } from './card-art-display';
import type { PlayerProfileRecord, ProfileDataProvider } from './data-providers/contracts';
export { cardDisplayArtPath, fusionArtSource, SHARED_ART_PREFIX } from './card-art-display';

export type ElementType = 'Air' | 'Water' | 'Earth';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical' | 'one_of_one';
export const CARD_CATEGORIES = ['Animal', 'Fusion', 'Fakimal'] as const;
export type CardCategory = typeof CARD_CATEGORIES[number];
export type Challenge = { biome: ElementType; rank: 'Highest' | 'Lowest' | 'Range'; ranked?: boolean; biomes?: ElementType[]; powers?: number[]; category?: 'Fusion' | 'Animal' };
export type CardGradeRecord = {
  id: string;
  card_id: string;
  grade: number | null;
  grade_status: 'pending' | 'graded';
  result_due_at: string | null;
  pending_regrade: boolean;
  regrade_count: number;
  created_at: string;
  in_trade: boolean;
};
export type CardRecord = {
  variant_id?: string; variant_label?: string;
  standalone_variant_id?: string | null;
  /** The permanent BFA grade attached to this card copy when awarded by a Graded Card pack. */
  bfa_grade?: number;
  discovery_private_image_path?: string; discovery_art_status?: ArtStatus;
  artwork_recovery_excluded?: boolean;
  id: string; owner_id: string; name: string; image_path: string | null;
  element: ElementType; power: number; category: CardCategory;
  description: string | null; recipe: unknown; copies: number;
  is_golden?: boolean; is_monochrome?: boolean;
  is_custom_card?: boolean;
  custom_rarity_change_used?: boolean;
  crop_x: number | null; crop_y: number | null; crop_zoom?: number | null; created_at: string;
  secondary_element?: ElementType | null; tertiary_element?: ElementType | null; rarity?: Rarity;
  complex_ability_id?: string | null;
  fusion_bonus?: number | null;
  source_catalog_id?: string | null; species?: string | null; art_seed?: number | null;
  fakimal_catalog_id?: string | null;
  scientific_name?: string | null;
  shared_name?: string | null; shared_image_path?: string | null; discovery_identity?: string | null;
  /** Private original name preserved when a shared catalog name overrides display. */
  nickname?: string | null;
  /** Account-owned Care Den nickname; populated only for the authenticated player's collection. */
  pet_nickname?: string | null;
  /** Individual copies graded by BFA; the grade stays with that copy when it is traded. */
  graded_copies?: CardGradeRecord[];
  cosmetics?: CardCosmetics;
};
export function cardElements(card: Pick<CardRecord, 'element' | 'secondary_element' | 'tertiary_element'>): ElementType[] {
  return [...new Set([card.element, card.secondary_element, card.tertiary_element].filter(Boolean))] as ElementType[];
}
export function cardHasElement(card: Pick<CardRecord, 'element' | 'secondary_element' | 'tertiary_element'>, element: ElementType) {
  return cardElements(card).includes(element);
}
export type Profile = PlayerProfileRecord & {
  avatar_border?: string | null; avatar_hat?: string | null;
  username_effect?: string | null; temporary_username_effect?: string | null; temporary_username_effect_until?: string | null;
};
export type Deck = { id: string; owner_id: string; name: string; card_ids: string[]; updated_at: string };
export type MatchRecord = { id: string; owner_id: string; mode: string; difficulty: string; status: string; deck_snapshot: unknown; schedule: Challenge[]; turn_log: unknown; current_turn?: number; scores: number[]; xp_awarded: number; outcome: 'win' | 'loss' | 'draw' | null; level_before: number | null; level_after: number | null; created_at: string; last_action_at?: string; starting_hand_size?: number | null; ranked?: boolean; forfeited?: boolean };

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const supabaseConfigured = Boolean(url && key);
export const supabase: SupabaseClient | null = supabaseConfigured ? createClient(url!, key!, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: createAuthFetch((input, init) => fetch(input, init)) },
}) : null;

export function requireDb() {
  if (!supabase) throw new Error('Account features are temporarily unavailable. Please try again later.');
  return supabase;
}

export class SupabaseDataProvider implements ProfileDataProvider<Profile> {
  async getProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await requireDb().from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) throw error;
    return data as Profile | null;
  }
}

export const supabaseDataProvider = new SupabaseDataProvider();
export const getProfile = (userId: string) => supabaseDataProvider.getProfile(userId);

export async function loadCardsWithOwnedVariants(userId: string, ids?: string[]) {
  if (ids?.length === 0) return { cards: [] as CardRecord[], ownedVariantIds: [] as string[] };
  const db = requireDb();
  const rawCardsPromise = fetchAllPostgrestPages<CardRecord>(async (from, to) => {
    let query = db.from('cards').select('*')
      .eq('owner_id', userId)
      .gt('copies', 0)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (ids) query = query.in('id', ids);
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []) as CardRecord[];
  });
  const [
    rawCards,
    { data: petNames, error: petNameError },
    { data: gradeRows, error: gradeError },
    { data: customCardIds, error: customCardError },
  ] = await Promise.all([
    rawCardsPromise,
    db.rpc('bf_care_pet_nicknames'),
    db.rpc('bf_card_grading_state'),
    db.rpc('bf_custom_card_owned_ids'),
  ]);
  if (petNameError) throw petNameError;
  if (gradeError) throw gradeError;
  if (customCardError) throw customCardError;
  const nicknames = (petNames ?? {}) as Record<string, string>;
  const customIds = new Set(Array.isArray(customCardIds) ? customCardIds.filter((id): id is string => typeof id === 'string') : []);
  const gradesByCard = new Map<string, CardGradeRecord[]>();
  for (const value of Array.isArray(gradeRows) ? gradeRows : []) {
    if (!value || typeof value !== 'object') continue;
    const grade = value as CardGradeRecord;
    if (typeof grade.card_id !== 'string' || typeof grade.id !== 'string'
      || (grade.grade !== null && !Number.isInteger(grade.grade))) continue;
    gradesByCard.set(grade.card_id, [...(gradesByCard.get(grade.card_id) ?? []), grade]);
  }
  const catalogIds = [...new Set(rawCards
    .filter((card) => card.category === 'Animal' && card.source_catalog_id)
    .map((card) => card.source_catalog_id!))];
  // These enrichments are independent reads. Fetch them together so the
  // collection (and the routes waiting on it) pay only the slowest read's
  // latency instead of adding three database round trips in sequence.
  const [scientificNames, appearance, discoveries] = await Promise.all([
    loadCatalogScientificNames(db, catalogIds),
    cosmeticsState(),
    discoveryArtState(),
  ]);
  const cards = withDiscoveryAppearance(withCosmetics(rawCards.map((c) => {
    const displayName = c.shared_name && c.shared_name !== c.name ? c.shared_name : c.name;
    return {
      ...c,
      is_custom_card: customIds.has(c.id),
      graded_copies: gradesByCard.get(c.id) ?? [],
      scientific_name: c.scientific_name ?? (c.source_catalog_id ? scientificNames.get(c.source_catalog_id) ?? null : null),
      name: c.category === 'Animal' ? displayAnimalName(displayName, c.scientific_name ?? (c.source_catalog_id ? scientificNames.get(c.source_catalog_id) : null)) : displayName,
      pet_nickname: nicknames[c.id] ?? null,
      ...(displayName !== c.name ? { nickname: c.name } : {}),
    };
  }), appearance.items, appearance.free_outline_assignments, appearance.borderless_card_ids, appearance.rarity_effects_off_card_ids), discoveries);
  const ownedVariantIds = [...new Set(discoveries.variants
    .filter((variant) => variant.active && variant.owned)
    .map((variant) => variant.id))];
  return { cards, ownedVariantIds };
}

export async function loadCards(userId: string, ids?: string[]) {
  return (await loadCardsWithOwnedVariants(userId, ids)).cards;
}

export async function loadOwnedCardCount(userId: string): Promise<number> {
  const { count, error } = await requireDb()
    .from('cards')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', userId)
    .gt('copies', 0);
  if (error) throw error;
  if (count == null) throw new Error('Could not read your collection total.');
  return count;
}

const catalogScientificNameCache = new Map<string, string | null>();
async function loadCatalogScientificNames(db: SupabaseClient, ids: string[]) {
  const missing = ids.filter((id) => !catalogScientificNameCache.has(id));
  for (let offset = 0; offset < missing.length; offset += 400) {
    const chunk = missing.slice(offset, offset + 400);
    const { data, error } = await db.from('bf_animal_catalog').select('id,scientific_name').in('id', chunk);
    if (error) throw error;
    for (const row of data ?? []) catalogScientificNameCache.set(row.id as string, row.scientific_name as string | null);
    for (const id of chunk) if (!catalogScientificNameCache.has(id)) catalogScientificNameCache.set(id, null);
  }
  return new Map(ids.map((id) => [id, catalogScientificNameCache.get(id) ?? null]));
}
export async function loadDecks(userId: string) {
  const { data, error } = await requireDb().from('decks').select('*').eq('owner_id', userId).order('updated_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as Deck[];
}
export async function loadMatches(userId: string) {
  const { data, error } = await requireDb().from('matches').select('*').eq('owner_id', userId).order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return (data ?? []) as MatchRecord[];
}
export async function saveDeck(name: string, cardIds: string[], id?: string) {
  const db = requireDb();
  const result = id
    ? await db.rpc('save_deck', { p_name: name, p_card_ids: cardIds, p_deck_id: id })
    : await db.rpc('save_deck', { p_name: name, p_card_ids: cardIds, p_deck_id: null });
  const { data, error } = result;
  if (error) throw error;
  return data;
}
export async function startMatch(mode: string, difficulty: string, deckId: string) {
  await recoverSoloMatch();
  const { data, error } = await requireDb().rpc('start_match', { p_mode: mode, p_difficulty: difficulty, p_deck_id: deckId });
  if (error) throw error;
  return data;
}
export type SoloRecovery = { active: MatchRecord | null; completed: MatchRecord | null; idle_seconds: number };
export async function recoverSoloMatch(matchId?: string, complete = false): Promise<SoloRecovery> {
  const { data, error } = await requireDb().rpc('bf_solo_recover', { p_match_id: matchId || null, p_complete: complete });
  if (error) throw error;
  return data as SoloRecovery;
}
export async function playMatchTurn(matchId: string, humanCardId: string, botChoices: unknown, expectedTurn?: number) {
  const args: Record<string, unknown> = { p_match_id: matchId, p_human_card_id: humanCardId, p_bot_choices: botChoices };
  if (expectedTurn != null) args.p_expected_turn = expectedTurn;
  const { data, error } = await requireDb().rpc('play_match_turn', args);
  if (error) throw error;
  return data;
}
export async function finishMatch(matchId: string) {
  const { data, error } = await requireDb().rpc('finish_match', { p_match_id: matchId });
  if (error) throw error;
  return data;
}
export async function forfeitSoloMatch(matchId: string) {
  const { data, error } = await requireDb().rpc('bf_solo_forfeit', { p_match_id: matchId });
  if (error) throw error;
  return data as MatchRecord;
}
export const CATALOG_ART_BUCKET = 'catalog-art';
// Keep signed links for just under their one-hour lifetime. Browser HTTP caching
// then reuses image bytes for the same versioned asset instead of downloading them again.
const artworkUrls = createAsyncCache<string, string>(55 * 60 * 1000);
let artworkUser: string | null = null;
supabase?.auth.onAuthStateChange((_event, session) => {
  const user = session?.user.id ?? null;
  if (user !== artworkUser) { artworkUser = user; artworkUrls.clear(); }
});
export async function cardImageUrl(path: string | null, options: { refresh?: boolean } = {}): Promise<string | null> {
  if (!path) return null;
  if (options.refresh) artworkUrls.delete(path);
  return artworkUrls.get(path, async () => {
    const discovery = path.startsWith('discovery:');
    const shared = path.startsWith(SHARED_ART_PREFIX);
    const bucket = discovery ? 'discovery-art' : shared ? CATALOG_ART_BUCKET : 'card-art';
    const file = discovery ? path.slice('discovery:'.length) : shared ? path.slice(SHARED_ART_PREFIX.length) : path;
    const { data, error } = await requireDb().storage.from(bucket).createSignedUrl(file, 3600);
    if (error) throw error;
    if (!data?.signedUrl) throw new Error('Artwork link unavailable. Please retry.');
    return data.signedUrl;
  });
}
