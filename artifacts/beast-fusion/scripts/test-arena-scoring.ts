import assert from 'node:assert/strict';
import { arenaPlace, cardPointParts, cardPointPreview, ordinal } from '../src/lib/arena-scoring';
import type { Challenge } from '../src/lib/beast-db';
import { practiceChallenges } from '../src/lib/arena-practice-challenges';
const base = { element: 'Water', category: 'Animal', rarity: 'common', power: 5 };
const casual: Challenge = { biome: 'Water', rank: 'Highest' };
assert.deepEqual(cardPointPreview(base, casual, 1), { guaranteed: 2, conditional: 1, powerGuaranteed: 0, text: '2 pts +1 if Power wins' });
assert.equal(cardPointPreview({ ...base, rarity: 'mythical' }, casual, 1).guaranteed, 3);
assert.equal(cardPointPreview({ ...base, rarity: 'mythical' }, casual, 6).guaranteed, 6);
assert.equal(cardPointParts(base, casual, 1, [{ ...base, power: 8 }]).reduce((n, p) => n + p.points, 0), 2);
assert.equal(cardPointParts(base, casual, 1, [{ ...base, power: 5 }]).reduce((n, p) => n + p.points, 0), 3);
const ranked: Challenge = { biome: 'Water', biomes: ['Water', 'Air'], rank: 'Range', powers: [2, 5, 8], ranked: true, category: 'Fusion' };
const fusion = { ...base, secondary_element: 'Air', category: 'Fusion', rarity: 'mythical' };
assert.deepEqual(cardPointPreview(fusion, ranked, 6), { guaranteed: 14, conditional: 0, powerGuaranteed: 0, text: '14 pts' });
assert.equal(cardPointPreview(base, { ...ranked, category: 'Animal' }, 1).guaranteed, 4);
assert.equal(cardPointPreview({ ...base, power: 9 }, ranked, 1).guaranteed, 2);
assert.equal(arenaPlace([12, 18, 8, 7], 0), 2);
assert.equal(arenaPlace([12, 18, 12, 7], 2), 2);
assert.equal(arenaPlace([12, 18, 18, 7], 0), 3);
assert.equal(ordinal(2), '2nd');
assert.deepEqual(cardPointPreview(fusion, { ...ranked, ranked: false }, 1), { guaranteed: 6, conditional: 0, powerGuaranteed: 0, text: '6 pts' });
assert.equal(cardPointPreview(fusion, { ...ranked, ranked: false }, 6).guaranteed, 12);
for (const rank of ['Lowest', 'Highest'] as const) {
  for (const isRanked of [false, true]) for (const turn of [1, 6]) for (let power = 0; power <= 10; power++) {
    const card = { ...base, power, rarity: isRanked ? 'mythical' : 'common' };
    const challenge: Challenge = { ...casual, rank, ranked: isRanked, category: 'Animal' };
    const preview = cardPointPreview(card, challenge, turn);
    const extreme = rank === 'Lowest' ? power === 0 : power === 10;
    const multiplier = turn === 6 ? 2 : 1;
    assert.equal(preview.powerGuaranteed, extreme ? multiplier : 0);
    assert.equal(preview.conditional, extreme ? 0 : multiplier);
    assert.equal(preview.guaranteed, (2 + (isRanked ? 2 : 0) + (extreme ? 1 : 0)) * multiplier);
    if (extreme) {
      const opponents = Array.from({ length: 11 }, (_, otherPower) => ({ ...base, power: otherPower }));
      assert.equal(preview.guaranteed, cardPointParts(card, challenge, turn, opponents).reduce((n, p) => n + p.points, 0));
      assert.match(preview.text, /Power guaranteed/);
    }
  }
}
for (const power of [0, 10]) {
  const preview = cardPointPreview({ ...base, power }, { ...ranked, powers: [0, 5, 10] }, 1);
  assert.equal(preview.guaranteed, 3);
  assert.equal(preview.powerGuaranteed, 0, 'Exact Power objectives must not count the bonus twice');
}
for (const isRanked of [false, true]) {
  for (let i = 0; i < 100; i++) {
    const schedule = practiceChallenges(isRanked);
    assert.equal(schedule.length, 6);
    assert(schedule.some(ch => ch.rank === 'Range'));
    assert(schedule.some(ch => ch.biomes?.length === 2));
    for (const ch of schedule) {
      assert.equal(!!ch.category, isRanked);
      if (ch.rank === 'Range') {
        assert.equal(new Set(ch.powers).size, 3);
        assert(ch.powers?.every(n => n >= 0 && n <= 10));
      }
    }
  }
}
console.log('Arena scoring: element, conditional Power, tied Power, Mythic, category, final double and placements passed.');
