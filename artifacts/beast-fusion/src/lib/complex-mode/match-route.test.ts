import assert from 'node:assert/strict';
import { test } from 'node:test';
import { complexMatchRouteIntent, isRequestedRogueliteMatch, usesOfflineComplexBotSession } from './match-route';

test('Complex Mode route intent reads an explicit Roguelite match ID', () => {
  assert.deepEqual(
    complexMatchRouteIntent('?match=rogue-match-123&mode=roguelite'),
    { matchId: 'rogue-match-123', expectsRoguelite: true },
  );
});

test('normal Complex Mode routes do not claim Roguelite matches', () => {
  assert.deepEqual(
    complexMatchRouteIntent('?match=regular-match-456'),
    { matchId: 'regular-match-456', expectsRoguelite: false },
  );
});

test('Roguelite launch rejects a stale, mismatched, or ordinary Complex Mode match', () => {
  assert.equal(isRequestedRogueliteMatch('wanted', { match: { id: 'stale' }, roguelite: {} }), false);
  assert.equal(isRequestedRogueliteMatch('wanted', { match: { id: 'wanted' }, roguelite: null }), false);
  assert.equal(isRequestedRogueliteMatch('wanted', { match: { id: 'wanted' }, roguelite: { level: 1 } }), true);
});

test('only ordinary Complex Mode bot matches use local offline sessions', () => {
  assert.equal(usesOfflineComplexBotSession({ guest_is_bot: true }, null), true);
  assert.equal(usesOfflineComplexBotSession({ guest_is_bot: true }, { level: 1 }), false);
  assert.equal(usesOfflineComplexBotSession({ guest_is_bot: false }, null), false);
});
