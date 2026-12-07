import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import { dailySpinnerCardAbility } from './daily-spinner-ability';

test('Daily Spinner resolves an awarded card ability name and description', () => {
  const expected = ALL_COMPLEX_ABILITIES[0];
  assert.deepEqual(dailySpinnerCardAbility(expected.id), {
    name: expected.name,
    description: expected.description,
  });
});

test('Daily Spinner omits missing or unknown ability details', () => {
  assert.equal(dailySpinnerCardAbility(null), null);
  assert.equal(dailySpinnerCardAbility(undefined), null);
  assert.equal(dailySpinnerCardAbility('not-a-real-ability'), null);
});
