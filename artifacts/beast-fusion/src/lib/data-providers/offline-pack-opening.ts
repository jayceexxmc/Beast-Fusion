import type { OfflineCollectionCard } from './contracts';
import type { OfflineAnimalCatalogEntry } from './offline-animal-catalog';

export const OFFLINE_PACK_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'mythical',
  'legendary',
] as const;

export const OFFLINE_PACK_CONFIGURATION_EXPORTED_AT = '2026-12-07';

export type OfflinePackDefinition = {
  key: string;
  name: string;
  element: 'Air' | 'Earth' | 'Water' | null;
  cardCount: number;
  guaranteedNewCards: number;
  guaranteedDuplicateCards: number;
  duplicateChance: number;
  bonusCopyChance: number;
  foodMin: number;
  foodMax: number;
  fusionCellChance: number;
  coinShieldChance: number;
  rarityWeights: readonly number[];
  useRarityChances: boolean;
};

const STANDARD_WEIGHTS = [6250, 2300, 800, 400, 50, 200] as const;

// Snapshot of the current supported animal-pack rules. Specialized Ranked,
// fusion-registry, variant, and cosmetic packs remain closed offline.
export const OFFLINE_PACK_DEFINITIONS: readonly OfflinePackDefinition[] = [
  {
    key: 'wild',
    name: 'Wild Pack',
    element: null,
    cardCount: 3,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 0,
    duplicateChance: 30,
    bonusCopyChance: 5,
    foodMin: 1,
    foodMax: 10,
    fusionCellChance: 5,
    coinShieldChance: 2,
    rarityWeights: STANDARD_WEIGHTS,
    useRarityChances: true,
  },
  {
    key: 'air',
    name: 'Air Pack',
    element: 'Air',
    cardCount: 3,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 0,
    duplicateChance: 30,
    bonusCopyChance: 5,
    foodMin: 1,
    foodMax: 10,
    fusionCellChance: 5,
    coinShieldChance: 2,
    rarityWeights: STANDARD_WEIGHTS,
    useRarityChances: true,
  },
  {
    key: 'earth',
    name: 'Earth Pack',
    element: 'Earth',
    cardCount: 3,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 0,
    duplicateChance: 30,
    bonusCopyChance: 5,
    foodMin: 1,
    foodMax: 10,
    fusionCellChance: 5,
    coinShieldChance: 2,
    rarityWeights: STANDARD_WEIGHTS,
    useRarityChances: true,
  },
  {
    key: 'water',
    name: 'Water Pack',
    element: 'Water',
    cardCount: 3,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 0,
    duplicateChance: 30,
    bonusCopyChance: 5,
    foodMin: 1,
    foodMax: 10,
    fusionCellChance: 5,
    coinShieldChance: 2,
    rarityWeights: STANDARD_WEIGHTS,
    useRarityChances: true,
  },
  {
    key: 'enchanted',
    name: 'Epic Fusion Cell Pack',
    element: null,
    cardCount: 3,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 0,
    duplicateChance: 20,
    bonusCopyChance: 5,
    foodMin: 10,
    foodMax: 20,
    fusionCellChance: 25,
    coinShieldChance: 3,
    rarityWeights: [5000, 2900, 1000, 800, 100, 200],
    useRarityChances: true,
  },
  {
    key: 'mythic',
    name: 'Mythical Pack',
    element: null,
    cardCount: 3,
    guaranteedNewCards: 1,
    guaranteedDuplicateCards: 0,
    duplicateChance: 10,
    bonusCopyChance: 5,
    foodMin: 10,
    foodMax: 30,
    fusionCellChance: 5,
    coinShieldChance: 5,
    rarityWeights: [2600, 2800, 2000, 1700, 300, 600],
    useRarityChances: true,
  },
  {
    key: 'fusion',
    name: 'Duplicates Only Pack',
    element: null,
    cardCount: 5,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 5,
    duplicateChance: 100,
    bonusCopyChance: 0,
    foodMin: 1,
    foodMax: 10,
    fusionCellChance: 5,
    coinShieldChance: 2,
    rarityWeights: [3500, 2500, 1250, 1250, 500, 1000],
    useRarityChances: false,
  },
  {
    key: 'custom_e0695ce66eed4821a985b638c4237448',
    name: 'Food Pack',
    element: null,
    cardCount: 3,
    guaranteedNewCards: 0,
    guaranteedDuplicateCards: 0,
    duplicateChance: 0,
    bonusCopyChance: 0,
    foodMin: 10,
    foodMax: 100,
    fusionCellChance: 5,
    coinShieldChance: 2,
    rarityWeights: [8000, 1500, 200, 150, 50, 100],
    useRarityChances: false,
  },
] as const;

export const OFFLINE_GRADED_CARD_PACK_KEY = 'graded_card';
export const OFFLINE_GRADED_CARD_PACK_DEFINITION: OfflinePackDefinition = {
  key: OFFLINE_GRADED_CARD_PACK_KEY,
  name: 'Graded Card Pack',
  element: null,
  cardCount: 1,
  guaranteedNewCards: 0,
  guaranteedDuplicateCards: 0,
  duplicateChance: 50,
  bonusCopyChance: 0,
  foodMin: 0,
  foodMax: 0,
  fusionCellChance: 0,
  coinShieldChance: 0,
  rarityWeights: [1, 1, 1, 1, 1, 1],
  useRarityChances: false,
};

export const OFFLINE_PACK_BY_KEY = new Map(
  OFFLINE_PACK_DEFINITIONS.map((pack) => [pack.key, pack]),
);

export function offlineGradedCardPackTarget(packKey: string): number | null | undefined {
  if (packKey === OFFLINE_GRADED_CARD_PACK_KEY) return null;
  const match = /^graded_card_pack:(10|[1-9])$/.exec(packKey);
  return match ? Number(match[1]) : undefined;
}

export type OfflinePackOpeningReceipt = {
  packKey: string;
  packName: string;
  baseCardCount: number;
  cards: OfflineCollectionCard[];
  bonusCopyCard: OfflineCollectionCard | null;
  food: number;
  fusionCells: number;
  coinShields: number;
  remainingQuantity: number;
  gradedCard?: {
    copyId: string;
    cardId: string;
    grade: number;
    targetGrade: number | null;
  };
  duplicate: boolean;
};

export type OfflinePackOwnedCard = OfflineCollectionCard;

export type OfflinePackResolution = {
  cards: OfflineCollectionCard[];
  changedCards: OfflineCollectionCard[];
  bonusCopyCard: OfflineCollectionCard | null;
  food: number;
  fusionCells: number;
  coinShields: number;
};

export type OfflineGradedPackResolution = OfflinePackResolution & {
  grade: number;
  targetGrade: number | null;
};

type MutableOwnedCard = {
  cardId: string;
  catalogId: string;
  quantity: number;
  card: Record<string, unknown>;
  updatedAt: string;
};

type PackCandidate = {
  catalogId: string;
  rarity: string;
  weight: number;
  duplicate: boolean;
  owned?: MutableOwnedCard;
  animal?: OfflineAnimalCatalogEntry;
};

type ResolveOfflinePackOpeningInput = {
  pack: OfflinePackDefinition;
  catalog: readonly OfflineAnimalCatalogEntry[];
  ownedCards: readonly OfflinePackOwnedCard[];
  gradedCardIds: ReadonlySet<string>;
  timestamp: string;
  randomBelow: (maxExclusive: number) => number;
  createId: () => string;
};

function checkedRandomBelow(randomBelow: (maxExclusive: number) => number, limit: number): number {
  const value = randomBelow(limit);
  if (!Number.isSafeInteger(value) || value < 0 || value >= limit) {
    throw new Error('The local pack reward roll is invalid.');
  }
  return value;
}

function rarityWeight(pack: OfflinePackDefinition, rarity: string): number {
  const index = OFFLINE_PACK_RARITIES.indexOf(rarity.toLowerCase() as typeof OFFLINE_PACK_RARITIES[number]);
  if (index < 0) return 0;
  return pack.rarityWeights[index] ?? 0;
}

function makeOwnedCardSnapshot(card: MutableOwnedCard, timestamp: string): OfflineCollectionCard {
  return {
    card_id: card.cardId,
    quantity: card.quantity,
    card: card.card,
    updated_at: timestamp,
  };
}

function pickCandidate(
  candidates: readonly PackCandidate[],
  prefersDuplicate: boolean,
  pack: OfflinePackDefinition,
  randomBelow: (maxExclusive: number) => number,
): PackCandidate {
  if (candidates.length === 0) throw new Error('This pack has no eligible cards in the local catalog.');

  if (pack.useRarityChances) {
    const availableRarities = OFFLINE_PACK_RARITIES.filter((rarity) =>
      candidates.some((candidate) => candidate.rarity.toLowerCase() === rarity)
      && rarityWeight(pack, rarity) > 0);
    const totalRarityWeight = availableRarities.reduce(
      (total, rarity) => total + rarityWeight(pack, rarity),
      0,
    );
    if (totalRarityWeight < 1) {
      throw new Error('This pack has no eligible cards in the local rarity pool.');
    }
    let rarityRoll = checkedRandomBelow(randomBelow, totalRarityWeight);
    let selectedRarity = availableRarities[0]!;
    for (const rarity of availableRarities) {
      rarityRoll -= rarityWeight(pack, rarity);
      if (rarityRoll < 0) {
        selectedRarity = rarity;
        break;
      }
    }
    const rarityCandidates = candidates.filter(
      (candidate) => candidate.rarity.toLowerCase() === selectedRarity,
    );
    const preferredRarityCandidates = rarityCandidates.filter(
      (candidate) => candidate.duplicate === prefersDuplicate,
    );
    const finalCandidates = preferredRarityCandidates.length > 0
      ? preferredRarityCandidates
      : rarityCandidates;
    return finalCandidates[checkedRandomBelow(randomBelow, finalCandidates.length)]!;
  }

  const preferred = candidates.filter((candidate) => candidate.duplicate === prefersDuplicate);
  const eligible = preferred.length > 0 ? preferred : candidates;
  const totalWeight = eligible.reduce((total, candidate) => total + candidate.weight, 0);
  if (totalWeight < 1) throw new Error('This pack has no eligible cards in the local reward pool.');
  let roll = checkedRandomBelow(randomBelow, totalWeight);
  for (const candidate of eligible) {
    roll -= candidate.weight;
    if (roll < 0) return candidate;
  }
  throw new Error('The local pack reward could not be selected.');
}

export function resolveOfflinePackOpening(
  input: ResolveOfflinePackOpeningInput,
): OfflinePackResolution {
  const {
    pack,
    catalog,
    ownedCards,
    gradedCardIds,
    timestamp,
    randomBelow,
    createId,
  } = input;
  const catalogById = new Map(catalog.map((animal) => [animal.id, animal]));
  const allOwnedSourceIds = new Set<string>();
  const ownedBySource = new Map<string, MutableOwnedCard>();
  const changedCards = new Map<string, MutableOwnedCard>();

  for (const owned of ownedCards) {
    const sourceId = typeof owned.card.source_catalog_id === 'string'
      ? owned.card.source_catalog_id
      : null;
    if (!sourceId || !catalogById.has(sourceId)) continue;
    allOwnedSourceIds.add(sourceId);
    if (
      gradedCardIds.has(owned.card_id)
      || owned.card.is_golden === true
      || owned.card.is_monochrome === true
      || owned.card.bfa_grade !== undefined
      || owned.quantity >= 99
    ) continue;
    const existing = ownedBySource.get(sourceId);
    if (!existing || owned.card_id.localeCompare(existing.cardId) < 0) {
      ownedBySource.set(sourceId, {
        cardId: owned.card_id,
        catalogId: sourceId,
        quantity: owned.quantity,
        card: owned.card,
        updatedAt: owned.updated_at,
      });
    }
  }

  const elementMatches = (animal: OfflineAnimalCatalogEntry) =>
    pack.element === null || animal.element === pack.element;
  const rarityMatches = (animal: OfflineAnimalCatalogEntry) => rarityWeight(pack, animal.rarity) > 0;

  const candidatesForDraw = (): PackCandidate[] => {
    const candidates: PackCandidate[] = [];
    for (const animal of catalog) {
      if (!elementMatches(animal) || !rarityMatches(animal)) continue;
      if (allOwnedSourceIds.has(animal.id)) continue;
      candidates.push({
        catalogId: animal.id,
        rarity: animal.rarity,
        weight: rarityWeight(pack, animal.rarity),
        duplicate: false,
        animal,
      });
    }
    for (const owned of ownedBySource.values()) {
      const animal = catalogById.get(owned.catalogId);
      if (!animal || !elementMatches(animal) || !rarityMatches(animal)) continue;
      if (owned.quantity >= 99) continue;
      candidates.push({
        catalogId: animal.id,
        rarity: animal.rarity,
        weight: rarityWeight(pack, animal.rarity),
        duplicate: true,
        owned,
        animal,
      });
    }
    return candidates.sort((a, b) =>
      a.catalogId.localeCompare(b.catalogId)
      || Number(a.duplicate) - Number(b.duplicate));
  };

  const pulls: OfflineCollectionCard[] = [];
  const baseCardCount = pack.cardCount;
  for (let index = 0; index < baseCardCount; index += 1) {
    const candidates = candidatesForDraw();
    const wantsDuplicate = index < pack.guaranteedDuplicateCards
      || (
        index >= pack.guaranteedDuplicateCards + pack.guaranteedNewCards
        && checkedRandomBelow(randomBelow, 100) < pack.duplicateChance
      );
    const picked = pickCandidate(candidates, wantsDuplicate, pack, randomBelow);
    let card: MutableOwnedCard;

    if (picked.duplicate) {
      card = picked.owned!;
      if (card.quantity >= 99) throw new Error('This card is at its copy limit.');
      card.quantity += 1;
      card.updatedAt = timestamp;
    } else {
      const animal = picked.animal!;
      const cardId = createId();
      card = {
        cardId,
        catalogId: animal.id,
        quantity: 1,
        card: {
          id: cardId,
          name: animal.name,
          shared_name: animal.name,
          category: 'Animal',
          element: animal.element,
          power: animal.power,
          rarity: animal.rarity,
          species: animal.species,
          art_seed: animal.art_seed,
          source_catalog_id: animal.id,
          discovery_identity: `animal:${animal.id}`,
          description: 'An animal found in a pack. Rarity is cosmetic; Power never scales with rarity or level.',
        },
        updatedAt: timestamp,
      };
      allOwnedSourceIds.add(animal.id);
      ownedBySource.set(animal.id, card);
    }
    ownedBySource.set(card.catalogId, card);
    changedCards.set(card.cardId, card);
    pulls.push(makeOwnedCardSnapshot(card, timestamp));
  }

  let bonusCopyCard: OfflineCollectionCard | null = null;
  if (
    pack.bonusCopyChance > 0
    && checkedRandomBelow(randomBelow, 100) < pack.bonusCopyChance
  ) {
    const eligibleBonusIds = [...new Set(pulls.map((card) => card.card_id))]
      .filter((cardId) => {
        const source = [...changedCards.values()].find((card) => card.cardId === cardId);
        return source !== undefined && source.quantity < 99;
      })
      .sort();
    if (eligibleBonusIds.length > 0) {
      const chosenId = eligibleBonusIds[checkedRandomBelow(randomBelow, eligibleBonusIds.length)]!;
      const chosen = [...changedCards.values()].find((card) => card.cardId === chosenId)!;
      chosen.quantity += 1;
      chosen.updatedAt = timestamp;
      bonusCopyCard = makeOwnedCardSnapshot(chosen, timestamp);
      pulls.push(bonusCopyCard);
    }
  }

  const food = pack.foodMin + checkedRandomBelow(randomBelow, pack.foodMax - pack.foodMin + 1);
  const fusionCells = pack.fusionCellChance > 0
    && checkedRandomBelow(randomBelow, 100) < pack.fusionCellChance
    ? 1
    : 0;
  const coinShields = pack.coinShieldChance > 0
    && checkedRandomBelow(randomBelow, 100) < pack.coinShieldChance
    ? 1
    : 0;

  return {
    cards: pulls,
    changedCards: [...changedCards.values()].map((card) => makeOwnedCardSnapshot(card, timestamp)),
    bonusCopyCard,
    food,
    fusionCells,
    coinShields,
  };
}

export function resolveOfflineGradedCardPackOpening(input: Omit<ResolveOfflinePackOpeningInput, 'pack'> & {
  targetGrade: number | null;
}): OfflineGradedPackResolution {
  if (input.targetGrade !== null && (
    !Number.isSafeInteger(input.targetGrade) || input.targetGrade < 1 || input.targetGrade > 10
  )) {
    throw new Error('The saved target grade for this pack is invalid.');
  }
  const resolution = resolveOfflinePackOpening({
    ...input,
    pack: OFFLINE_GRADED_CARD_PACK_DEFINITION,
  });
  const grade = input.targetGrade === null
    ? checkedRandomBelow(input.randomBelow, 10) + 1
    : checkedRandomBelow(input.randomBelow, 100) < 20
      ? input.targetGrade
      : (() => {
        const otherGrade = checkedRandomBelow(input.randomBelow, 9) + 1;
        return otherGrade >= input.targetGrade! ? otherGrade + 1 : otherGrade;
      })();
  return {
    ...resolution,
    grade,
    targetGrade: input.targetGrade,
  };
}
