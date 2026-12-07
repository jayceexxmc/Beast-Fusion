import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readDefaultBottomPreference,
  readDefaultOnPreference,
  readDefaultSkipAllPreference,
} from './crate-display-preference';

test('crate display preferences default on but preserve an explicit opt-out', () => {
  assert.equal(readDefaultOnPreference(null), true);
  assert.equal(readDefaultOnPreference('true'), true);
  assert.equal(readDefaultOnPreference('false'), false);
});

test('reward summary defaults to the bottom unless a player chose the top', () => {
  assert.equal(readDefaultBottomPreference(null), false);
  assert.equal(readDefaultBottomPreference('false'), false);
  assert.equal(readDefaultBottomPreference('true'), true);
});

test('skip-all-reveals defaults on but preserves an explicit opt-out', () => {
  assert.equal(readDefaultSkipAllPreference(null), true);
  assert.equal(readDefaultSkipAllPreference('true'), true);
  assert.equal(readDefaultSkipAllPreference('false'), false);
});
