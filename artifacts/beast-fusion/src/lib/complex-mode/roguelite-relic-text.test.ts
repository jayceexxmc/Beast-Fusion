import assert from 'node:assert/strict';
import test from 'node:test';
import { ROGUELITE_CURSED_RELICS, ROGUELITE_PLAYER_RELICS } from '../roguelite-wiki-reference';

test('Rogue Run relic text identifies the player-owned cards clearly', () => {
  const relics = [...ROGUELITE_PLAYER_RELICS, ...ROGUELITE_CURSED_RELICS];
  for (const [name, description] of relics) {
    assert.doesNotMatch(description, /\ballied cards\b/i, `${name} still uses ambiguous plural wording`);
  }

  assert.equal(
    ROGUELITE_PLAYER_RELICS.find(([name]) => name === 'Elemental Bond')?.[1],
    'Your cards that share an element with at least two other cards you own in the same lane gain +1 Power.',
  );
  assert.match(
    ROGUELITE_CURSED_RELICS.find(([name]) => name === 'Blood Tax')?.[1] ?? '',
    /one of your cards is destroyed, all your remaining cards lose 1 Power/,
  );
});
