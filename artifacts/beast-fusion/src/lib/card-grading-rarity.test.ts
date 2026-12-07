import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardRecord } from './beast-db';
import {
  canChangeCustomCardRarity,
  customCardGradingRarityOptions,
  isCustomCardGradingRarity,
} from './card-grading-rarity';

const baseCard = {
  is_custom_card: true,
  custom_rarity_change_used: false,
  category: 'Animal',
  graded_copies: [],
} as unknown as Pick<CardRecord, 'is_custom_card' | 'custom_rarity_change_used' | 'category' | 'graded_copies'>;

test('custom cards can choose a rarity only before any copy is graded', () => {
  assert.equal(canChangeCustomCardRarity(baseCard, 1), true);
  assert.equal(canChangeCustomCardRarity({ ...baseCard, is_custom_card: false }, 1), false);
  assert.equal(canChangeCustomCardRarity({ ...baseCard, custom_rarity_change_used: true }, 1), false);
  assert.equal(canChangeCustomCardRarity({ ...baseCard, category: 'Fakimal' }, 1), false);
  assert.equal(canChangeCustomCardRarity(baseCard, 0), false);
  assert.equal(canChangeCustomCardRarity({ ...baseCard, graded_copies: [{ id: 'grade' }] as never }, 1), false);
});

test('rarity choices exclude the current tier and only allow standard rarities', () => {
  const choices = customCardGradingRarityOptions('rare');
  assert.deepEqual(choices, ['common', 'uncommon', 'epic', 'legendary', 'mythical']);
  assert.equal(isCustomCardGradingRarity('mythical'), true);
  assert.equal(isCustomCardGradingRarity('one_of_one'), false);
  assert.equal(isCustomCardGradingRarity('unknown'), false);
});
