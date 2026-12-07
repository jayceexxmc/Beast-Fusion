import { cardDisplayArtPath, cardImageUrl, requireDb, type CardCategory } from './beast-db';
import { fusionArtSource, type FusionArtSource } from './card-art-display';
import { discoveryArtState } from './discovery-art-db';
import type { CardCosmetics } from './cosmetics-db';
import type { OwnedTrophy } from '@/components/trophies-ui';
import type { SpecimenLike } from '@/components/specimen-card';
import { fillOwnListingSellerIds } from './trading-market-avatars';

export type TradeCard = {
  id: string;
  identity: string | null;
  name: string;
  category: CardCategory;
  rarity: string;
  element: string;
  secondary_element: string | null;
  tertiary_element: string | null;
  power: number;
  quantity: number;
  fusion_art_source?: FusionArtSource | null;
  cosmetics?: CardCosmetics | null;
};

export type TradeGradedCard = {
  id: string;
  card_id: string;
  name: string;
  grade: number;
  category: CardCategory;
  rarity: string;
  element: string;
  secondary_element: string | null;
  tertiary_element: string | null;
  power: number;
  quantity: 1;
  cosmetics?: CardCosmetics | null;
};

export type TradeVariant = {
  id: string;
  label: string;
  parent_name: string | null;
  image_path: string | null;
  ranked_prize: boolean;
  raid_event_id: string | null;
  quantity?: number;
  tradeable_quantity?: number;
};

export type TradeCrate = { key: string; name: string; quantity: number };
export type TradeVoucher = {
  id: string;
  name: string;
  source: string;
  month: string | null;
  period_kind: string | null;
  status: 'available' | 'rejected';
};
export type TradeBundle = {
  coins: number;
  cells: number;
  pet_pills: number;
  coin_shields: number;
  variant_tokens: number;
  cards: {
    id: string;
    quantity: number;
    identity?: string | null;
    name?: string;
    category?: CardCategory;
    rarity?: string;
    element?: string;
    power?: number;
    cosmetics?: CardCosmetics | null;
  }[];
  graded_cards?: TradeGradedCard[];
  variants: (string | { id: string; label?: string; parent_name?: string; quantity?: number })[];
  crates: { key: string; quantity: number; name?: string }[];
  vouchers: (string | { id: string; name: string })[];
  trophies?: { id: string; quantity: number; invaluable_quantity?: number; monochrome_quantity?: number; name?: string; image_path?: string }[];
};
export type TradeInventory = {
  coins: number;
  cells: number;
  pet_pills: number;
  coin_shields: number;
  variant_tokens: number;
  cards: TradeCard[];
  graded_cards?: TradeGradedCard[];
  variants: TradeVariant[];
  crates: TradeCrate[];
  vouchers: TradeVoucher[];
  trophies: OwnedTrophy[];
};

export type TradeListing = {
  id: string;
  seller_username: string;
  seller_avatar: string | null;
  seller_id: string | null;
  title: string;
  description: string;
  assets: TradeBundle;
  created_at: string;
  is_mine: boolean;
  offer_count: number | null;
};

export type TradeOwnListing = {
  id: string;
  title: string;
  description: string;
  assets: TradeBundle;
  status: 'active' | 'completed' | 'withdrawn';
  buyer_username: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type TradeOfferStatus =
  | 'pending_seller'
  | 'pending_buyer'
  | 'accepted'
  | 'declined'
  | 'countered'
  | 'withdrawn'
  | 'cancelled';
export type TradeOffer = {
  id: string;
  listing_id: string;
  listing_title: string;
  buyer_id: string | null;
  seller_id: string | null;
  buyer_username: string;
  seller_username: string;
  status: TradeOfferStatus;
  buyer_assets: TradeBundle;
  seller_assets: TradeBundle;
  buyer_note?: string;
  counter_count: number;
  created_at: string;
  updated_at: string;
  is_buyer: boolean;
  is_seller: boolean;
  listing_active: boolean;
};

export type TradeMarketState = {
  server_time: string;
  trade_allowed?: boolean;
  trade_unlocks_at?: string;
  inventory: TradeInventory;
  listings: TradeListing[];
  my_listings: TradeOwnListing[];
  offers: TradeOffer[];
};

export type TradeAction =
  | 'create_listing'
  | 'withdraw_listing'
  | 'make_offer'
  | 'accept_offer'
  | 'decline_offer'
  | 'counter_offer'
  | 'cancel_offer';

export type TradeActionResult = {
  state: TradeMarketState;
  already_applied: boolean;
  listing_id?: string;
  offer_id?: string;
  message: string;
};

const EMPTY_BUNDLE: TradeBundle = {
  coins: 0,
  cells: 0,
  pet_pills: 0,
  coin_shields: 0,
  variant_tokens: 0,
  cards: [],
  graded_cards: [],
  variants: [],
  crates: [],
  vouchers: [],
  trophies: [],
};

export function emptyTradeBundle(): TradeBundle {
  return { ...EMPTY_BUNDLE, cards: [], graded_cards: [], variants: [], crates: [], vouchers: [], trophies: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecords<T>(value: unknown): T[] {
  return Array.isArray(value) ? value.filter(isRecord) as T[] : [];
}

function asTradeAssetEntries<T extends string | Record<string, unknown>>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter(item => typeof item === 'string' || isRecord(item)) as T[]
    : [];
}

function finiteNumber(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function normalizeTradeBundle(value: unknown): TradeBundle {
  const bundle = isRecord(value) ? value : {};
  return {
    coins: finiteNumber(bundle.coins),
    cells: finiteNumber(bundle.cells),
    pet_pills: finiteNumber(bundle.pet_pills),
    coin_shields: finiteNumber(bundle.coin_shields),
    variant_tokens: finiteNumber(bundle.variant_tokens),
    cards: asRecords<TradeBundle['cards'][number]>(bundle.cards),
    graded_cards: asRecords<NonNullable<TradeBundle['graded_cards']>[number]>(bundle.graded_cards),
    variants: asTradeAssetEntries<TradeBundle['variants'][number]>(bundle.variants),
    crates: asRecords<TradeBundle['crates'][number]>(bundle.crates),
    vouchers: asTradeAssetEntries<TradeBundle['vouchers'][number]>(bundle.vouchers),
    trophies: asRecords<NonNullable<TradeBundle['trophies']>[number]>(bundle.trophies),
  };
}

function normalizeTradeMarketState(value: unknown): TradeMarketState {
  if (!isRecord(value)) {
    throw new Error('The Trading Market returned incomplete data. Please refresh and try again.');
  }
  if (!isRecord(value.inventory)) {
    throw new Error('Your Trading Market inventory could not be loaded. Please refresh and try again.');
  }
  const state = value as unknown as TradeMarketState;
  const inventory = value.inventory as Partial<TradeInventory>;
  return {
    ...state,
    inventory: {
      ...inventory,
      coins: finiteNumber(inventory.coins),
      cells: finiteNumber(inventory.cells),
      pet_pills: finiteNumber(inventory.pet_pills),
      coin_shields: finiteNumber(inventory.coin_shields),
      variant_tokens: finiteNumber(inventory.variant_tokens),
      cards: asRecords<TradeInventory['cards'][number]>(inventory.cards),
      graded_cards: asRecords<NonNullable<TradeInventory['graded_cards']>[number]>(inventory.graded_cards),
      variants: asRecords<TradeInventory['variants'][number]>(inventory.variants),
      crates: asRecords<TradeInventory['crates'][number]>(inventory.crates),
      vouchers: asRecords<TradeInventory['vouchers'][number]>(inventory.vouchers),
      trophies: asRecords<TradeInventory['trophies'][number]>(inventory.trophies),
    },
    listings: asRecords<TradeListing>(value.listings).map(listing => ({
      ...listing,
      assets: normalizeTradeBundle(listing.assets),
    })),
    my_listings: asRecords<TradeOwnListing>(value.my_listings)
      .filter(listing => listing.status !== 'withdrawn')
      .map(listing => ({
        ...listing,
        assets: normalizeTradeBundle(listing.assets),
      })),
    offers: asRecords<TradeOffer>(value.offers).map(offer => ({
      ...offer,
      buyer_note: typeof offer.buyer_note === 'string' ? offer.buyer_note : '',
      buyer_assets: normalizeTradeBundle(offer.buyer_assets),
      seller_assets: normalizeTradeBundle(offer.seller_assets),
    })),
  };
}

export async function loadTradingMarket(): Promise<TradeMarketState> {
  const db = requireDb();
  const [{ data, error }, { data: authData }] = await Promise.all([
    db.rpc('bf_trade_market_state'),
    db.auth.getSession(),
  ]);
  if (error) throw error;
  const state = normalizeTradeMarketState(data);
  const viewerId = authData.session?.user.id;
  return withFusionArtSources({
    ...state,
    listings: fillOwnListingSellerIds(state.listings, viewerId),
  });
}

async function withFusionArtSources(state: TradeMarketState): Promise<TradeMarketState> {
  const db = requireDb();
  const fusionIds = state.inventory.cards
    .filter(card => card.category === 'Fusion')
    .map(card => card.id);
  if (!fusionIds.length) return state;

  // The market state intentionally omits artwork URLs. Fetch only the small
  // source fields needed to filter fusions; signed art remains preview-only.
  const { data: cards, error: artSourceError } = await db
    .from('cards')
    .select('id,owner_id,image_path')
    .in('id', fusionIds);
  if (artSourceError) throw artSourceError;
  const sources = new Map((cards ?? []).map(card => [card.id, fusionArtSource({
    id: card.id,
    owner_id: card.owner_id,
    category: 'Fusion',
    image_path: card.image_path,
  })]));
  return {
    ...state,
    inventory: {
      ...state.inventory,
      cards: state.inventory.cards.map(card => card.category === 'Fusion'
        ? { ...card, fusion_art_source: sources.get(card.id) ?? null }
        : card),
    },
  };
}

export function loadTradeTrophyArtwork(imagePath: string | null): Promise<string | null> {
  return cardImageUrl(imagePath ? `shared:${imagePath}` : null);
}

export async function loadTradeCardArtwork(cardId: string, refreshArt = false): Promise<string | null> {
  const { data: card, error } = await requireDb()
    .from('cards')
    .select('image_path,shared_image_path,discovery_identity')
    .eq('id', cardId)
    .maybeSingle();
  if (error) throw error;
  if (!card) throw new Error('This card is no longer available.');

  const appearance = await discoveryArtState();
  const equippedId = appearance.equips.find(item => item.card_id === cardId)?.variant_id;
  const equippedVariant = equippedId
    ? appearance.variants.find(item => item.id === equippedId)
    : undefined;
  const artIdentity = equippedVariant ? `variant:${equippedVariant.id}` : card.discovery_identity;
  const privateArt = appearance.submissions.find(item =>
    item.identity === artIdentity
      && item.private_visible
      && item.status !== 'superseded'
      && item.status !== 'withdrawn',
  );
  const path = cardDisplayArtPath({
    discovery_private_image_path: privateArt?.image_path,
    image_path: equippedVariant?.image_path ? null : card.image_path,
    shared_image_path: equippedVariant?.image_path ?? card.shared_image_path,
  });
  return cardImageUrl(path, { refresh: refreshArt });
}

export async function loadTradeBundleCardArtwork(cardId: string): Promise<string | null> {
  const { data, error } = await requireDb().rpc('bf_trade_card_art_preview', { p_card: cardId });
  if (error) throw error;
  if (!data || typeof data !== 'object') throw new Error('This card is no longer available for preview.');

  const preview = data as {
    is_owner: boolean;
    image_path: string | null;
    shared_image_path: string | null;
  };
  if (preview.is_owner) return loadTradeCardArtwork(cardId);
  return cardImageUrl(cardDisplayArtPath({
    image_path: preview.image_path,
    shared_image_path: preview.shared_image_path,
  }));
}

export async function loadTradeCardAppearance(cardId: string, refreshArt = false): Promise<{ card: SpecimenLike; imageUrl: string | null }> {
  const { data, error } = await requireDb().rpc('bf_trade_card_art_preview', { p_card: cardId });
  if (error) throw error;
  if (!isRecord(data) || !isRecord(data.card)) {
    throw new Error('This card appearance could not be loaded.');
  }

  const preview = data as {
    is_owner?: boolean;
    image_path?: string | null;
    shared_image_path?: string | null;
    card: SpecimenLike;
  };
  const imageUrl = preview.is_owner
    ? await loadTradeCardArtwork(cardId, refreshArt)
    : await cardImageUrl(cardDisplayArtPath({
        image_path: null,
        shared_image_path: preview.shared_image_path ?? null,
      }), { refresh: refreshArt });
  return { card: preview.card, imageUrl };
}

function fingerprint(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

function isUncertain(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  return error instanceof TypeError || !code || /fetch|network|timeout|load failed|aborted/i.test(message);
}

export async function runTradingMarketAction(
  action: TradeAction,
  payload: Record<string, unknown>,
): Promise<TradeActionResult> {
  const db = requireDb();
  const { data: auth } = await db.auth.getSession();
  const account = auth.session?.user.id ?? 'signed-out';
  const identity = JSON.stringify([action, payload]);
  const storageKey = `bf:trade:${account}:${fingerprint(identity)}`;
  let requestId: string;
  try { requestId = sessionStorage.getItem(storageKey) ?? ''; } catch { requestId = ''; }
  if (!requestId) {
    requestId = crypto.randomUUID();
    try { sessionStorage.setItem(storageKey, requestId); } catch { /* RPC remains idempotent for this request. */ }
  }
  try {
    const { data, error } = await db.rpc('bf_trade_market_action', {
      p_action: action,
      p_payload: { ...payload, request_id: requestId },
    });
    if (error) throw error;
    try { sessionStorage.removeItem(storageKey); } catch { /* ignore storage cleanup failures */ }
    if (!isRecord(data)) throw new Error('The Trading Market did not return a completed trade update.');
    const result = data as unknown as TradeActionResult;
    const state = normalizeTradeMarketState(result.state);
    return {
      ...result,
      state: await withFusionArtSources({
        ...state,
        listings: fillOwnListingSellerIds(state.listings, auth.session?.user.id),
      }),
    };
  } catch (error) {
    if (!isUncertain(error)) {
      try { sessionStorage.removeItem(storageKey); } catch { /* ignore storage cleanup failures */ }
    }
    throw error;
  }
}
