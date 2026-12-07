/** Pure filtering for the deck builder collection. Never changes selections. */
export type FilterCard = { id: string; name: string; element: string; secondary_element?: string | null; tertiary_element?: string | null; rarity?: string | null; category?: string; power: number; nickname?: string | null; species?: string | null };
export type DeckFilter = { query: string; element: string; rarity: string; category: string; membership: 'all' | 'in' | 'out'; power: string };
export const EMPTY_DECK_FILTER: DeckFilter = { query: '', element: 'all', rarity: 'all', category: 'all', membership: 'all', power: 'all' };

export function cardMatchesFilter(card: FilterCard, f: DeckFilter, inDeck: number): boolean {
  const q = f.query.trim().toLowerCase();
  if (q && ![card.name, card.nickname, card.species].some((s) => s && s.toLowerCase().includes(q))) return false;
  if (f.element !== 'all' && ![card.element, card.secondary_element, card.tertiary_element].includes(f.element)) return false;
  if (f.rarity !== 'all' && (card.rarity || 'common').toLowerCase() !== f.rarity.toLowerCase()) return false;
  if (f.category !== 'all' && card.category !== f.category) return false;
  if (f.power !== 'all' && card.power !== Number(f.power)) return false;
  if (f.membership === 'in' && inDeck <= 0) return false;
  if (f.membership === 'out' && inDeck > 0) return false;
  return true;
}
export function filterDeckCards<T extends FilterCard>(cards: T[], f: DeckFilter, counts: Record<string, number>): T[] {
  return cards.filter((c) => cardMatchesFilter(c, f, counts[c.id] || 0));
}

/** Temporarily puts selected cards first without changing the collection order. */
export function prioritizeDeckCards<T extends FilterCard>(cards: T[], counts: Record<string, number>): T[] {
  return [...cards.filter((card) => (counts[card.id] || 0) > 0), ...cards.filter((card) => (counts[card.id] || 0) <= 0)];
}

export function activeFilterCount(f: DeckFilter) {
  return (Object.keys(EMPTY_DECK_FILTER) as (keyof DeckFilter)[]).filter((k) => f[k].trim() !== EMPTY_DECK_FILTER[k]).length;
}
