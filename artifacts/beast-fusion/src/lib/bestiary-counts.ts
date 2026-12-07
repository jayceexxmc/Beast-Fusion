export type BestiaryOwnedCard = {
  id: string;
  category: 'Animal' | 'Fusion' | 'Fakimal';
  source_catalog_id?: string | null;
  discovery_identity?: string | null;
  is_custom_card?: boolean;
};

/**
 * Build stable, category-aware keys for the Bestiary entries represented by
 * owned cards. Public custom cards count in both their animal and custom
 * catalog sections; private custom cards without a public catalog ID do not.
 */
export function bestiaryOwnedEntryKeys(cards: readonly BestiaryOwnedCard[], ownedVariantIds: readonly string[] = []) {
  const keys: string[] = [];
  for (const card of cards) {
    if (card.category === 'Fakimal') continue;
    if (card.category === 'Fusion') {
      keys.push(`fusion:${card.discovery_identity || card.id}`);
      continue;
    }

    if (card.source_catalog_id) {
      keys.push(`animal:${card.source_catalog_id}`);
      if (card.is_custom_card) keys.push(`custom:${card.source_catalog_id}`);
    }
  }
  for (const variantId of ownedVariantIds) keys.push(`variant:${variantId}`);
  return keys;
}
