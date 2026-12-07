import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPLEX_ABILITIES } from './rules';
import { complexAbilityMatchesQuery } from './ability-search';

test('ability search finds Berserk from wording in its description', () => {
  const berserk = COMPLEX_ABILITIES.find((ability) => ability.id === 'berserk');
  assert.ok(berserk);
  assert.match(berserk.description.toLowerCase(), /destroyed/);
  assert.equal(complexAbilityMatchesQuery(berserk, 'destroy'), true);
});

test('ability search matches names and all words across the ability text', () => {
  const berserk = COMPLEX_ABILITIES.find((ability) => ability.id === 'berserk');
  assert.ok(berserk);
  assert.equal(complexAbilityMatchesQuery(berserk, 'BERSERK'), true);
  assert.equal(complexAbilityMatchesQuery(berserk, 'allied destroyed'), true);
  assert.equal(complexAbilityMatchesQuery(berserk, 'unrelated wording'), false);
  assert.equal(complexAbilityMatchesQuery(berserk, '   '), true);
});
