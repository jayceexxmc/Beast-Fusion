import assert from 'node:assert/strict';
import test from 'node:test';
import {
  trophyWarsSpinnerAttackPresentation,
  trophyWarsSpinnerLandingRotation,
  trophyWarsSpinnerPairedOutcomes,
} from './trophy-wars-spinner';

function normalized(degrees: number) {
  return ((degrees % 360) + 360) % 360;
}

test('spinner centers the server result under a fixed top pointer', () => {
  const cases = [
    { start: 0, middle: 25, expected: 270 },
    { start: 91, middle: 0, expected: 0 },
    { start: -137, middle: 74, expected: 93.6 },
  ];

  for (const { start, middle, expected } of cases) {
    const finalRotation = trophyWarsSpinnerLandingRotation(start, middle);
    assert.ok(finalRotation - start >= 4 * 360);
    assert.ok(Math.abs(normalized(finalRotation) - expected) < 0.001);
    assert.ok(Math.abs(normalized(finalRotation + middle * 3.6)) < 0.001);
  }
});

test('explosion attacks still receive a visible fight result animation', () => {
  assert.deepEqual(trophyWarsSpinnerAttackPresentation('explosion', 'explosion'), {
    outcome: 'hit',
    special: 'explosion',
  });
  assert.deepEqual(trophyWarsSpinnerAttackPresentation('hit', 'protect'), {
    outcome: 'hit',
    targetOutcome: 'protect',
  });
  assert.equal(trophyWarsSpinnerAttackPresentation('unknown', null), null);
});

test('incoming attacks pair the server attack and defense outcomes for the local player', () => {
  const presentation = trophyWarsSpinnerAttackPresentation('hit', 'protect');
  assert.ok(presentation);
  assert.deepEqual(trophyWarsSpinnerPairedOutcomes(presentation, true), {
    attackOutcome: 'hit',
    defenseOutcome: 'protect',
  });
});

test('single-wheel and explosion outcomes do not create a paired reveal', () => {
  const noDefenseResult = trophyWarsSpinnerAttackPresentation('miss', null);
  assert.ok(noDefenseResult);
  assert.equal(trophyWarsSpinnerPairedOutcomes(noDefenseResult, true), null);

  const explosion = trophyWarsSpinnerAttackPresentation('explosion', 'explosion');
  assert.ok(explosion);
  assert.equal(trophyWarsSpinnerPairedOutcomes(explosion, true), null);

  const otherPlayerDefense = trophyWarsSpinnerAttackPresentation('hit', 'counter');
  assert.ok(otherPlayerDefense);
  assert.equal(trophyWarsSpinnerPairedOutcomes(otherPlayerDefense, false), null);
});
