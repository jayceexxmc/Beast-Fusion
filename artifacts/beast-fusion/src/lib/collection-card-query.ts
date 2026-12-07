import { CARD_RARITIES, normalizeRarity } from '@/lib/card-rarity';
import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import { complexAbilityMatchesQuery } from '@/lib/complex-mode/ability-search';
import type { CardRecord, ElementType } from '@/lib/beast-db';
import { fusionArtSource } from '@/lib/card-art-display';
import { collectionCardMatchesCategory, compareCollectionCardsByAbility, type CollectionCategoryFilter } from './collection-sort';

export type CollectionCardSort = 'name' | 'ability' | 'power' | 'element' | 'rarity' | 'grade' | 'newest' | 'oldest';
export type CollectionCardFilters = {
  search: string;
  element: string;
  category: CollectionCategoryFilter;
  rarity: string;
  finish: string;
  origin: 'all' | 'custom' | 'standard';
  fusionArt: 'all' | 'uploaded' | 'generated' | 'other';
  sort: CollectionCardSort;
};

export function filterAndSortCollectionCards(cards: readonly CardRecord[], filters: CollectionCardFilters) {
  const search = filters.search.trim().toLocaleLowerCase();
  return cards.filter(card =>
    (filters.element === 'All' || [card.element, card.secondary_element, card.tertiary_element].includes(filters.element as ElementType))
    && (filters.rarity === 'All' || normalizeRarity(card.rarity) === filters.rarity)
    && collectionCardMatchesCategory(card, filters.category)
    && (filters.origin === 'all' || (filters.origin === 'custom' ? card.is_custom_card : !card.is_custom_card))
    && (filters.fusionArt === 'all' || fusionArtSource(card) === filters.fusionArt)
    && (filters.finish === 'All'
      || (filters.finish === 'standard' && !card.is_golden && !card.is_monochrome)
      || (filters.finish === 'golden' && card.is_golden)
      || (filters.finish === 'monochrome' && card.is_monochrome)
      || (filters.finish === 'graded' && Boolean(card.graded_copies?.length)))
    && (`${card.name} ${card.pet_nickname ?? ''}`.toLocaleLowerCase().includes(search)
      || Boolean(card.complex_ability_id && complexAbilityMatchesQuery(
        card.complex_ability_id === 'none'
          ? { name: 'No ability', description: 'This card has no Complex Mode ability.' }
          : ALL_COMPLEX_ABILITIES.find(ability => ability.id === card.complex_ability_id) ?? { name: '', description: '' },
        search,
      ))),
  ).sort((a, b) => filters.sort === 'grade'
    ? Math.max(...(b.graded_copies ?? []).flatMap(copy => copy.grade === null ? [] : [copy.grade]), 0)
      - Math.max(...(a.graded_copies ?? []).flatMap(copy => copy.grade === null ? [] : [copy.grade]), 0)
      || a.name.localeCompare(b.name)
    : filters.sort === 'rarity'
      ? CARD_RARITIES.indexOf(normalizeRarity(b.rarity)) - CARD_RARITIES.indexOf(normalizeRarity(a.rarity)) || a.name.localeCompare(b.name)
      : filters.sort === 'power'
        ? b.power - a.power
        : filters.sort === 'name'
          ? a.name.localeCompare(b.name)
          : filters.sort === 'element'
            ? a.element.localeCompare(b.element) || a.name.localeCompare(b.name)
            : filters.sort === 'ability'
              ? compareCollectionCardsByAbility(a, b)
              : filters.sort === 'oldest'
                ? new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
                : new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}
