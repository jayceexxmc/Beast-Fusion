import test from 'node:test';
import assert from 'node:assert/strict';
import { claimFakimalJackpotCelebration } from './fakimal-jackpot-event';

test('a confirmed jackpot celebrates once, not again on retry', () => {
  assert.equal(claimFakimalJackpotCelebration('player', 'new-receipt', null), true);
  assert.equal(claimFakimalJackpotCelebration('player', 'new-receipt', null), false);
});

test('a previously consumed session receipt does not celebrate on remount', () => {
  const saved = { getItem: () => '1', setItem: () => assert.fail('Should not write a consumed event') };
  assert.equal(claimFakimalJackpotCelebration('player', 'saved-receipt', saved), false);
});

test('receipt markers persist before any effects start', () => {
  let key = '';
  const saved = { getItem: () => null, setItem: (name: string, value: string) => { key = name; assert.equal(value, '1'); } };
  assert.equal(claimFakimalJackpotCelebration('player', 'persisted-receipt', saved), true);
  assert.match(key, /player:persisted-receipt$/);
});

test('storage failures still deduplicate within the mounted app', () => {
  const unavailable = { getItem: () => { throw new Error('blocked'); }, setItem: () => {} };
  assert.equal(claimFakimalJackpotCelebration('player', 'blocked-storage', unavailable), true);
  assert.equal(claimFakimalJackpotCelebration('player', 'blocked-storage', unavailable), false);
});

test('receipt identities remain isolated between accounts', () => {
  assert.equal(claimFakimalJackpotCelebration('first-player', 'shared-request', null), true);
  assert.equal(claimFakimalJackpotCelebration('second-player', 'shared-request', null), true);
});
