import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OFFLINE_ANIMAL_CATALOG,
  OFFLINE_ANIMAL_CATALOG_EXPORTED_AT,
} from './offline-animal-catalog';

test('bundled exploration catalog contains validated local animal records', () => {
  assert.match(OFFLINE_ANIMAL_CATALOG_EXPORTED_AT, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(OFFLINE_ANIMAL_CATALOG.length > 9_000);
  const seenIds = new Set<string>();
  for (const animal of OFFLINE_ANIMAL_CATALOG) {
    assert.match(animal.id, /^[0-9a-f-]{36}$/i);
    assert.ok(!seenIds.has(animal.id), `duplicate catalog ID ${animal.id}`);
    seenIds.add(animal.id);
    assert.ok(animal.name.trim().length >= 2 && animal.name.length <= 80);
    assert.ok(['Air', 'Earth', 'Water'].includes(animal.element));
    assert.ok(Number.isInteger(animal.power) && animal.power >= 0 && animal.power <= 10);
    assert.ok(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'].includes(animal.rarity));
    assert.ok(animal.species.trim().length > 0);
    assert.ok(Number.isSafeInteger(animal.art_seed));
    assert.deepEqual(Object.keys(animal).sort(), [
      'art_seed',
      'element',
      'id',
      'name',
      'power',
      'rarity',
      'species',
    ]);
  }
});
