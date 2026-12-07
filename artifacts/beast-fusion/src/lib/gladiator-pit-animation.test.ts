import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chooseGladiatorVisualAttacker,
  gladiatorVisualAttackHits,
  gladiatorVisualRecoveryMs,
} from './gladiator-pit-animation';

const favorite = { identity: 'favorite', win_chance_bps: 8_000 };
const underdog = { identity: 'underdog', win_chance_bps: 2_000 };

test('the favorite is selected to attack substantially more often without silencing the underdog', () => {
  let favoriteAttacks = 0;
  let underdogAttacks = 0;
  for (let index = 0; index < 10_000; index++) {
    const fighter = chooseGladiatorVisualAttacker([favorite, underdog], () => index / 10_000);
    if (fighter?.identity === favorite.identity) favoriteAttacks++;
    else if (fighter?.identity === underdog.identity) underdogAttacks++;
  }
  assert.ok(favoriteAttacks > 7_500 && favoriteAttacks < 8_000);
  assert.ok(underdogAttacks > 2_000 && underdogAttacks < 2_500);
});

test('higher winning potential produces faster recovery and more aggressive bursts', () => {
  assert.equal(gladiatorVisualAttackHits(8_000, () => 0), 2);
  assert.equal(gladiatorVisualAttackHits(8_000, () => 0.99), 3);
  assert.equal(gladiatorVisualAttackHits(2_000, () => 0.99), 1);
  assert.ok(gladiatorVisualRecoveryMs(8_000, () => 0) < gladiatorVisualRecoveryMs(2_000, () => 0));
});

test('selection remains fair at even odds and handles empty or single-fighter input', () => {
  const even = [
    { identity: 'one', win_chance_bps: 5_000 },
    { identity: 'two', win_chance_bps: 5_000 },
  ];
  assert.equal(chooseGladiatorVisualAttacker(even, () => 0.25)?.identity, 'one');
  assert.equal(chooseGladiatorVisualAttacker(even, () => 0.75)?.identity, 'two');
  assert.equal(chooseGladiatorVisualAttacker([], () => 0.5), null);
  assert.equal(chooseGladiatorVisualAttacker([favorite], () => 0.5)?.identity, favorite.identity);
});
