import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cardEffectVariation, cardEffects, cardEffectsForQuality, particleSubset, sameCardEffectAppearance, type EffectCard } from './card-effects';

function cssRuleBody(css: string, selector: string) {
  const selectorStart = css.indexOf(selector);
  assert.notEqual(selectorStart, -1, `Missing CSS selector: ${selector}`);
  const bodyStart = css.indexOf('{', selectorStart);
  const bodyEnd = css.indexOf('}', bodyStart);
  assert.ok(bodyStart > selectorStart && bodyEnd > bodyStart, `Invalid CSS rule: ${selector}`);
  return css.slice(bodyStart + 1, bodyEnd);
}

test('card rarity FX use stable, restrained variation per card copy', () => {
  const first = cardEffectVariation('card-one');
  const second = cardEffectVariation('card-two');
  assert.deepEqual(cardEffectVariation('card-one'), first);
  assert.notDeepEqual(second, first);
  assert.notEqual(second.particleScale, first.particleScale);
  assert.notEqual(second.speedMultiplier, first.speedMultiplier);
  assert.notEqual(second.directionDegrees, first.directionDegrees);
  assert.notEqual(second.shapeVariant, first.shapeVariant);
  assert.ok(first.hueDegrees >= -36 && first.hueDegrees <= 36);
  assert.ok(first.saturationPercent >= 90 && first.saturationPercent <= 120);
  assert.ok(first.particleScale >= 0.78 && first.particleScale <= 1.22);
  assert.ok(first.speedMultiplier >= 0.78 && first.speedMultiplier <= 1.22);
  assert.ok(first.directionDegrees >= 0 && first.directionDegrees < 360);
  assert.ok(first.shapeVariant >= 0 && first.shapeVariant <= 3);
  assert.ok(first.phaseOffsetSeconds >= 0 && first.phaseOffsetSeconds <= 1.5);
  assert.deepEqual(cardEffectVariation(null), {
    hueDegrees: 0,
    saturationPercent: 100,
    particleScale: 1,
    speedMultiplier: 1,
    directionDegrees: 0,
    shapeVariant: 0,
    phaseOffsetSeconds: 0,
  });
});

test('Personal particles stack with automatic rarity effects', () => {
  assert.deepEqual(cardEffects({ rarity: 'uncommon', cosmetics: { particle: 'particles-rainbow' } }), [
    'verdant-particles', 'verdant-sheen',
  ]);
  assert.deepEqual(cardEffects({ rarity: 'rare', cosmetics: { particle: 'particles-rainbow' } }), [
    'rare-sheen', 'rare-triangles',
  ]);
  assert.deepEqual(cardEffects({ rarity: 'epic', cosmetics: { particle: 'particles-rainbow' } }), [
    'epic-hologram', 'epic-confetti',
  ]);
  assert.deepEqual(cardEffects({ rarity: 'legendary', cosmetics: { particle: 'particles-rainbow' } }), [
    'hologram', 'legendary-sparkles',
  ]);
  assert.deepEqual(cardEffects({ rarity: 'mythical', cosmetics: { particle: 'particles-rainbow' } }), [
    'mythic-rainbow-sheen', 'mythic-sparkles',
  ]);
});

test('variant cards keep their rarity sheen but replace rarity particles with V particles', () => {
  assert.deepEqual(cardEffects({ rarity: 'common', variant_id: 'v-common' }), ['variant']);
  assert.deepEqual(cardEffects({ rarity: 'uncommon', variant_id: 'v-uncommon' }), ['verdant-sheen', 'variant']);
  assert.deepEqual(cardEffects({ rarity: 'rare', variant_id: 'v-rare' }), ['variant']);
  assert.deepEqual(cardEffects({ rarity: 'epic', variant_id: 'v-epic' }), ['epic-hologram', 'variant']);
  assert.deepEqual(cardEffects({ rarity: 'legendary', variant_id: 'v-legendary' }), ['hologram', 'variant']);
  assert.deepEqual(cardEffects({ rarity: 'mythical', variant_id: 'v-mythical' }), ['mythic-rainbow-sheen', 'variant']);
});

test('per-card effect preference hides rarity overlays without hiding card finishes', () => {
  assert.deepEqual(cardEffects({
    category: 'Fusion', rarity: 'mythical', cosmetics: { rarity_effects: 'off', particle: 'particles-rainbow' },
  }), []);
  assert.deepEqual(cardEffects({
    rarity: 'legendary', cosmetics: { rarity_effects: 'off', particle: 'particles-rainbow' },
  }), []);
  assert.deepEqual(cardEffects({
    rarity: 'legendary', is_golden: true, cosmetics: { rarity_effects: 'off', particle: 'particles-rainbow' },
  }), ['golden']);
  assert.equal(sameCardEffectAppearance(
    { rarity: 'legendary', cosmetics: { rarity_effects: 'off' } },
    { rarity: 'legendary' },
  ), false);
});

test('variant V particles match each canonical rarity color and keep contrast on artwork', () => {
  const effectsCss = readFileSync(new URL('../components/card-effects.css', import.meta.url), 'utf8');
  const framesCss = readFileSync(new URL('../components/card-rarity-frames.css', import.meta.url), 'utf8');

  for (const rarity of ['common', 'uncommon', 'rare', 'epic', 'legendary']) {
    const frameRule = cssRuleBody(framesCss, `.rarity-${rarity}`);
    const frameColor = frameRule.match(/--rarity-frame-color:\s*(#[0-9a-f]{6})/i)?.[1]?.toLowerCase();
    assert.ok(frameColor, `Missing canonical ${rarity} frame color`);

    const particleRule = cssRuleBody(
      effectsCss,
      `.cfx[data-effects~="variant"][data-rarity="${rarity}"] .cfx-variant-v`,
    );
    const particleColor = particleRule.match(/--cfx-variant-v-color:\s*(#[0-9a-f]{6})/i)?.[1]?.toLowerCase();
    assert.equal(particleColor, frameColor, `${rarity} V particles should match their frame`);
  }

  const rainbowRule = cssRuleBody(
    effectsCss,
    '.cfx[data-effects~="variant"]:is([data-rarity="mythical"],[data-rarity="one_of_one"]) .cfx-variant-v',
  );
  assert.match(rainbowRule, /background:linear-gradient/);
  const particleBase = cssRuleBody(effectsCss, '.cfx-variant-v');
  assert.match(particleBase, /text-shadow:[^;]*#17120f[^;]*#fff/);
  assert.match(particleBase, /opacity:\.64/);
});

test('card effect inputs stay equal when unrelated match values change', () => {
  const first = {
    id: 'board-card-1',
    rarity: 'rare',
    category: 'Animal',
    element: 'Air',
    name: 'Original name',
    power: 4,
  } as EffectCard & { name: string; power: number };
  const changedPowerAndName = { ...first, name: 'Updated name', power: 12 };
  assert.equal(sameCardEffectAppearance(first, changedPowerAndName), true);
  assert.equal(sameCardEffectAppearance(first, { ...first, rarity: 'epic' }), false);
  assert.equal(sameCardEffectAppearance(first, { ...first, is_golden: true }), false);
  assert.equal(sameCardEffectAppearance(null, undefined), true);
});

test('Finished cards keep their finish effect when personal particles are equipped', () => {
  assert.deepEqual(cardEffects({
    rarity: 'legendary', is_golden: true, cosmetics: { particle: 'particles-rainbow' },
  }), ['golden']);
  assert.deepEqual(cardEffects({
    rarity: 'epic', is_monochrome: true, cosmetics: { particle: 'particles-rainbow' },
  }), ['monochrome']);
});

test('grid cards keep their rarity sheen without particle-heavy layers', () => {
  const mythic = cardEffects({ rarity: 'mythical' });
  assert.deepEqual(cardEffectsForQuality(mythic, 'grid'), ['mythic-rainbow-sheen']);
  assert.deepEqual(cardEffectsForQuality(['golden', 'epic-confetti'], 'grid'), ['golden']);
});

test('reduced hand effects keep every other particle while preserving full effects elsewhere', () => {
  for (const count of [8, 11, 16, 18, 27, 28, 36, 50]) {
    const particles = Array.from({ length: count }, (_, index) => index);
    assert.deepEqual(particleSubset(particles, false), particles);
    const reduced = particleSubset(particles, true);
    assert.deepEqual(reduced, particles.filter((_, index) => index % 2 === 0));
    assert.equal(reduced.length, Math.ceil(count / 2));
  }
});
