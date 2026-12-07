import test from 'node:test';
import assert from 'node:assert/strict';
import { packDisplayName } from './trading-market-pack-labels';

test('market pack names hide legacy crate wording and identifiers', () => {
  assert.equal(packDisplayName('Air Crate'), 'Air Pack');
  assert.equal(packDisplayName('Food Crate'), 'Food Pack');
  assert.equal(packDisplayName('Graded Card'), 'Graded Card Pack');
  assert.equal(packDisplayName('Variant Pack'), 'Variant Pack');
});
