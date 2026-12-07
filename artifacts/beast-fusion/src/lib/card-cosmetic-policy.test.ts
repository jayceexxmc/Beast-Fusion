import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canEquipCosmeticOnCard } from './card-cosmetic-policy';

test('Golden and Monochrome cards lock footer colors but allow other cosmetics', () => {
  const golden = { is_golden: true };
  const monochrome = { is_monochrome: true };
  const standard = { is_golden: false, is_monochrome: false };

  assert.equal(canEquipCosmeticOnCard('footer_color', golden), false);
  assert.equal(canEquipCosmeticOnCard('footer_color', monochrome), false);
  assert.equal(canEquipCosmeticOnCard('footer_color', standard), true);
  assert.equal(canEquipCosmeticOnCard('border', golden), true);
  assert.equal(canEquipCosmeticOnCard('particle', monochrome), true);
  assert.equal(canEquipCosmeticOnCard('footer_color', null), true);
});
