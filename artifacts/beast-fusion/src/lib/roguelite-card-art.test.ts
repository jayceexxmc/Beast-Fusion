import assert from 'node:assert/strict';
import test from 'node:test';
import { rogueliteCardImagePath, rogueliteRewardCardImagePath } from './roguelite-card-art';

test('leaves unmarked owned-card paths in the card-art bucket', () => {
  assert.equal(rogueliteCardImagePath('players/otter.webp'), 'players/otter.webp');
});

test('preserves paths that explicitly identify their storage source', () => {
  assert.equal(rogueliteCardImagePath('shared:catalog/animals/otter.webp'), 'shared:catalog/animals/otter.webp');
  assert.equal(rogueliteCardImagePath('discovery:private/otter.webp'), 'discovery:private/otter.webp');
});

test('returns null when a card has no artwork path', () => {
  assert.equal(rogueliteCardImagePath(null), null);
});

test('routes an untagged victory reward catalog path to shared artwork', () => {
  assert.equal(
    rogueliteRewardCardImagePath('catalog/moth.webp', 'catalog/moth.webp'),
    'shared:catalog/moth.webp',
  );
});

test('preserves a player-owned art path when it differs from the catalog path', () => {
  assert.equal(
    rogueliteRewardCardImagePath('players/card-art/moth.jpg', 'catalog/moth.webp'),
    'players/card-art/moth.jpg',
  );
});

test('keeps the card art path empty when there is no catalog or owned artwork', () => {
  assert.equal(rogueliteRewardCardImagePath(null, null), null);
});
