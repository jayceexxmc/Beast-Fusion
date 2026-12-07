import assert from 'node:assert/strict';
import test from 'node:test';
import { collectionCardTypeLabel } from './collection-card-label';

test('collection card labels place Animal abilities beside the card type', () => {
  assert.equal(collectionCardTypeLabel({ category: 'Animal', complex_ability_id: 'predator' }), 'Animal · Predator');
});

test('collection card labels place Fakimal abilities beside the card type', () => {
  assert.equal(collectionCardTypeLabel({ category: 'Fakimal', complex_ability_id: 'shell' }), 'Fakimal · Shell');
});

test('collection card labels preserve card types without an Animal or Fakimal ability', () => {
  assert.equal(collectionCardTypeLabel({ category: 'Animal', complex_ability_id: null }), 'Animal');
  assert.equal(collectionCardTypeLabel({ category: 'Fusion', complex_ability_id: 'predator' }), 'Fusion');
});

test('collection card labels keep duplicate-copy counts after the ability name', () => {
  assert.equal(collectionCardTypeLabel({ category: 'Fakimal', complex_ability_id: 'shell' }, 3), 'Fakimal · Shell ×3');
});
