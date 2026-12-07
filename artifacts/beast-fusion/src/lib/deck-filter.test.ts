import assert from 'node:assert/strict';
import { filterDeckCards, prioritizeDeckCards, activeFilterCount, EMPTY_DECK_FILTER as E } from './deck-filter';
const cards = [
  { id: 'a', name: 'Tide Fox', element: 'Water', rarity: 'rare', category: 'Animal', power: 3 },
  { id: 'b', name: 'Storm Heron', element: 'Air', secondary_element: 'Water', rarity: 'common', category: 'Fusion', power: 5 },
  { id: 'c', name: 'Mossback', element: 'Earth', secondary_element: 'Air', tertiary_element: 'Water', rarity: 'mythic', category: 'Fusion', power: 3 },
];
const ids = (f: Partial<typeof E>, counts: Record<string, number> = {}) => filterDeckCards(cards, { ...E, ...f }, counts).map((c) => c.id).join('');
assert.equal(ids({}), 'abc');
assert.equal(ids({ query: 'fox' }), 'a');
assert.equal(ids({ query: '  HERON ' }), 'b');
assert.equal(ids({ element: 'Water' }), 'abc', 'secondary and tertiary count');
assert.equal(ids({ element: 'Air' }), 'bc');
assert.equal(ids({ rarity: 'mythic' }), 'c');
assert.equal(ids({ category: 'Fusion' }), 'bc');
assert.equal(ids({ power: '3' }), 'ac');
assert.equal(ids({ membership: 'in' }, { b: 1 }), 'b');
assert.equal(ids({ membership: 'out' }, { b: 2 }), 'ac');
assert.equal(ids({ membership: 'in', element: 'Water', power: '3' }, { a: 1, b: 1 }), 'a');
assert.equal(prioritizeDeckCards(cards, { c: 1, a: 2 }).map((c) => c.id).join(''), 'acb', 'selected cards lead while preserving each group order');
assert.equal(prioritizeDeckCards(filterDeckCards(cards, { ...E, element: 'Water' }, { c: 1 }), { c: 1 }).map((c) => c.id).join(''), 'cab', 'selected cards lead within active filters');
assert.equal(activeFilterCount(E), 0);
assert.equal(activeFilterCount({ ...E, query: 'x', power: '2' }), 2);
const counts = { a: 1 }; filterDeckCards(cards, { ...E, membership: 'out' }, counts); assert.deepEqual(counts, { a: 1 }, 'selections untouched');
console.log('deck-filter tests passed');
