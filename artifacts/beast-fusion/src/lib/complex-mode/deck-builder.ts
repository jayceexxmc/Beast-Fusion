import type { CardRecord } from '@/lib/beast-db';
import { ALL_COMPLEX_ABILITIES, COMPLEX_MYTHICAL_DECK_LIMIT, COMPLEX_RARITIES, type ComplexAbilityId, type ComplexElement, type ComplexRarity, type ComplexStandardRarity } from './rules';
import { asComplexCard, complexDeckIssues } from './decks';

export type ComplexCardPoolFilters = {
  rarity: 'all' | ComplexRarity;
  type: 'all' | 'Animal' | 'Fusion' | 'Fakimal';
  element: 'all' | ComplexElement;
  ability: 'all' | 'fakimal' | ComplexAbilityId | 'none';
};

export type ComplexCardPoolSort = 'name' | 'rarity' | 'rarity-desc' | 'type' | 'element' | 'ability';
export type ComplexDeckBuildMode = 'fill' | 'randomize';
export const COMPLEX_CARD_PAGE_SIZE = 20;

export function uniqueComplexCardPool(cards: readonly CardRecord[]): CardRecord[] {
  const byId = new Map<string, CardRecord>();
  for (const card of cards) {
    if (!byId.has(card.id)) byId.set(card.id, card);
  }
  return [...byId.values()];
}

export function paginateComplexCardPool<T>(items: readonly T[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / COMPLEX_CARD_PAGE_SIZE));
  const safePage = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 0;
  const page = Math.max(0, Math.min(pageCount - 1, safePage));
  const start = page * COMPLEX_CARD_PAGE_SIZE;
  const pageItems = items.slice(start, start + COMPLEX_CARD_PAGE_SIZE);
  return {
    items: pageItems,
    page,
    pageCount,
    start: items.length ? start : 0,
    end: start + pageItems.length,
    total: items.length,
  };
}

export function complexAutoFillMode(currentCardCount: number): ComplexDeckBuildMode {
  return currentCardCount >= 16 ? 'randomize' : 'fill';
}

export const EMPTY_COMPLEX_CARD_FILTERS: ComplexCardPoolFilters = {
  rarity: 'all',
  type: 'all',
  element: 'all',
  ability: 'all',
};

const rarityOrder = new Map<string, number>([...COMPLEX_RARITIES, 'one_of_one'].map((rarity, index) => [rarity, index]));
const abilityNames = new Map<string, string>(ALL_COMPLEX_ABILITIES.map(({ id, name }) => [id, name]));
abilityNames.set('none', 'No ability');
const abilityLimits = new Map<string, number>(
  ALL_COMPLEX_ABILITIES.filter((ability) => 'deckLimit' in ability)
    .map((ability) => [ability.id, ability.deckLimit]),
);
const elementOrder = new Map<ComplexElement, number>([['Air', 0], ['Water', 1], ['Earth', 2]]);

export function filterAndSortComplexCardPool(
  cards: readonly CardRecord[],
  filters: ComplexCardPoolFilters,
  sort: ComplexCardPoolSort,
): CardRecord[] {
  const eligible = uniqueComplexCardPool(cards).filter((card) => {
    if (!asComplexCard(card)) return false;
    if (filters.rarity !== 'all' && card.rarity !== filters.rarity) return false;
    if (filters.type !== 'all' && card.category !== filters.type) return false;
    if (filters.element !== 'all' && ![card.element, card.secondary_element, card.tertiary_element].includes(filters.element)) return false;
    if (filters.ability === 'fakimal'
      && !ALL_COMPLEX_ABILITIES.some((ability) => ability.id === card.complex_ability_id && 'fakimalOnly' in ability && ability.fakimalOnly)) return false;
    if (filters.ability !== 'all' && filters.ability !== 'fakimal' && card.complex_ability_id !== filters.ability) return false;
    return true;
  });

  const compare = (left: CardRecord, right: CardRecord) => {
    let result = 0;
    if (sort === 'rarity' || sort === 'rarity-desc') {
      result = (rarityOrder.get(left.rarity ?? '') ?? Number.MAX_SAFE_INTEGER)
        - (rarityOrder.get(right.rarity ?? '') ?? Number.MAX_SAFE_INTEGER);
      if (sort === 'rarity-desc') result *= -1;
    } else if (sort === 'type') {
      result = left.category.localeCompare(right.category);
    } else if (sort === 'element') {
      const leftElement = [left.element, left.secondary_element, left.tertiary_element].filter(Boolean)[0] as ComplexElement | undefined;
      const rightElement = [right.element, right.secondary_element, right.tertiary_element].filter(Boolean)[0] as ComplexElement | undefined;
      result = (leftElement ? elementOrder.get(leftElement) ?? 99 : 99) - (rightElement ? elementOrder.get(rightElement) ?? 99 : 99);
    } else if (sort === 'ability') {
      result = (abilityNames.get(left.complex_ability_id ?? '') ?? '').localeCompare(abilityNames.get(right.complex_ability_id ?? '') ?? '');
    }
    return result || left.name.localeCompare(right.name);
  };

  return eligible.sort(compare);
}

type RarityProfile = Record<ComplexStandardRarity, number>;
type BuildResult = { cardIds: string[]; reason?: never } | { cardIds: null; reason: string };

const ABILITY_SYNERGY_GROUPS = [
  new Set(['herd', 'pack_leader', 'grouper', 'brooder', 'pack', 'supporter', 'overgrowth']),
  new Set(['devour', 'catalyst', 'berserk', 'carrion', 'scavenge', 'forager']),
  new Set(['healer', 'reinforcer', 'supporter', 'overgrowth', 'hoard', 'synergy_link', 'resonant']),
];

// Ability themes mirror the seeded Roguelite boss archetypes. These patterns
// guide Complex Mode auto-fill without restricting the player's legal choices.
const BOSS_ARCHETYPE_ABILITIES = [
  ['pack_hunter', 'alpha', 'coordinator', 'swarm', 'colony', 'common_bond', 'blocker'],
  ['symbiosis', 'nurture', 'common_bond', 'caretaker', 'predators_mark'],
  ['venomous', 'toxic', 'poisonous', 'sting', 'swatter', 'lickback', 'overwhelm'],
  ['armored', 'thick_skin', 'reinforced', 'bodyguard', 'protector', 'regenerate', 'gigantic'],
  ['ambush', 'predators_mark', 'finisher', 'overwhelm', 'intimidate', 'pursuit', 'opportunistic'],
  ['tunnel', 'burrow', 'migratory', 'agile', 'escape_artist', 'dive', 'camouflage'],
  ['massive', 'heavy', 'gigantic', 'lone_hunter', 'trample', 'intimidate', 'pack_leader'],
  ['swarm', 'blocker', 'scavenge', 'regenerate', 'lickback', 'colony', 'herd'],
  ['soar', 'dive', 'pursuit', 'ambush', 'echolocation', 'migratory', 'agile'],
  ['venomous', 'sting', 'poisonous', 'camouflage', 'dive', 'territorial', 'lickback'],
  ['burrow', 'caretaker', 'thick_skin', 'armored', 'bodyguard', 'reinforced', 'territorial'],
  ['colony', 'blocker', 'herd', 'swarm', 'common_bond', 'coordinator', 'pack_hunter'],
].map((abilityIds) => new Set(abilityIds));

function validRandom(random: () => number) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('Complex Mode deck randomizer requires values from 0 up to, but not including, 1.');
  }
  return value;
}

function synergyContribution(card: NonNullable<ReturnType<typeof asComplexCard>>, deck: readonly NonNullable<ReturnType<typeof asComplexCard>>[]) {
  const cardElements = new Set(card.elements);
  let score = 0;
  for (const other of deck) {
    const sharedElements = other.elements.filter((element) => cardElements.has(element)).length;
    score += sharedElements * 1.15;
    if (sharedElements && (card.abilityId === 'synergy_link' || other.abilityId === 'synergy_link')) score += 1.4;
    for (const group of ABILITY_SYNERGY_GROUPS) {
      if (group.has(card.abilityId) && group.has(other.abilityId)) {
        score += 1.1;
        break;
      }
    }
    if (card.abilityId === other.abilityId && !abilityLimits.has(card.abilityId)) score += 0.2;
  }
  const strongestBossTheme = BOSS_ARCHETYPE_ABILITIES.reduce((best, theme) => {
    if (!theme.has(card.abilityId)) return best;
    const matchingCards = deck.filter((other) => theme.has(other.abilityId)).length;
    return Math.max(best, Math.min(matchingCards, 4) * 0.9);
  }, 0);
  score += strongestBossTheme;
  return score;
}

export function scoreComplexDeckSynergy(deck: readonly NonNullable<ReturnType<typeof asComplexCard>>[]) {
  return deck.reduce((score, card, index) => score + synergyContribution(card, deck.slice(0, index)), 0);
}

function balancedProfileScore(profile: RarityProfile, targetCount: number) {
  const target = targetCount / COMPLEX_RARITIES.length;
  return COMPLEX_RARITIES.reduce((sum, rarity) => sum + (profile[rarity] - target) ** 2, 0);
}

function isValidPartialDeck(
  ids: readonly string[],
  cardsById: ReadonlyMap<string, CardRecord>,
  definitionsById: ReadonlyMap<string, NonNullable<ReturnType<typeof asComplexCard>>>,
): string | null {
  if (ids.length > 16) return 'The current draft has more than 16 cards.';
  const copies = new Map<string, number>();
  const rarities = new Map<ComplexStandardRarity, number>();
  const tripleRarities = new Map<ComplexStandardRarity, number>();
  const abilities = new Map<string, number>();
  for (const id of ids) {
    const card = cardsById.get(id);
    const definition = definitionsById.get(id);
    if (!card || !definition) return 'The current draft contains a card that is no longer eligible. Remove it before filling the deck.';
    const count = (copies.get(id) ?? 0) + 1;
    copies.set(id, count);
    if (count > 1) return 'The current draft contains duplicate cards. Remove the extra copy before building.';
    if (count > card.copies) return `Your current draft uses more copies of ${card.name} than you own.`;
    if (definition.rarity !== 'one_of_one') {
      rarities.set(definition.rarity, (rarities.get(definition.rarity) ?? 0) + 1);
    }
    if (definition.category === 'Fusion' && definition.rarity !== 'one_of_one' && definition.elements.length === 3) {
      tripleRarities.set(definition.rarity, (tripleRarities.get(definition.rarity) ?? 0) + 1);
    }
    abilities.set(definition.abilityId, (abilities.get(definition.abilityId) ?? 0) + 1);
  }
  if ([...rarities.values()].some((count) => count > 4) || [...rarities.values()].filter((count) => count === 4).length > 1) {
    return 'Your current draft already exceeds the rarity limits.';
  }
  if ((rarities.get('mythical') ?? 0) > COMPLEX_MYTHICAL_DECK_LIMIT) {
    return `Your current draft exceeds the ${COMPLEX_MYTHICAL_DECK_LIMIT}-Mythical-card deck limit.`;
  }
  const overTripleRarity = [...tripleRarities].find(([, count]) => count > 1);
  if (overTripleRarity) return `Only one triple-element Fusion is allowed in the ${overTripleRarity[0]} rarity tier.`;
  for (const [abilityId, limit] of abilityLimits) {
    if ((abilities.get(abilityId) ?? 0) > limit) {
      return `${abilityNames.get(abilityId) ?? abilityId} exceeds its deck limit in the current draft.`;
    }
  }
  return null;
}

function enumerateProfiles(
  available: ReadonlyMap<ComplexStandardRarity, number>,
  current: ReadonlyMap<ComplexStandardRarity, number>,
  targetCount: number,
  random: () => number,
): RarityProfile[] {
  const profiles: RarityProfile[] = [];
  const profile = Object.fromEntries(COMPLEX_RARITIES.map((rarity) => [rarity, 0])) as RarityProfile;

  const visit = (index: number, total: number) => {
    if (index === COMPLEX_RARITIES.length) {
      if (total !== targetCount) return;
      const countOfFour = COMPLEX_RARITIES.filter((rarity) => profile[rarity] === 4).length;
      if (countOfFour > 1) return;
      profiles.push({ ...profile });
      return;
    }
    const rarity = COMPLEX_RARITIES[index];
    const minimum = current.get(rarity) ?? 0;
    const tierLimit = rarity === 'mythical' ? COMPLEX_MYTHICAL_DECK_LIMIT : 4;
    const maximum = Math.min(tierLimit, minimum + (available.get(rarity) ?? 0), targetCount - total);
    for (let count = minimum; count <= maximum; count++) {
      profile[rarity] = count;
      const fours = COMPLEX_RARITIES.slice(0, index + 1).filter((item) => profile[item] === 4).length;
      if (fours <= 1) visit(index + 1, total + count);
    }
    profile[rarity] = 0;
  };
  visit(0, 0);

  return profiles
    .map((item) => ({ item, score: balancedProfileScore(item, targetCount) + validRandom(random) * 0.12 }))
    .sort((left, right) => left.score - right.score)
    .map(({ item }) => item);
}

/**
 * Builds a local Complex Mode deck draft. Autofill retains the supplied cards;
 * randomize starts a fresh draft. Neither mode writes to the database.
 */
export function buildSynergyComplexDeck(
  cards: readonly CardRecord[],
  currentCardIds: readonly string[],
  mode: ComplexDeckBuildMode,
  random: () => number = Math.random,
): BuildResult {
  const baseIds = mode === 'fill' ? [...currentCardIds] : [];
  if (mode === 'fill' && baseIds.length >= 16) return { cardIds: null, reason: 'This draft already has 16 cards.' };
  const uniqueCards = uniqueComplexCardPool(cards);
  const cardsById = new Map(uniqueCards.map((card) => [card.id, card]));
  const definitionsById = new Map(uniqueCards.flatMap((card) => {
    const definition = asComplexCard(card);
    return definition ? [[card.id, definition] as const] : [];
  }));
  const partialIssue = isValidPartialDeck(baseIds, cardsById, definitionsById);
  if (partialIssue) return { cardIds: null, reason: partialIssue };

  const baseCopies = new Map<string, number>();
  const baseRarities = new Map<ComplexStandardRarity, number>();
  const baseTripleRarities = new Map<ComplexStandardRarity, number>();
  const baseAbilities = new Map<string, number>();
  const baseDefinitions = baseIds.map((id) => definitionsById.get(id)!);
  for (const id of baseIds) {
    const definition = definitionsById.get(id)!;
    baseCopies.set(id, (baseCopies.get(id) ?? 0) + 1);
    if (definition.rarity !== 'one_of_one') {
      baseRarities.set(definition.rarity, (baseRarities.get(definition.rarity) ?? 0) + 1);
    }
    if (definition.category === 'Fusion' && definition.rarity !== 'one_of_one' && definition.elements.length === 3) {
      baseTripleRarities.set(definition.rarity, (baseTripleRarities.get(definition.rarity) ?? 0) + 1);
    }
    baseAbilities.set(definition.abilityId, (baseAbilities.get(definition.abilityId) ?? 0) + 1);
  }

  const availableByRarity = new Map<ComplexStandardRarity, number>(COMPLEX_RARITIES.map((rarity) => [rarity, 0]));
  const candidates = [...definitionsById.values()].filter((definition) => {
    if (definition.rarity === 'one_of_one') return false;
    const available = baseCopies.has(definition.cardId) ? 0 : 1;
    if (available) availableByRarity.set(definition.rarity, (availableByRarity.get(definition.rarity) ?? 0) + available);
    return available > 0;
  });
  const selectedOneOfOneCount = baseDefinitions.filter((definition) => definition.rarity === 'one_of_one').length;
  const profiles = enumerateProfiles(availableByRarity, baseRarities, 16 - selectedOneOfOneCount, random);
  if (!profiles.length) {
    return { cardIds: null, reason: 'Your collection does not have enough eligible cards for a legal 16-card rarity mix.' };
  }

  const pickedIds = [...baseIds];
  const pickedDefinitions = [...baseDefinitions];
  const copies = new Map(baseCopies);
  const rarityCounts = new Map(baseRarities);
  const abilityCounts = new Map(baseAbilities);
  const maxSearchNodes = 40000;
  let searchNodes = 0;

  for (const profile of profiles) {
    const visit = (): boolean => {
      if (pickedIds.length === 16) return complexDeckIssues(pickedIds, cards).length === 0;
      if (++searchNodes > maxSearchNodes) return false;

      const neededRarities = COMPLEX_RARITIES
        .map((rarity) => ({ rarity, needed: profile[rarity] - (rarityCounts.get(rarity) ?? 0) }))
        .filter((entry) => entry.needed > 0)
        .map((entry) => {
          const possible = candidates.filter((candidate) => {
            if (candidate.rarity !== entry.rarity) return false;
            if (candidate.category === 'Fusion' && candidate.elements.length === 3
              && (baseTripleRarities.get(candidate.rarity) ?? 0) >= 1) return false;
            const card = cardsById.get(candidate.cardId)!;
            if ((copies.get(candidate.cardId) ?? 0) > 0) return false;
            const limit = abilityLimits.get(candidate.abilityId);
            return limit == null || (abilityCounts.get(candidate.abilityId) ?? 0) < limit;
          });
          const capacity = possible.length;
          return { ...entry, possible, capacity, scarcity: capacity / entry.needed };
        })
        .sort((left, right) => left.scarcity - right.scarcity);

      if (neededRarities.some((entry) => entry.capacity < entry.needed) || !neededRarities.length) return false;
      const target = neededRarities[0];
      const ordered = target.possible
        .map((candidate) => ({
          candidate,
          score: synergyContribution(candidate, pickedDefinitions) + validRandom(random) * 0.65,
        }))
        .sort((left, right) => right.score - left.score);

      for (const { candidate } of ordered) {
        if (searchNodes >= maxSearchNodes) return false;
        if (candidate.rarity === 'one_of_one') continue;
        const nextCount = (copies.get(candidate.cardId) ?? 0) + 1;
        if (nextCount > cardsById.get(candidate.cardId)!.copies) continue;
        copies.set(candidate.cardId, nextCount);
        rarityCounts.set(candidate.rarity, (rarityCounts.get(candidate.rarity) ?? 0) + 1);
        const isTripleFusion = candidate.category === 'Fusion' && candidate.elements.length === 3;
        if (isTripleFusion) baseTripleRarities.set(candidate.rarity, (baseTripleRarities.get(candidate.rarity) ?? 0) + 1);
        abilityCounts.set(candidate.abilityId, (abilityCounts.get(candidate.abilityId) ?? 0) + 1);
        pickedIds.push(candidate.cardId);
        pickedDefinitions.push(candidate);

        if (visit()) return true;

        pickedIds.pop();
        pickedDefinitions.pop();
        if (nextCount === 1) copies.delete(candidate.cardId);
        else copies.set(candidate.cardId, nextCount - 1);
        const rarityCount = rarityCounts.get(candidate.rarity)! - 1;
        if (rarityCount === 0) rarityCounts.delete(candidate.rarity);
        else rarityCounts.set(candidate.rarity, rarityCount);
        if (isTripleFusion) {
          const tripleCount = baseTripleRarities.get(candidate.rarity)! - 1;
          if (tripleCount === 0) baseTripleRarities.delete(candidate.rarity);
          else baseTripleRarities.set(candidate.rarity, tripleCount);
        }
        const abilityCount = abilityCounts.get(candidate.abilityId)! - 1;
        if (abilityCount === 0) abilityCounts.delete(candidate.abilityId);
        else abilityCounts.set(candidate.abilityId, abilityCount);
      }
      return false;
    };

    if (visit()) return { cardIds: [...pickedIds] };
    if (searchNodes >= maxSearchNodes) break;
  }

  return {
    cardIds: null,
    reason: 'Could not assemble a legal deck from the available cards and ability limits. Your draft was not changed.',
  };
}
