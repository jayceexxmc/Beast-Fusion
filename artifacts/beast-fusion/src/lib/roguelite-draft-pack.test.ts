import test from 'node:test';
import assert from 'node:assert/strict';
import {
  recoverRogueliteDraftPack,
  toRogueliteDraftCardRecord,
  visibleRogueliteShopItems,
} from './roguelite-draft-pack';

test('keeps the 16-card Draft Pack available through Floor 5', () => {
  const shop = [{ id: 'draft_pack_16' }, { id: 'air_pack' }];

  assert.deepEqual(visibleRogueliteShopItems(shop, 5), shop);
});

test('hides the 16-card Draft Pack after Floor 5 without hiding other offers', () => {
  const shop = [{ id: 'draft_pack_16' }, { id: 'air_pack' }];

  assert.deepEqual(visibleRogueliteShopItems(shop, 6), [{ id: 'air_pack' }]);
});

test('preserves Golden and Monochrome finishes in Roguelite pack cards', () => {
  const golden = toRogueliteDraftCardRecord({
    id: 'gold-card',
    name: 'Golden Lynx',
    rarity: 'rare',
    power: 8,
    elements: ['Air'],
    complex_ability_id: 'predator',
    image_path: 'shared:golden-lynx.webp',
    is_golden: true,
  }, 'player-1');
  const monochrome = toRogueliteDraftCardRecord({
    id: 'mono-card',
    name: 'Monochrome Owl',
    rarity: 'epic',
    power: 9,
    elements: ['Earth'],
    complex_ability_id: 'herd',
    image_path: 'shared:monochrome-owl.webp',
    is_monochrome: true,
  }, 'player-1');

  assert.equal(golden.is_golden, true);
  assert.equal(golden.is_monochrome, false);
  assert.equal(monochrome.is_golden, false);
  assert.equal(monochrome.is_monochrome, true);
});

test('recovers all 16 purchased cards from a run-copies delta', () => {
  const previous = {
    id: 'run-1',
    obtained_cards: [{ id: 'existing', run_copies: 2 }],
  };
  const updated = {
    id: 'run-1',
    obtained_cards: [
      { id: 'existing', run_copies: 4 },
      ...Array.from({ length: 14 }, (_, index) => ({ id: `new-${index}`, run_copies: 1 })),
    ],
  };

  const recovered = recoverRogueliteDraftPack(previous, updated);

  assert.equal(recovered.length, 16);
  assert.deepEqual(recovered.filter((card) => card.id === 'existing').length, 2);
  assert.equal(recovered.filter((card) => card.id.startsWith('new-')).length, 14);
});

test('does not confuse cards from another run with the purchased pack', () => {
  assert.deepEqual(
    recoverRogueliteDraftPack(
      { id: 'run-1', obtained_cards: [] },
      { id: 'run-2', obtained_cards: Array.from({ length: 16 }, (_, index) => ({ id: `card-${index}`, run_copies: 1 })) },
    ),
    [],
  );
});

test('does not present a partial run-card delta as a complete draft pack', () => {
  assert.deepEqual(
    recoverRogueliteDraftPack(
      { id: 'run-1', obtained_cards: [] },
      { id: 'run-1', obtained_cards: Array.from({ length: 15 }, (_, index) => ({ id: `card-${index}`, run_copies: 1 })) },
    ),
    [],
  );
});
