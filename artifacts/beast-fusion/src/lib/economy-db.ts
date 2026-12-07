import { requireDb, type CardRecord, type ElementType, type Rarity } from './beast-db';
import { catalogMemoryRpc } from './catalog-memory-api';

export type CatalogAnimal = {
  id: string; name: string; element: ElementType; power: number; rarity: Rarity;
  species: string; art_seed: number; shared_image_path?: string | null; scientific_name?: string | null;
};
export type CoinEvent = {
  id: string; kind: 'match' | 'level' | 'hourly' | 'daily' | 'crate' | 'minigame' | 'care' | 'admin' | 'paid_store' | 'bible' | 'market' | 'trade' | 'supporter' | 'raffle' | 'multiplayer_bonus';
  amount: number; created_at: string; details: Record<string, unknown>;
};
/** Crate keys come from the server catalog; admins may add new stable keys. */
export type CrateKey = string;
export type CrateOffer = {
  reward_only?: boolean;
  key: CrateKey; name: string; cost: number; card_count: number; catalog_size: number;
  element: ElementType | null; available: boolean; unavailable_reason: string | null;
  enabled?: boolean; image_path?: string | null; closed_image_path?: string | null; open_image_path?: string | null;
  pack_closed_image_path?: string | null; pack_open_image_path?: string | null;
  odds: { rarity: Rarity; percentage: number }[]; fusion_cell_chance: number; bonus_copy_chance?: number;
  guaranteed_new_cards?: number; guaranteed_duplicate_cards?: number;
  food_min?: number; food_max?: number; coins_min?: number; coins_max?: number;
  duplicate_chance?: number; new_card_chance?: number; draw_rule?: string;
  new_rarity_odds?: { rarity: Rarity; percentage: number }[];
  duplicate_rarity_odds?: { rarity: Rarity; percentage: number }[];
  bonus_drops?: { kind: string; key: string; label: string; quantity: number; chance_basis_points: number }[];
};
export type CrateExclusiveCard = {
  id: string;
  name: string;
  type: 'card';
  element: ElementType;
  rarity: Rarity;
  power: number;
};
export type CrateExclusiveCatalogGroup = {
  key: CrateKey;
  name: string;
  cards: CrateExclusiveCard[];
};
import { variantCatalog, type CardVariant } from './discovery-art-db';
export type CrateVariantReward = CardVariant & { already_owned?: boolean };
export type CrateOpening = { variant?: CrateVariantReward | null; id: string; request_id: string; cost: number; cards: CardRecord[]; created_at: string; account_xp?: number; fusion_cells?: number; food?: number; bonus_coins?: number; coin_shield_awarded?: boolean; bonus_rewards?: { kind: string; key: string; name: string; quantity: number; requested_quantity: number; status: string }[]; crate_key?: CrateKey; crate_name?: string | null; crate_image_path?: string | null; crate_closed_image_path?: string | null; crate_open_image_path?: string | null; crate_pack_closed_image_path?: string | null; crate_pack_open_image_path?: string | null; bonus_copy_card_id?: string | null; reward_source?: 'care_level' | 'inbox' | 'ranked' | null };
export type EconomyState = {
  balance: number; server_time: string; fusion_cells?: number; pet_pills?: number;
  crate_inventory?: Record<string, number>;
  crate_preload_counts?: Record<string, number>;
  crate_purchase_bonus?: { buy: number; free: number };
  hourly: { amount: number; available: boolean; next_at: string | null };
  daily: { amount: number; available: boolean; next_at: string };
  level_reward: number;
  /** Account-wide Battle Arena win streak; optional until backend ships. */
  battle_streak?: { current: number; next_bonus: number };
  match_rewards: { win: number; battle_royale_win: number; loss: number; draw: number };
  crate: { key: 'wild'; name: string; cost: number; card_count: number; catalog_size: number; odds: { rarity: Rarity; percentage: number }[]; fusion_cell_chance?: number };
  /** Lightweight crate metadata; personalized odds and availability load for the selected Shop offer. */
  crates?: CrateOffer[];
  events: CoinEvent[]; openings: CrateOpening[];
};
export type WalletBalanceSnapshot = { balance: number; updated_at: string };
export type EconomyResult = {
  state: EconomyState | null; opening: CrateOpening | null; openings?: CrateOpening[];
  quick_state?: { balance: number; fusion_cells: number; crate_key: CrateKey; crate_stock: number; server_time: string } | null;
  purchase?: { crate_key: CrateKey; paid_quantity: number; bonus_quantity: number; received_quantity: number };
  pet_pill_purchase?: { paid_quantity: number; bonus_quantity: number; received_quantity: number; amount: number; pet_pills: number };
  custom_card_voucher_purchase?: {
    voucher_id: string; paid_quantity: number; bonus_quantity: number;
    received_quantity: number; cost: number; game_day: string;
  };
  change: { kind: string; amount: number; already_applied: boolean };
  /** Client-side request details, retained when an uncertain request is safely replayed. */
  request?: { quantity?: number; crate?: CrateKey };
};
export async function economyState(): Promise<EconomyState> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const { data, error } = await requireDb().rpc('bf_economy_state_lite').abortSignal(controller.signal);
    if (error) throw error;
    return data as EconomyState;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('The Shop data is taking longer than expected. Please try again.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
/** Read the canonical per-player wallet without building the larger shop/economy snapshot. */
export async function loadWalletBalance(): Promise<WalletBalanceSnapshot | null> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5_000);
  try {
    const { data, error } = await requireDb()
      .from('bf_wallets')
      .select('balance,updated_at')
      .abortSignal(controller.signal)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const balance = Number(data.balance);
    if (!Number.isSafeInteger(balance) || typeof data.updated_at !== 'string') {
      throw new Error('The saved coin balance returned an invalid value.');
    }
    return { balance, updated_at: data.updated_at };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function loadCrateExclusiveCatalog(): Promise<CrateExclusiveCatalogGroup[]> {
  const { data, error } = await requireDb().rpc('bf_crate_exclusive_catalog');
  if (error) throw error;
  return (data ?? []) as CrateExclusiveCatalogGroup[];
}

export async function loadShopCrateOffer(key: CrateKey): Promise<CrateOffer> {
  const { data, error } = await requireDb().rpc('bf_shop_crate_offer', { p_key: key });
  if (error) throw error;
  if (!data || typeof data !== 'object' || (data as { key?: unknown }).key !== key) {
    throw new Error('The selected Shop offer returned invalid data.');
  }
  return data as CrateOffer;
}

const RETRYABLE_CRATE_SQL_CODES = new Set(['57014', '55P03', '40001', '40P01', '57P01', '57P02', '57P03']);
const RETRYABLE_CRATE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function isRetryableCrateOpenError(error: unknown) {
  if (!error || typeof error !== 'object') return error instanceof TypeError;
  const value = error as { code?: unknown; status?: unknown; message?: unknown; name?: unknown };
  const code = typeof value.code === 'string' ? value.code : '';
  const status = typeof value.status === 'number' ? value.status : 0;
  if (RETRYABLE_CRATE_HTTP_STATUSES.has(status)) return true;
  if (code) return RETRYABLE_CRATE_SQL_CODES.has(code) || code.startsWith('08');
  const message = typeof value.message === 'string' ? value.message : '';
  return value.name === 'AbortError'
    || /fetch|network|timeout|timed out|load failed|connection (?:reset|closed|refused)|socket|gateway/i.test(message);
}

async function retryCrateOpenRpc<T extends { error: { code?: string; message?: string; status?: number } | null }>(
  request: () => PromiseLike<T>,
  options: { retryStatementTimeout?: boolean } = {},
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await request();
      if (options.retryStatementTimeout === false && response.error?.code === '57014') return response;
      if (!response.error || attempt >= 2 || !isRetryableCrateOpenError(response.error)) return response;
    } catch (error) {
      if (options.retryStatementTimeout === false
        && error && typeof error === 'object'
        && (error as { code?: unknown }).code === '57014') {
        throw error;
      }
      if (attempt >= 2 || !isRetryableCrateOpenError(error)) throw error;
    }
    // Replay the same idempotency key. A prior attempt may have committed even
    // if its response was lost, so never retry a crate with a new request ID.
    await new Promise((resolve) => setTimeout(resolve, 250 * (2 ** attempt)));
  }
}

export async function economyAction(
  action: 'claim_hourly' | 'claim_daily' | 'buy_crate' | 'open_crates' | 'buy_pet_pills' | 'buy_custom_card_voucher',
  requestId: string,
  quantity?: number,
  crate: CrateKey = 'wild',
  crateRequestIds?: string[],
  onCrateProgress?: (completed: number, total: number) => void,
  gradeTarget?: number,
): Promise<EconomyResult> {
  if (action === 'open_crates' && quantity != null && crateRequestIds) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 11 || crateRequestIds.length !== quantity) {
      throw new Error('This crate batch could not be safely resumed. Please refresh and try again.');
    }
    const db = requireDb();
    const results: EconomyResult[] = [];
    let stepRpcAvailable: boolean | null = null;
    for (let index = 0; index < crateRequestIds.length; index++) {
      const crateRequestId = crateRequestIds[index];
      let response: { data: unknown; error: { code?: string; message: string } | null };
      if (stepRpcAvailable !== false) {
        const stepResponse = await retryCrateOpenRpc(() => catalogMemoryRpc('bf_open_crate_inventory_item', {
          p_request: crateRequestId,
          p_crate: crate,
          // Keep the transaction focused on committing this crate. Building
          // the full economy snapshot here can exceed Supabase's 8-second
          // authenticated statement limit and roll the opening back.
          p_include_state: false,
        }));
        if (stepResponse.error && ['PGRST202', '42883'].includes(stepResponse.error.code ?? '')) {
          // Older Supabase schemas still work while the optimization migration is pending.
          stepRpcAvailable = false;
          response = await retryCrateOpenRpc(() => db.rpc('bf_open_crate_inventory', {
            p_request: crateRequestId, p_quantity: 1, p_crate: crate,
          }));
        } else {
          if (!stepResponse.error) stepRpcAvailable = true;
          response = stepResponse;
        }
      } else {
        response = await retryCrateOpenRpc(() => db.rpc('bf_open_crate_inventory', {
          p_request: crateRequestId, p_quantity: 1, p_crate: crate,
        }));
      }
      if (response.error) throw response.error;
      const result = response.data as EconomyResult;
      if (!result?.opening) {
        throw new Error('The crate opening did not return a saved reward. Your batch is safe to resume.');
      }
      results.push(result);
      onCrateProgress?.(index + 1, crateRequestIds.length);
    }
    const openings = results.flatMap(result => result.openings?.length
      ? result.openings
      : result.opening ? [result.opening] : []);
    const latest = results.at(-1);
    if (!latest) {
      throw new Error('The crate batch did not return a saved reward. Your batch is safe to resume.');
    }
    const fullState = latest.state && typeof latest.state.server_time === 'string'
      ? latest.state
      : null;
    return {
      ...latest,
      // Per-crate quick state is authoritative for balances and stock, so the
      // batch can return without waiting for a full economy snapshot.
      state: latest.quick_state ? null : fullState,
      quick_state: latest.quick_state ?? null,
      opening: openings.at(-1) ?? null,
      openings,
      change: {
        ...latest.change,
        already_applied: results.every(result => result.change.already_applied),
      },
    };
  }
  const { data, error } = action === 'buy_pet_pills' && quantity != null ? await requireDb().rpc('bf_shop_buy_pet_pills', {
    p_request: requestId, p_quantity: quantity,
  }) : action === 'buy_crate' && crate === 'graded_card' && quantity != null ? await requireDb().rpc('bf_purchase_graded_card_inventory', {
    p_request: requestId, p_quantity: quantity, p_grade_target: gradeTarget ?? 10,
  }) : action === 'buy_crate' && quantity != null ? await requireDb().rpc('bf_purchase_crate_inventory', {
    p_request: requestId, p_quantity: quantity, p_crate: crate,
  }) : action === 'buy_custom_card_voucher' ? await requireDb().rpc('bf_shop_buy_custom_card_voucher', {
    p_request: requestId, p_quantity: quantity ?? 1,
  }) : action === 'open_crates' && quantity != null ? await retryCrateOpenRpc(() => requireDb().rpc('bf_open_crate_inventory', {
    p_request: requestId, p_quantity: quantity, p_crate: crate,
  })) : await requireDb().rpc('bf_economy_action', {
    p_action: action, p_payload: { request_id: requestId, crate },
  });
  if (error) throw error;
  return data as EconomyResult;
}


export type BestiaryKind = 'animal' | 'fusion' | 'custom' | 'fakimal';
export type BestiaryEntry = {
  id: string; identity?: string; name: string; element: ElementType; secondary_element: ElementType | null; tertiary_element?: ElementType | null; power: number; rarity: Rarity;
   species: string | null; art_seed: number; category: 'Animal' | 'Fusion' | 'Fakimal'; is_custom?: boolean; shared_image_path?: string | null;
   fakimal_still_art_path?: string | null; fakimal_animated_art_path?: string | null;
  recipe: null | { ingredients: { identity: string; name: string }[] };
  fusion_founder_username: string | null; fusion_discovered_at: string | null;
  mythical_founder_username: string | null; mythical_discovered_at: string | null;
};
export type BestiaryArtCredit = {
  source_provider?: 'wikimedia_commons' | 'inaturalist' | 'pixabay' | 'mote';
  file_title: string;
  artist: string | null;
  license_name: string;
  license_url: string;
  source_page_url: string;
};
export async function bestiaryCatalog(options: { kind: BestiaryKind; search?: string; element?: ElementType; rarity?: Rarity; page?: number; pageSize?: 20 | 30 | 40; sortBy?: 'catalog' | 'newest' }) {
  const { data, error } = await requireDb().rpc('bf_bestiary', {
    p_sort_by: options.sortBy ?? 'catalog', p_kind: options.kind, p_search: options.search?.trim() ?? '', p_element: options.element ?? null,
    p_rarity: options.rarity ?? null, p_page: Math.max(0, Math.floor(options.page ?? 0)), p_page_size: options.pageSize ?? 20,
  });
  if (error) throw error;
  const res = (data ?? {}) as { entries?: BestiaryEntry[]; total?: number; kind?: BestiaryKind };
  return { entries: res.entries ?? [], total: res.total ?? 0, kind: res.kind ?? options.kind };
}
export async function bestiaryCatalogTotal() {
  const [animals, fusions, custom, variants] = await Promise.all([
    bestiaryCatalog({ kind: 'animal', page: 0, pageSize: 20 }),
    bestiaryCatalog({ kind: 'fusion', page: 0, pageSize: 20 }),
    bestiaryCatalog({ kind: 'custom', page: 0, pageSize: 20 }),
    variantCatalog(null, '', 0, 20),
  ]);
  // Count each playable/public Bestiary section, including catalogued variants.
  return animals.total + fusions.total + custom.total + variants.total;
}
export async function bestiaryArtCredits(identities: string[]) {
  if (!identities.length) return {} as Record<string, BestiaryArtCredit>;
  const { data, error } = await requireDb().rpc('bf_commons_art_credits', { p_identities: identities.slice(0, 40) });
  if (error) throw error;
  return (data ?? {}) as Record<string, BestiaryArtCredit>;
}
/** Compatibility wrapper: animal catalog via bf_bestiary. */
export async function animalCatalog(options: { search?: string; element?: ElementType; rarity?: Rarity; page?: number } = {}) {
  const res = await bestiaryCatalog({ kind: 'animal', ...options });
  return { animals: res.entries as unknown as CatalogAnimal[], total: res.total };
}
export function watchEconomy(userId: string, changed: (balance: number, updatedAt: string) => void) {
  const db = requireDb();
  const channel = db.channel(`wallet:${userId}:${crypto.randomUUID()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bf_wallets', filter: `user_id=eq.${userId}` }, payload => {
      const row = payload.new as { balance?: unknown; updated_at?: unknown };
      const balance = Number(row?.balance);
      if (Number.isSafeInteger(balance) && typeof row?.updated_at === 'string') {
        changed(balance, row.updated_at);
      }
    })
    .subscribe();
  return () => { void db.removeChannel(channel); };
}
