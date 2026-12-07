import { type ComplexCardDefinition, validateComplexDeck } from './complex-mode/engine';
import {
  ALL_COMPLEX_ABILITIES,
  COMPLEX_RARITIES,
  type ComplexElement,
} from './complex-mode/rules';

export type RogueliteDeckRuleCard = {
  id: string;
  name: string;
  rarity: string;
  elements: string[];
  complex_ability_id: string | null;
  category?: string;
  is_golden?: boolean;
  is_monochrome?: boolean;
  run_copies?: number;
  source_card_id?: string;
  copy_number?: number;
  run_modifier?: { power?: number; ability_id?: string; rarity?: string; elements?: string[]; fixed_power?: number };
};

export function rogueliteRarityLimit(battlesWon: number) {
  if (battlesWon < 10) return 5;
  if (battlesWon < 20) return 4;
  return 3;
}

export function rogueliteSourceCardId(card: Pick<RogueliteDeckRuleCard, 'id' | 'source_card_id'>) {
  return card.source_card_id || card.id;
}

function rogueliteCopyUpgradeScore(card: RogueliteDeckRuleCard) {
  const modifier = card.run_modifier;
  if (!modifier) return 0;
  return Math.max(0, Math.trunc(modifier.power ?? 0))
    + (modifier.ability_id ? 4 : 0)
    + (modifier.rarity ? 4 : 0)
    + (modifier.elements?.length ?? 0)
    + (modifier.fixed_power != null ? 4 : 0);
}

/** Keep one selectable run copy per source card, preferring a selected or upgraded copy. */
export function uniqueRogueliteSourceCards<T extends RogueliteDeckRuleCard>(
  cards: readonly T[],
  preferredCopyIds: readonly string[] = [],
) {
  const preferredRank = new Map(preferredCopyIds.map((id, index) => [id, index]));
  const bySource = new Map<string, T>();
  for (const card of cards) {
    const sourceId = rogueliteSourceCardId(card);
    const prior = bySource.get(sourceId);
    if (!prior) {
      bySource.set(sourceId, card);
      continue;
    }
    const nextRank = preferredRank.get(card.id) ?? Number.MAX_SAFE_INTEGER;
    const priorRank = preferredRank.get(prior.id) ?? Number.MAX_SAFE_INTEGER;
    const nextScore = rogueliteCopyUpgradeScore(card);
    const priorScore = rogueliteCopyUpgradeScore(prior);
    if (nextRank < priorRank
      || (nextRank === priorRank && nextScore > priorScore)
      || (nextRank === priorRank && nextScore === priorScore
        && (card.copy_number ?? Number.MAX_SAFE_INTEGER) < (prior.copy_number ?? Number.MAX_SAFE_INTEGER))) {
      bySource.set(sourceId, card);
    }
  }
  return [...bySource.values()];
}

/** Remove extra IDs for the same source card while preserving first-in-deck order. */
export function uniqueRogueliteCardIds(
  cardIds: readonly string[],
  cards: readonly RogueliteDeckRuleCard[],
) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const seenSources = new Set<string>();
  return cardIds.filter((id) => {
    const sourceId = rogueliteSourceCardId(byId.get(id) ?? { id });
    if (seenSources.has(sourceId)) return false;
    seenSources.add(sourceId);
    return true;
  });
}

function asDeckDefinition(card: RogueliteDeckRuleCard): ComplexCardDefinition | null {
  const category = (card.category ?? 'Animal') as ComplexCardDefinition['category'];
  const rarity = (card.run_modifier?.rarity ?? card.rarity).toLowerCase();
  const abilityId = card.run_modifier?.ability_id ?? card.complex_ability_id;
  if (!abilityId || !ALL_COMPLEX_ABILITIES.some((ability) => ability.id === abilityId)) return null;
  if (!COMPLEX_RARITIES.includes(rarity as typeof COMPLEX_RARITIES[number]) && rarity !== 'one_of_one') {
    return {
      cardId: card.id,
      name: card.name,
      rarity: rarity as ComplexCardDefinition['rarity'],
      isGolden: card.is_golden === true,
      isMonochrome: card.is_monochrome === true,
      elements: [...new Set([...card.elements, ...(card.run_modifier?.elements ?? [])])] as ComplexElement[],
      abilityId: abilityId as ComplexCardDefinition['abilityId'],
      category,
    };
  }
  const elements = [...new Set([...card.elements, ...(card.run_modifier?.elements ?? [])])] as ComplexElement[];
  return {
    cardId: card.id,
    name: card.name,
    rarity: rarity as ComplexCardDefinition['rarity'],
    isGolden: card.is_golden === true,
    isMonochrome: card.is_monochrome === true,
    elements,
    abilityId: abilityId as ComplexCardDefinition['abilityId'],
    category,
  };
}

function deckIssues(
  cardIds: readonly string[],
  cards: readonly RogueliteDeckRuleCard[],
  battlesWon: number,
) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const definitions: ComplexCardDefinition[] = [];
  const sourceCardIds = new Set<string>();
  for (const id of cardIds) {
    const card = byId.get(id);
    if (!card) return ['Every deck slot must contain an eligible run-earned Complex Mode card.'];
    const definition = asDeckDefinition(card);
    if (!definition) return ['Every deck slot must contain an eligible run-earned Complex Mode card.'];
    const sourceCardId = rogueliteSourceCardId(card);
    if (sourceCardIds.has(sourceCardId)) {
      return [`${card.name} has duplicate cards. Rogue Run decks can include each card only once.`];
    }
    sourceCardIds.add(sourceCardId);
    definitions.push(definition);
  }
  const issues = validateComplexDeck(definitions, {
    maxCardsPerRarity: rogueliteRarityLimit(battlesWon),
    maxMythicalCards: 3,
    maxMythicalCardsWithRarityBonus: 4,
  });

  const mythicalAbilityIds = new Set<string>();
  for (const definition of definitions) {
    if (definition.rarity !== 'mythical') continue;
    if (mythicalAbilityIds.has(definition.abilityId)) {
      const abilityName = ALL_COMPLEX_ABILITIES.find((ability) => ability.id === definition.abilityId)?.name
        ?? definition.abilityId;
      issues.push(`Only one Mythical card with ${abilityName} is allowed per Rogue Run deck.`);
      break;
    }
    mythicalAbilityIds.add(definition.abilityId);
  }
  return [...new Set(issues)];
}

export function rogueliteDeckIssues(
  cardIds: readonly string[],
  cards: readonly RogueliteDeckRuleCard[],
  battlesWon: number,
) {
  return deckIssues(cardIds, cards, battlesWon);
}

export function rogueliteSavedDeckBlockReason(
  deck: { copy_ids?: readonly string[] | null },
  cards: readonly RogueliteDeckRuleCard[],
  battlesWon: number,
) {
  const copyIds = Array.isArray(deck.copy_ids) ? deck.copy_ids : [];
  if (copyIds.length !== 16) {
    return `This deck has ${copyIds.length} of 16 cards. Fill all 16 slots before making it Main.`;
  }
  return rogueliteDeckIssues(copyIds, cards, battlesWon)[0] ?? null;
}

export function rogueliteDeckAdditionBlockReason(
  selectedIds: readonly string[],
  candidate: RogueliteDeckRuleCard,
  cards: readonly RogueliteDeckRuleCard[],
  battlesWon: number,
) {
  if (selectedIds.length >= 16) return 'Your run deck already has 16 cards.';
  const byId = new Map(cards.map((card) => [card.id, card]));
  if (selectedIds.includes(candidate.id)
    || selectedIds.some((id) => rogueliteSourceCardId(byId.get(id) ?? { id }) === rogueliteSourceCardId(candidate))) {
    return 'A Rogue Run deck can use each card only once; extra copies are hidden.';
  }
  if ((candidate.run_copies ?? 1) < 1) return 'This card has no copies available in the run.';
  const incompleteDeckIssue = (issue: string) => issue.includes('must contain exactly 16 cards');
  const currentIssues = new Set(deckIssues(selectedIds, cards, battlesWon).filter((issue) => !incompleteDeckIssue(issue)));
  const nextIssues = deckIssues([...selectedIds, candidate.id], cards, battlesWon)
    .filter((issue) => !incompleteDeckIssue(issue));
  return nextIssues.find((issue) => !currentIssues.has(issue)) ?? null;
}

export function createRogueliteDeckDraft(
  cards: readonly RogueliteDeckRuleCard[],
  currentIds: readonly string[],
  mode: 'fill' | 'randomize',
  random: () => number = Math.random,
  deckSize = 16,
  battlesWon = 0,
) {
  const checkedRandom = () => {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new Error('Roguelite deck editor randomizer requires values from 0 up to, but not including, 1.');
    }
    return value;
  };
  const uniqueCards = uniqueRogueliteSourceCards(cards, mode === 'fill' ? currentIds : [])
    .filter((card) => (card.run_copies ?? 1) > 0);
  const byId = new Map(uniqueCards.map((card) => [card.id, card]));
  const normalizedCurrentIds = uniqueRogueliteCardIds(currentIds, cards)
    .filter((id) => byId.has(id));
  const baseIds: string[] = [];
  if (mode === 'fill') {
    for (const id of normalizedCurrentIds) {
      const card = byId.get(id);
      if (card && !rogueliteDeckAdditionBlockReason(baseIds, card, uniqueCards, battlesWon)) baseIds.push(id);
    }
  }

  const maxSearchNodes = 60_000;
  let searchNodes = 0;
  let bestDraft: string[] = [];
  const rememberDraft = (draft: readonly string[]) => {
    if (draft.length > bestDraft.length) bestDraft = [...draft];
  };
  const shuffle = <T,>(values: T[]) => {
    for (let index = values.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(checkedRandom() * (index + 1));
      [values[index], values[swapIndex]] = [values[swapIndex], values[index]];
    }
    return values;
  };
  const tryComplete = (starter: readonly string[]) => {
    const draft = [...starter];
    rememberDraft(draft);
    const partialIssues = rogueliteDeckIssues(draft, uniqueCards, battlesWon)
      .filter((issue) => !issue.includes('must contain exactly 16 cards'));
    if (partialIssues.length || draft.length > deckSize) return null;

    const visit = (): string[] | null => {
      rememberDraft(draft);
      if (draft.length === deckSize) {
        return rogueliteDeckIssues(draft, uniqueCards, battlesWon).length === 0 ? [...draft] : null;
      }
      if (++searchNodes > maxSearchNodes) return null;

      const candidates = shuffle(uniqueCards.filter((card) =>
        !draft.includes(card.id)
        && !rogueliteDeckAdditionBlockReason(draft, card, uniqueCards, battlesWon),
      ));
      if (candidates.length < deckSize - draft.length) {
        const partial = [...draft];
        for (const card of candidates) {
          if (!rogueliteDeckAdditionBlockReason(partial, card, uniqueCards, battlesWon)) partial.push(card.id);
        }
        rememberDraft(partial);
        return null;
      }
      for (const card of candidates) {
        draft.push(card.id);
        const completed = visit();
        if (completed) return completed;
        draft.pop();
        if (searchNodes >= maxSearchNodes) break;
      }
      return null;
    };
    return visit();
  };
  const tryStarters = (starters: readonly string[][]) => {
    for (const starter of starters) {
      if (searchNodes >= maxSearchNodes) break;
      const completed = tryComplete(starter);
      if (completed) return completed;
    }
    return null;
  };

  if (mode === 'randomize') {
    return tryStarters([[]]) ?? bestDraft;
  }

  // Keep existing picks when possible; if they block completion, replace the fewest.
  for (let dropCount = 0; dropCount <= Math.min(2, baseIds.length); dropCount += 1) {
    const starters: string[][] = [];
    const selectedToDrop: number[] = [];
    const collect = (startIndex: number) => {
      if (selectedToDrop.length === dropCount) {
        const removed = new Set(selectedToDrop);
        starters.push(baseIds.filter((_, index) => !removed.has(index)));
        return;
      }
      for (let index = startIndex; index <= baseIds.length - (dropCount - selectedToDrop.length); index += 1) {
        selectedToDrop.push(index);
        collect(index + 1);
        selectedToDrop.pop();
        if (starters.length >= 256) return;
      }
    };
    collect(0);
    const completed = tryStarters(starters);
    if (completed) return completed;
  }
  return bestDraft;
}
