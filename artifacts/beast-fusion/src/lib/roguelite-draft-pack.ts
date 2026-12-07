import type { CardRecord, ElementType } from './beast-db';

type RunCardCount = { id: string; source_card_id?: string; copy_number?: number; run_copies?: number };
type RunCardCollection = { id: string; obtained_cards: RunCardCount[] };

export type RogueliteDraftCard = {
  id: string;
  name: string;
  rarity: string;
  power: number;
  elements: string[];
  complex_ability_id: string | null;
  image_path: string | null;
  category?: CardRecord['category'];
  copies?: number;
  crop_x?: number | null;
  crop_y?: number | null;
  secondary_element?: ElementType | null;
  tertiary_element?: ElementType | null;
  description?: string | null;
  recipe?: unknown;
  created_at?: string;
  is_golden?: boolean;
  is_monochrome?: boolean;
};

export const ROGUELITE_DRAFT_PACK_LAST_FLOOR = 5;

export function visibleRogueliteShopItems<T extends { id: string }>(
  items: T[],
  floor: number,
): T[] {
  if (floor <= ROGUELITE_DRAFT_PACK_LAST_FLOOR) return items;
  return items.filter((item) => item.id !== 'draft_pack_16');
}

export function toRogueliteDraftCardRecord(card: RogueliteDraftCard, ownerId: string): CardRecord {
  const elements = card.elements ?? [];
  return {
    id: card.id,
    owner_id: ownerId,
    name: card.name,
    image_path: card.image_path,
    shared_image_path: card.image_path,
    element: (elements[0] ?? 'Earth') as ElementType,
    secondary_element: card.secondary_element ?? (elements[1] as ElementType | undefined) ?? null,
    tertiary_element: card.tertiary_element ?? (elements[2] as ElementType | undefined) ?? null,
    power: card.power,
    category: card.category ?? 'Animal',
    rarity: card.rarity as CardRecord['rarity'],
    complex_ability_id: card.complex_ability_id,
    description: card.description ?? null,
    recipe: card.recipe ?? null,
    copies: card.copies ?? 1,
    crop_x: card.crop_x ?? null,
    crop_y: card.crop_y ?? null,
    created_at: card.created_at ?? new Date().toISOString(),
    species: card.name,
    is_golden: card.is_golden ?? false,
    is_monochrome: card.is_monochrome ?? false,
  };
}

/**
 * Recovers the exact additions from a run snapshot when an older RPC response
 * omits its draft_pack receipt. Source-card copy counts remain comparable when
 * every Roguelite copy has its own run-specific identity.
 */
export function recoverRogueliteDraftPack<T extends RunCardCount>(
  previous: RunCardCollection | null | undefined,
  updated: RunCardCollection | null | undefined,
  expectedCount = 16,
): T[] {
  if (!previous || !updated || previous.id !== updated.id) return [];

  const previousCounts = new Map<string, number>();
  for (const card of previous.obtained_cards) {
    const key = card.source_card_id ?? card.id;
    previousCounts.set(key, (previousCounts.get(key) ?? 0) + (Number.isSafeInteger(card.run_copies) ? card.run_copies! : 1));
  }
  const recovered: T[] = [];

  for (const card of updated.obtained_cards as T[]) {
    const key = card.source_card_id ?? card.id;
    const countBefore = previousCounts.get(key) ?? 0;
    if (Number.isSafeInteger(card.copy_number)) {
      if (card.copy_number! > countBefore) recovered.push(card);
      previousCounts.set(key, Math.max(countBefore, card.copy_number!));
      continue;
    }
    if (!Number.isSafeInteger(card.run_copies)) continue;
    const additions = Math.max(0, card.run_copies! - countBefore);
    for (let copy = 0; copy < additions; copy++) recovered.push(card);
    previousCounts.set(key, Math.max(countBefore, card.run_copies!));
  }

  return recovered.length === expectedCount ? recovered : [];
}
