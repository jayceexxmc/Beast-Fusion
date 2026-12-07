import { requireDb, type CardRecord } from './beast-db';
import { catalogMemoryRpc } from './catalog-memory-api';

export type CosmeticKind = 'border' | 'sticker' | 'name_color' | 'name_outline' | 'footer_color' | 'particle';
export type StickerPlacement = { id: string; key: string; x: number; y: number };
export type CardCosmetics = Partial<Record<Exclude<CosmeticKind, 'sticker'>, string>> & {
  sticker?: string;
  stickers?: StickerPlacement[];
  rarity_effects?: 'off';
};
export type CosmeticDefinition = { key: string; kind: CosmeticKind; name: string; symbol: string };
export type CosmeticItem = CosmeticDefinition & {
  id: string; card_id: string | null; acquired_at: string; is_free?: boolean;
  sticker_x?: number; sticker_y?: number;
};
export type FreeOutlineAssignment = { card_id: string; key: string };
export type PrivateArtSharingState = {
  default_share: boolean;
  card_override: boolean | null;
  effective_share: boolean;
};
export type CosmeticsState = {
  catalog: CosmeticDefinition[];
  items: CosmeticItem[];
  free_name_outlines: CosmeticDefinition[];
  free_outline_assignments: FreeOutlineAssignment[];
  borderless_card_ids: string[];
  rarity_effects_off_card_ids: string[];
};

function normalizeState(data: unknown): CosmeticsState {
  const state = data as Partial<CosmeticsState>;
  return {
    catalog: state.catalog ?? [],
    items: state.items ?? [],
    free_name_outlines: state.free_name_outlines ?? [],
    free_outline_assignments: state.free_outline_assignments ?? [],
    borderless_card_ids: state.borderless_card_ids ?? [],
    rarity_effects_off_card_ids: state.rarity_effects_off_card_ids ?? [],
  };
}

export async function cosmeticsState(): Promise<CosmeticsState> {
  const { data, error } = await catalogMemoryRpc('bf_cosmetics_state', {});
  if (error) throw error;
  return normalizeState(data);
}

/** One reusable item occupies one card. Replacing a slot returns the old item. */
export async function moveCosmetic(itemId: string, cardId: string | null): Promise<CosmeticsState> {
  const { data, error } = await requireDb().rpc('bf_cosmetic_move', { p_item: itemId, p_card: cardId });
  if (error) throw error;
  return normalizeState(data);
}

/** Persist a sticker's position on its currently equipped card. */
export async function setCardStickerPosition(itemId: string, x: number, y: number): Promise<CosmeticsState> {
  const { data, error } = await requireDb().rpc('bf_cosmetic_set_sticker_position', {
    p_item: itemId,
    p_x: x,
    p_y: y,
  });
  if (error) throw error;
  return normalizeState(data);
}

/** Toggle the built-in rarity border independently of collectible border cosmetics. */
export async function setRarityBorderVisible(cardId: string, visible: boolean): Promise<CosmeticsState> {
  const { data, error } = await requireDb().rpc('bf_cosmetic_set_rarity_border', {
    p_card: cardId,
    p_visible: visible,
  });
  if (error) throw error;
  return normalizeState(data);
}

/** Toggle automatic rarity effects independently of the card's border and cosmetics. */
export async function setRarityEffectsVisible(cardId: string, visible: boolean): Promise<CosmeticsState> {
  const { data, error } = await requireDb().rpc('bf_cosmetic_set_rarity_effects', {
    p_card: cardId,
    p_visible: visible,
  });
  if (error) throw error;
  return normalizeState(data);
}

/** Free default outlines can be reused independently on every owned card. */
export async function setFreeNameOutline(cardId: string, key: string | null): Promise<CosmeticsState> {
  const { data, error } = await requireDb().rpc('bf_cosmetic_set_free_outline', { p_card: cardId, p_key: key });
  if (error) throw error;
  return normalizeState(data);
}

function normalizePrivateArtSharing(data: unknown): PrivateArtSharingState {
  const value = data as Partial<PrivateArtSharingState>;
  const defaultShare = value.default_share === true;
  const cardOverride = typeof value.card_override === 'boolean' ? value.card_override : null;
  return {
    default_share: defaultShare,
    card_override: cardOverride,
    effective_share: typeof value.effective_share === 'boolean' ? value.effective_share : cardOverride ?? defaultShare,
  };
}

export async function privateArtSharingState(cardId: string | null): Promise<PrivateArtSharingState> {
  const { data, error } = await requireDb().rpc('bf_complex_art_sharing_state', { p_card: cardId });
  if (error) throw error;
  return normalizePrivateArtSharing(data);
}

export async function setPrivateArtSharingDefault(share: boolean, cardId: string | null): Promise<PrivateArtSharingState> {
  const { data, error } = await requireDb().rpc('bf_complex_art_sharing_set_default', {
    p_share: share,
    p_card: cardId,
  });
  if (error) throw error;
  return normalizePrivateArtSharing(data);
}

export async function setPrivateArtSharingCard(cardId: string, share: boolean | null): Promise<PrivateArtSharingState> {
  const { data, error } = await requireDb().rpc('bf_complex_art_sharing_set_card', {
    p_card: cardId,
    p_share: share,
  });
  if (error) throw error;
  return normalizePrivateArtSharing(data);
}

export function withCosmetics(
  cards: CardRecord[],
  items: CosmeticItem[],
  freeOutlines: FreeOutlineAssignment[] = [],
  borderlessCardIds: string[] = [],
  rarityEffectsOffCardIds: string[] = [],
): CardRecord[] {
  const equipped = new Map<string, CardCosmetics>();
  for (const item of items) {
    if (!item.card_id) continue;
    const style = equipped.get(item.card_id) ?? {};
    if (item.kind === 'sticker') {
      const placement = {
        id: item.id,
        key: item.key,
        x: item.sticker_x ?? 4,
        y: item.sticker_y ?? 50,
      };
      style.stickers = [...(style.stickers ?? []), placement];
      style.sticker ??= item.key;
    } else {
      style[item.kind] = item.key;
    }
    equipped.set(item.card_id, style);
  }
  for (const item of freeOutlines) {
    const style = equipped.get(item.card_id) ?? {};
    style.name_outline = item.key;
    equipped.set(item.card_id, style);
  }
  const borderless = new Set(borderlessCardIds);
  const rarityEffectsOff = new Set(rarityEffectsOffCardIds);
  return cards.map((card) => {
    const cosmetics = { ...(equipped.get(card.id) ?? {}) };
    if (!cosmetics.border && borderless.has(card.id)) cosmetics.border = 'none';
    if (rarityEffectsOff.has(card.id)) cosmetics.rarity_effects = 'off';
    return { ...card, cosmetics };
  });
}
