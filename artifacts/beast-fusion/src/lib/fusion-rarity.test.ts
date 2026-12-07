import assert from 'node:assert/strict';
import { fusionRarityOdds } from './fusion-rarity';

const result = (rarities: string[]) => Object.fromEntries(
  fusionRarityOdds(rarities).map(item => [item.rarity, item.weight]),
);

assert.deepEqual(fusionRarityOdds([]), [], 'no ingredients means no preview');
assert.deepEqual(result(['common', 'common']), { common: 9, uncommon: 1, rare: 1, epic: 1 });
assert.deepEqual(result(['common', 'epic']), { common: 6, uncommon: 2, rare: 2, epic: 5 });
assert.deepEqual(result(['mythical', 'epic']), { common: 3, uncommon: 3, rare: 3, epic: 9 }, 'mixed ingredients cannot roll Mythic');
assert.deepEqual(result(['mythical', 'mythical']), { common: 3, uncommon: 3, rare: 3, epic: 3, mythical: 9 });
assert.deepEqual(result(['mythical', 'mythical', 'mythical']), { common: 4, uncommon: 4, rare: 4, epic: 4, mythical: 13 });
assert.equal(fusionRarityOdds(['rare', 'rare']).reduce((sum, item) => sum + item.percentage, 0), 100);
console.log('fusion-rarity tests passed');
