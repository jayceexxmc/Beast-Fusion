import assert from 'node:assert/strict';
import test from 'node:test';
import {
  combineTrophyWarsActionNotices,
  forestBearAttackAnnouncementParts,
  trophyWarsEventActorSide,
  updateTrophyWarsActionNotices,
  type TrophyWarsActionNotices,
} from './trophy-wars-announcements';
import type { TrophyWarsPiece } from './trophy-wars-engine';

const pieces = [
  { id: 'player-piece', side: 'south' },
  { id: 'opponent-piece', side: 'north' },
] as TrophyWarsPiece[];

test('Grizzly Bear board announcements show a hit, damage, and knockout', () => {
  const parts = forestBearAttackAnnouncementParts({
    targetId: 'polar-bear',
    targetName: 'Polar Bear',
    outcome: 'hit',
    damage: 1,
    knockedOut: true,
  });

  assert.equal(parts.map((part) => part.text).join(''), 'Grizzly Bear hit Polar Bear for 1 damage and knocked it out.');
  assert.equal(parts.find((part) => part.pieceId)?.pieceId, 'polar-bear');
});

test('Grizzly Bear board announcements identify misses without damage text', () => {
  const parts = forestBearAttackAnnouncementParts({
    targetName: 'Polar Bear',
    outcome: 'miss',
    damage: 0,
  });

  assert.equal(parts.map((part) => part.text).join(''), 'Grizzly Bear missed Polar Bear.');
});

test('action announcements retain the latest known action from both sides', () => {
  let notices: TrophyWarsActionNotices = { north: null, south: null };
  notices = updateTrophyWarsActionNotices(notices, {
    id: 'south-1',
    side: 'south',
    text: 'Your Lynx moved.',
  });
  notices = updateTrophyWarsActionNotices(notices, {
    id: 'north-1',
    side: 'north',
    text: 'Opponent deployed a Wolf.',
  });

  const combined = combineTrophyWarsActionNotices(notices);
  assert.equal(combined?.actions.length, 2);
  assert.equal(combined?.text, 'Your side: Your Lynx moved.\nOpponent: Opponent deployed a Wolf.');
});

test('player action attribution ignores environmental attacks', () => {
  assert.equal(trophyWarsEventActorSide({ kind: 'move', piece_id: 'player-piece' }, pieces), 'south');
  assert.equal(trophyWarsEventActorSide({ kind: 'forest_bear_attack', target_id: 'player-piece' }, pieces), null);
});
