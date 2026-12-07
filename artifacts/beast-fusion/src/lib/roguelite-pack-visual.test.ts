import test from 'node:test';
import assert from 'node:assert/strict';
import { roguelitePackArtworkPath, roguelitePackVisualId } from './roguelite-pack-visual';

const shopOffers = [
  { key: 'mythic', pack_closed_image_path: 'catalog/mythic-shop-pack.webp' },
  { key: 'wild', pack_closed_image_path: 'catalog/wild-shop-pack.webp' },
];

test('uses the Shop Hub Mythic artwork for the standard Mythic Pack', () => {
  assert.equal(roguelitePackVisualId('mythic_pack'), 'mythic_pack');
  assert.equal(
    roguelitePackArtworkPath('mythic_pack', undefined, shopOffers),
    'catalog/mythic-shop-pack.webp',
  );
});

test('uses the Shop Hub Mythic artwork for ability-specific Mythic Packs', () => {
  for (const ability of ['sting', 'earthquake']) {
    const id = `ability_mythic_pack_${ability}`;
    assert.equal(roguelitePackVisualId(id, 'wild_pack'), 'mythic_pack');
    assert.equal(
      roguelitePackArtworkPath(id, 'wild_pack', shopOffers),
      'catalog/mythic-shop-pack.webp',
    );
  }
});

test('keeps regular ability packs on their existing pack artwork', () => {
  assert.equal(roguelitePackVisualId('ability_pack_sting', 'wild_pack'), 'wild_pack');
  assert.equal(
    roguelitePackArtworkPath('ability_pack_sting', 'wild_pack', shopOffers),
    'catalog/wild-shop-pack.webp',
  );
});
