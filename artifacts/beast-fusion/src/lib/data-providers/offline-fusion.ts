import { automaticFusionName } from '../fusion-name';
import { fusionRarityOdds } from '../fusion-rarity';
import type {
  OfflineCollectionCard,
  OfflineFusionCreateRequest,
  OfflineFusionIngredient,
} from './contracts';

export const OFFLINE_FUSION_ELEMENTS = ['Air', 'Water', 'Earth'] as const;
export type OfflineFusionElement = (typeof OFFLINE_FUSION_ELEMENTS)[number];

export class OfflineFusionDuplicateRecipeError extends Error {
  readonly code = 'OFFLINE_FUSION_DUPLICATE_RECIPE';

  constructor() {
    super('This recipe already exists in this local save.');
    this.name = 'OfflineFusionDuplicateRecipeError';
  }
}

export type OfflineFusionResolution = {
  cardId: string;
  cardData: Record<string, unknown>;
  recipeIdentity: string;
  parentCount: number;
  rarity: string;
  fusionBonus: number;
  coinsSpent: number;
  accountXp: number;
  duplicateRecipe: boolean;
};

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

export function isOfflineFusionIngredientEligible(ingredient: OfflineFusionIngredient): boolean {
  const card = ingredient.card;
  return card.category === 'Animal'
    && ingredient.quantity >= 2
    && ingredient.ungradedCopies >= 2
    && !card.variant_id
    && !card.standalone_variant_id
    && card.is_golden !== true
    && card.is_monochrome !== true;
}

export function offlineFusionRecipeIdentity(
  ingredients: readonly Pick<OfflineFusionIngredient, 'card_id' | 'card'>[],
): string {
  const identities = ingredients.map(({ card_id, card }) => {
    const identity = text(card.discovery_identity);
    return identity || `unknown:${card_id}`;
  }).sort();
  return `offline-fusion:${JSON.stringify(identities)}`;
}

function availableElements(ingredients: readonly OfflineFusionIngredient[]): OfflineFusionElement[] {
  return OFFLINE_FUSION_ELEMENTS.filter((element) => ingredients.some(({ card }) => (
    card.element === element
    || card.secondary_element === element
    || card.tertiary_element === element
  )));
}

function isAutoTripleMythic(ingredients: readonly OfflineFusionIngredient[]): boolean {
  if (ingredients.length !== 3) return false;
  if (!ingredients.every(({ card }) => text(card.rarity).toLowerCase() === 'mythical')) return false;
  const primaryElements = ingredients.map(({ card }) => text(card.element));
  return primaryElements.every((element) => OFFLINE_FUSION_ELEMENTS.includes(element as OfflineFusionElement))
    && new Set(primaryElements).size === 3;
}

function chooseRarity(
  odds: ReturnType<typeof fusionRarityOdds>,
  randomBelow: (limit: number) => number,
): string {
  if (!odds.length) throw new Error('Fusion rarity odds are unavailable for these ingredients.');
  const scale = 10_000;
  const totalWeight = odds.reduce((sum, item) => sum + item.weight, 0);
  const limit = Math.round(totalWeight * scale);
  const roll = randomBelow(limit);
  if (!Number.isSafeInteger(roll) || roll < 0 || roll >= limit) {
    throw new Error('The local Fusion rarity roll was invalid.');
  }
  let cumulative = 0;
  for (const item of odds) {
    cumulative += item.weight * scale;
    if (roll < cumulative) return item.rarity;
  }
  return odds[odds.length - 1]!.rarity;
}

export function resolveOfflineFusion(
  request: OfflineFusionCreateRequest,
  ingredients: readonly OfflineFusionIngredient[],
  options: {
    duplicateRecipe: boolean;
    timestamp: string;
    createId: () => string;
    randomBelow: (limit: number) => number;
  },
): OfflineFusionResolution {
  const parentCount = request.parentCardIds.length;
  if (parentCount !== 2 && parentCount !== 3) {
    throw new Error('Choose two or three animals for a Fusion.');
  }
  if (new Set(request.parentCardIds).size !== parentCount || ingredients.length !== parentCount) {
    throw new Error('Choose different eligible animals from this local collection.');
  }
  if (ingredients.some((ingredient) => !isOfflineFusionIngredientEligible(ingredient))) {
    throw new Error('Each ingredient needs two ungraded copies of an eligible Animal.');
  }
  if (!Number.isSafeInteger(request.power) || request.power < 0 || request.power > 10) {
    throw new Error('Fusion Power must be between 0 and 10.');
  }
  if (typeof request.mythicUpgrade !== 'boolean' || typeof request.confirmedDuplicate !== 'boolean') {
    throw new Error('The Fusion options are invalid.');
  }

  const elements = availableElements(ingredients);
  let element = request.element;
  let secondaryElement = request.secondaryElement;
  let tertiaryElement = request.tertiaryElement;
  const autoTripleMythic = isAutoTripleMythic(ingredients);
  if (autoTripleMythic) {
    const primaryElements = [...new Set(ingredients.map(({ card }) => text(card.element)))].sort();
    [element, secondaryElement, tertiaryElement] = [
      primaryElements[0]!,
      primaryElements[1]!,
      primaryElements[2]!,
    ];
  } else {
    if (!elements.includes(element as OfflineFusionElement)) {
      throw new Error('Choose a primary element found on your ingredients.');
    }
    if (
      secondaryElement !== null
      && (!elements.includes(secondaryElement as OfflineFusionElement) || secondaryElement === element)
    ) {
      throw new Error('Choose a different available secondary element or leave it empty.');
    }
    if (
      tertiaryElement !== null
      && (
        parentCount !== 3
        || secondaryElement === null
        || !elements.includes(tertiaryElement as OfflineFusionElement)
        || tertiaryElement === element
        || tertiaryElement === secondaryElement
      )
    ) {
      throw new Error('A third element needs three ingredients and must be different from the others.');
    }
  }

  const rarities = ingredients.map(({ card }) => text(card.rarity, 'common'));
  const odds = fusionRarityOdds(rarities);
  const rarity = request.mythicUpgrade
    ? 'mythical'
    : chooseRarity(odds, options.randomBelow);
  const allMythicWithThreePrimaryElements = isAutoTripleMythic(ingredients);
  const accountXp = options.duplicateRecipe
    ? 25
    : allMythicWithThreePrimaryElements
      ? 500
      : parentCount === 2 ? 80 : 200;
  const baseCost = parentCount * 1000;
  const upgradeCost = request.mythicUpgrade ? parentCount === 2 ? 5000 : 10000 : 0;
  const fusionBonus = options.randomBelow(6) + 1;
  if (!Number.isSafeInteger(fusionBonus) || fusionBonus < 1 || fusionBonus > 6) {
    throw new Error('The local Fusion bonus roll was invalid.');
  }

  const cardId = options.createId();
  const timestamp = text(options.timestamp);
  const recipeIdentity = offlineFusionRecipeIdentity(ingredients);
  const ingredientSnapshots = ingredients.map(({ card_id, card }) => ({
    id: card_id,
    name: text(card.name, 'Animal'),
    element: text(card.element) || null,
    secondary_element: text(card.secondary_element) || null,
    tertiary_element: text(card.tertiary_element) || null,
    rarity: text(card.rarity, 'common'),
    discovery_identity: text(card.discovery_identity) || null,
  }));
  const firstParent = ingredients[0]!.card;
  const imagePath = text(firstParent.shared_image_path) || text(firstParent.image_path) || null;
  const name = automaticFusionName(
    ingredients.map(({ card }) => ({ name: text(card.name, 'Beast') })),
  );
  const roundedOdds = odds.map((item) => ({
    rarity: item.rarity,
    weight: item.weight,
    percentage: Math.round(item.percentage * 100) / 100,
  }));

  const cardData: Record<string, unknown> = {
    id: cardId,
    name,
    shared_name: name,
    category: 'Fusion',
    element,
    secondary_element: secondaryElement,
    tertiary_element: tertiaryElement,
    power: request.power,
    rarity,
    copies: 1,
    image_path: imagePath,
    description: `A local Fusion of ${ingredientSnapshots.map((item) => item.name).join(', ')}.`,
    recipe: {
      parents: [...request.parentCardIds],
      special: parentCount === 3,
      ingredients: ingredientSnapshots,
      rarity_odds: roundedOdds,
    },
    offline_recipe_identity: recipeIdentity,
    fusion_bonus: fusionBonus,
    complex_ability_id: null,
    created_at: timestamp,
    updated_at: timestamp,
  };

  return {
    cardId,
    cardData,
    recipeIdentity,
    parentCount,
    rarity,
    fusionBonus,
    coinsSpent: baseCost + upgradeCost,
    accountXp,
    duplicateRecipe: options.duplicateRecipe,
  };
}
