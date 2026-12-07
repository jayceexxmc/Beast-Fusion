import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPLEX_LANE_FACTORS } from './rules';
import { COMPLEX_LANE_ACCENTS } from './lane-themes';

test('every Complex Mode lane factor has its own accent color', () => {
  const factorIds = COMPLEX_LANE_FACTORS.map((factor) => factor.id);
  const accents = Object.entries(COMPLEX_LANE_ACCENTS);
  assert.deepEqual(accents.map(([factorId]) => factorId).sort(), [...factorIds].sort());
  assert.equal(new Set(accents.map(([, color]) => color.toLowerCase())).size, factorIds.length);
});
