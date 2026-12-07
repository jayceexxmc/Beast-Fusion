import assert from 'node:assert/strict';
import test from 'node:test';
import { bestiaryOwnedEntryKeys, type BestiaryOwnedCard } from './bestiary-counts';

test('counts animals, fusions, and public custom entries once per identity', () => {
  const cards: BestiaryOwnedCard[] = [
    { id: 'animal-copy-1', category: 'Animal', source_catalog_id: 'animal-1' },
    { id: 'animal-copy-2', category: 'Animal', source_catalog_id: 'animal-1' },
    { id: 'fusion-copy-1', category: 'Fusion', discovery_identity: 'fusion-recipe-1' },
    { id: 'fusion-copy-2', category: 'Fusion', discovery_identity: 'fusion-recipe-1' },
    { id: 'custom-card', category: 'Animal', source_catalog_id: 'animal-2', is_custom_card: true },
  ];

  assert.deepEqual(
    [...new Set(bestiaryOwnedEntryKeys(cards))].sort(),
    ['animal:animal-1', 'animal:animal-2', 'custom:animal-2', 'fusion:fusion-recipe-1'].sort(),
  );
});

test('does not add private custom cards without a public catalog identity', () => {
  const cards: BestiaryOwnedCard[] = [
    { id: 'private-custom', category: 'Animal', discovery_identity: 'private-card', is_custom_card: true },
  ];

  assert.deepEqual(bestiaryOwnedEntryKeys(cards), []);
});

test('uses the card ID when a fusion has no discovery identity', () => {
  assert.deepEqual(
    bestiaryOwnedEntryKeys([{ id: 'fusion-card', category: 'Fusion' }]),
    ['fusion:fusion-card'],
  );
});

test('does not count reserved Fakimal cards as animals or fusions', () => {
  assert.deepEqual(
    bestiaryOwnedEntryKeys([{ id: 'fakimal-card', category: 'Fakimal', source_catalog_id: 'fakimal-1' }]),
    [],
  );
});

test('counts each owned variant once alongside its base Bestiary entry', () => {
  const keys = bestiaryOwnedEntryKeys(
    [{ id: 'animal-copy', category: 'Animal', source_catalog_id: 'animal-1' }],
    ['variant-1', 'variant-1', 'variant-2'],
  );
  assert.deepEqual([...new Set(keys)].sort(), ['animal:animal-1', 'variant:variant-1', 'variant:variant-2'].sort());
});
