import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sortOwnedTrophies, type TrophyCollectionSortItem } from './trophy-collection-sort';

const inventory: TrophyCollectionSortItem[] = [
  { id: 'a', name: 'Zebra', created_at: '2026-01-01', acquired_at: '2026-05-01', invaluable_quantity: 0, monochrome_quantity: 1 },
  { id: 'b', name: 'Aardvark', created_at: '2026-02-01', acquired_at: '2026-04-01', invaluable_quantity: 1, monochrome_quantity: 0 },
  { id: 'c', name: 'Mole', created_at: '2026-03-01', acquired_at: '2026-06-01', invaluable_quantity: 0, monochrome_quantity: 0 },
];

describe('sortOwnedTrophies', () => {
  it('sorts by latest acquisition, falling back to the trophy creation date', () => {
    assert.deepEqual(sortOwnedTrophies(inventory, 'newest').map(trophy => trophy.id), ['c', 'a', 'b']);
    assert.deepEqual(sortOwnedTrophies([{ ...inventory[0], acquired_at: null }, inventory[1]], 'newest').map(trophy => trophy.id), ['b', 'a']);
  });

  it('groups Invaluable and Monochrome trophies before other forms', () => {
    assert.deepEqual(sortOwnedTrophies(inventory, 'invaluable').map(trophy => trophy.id), ['b', 'c', 'a']);
    assert.deepEqual(sortOwnedTrophies(inventory, 'monochrome').map(trophy => trophy.id), ['a', 'b', 'c']);
  });

  it('sorts names alphabetically without changing the original array', () => {
    assert.deepEqual(sortOwnedTrophies(inventory, 'name').map(trophy => trophy.id), ['b', 'c', 'a']);
    assert.deepEqual(inventory.map(trophy => trophy.id), ['a', 'b', 'c']);
  });
});
