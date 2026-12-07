import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_COMPLEX_ABILITIES } from './rules';
import { COMPLEX_REVEAL_EFFECTS, complexRevealEffectFor, newlyRevealedComplexCards } from './reveal-effects';

test('every Complex Mode ability has a reveal effect category', () => {
  assert.deepEqual(
    Object.keys(COMPLEX_REVEAL_EFFECTS).sort(),
    ALL_COMPLEX_ABILITIES.map((ability) => ability.id).sort(),
  );
});

test('healing and protection abilities use their requested visual families', () => {
  assert.equal(complexRevealEffectFor('healer'), 'healing');
  assert.equal(complexRevealEffectFor('protector'), 'protection');
  assert.equal(complexRevealEffectFor('immune'), 'protection');
});

test('unknown and hidden abilities do not show a reveal effect', () => {
  assert.equal(complexRevealEffectFor('hidden'), null);
  assert.equal(complexRevealEffectFor('not_an_ability'), null);
});

test('reveal transitions trigger once and do not replay on unchanged match polls', () => {
  const unrevealed = { instanceId: 'heal-card', abilityId: 'healer', revealed: false };
  const revealed = { ...unrevealed, revealed: true };
  assert.deepEqual(newlyRevealedComplexCards([unrevealed], [revealed]), [revealed]);
  assert.deepEqual(newlyRevealedComplexCards([revealed], [revealed]), []);
});
