// Run: node --experimental-strip-types src/lib/card-effects.check.ts
import assert from 'node:assert/strict';
import { cardEffects, cardEffectsForQuality, isTripleMythicalFusion, isVariantCard } from './card-effects.ts';
const base = { element: 'Air', secondary_element: 'Water', tertiary_element: 'Earth', category: 'Animal', rarity: 'mythical' };
assert.deepEqual(cardEffects({ ...base, category: 'Fusion' }), ['fusion-swirl', 'mythic-rainbow-sheen', 'mythic-sparkles', 'sparkle']);
assert.deepEqual(cardEffects({ ...base, category: 'Animal' }), ['mythic-rainbow-sheen', 'mythic-sparkles']);
assert.deepEqual(cardEffects({ ...base, tertiary_element: null }), ['mythic-rainbow-sheen', 'mythic-sparkles']);
assert.equal(isTripleMythicalFusion({ ...base, tertiary_element: 'Air' }), false);
assert.deepEqual(cardEffects({ ...base, rarity: 'legendary' }), ['hologram', 'legendary-sparkles']);
for (const rarity of ['uncommon', 'rare', 'epic', 'legendary', 'mythical']) {
  assert.deepEqual(
    cardEffects({ ...base, rarity, cosmetics: { particle: 'particles-lanterns' } }),
    [],
    `${rarity} rarity finish is replaced by the equipped particle effect`,
  );
}
assert.deepEqual(
  cardEffects({ ...base, rarity: 'legendary', category: 'Fusion', cosmetics: { particle: 'particles-lanterns' } }),
  ['fusion-swirl'],
  'category art remains while rarity art is replaced',
);
assert.deepEqual(
  cardEffects({ ...base, rarity: 'rare', variant_id: 'v1', cosmetics: { particle: 'particles-lanterns' } }),
  ['variant'],
  'variant art remains while rarity art is replaced',
);
assert.deepEqual(
  cardEffects({ ...base, rarity: 'legendary', is_golden: true, cosmetics: { particle: 'particles-lanterns' } }),
  ['golden'],
  'card finishes remain independent of rarity effects',
);
assert.deepEqual(cardEffects({ ...base, rarity: 'uncommon' }), ['verdant-particles', 'verdant-sheen']);
assert.deepEqual(cardEffects({ ...base, rarity: 'rare' }), ['rare-sheen', 'rare-triangles']);
assert.deepEqual(cardEffects({ ...base, rarity: 'epic' }), ['epic-hologram', 'epic-confetti']);
assert.deepEqual(cardEffects({ ...base, rarity: 'uncommon', variant_id: 'v1' }), ['verdant-particles', 'verdant-sheen', 'variant']);
assert.deepEqual(cardEffects({ ...base, rarity: 'rare', variant_id: 'v1' }), ['variant']);
assert.deepEqual(cardEffects({ ...base, rarity: 'rare', variant_id: '' }), ['rare-sheen', 'rare-triangles']);
assert.deepEqual(cardEffects({ ...base, category: 'Fusion', rarity: 'rare', variant_id: 'v1' }), ['fusion-swirl', 'variant']);
assert.deepEqual(cardEffects({ ...base, rarity: 'epic', variant_id: 'v1' }), ['epic-hologram', 'epic-confetti', 'variant']);
assert.deepEqual(cardEffects({ ...base, rarity: 'legendary', variant_id: 'v1' }), ['hologram', 'legendary-sparkles', 'variant']);
assert.deepEqual(cardEffects({ ...base, rarity: 'common', variant_id: 'v1' }), ['variant']);
assert.deepEqual(cardEffects({ ...base, variant_id: 'v1' }), ['mythic-rainbow-sheen', 'mythic-sparkles', 'variant']);
assert.deepEqual(cardEffects({ ...base, rarity: 'rare', is_golden: true }), ['golden']);
assert.deepEqual(cardEffects({ ...base, category: 'Fusion', rarity: 'epic', is_monochrome: true }), ['monochrome']);
assert.deepEqual(
  cardEffectsForQuality(cardEffects({ ...base, category: 'Fusion' }), 'grid'),
  ['fusion-swirl', 'mythic-rainbow-sheen'],
);
assert.deepEqual(
  cardEffectsForQuality(cardEffects({ ...base, rarity: 'rare', variant_id: 'v1' }), 'grid'),
  ['variant'],
);
assert.deepEqual(cardEffectsForQuality(cardEffects({ ...base, rarity: 'legendary' }), 'grid'), ['hologram']);
assert.deepEqual(cardEffectsForQuality(cardEffects({ ...base, rarity: 'legendary' })), ['hologram', 'legendary-sparkles']);
assert.equal(isVariantCard({ variant_id: '' }), false);
assert.deepEqual(cardEffects(null), []);
console.log('card-effects checks passed');
