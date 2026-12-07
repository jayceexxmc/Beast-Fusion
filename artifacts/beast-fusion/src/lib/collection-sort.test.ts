import assert from 'node:assert/strict';
import test from 'node:test';
import { collectionCardMatchesCategory, compareCollectionCardsByAbility } from './collection-sort';

test('Collection Fakimal filter composes with search, sorting, and page slicing', () => {
  const cards = [
    { id: 'f-2', name: 'Zephyrax', category: 'Fakimal' },
    { id: 'a-1', name: 'Air Animal', category: 'Animal' },
    { id: 'f-1', name: 'Aethyrdrift', category: 'Fakimal' },
  ];
  const visible = cards
    .filter(card => collectionCardMatchesCategory(card, 'Fakimal'))
    .filter(card => card.name.toLowerCase().includes('a'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 1);

  assert.deepEqual(visible.map(card => card.id), ['f-1']);
  assert.equal(collectionCardMatchesCategory({ category: 'Animal' }, 'All'), true);
});

test('Collection ability sorting uses ability display names alphabetically', () => {
  assert.ok(compareCollectionCardsByAbility(
    { name: 'Pack', complex_ability_id: 'pack' },
    { name: 'Allogenic', complex_ability_id: 'allogenic' },
  ) > 0);
});

test('Collection ability sorting puts cards without an ability after assigned abilities', () => {
  assert.ok(compareCollectionCardsByAbility(
    { name: 'No ability', complex_ability_id: null },
    { name: 'With ability', complex_ability_id: 'nullified' },
  ) > 0);
});

test('Collection ability sorting uses card names to break ties', () => {
  assert.ok(compareCollectionCardsByAbility(
    { name: 'Zebra', complex_ability_id: 'pack' },
    { name: 'Antelope', complex_ability_id: 'pack' },
  ) > 0);
});
