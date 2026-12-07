import { ALL_COMPLEX_ABILITIES } from './complex-mode/rules';

export type CollectionCategoryFilter = 'All' | 'Animal' | 'Fusion' | 'Fakimal';
type CollectionCategoryCard = { category?: string | null };

export function collectionCardMatchesCategory(card: CollectionCategoryCard, category: CollectionCategoryFilter) {
  return category === 'All' || card.category === category;
}

type CollectionAbilitySortCard = {
  name: string;
  complex_ability_id?: string | null;
};

const abilityNamesById = new Map<string, string>(
  ALL_COMPLEX_ABILITIES.map(({ id, name }) => [id, name]),
);

function collectionAbilityName(card: CollectionAbilitySortCard) {
  const id = card.complex_ability_id?.trim();
  if (!id) return null;
  if (id === 'none') return 'No ability';
  return abilityNamesById.get(id) ?? id.replaceAll('_', ' ');
}

export function compareCollectionCardsByAbility(
  a: CollectionAbilitySortCard,
  b: CollectionAbilitySortCard,
) {
  const abilityA = collectionAbilityName(a);
  const abilityB = collectionAbilityName(b);
  if (abilityA === null && abilityB !== null) return 1;
  if (abilityA !== null && abilityB === null) return -1;
  return (abilityA ?? '').localeCompare(abilityB ?? '', undefined, { sensitivity: 'base' })
    || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}
