import assert from 'node:assert/strict';
import test from 'node:test';
import { openingPowerStatsLabel, runPowerUpgradeAmount, summarizePowerChanges } from './power-stat-display';

test('opening-roll stats isolate run Power upgrades from dice and other effects', () => {
  assert.equal(runPowerUpgradeAmount([
    { amount: 2, sourceId: 'run_power_upgrade' },
    { amount: 4, sourceId: 'run_power_upgrade' },
    { amount: 2, sourceId: 'giants_strength' },
    { amount: -2, sourceId: 'withering_crown' },
  ]), 6);
});

test('opening-roll stats report no run upgrade for ordinary cards', () => {
  assert.equal(runPowerUpgradeAmount([{ amount: 2, sourceId: 'supporter' }]), 0);
});

test('opening-roll stats show a maxed +6 run upgrade when its source entry is missing', () => {
  assert.equal(runPowerUpgradeAmount({
    basePower: 18,
    powerRolls: [4, 3, 2],
    fusionBonus: 3,
  }), 6);
});

test('opening-roll summary shows base, current, and cumulative Power additions', () => {
  assert.equal(openingPowerStatsLabel({
    changes: [
      { amount: 2, sourceId: 'run_power_upgrade' },
      { amount: 4, sourceId: 'run_power_upgrade' },
    ],
    basePower: 18,
    powerRolls: [4, 3, 2],
    fusionBonus: 3,
    currentPower: 19,
    maximumRolledPower: 12,
  }), 'Base Power 12 +6 Run · Current 19 · Max 12 +3 Fusion +6');
});

test('opening-roll summary does not add a false upgrade total to ordinary cards', () => {
  assert.equal(openingPowerStatsLabel({
    basePower: 9,
    powerRolls: [4, 3, 2],
    currentPower: 9,
    maximumRolledPower: 12,
  }), 'Base Power 9 · Current 9 · Max 12');
});

test('opening-roll stats do not infer run upgrades for unmodified or fixed-Power cards', () => {
  assert.equal(runPowerUpgradeAmount({
    basePower: 9,
    powerRolls: [4, 3, 2],
  }), 0);
  assert.equal(runPowerUpgradeAmount({
    basePower: 16,
    powerRolls: [4, 3, 2],
    fixedPower: 16,
  }), 0);
});

test('power breakdown keeps Hoard multipliers separate and preserves final applied totals', () => {
  assert.deepEqual(summarizePowerChanges([
    { amount: 6, sourceId: 'grouper', hoardMultiplier: 2 },
    { amount: 2, sourceId: 'grouper' },
    { amount: -4, sourceId: 'sprayer', hoardMultiplier: 2 },
    { amount: -2, sourceId: 'sprayer' },
  ]), [
    { sourceId: 'grouper', direction: 'up', amount: 6, hoardMultiplier: 2 },
    { sourceId: 'grouper', direction: 'up', amount: 2 },
    { sourceId: 'sprayer', direction: 'down', amount: -4, hoardMultiplier: 2 },
    { sourceId: 'sprayer', direction: 'down', amount: -2 },
  ]);
});
