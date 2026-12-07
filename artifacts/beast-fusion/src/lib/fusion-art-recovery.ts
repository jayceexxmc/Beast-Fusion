import type { CardRecord } from './beast-db';

export type FusionArtworkRecoveryItem = {
  card: CardRecord;
  parentIds: string[];
  parentNames: string[];
};

export function findMissingFusionArtwork(cards: readonly CardRecord[]): FusionArtworkRecoveryItem[] {
  const cardsById = new Map(cards.map(card => [card.id, card]));
  return cards.flatMap(card => {
    if (
      card.category !== 'Fusion'
      || card.artwork_recovery_excluded === true
      || card.image_path
      || card.shared_image_path
      || card.discovery_private_image_path
    ) return [];

    const recipe = card.recipe && typeof card.recipe === 'object'
      ? card.recipe as { parents?: unknown }
      : null;
    const parentIds = Array.isArray(recipe?.parents)
      ? recipe.parents.filter((id): id is string => typeof id === 'string')
      : [];
    if (parentIds.length < 2 || parentIds.length > 3 || new Set(parentIds).size !== parentIds.length) return [];

    const parents = parentIds.map(id => cardsById.get(id));
    if (parents.some(parent => !parent)) return [];
    return [{ card, parentIds, parentNames: parents.map(parent => parent!.name) }];
  });
}
