import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileGladiatorSelection } from './gladiator-pit-selection';

const fighters = ['first', 'second'];

test('a new fight requires an explicit fighter selection', () => {
  assert.deepEqual(reconcileGladiatorSelection({
    previousFightId: 'old-fight',
    previousFighterIdentity: 'first',
    nextFightId: 'new-fight',
    fighterIdentities: fighters,
  }), { fightId: 'new-fight', fighterIdentity: '' });
});

test('selection survives state refreshes for the same fight', () => {
  assert.deepEqual(reconcileGladiatorSelection({
    previousFightId: 'fight',
    previousFighterIdentity: 'second',
    nextFightId: 'fight',
    fighterIdentities: fighters,
  }), { fightId: 'fight', fighterIdentity: 'second' });
});

test('a recorded bet remains highlighted and stale selections are cleared', () => {
  assert.deepEqual(reconcileGladiatorSelection({
    previousFightId: 'fight',
    previousFighterIdentity: 'first',
    nextFightId: 'fight',
    fighterIdentities: fighters,
    betFighterIdentity: 'second',
  }), { fightId: 'fight', fighterIdentity: 'second' });
  assert.deepEqual(reconcileGladiatorSelection({
    previousFightId: 'fight',
    previousFighterIdentity: 'missing',
    nextFightId: 'fight',
    fighterIdentities: fighters,
  }), { fightId: 'fight', fighterIdentity: '' });
});
