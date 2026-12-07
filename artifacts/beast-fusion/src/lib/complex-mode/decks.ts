import type { CardRecord } from '@/lib/beast-db';
import { ALL_COMPLEX_ABILITIES, COMPLEX_MYTHICAL_DECK_LIMIT, COMPLEX_NO_ABILITY_ID, COMPLEX_RARITIES, type ComplexElement, type ComplexRarity, type ComplexStandardRarity } from './rules';
import { validateComplexDeck, type ComplexCardDefinition } from './engine';

export function filterComplexModeDecks<T extends { name: string }>(decks: readonly T[]): T[] {
  return decks.filter((deck) => !/^Roguelite Floor \d+$/i.test(deck.name.trim()));
}

export function asComplexCard(card: CardRecord): ComplexCardDefinition | null {
  if (card.category !== 'Animal' && card.category !== 'Fusion' && card.category !== 'Fakimal') return null;
  if (!card.rarity || (
    !COMPLEX_RARITIES.includes(card.rarity as ComplexStandardRarity)
    && !(card.category === 'Fakimal' && card.rarity === 'one_of_one')
  )) return null;
  const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === card.complex_ability_id);
  if (card.complex_ability_id !== COMPLEX_NO_ABILITY_ID
    && (!ability || ('fakimalOnly' in ability && ability.fakimalOnly && card.category !== 'Fakimal'))) return null;
  const elements = [...new Set([card.element, card.secondary_element, card.tertiary_element].filter(Boolean))] as ComplexElement[];
  if (!elements.length || elements.length > 3) return null;
  return {
    cardId: card.id,
    name: card.name,
    rarity: card.rarity as ComplexRarity,
    isGolden: card.is_golden === true,
    isMonochrome: card.is_monochrome === true,
    ...(card.category === 'Fusion' && card.fusion_bonus != null ? { fusionBonus: card.fusion_bonus } : {}),
    elements,
    abilityId: card.complex_ability_id as ComplexCardDefinition['abilityId'],
    category: card.category,
  };
}

export function complexDeckIssues(cardIds: readonly string[], cards: readonly CardRecord[]): string[] {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const definitions: ComplexCardDefinition[] = [];
  const counts = new Map<string, number>();
  for (const id of cardIds) {
    const card = byId.get(id);
    if (!card || !asComplexCard(card)) return ['Every deck slot must contain an eligible owned Animal, Fusion, or Fakimal card.'];
    const count = (counts.get(id) ?? 0) + 1;
    counts.set(id, count);
    if (count > 1) return ['A Complex Mode deck cannot contain duplicate cards. Remove the extra copy before saving.'];
    if (count > card.copies) return [`You only own ${card.copies} ${card.name} ${card.copies === 1 ? 'copy' : 'copies'}.`];
    definitions.push(asComplexCard(card)!);
  }
  if (cardIds.length !== 16) return ['A Complex Mode deck must contain exactly 16 cards.'];
  return validateComplexDeck(definitions);
}

export function complexDeckAdditionBlockReason(
  selectedIds: readonly string[],
  candidate: CardRecord,
  cards: readonly CardRecord[],
): string | null {
  if (selectedIds.length >= 16) return 'Your deck already has 16 cards.';
  if (selectedIds.includes(candidate.id)) return 'This card is already in the deck. Each card can be used once.';

  const definition = asComplexCard(candidate);
  if (!definition) return 'This card is not eligible for Complex Mode.';
  const byId = new Map(cards.map((card) => [card.id, card]));
  const rarityCounts = new Map<ComplexRarity, number>();
  const abilityCounts = new Map<string, number>();
  let goldenCount = 0;
  let monochromeCount = 0;
  for (const id of selectedIds) {
    const selected = byId.get(id);
    const selectedDefinition = selected ? asComplexCard(selected) : null;
    if (!selectedDefinition) continue;
    if (selectedDefinition.rarity !== 'one_of_one') {
      rarityCounts.set(selectedDefinition.rarity, (rarityCounts.get(selectedDefinition.rarity) ?? 0) + 1);
    }
    if (selectedDefinition.isGolden) goldenCount += 1;
    if (selectedDefinition.isMonochrome) monochromeCount += 1;
    abilityCounts.set(selectedDefinition.abilityId, (abilityCounts.get(selectedDefinition.abilityId) ?? 0) + 1);
  }

  if (definition.isGolden && goldenCount >= 1) return 'A Complex Mode deck can use only one Golden card.';
  if (definition.isMonochrome && monochromeCount >= 1) return 'A Complex Mode deck can use only one Monochrome card.';
  const inTier = definition.rarity === 'one_of_one' ? 0 : rarityCounts.get(definition.rarity) ?? 0;
  if (definition.rarity === 'mythical' && inTier >= COMPLEX_MYTHICAL_DECK_LIMIT) {
    return `A Complex Mode deck may contain at most ${COMPLEX_MYTHICAL_DECK_LIMIT} Mythical cards. Remove a Mythical card first.`;
  }
  const alreadyHasFourInAnotherTier = [...rarityCounts].some(([rarity, count]) => rarity !== definition.rarity && count >= 4);
  if (definition.rarity !== 'one_of_one' && (inTier >= 4 || (inTier >= 3 && alreadyHasFourInAnotherTier))) {
    return 'That card would exceed the rarity limit. Remove a card from a restricted tier first.';
  }

  const abilityLimit = ALL_COMPLEX_ABILITIES.find((ability) => ability.id === definition.abilityId);
  if (abilityLimit && 'deckLimit' in abilityLimit
    && (abilityCounts.get(definition.abilityId) ?? 0) >= abilityLimit.deckLimit) {
    return `${abilityLimit.name} is limited to ${abilityLimit.deckLimit} per deck. Remove one before adding another.`;
  }

  return complexTripleFusionBlockReason(selectedIds, candidate, cards);
}

export function complexTripleFusionBlockReason(
  selectedIds: readonly string[],
  candidate: CardRecord,
  cards: readonly CardRecord[],
): string | null {
  const definition = asComplexCard(candidate);
  if (!definition || definition.category !== 'Fusion' || definition.elements.length !== 3) return null;
  const byId = new Map(cards.map((card) => [card.id, card]));
  const alreadySelected = selectedIds.some((id) => {
    const selected = byId.get(id);
    const selectedDefinition = selected ? asComplexCard(selected) : null;
    return selectedDefinition?.category === 'Fusion'
      && selectedDefinition.elements.length === 3
      && selectedDefinition.rarity === definition.rarity;
  });
  return alreadySelected
    ? `Only one triple-element Fusion is allowed in the ${definition.rarity} rarity tier.`
    : null;
}
