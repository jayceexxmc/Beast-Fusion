import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONNECT_FOUR_REWARDS,
  createConnectFour,
  dropConnectFourPiece,
} from '@workspace/game-engines/connect-four';
import {
  advanceOfflineConnectFour,
  createOfflineConnectFourGame,
} from './offline-connect-four-engine';

test('offline Connect Four saves both the player move and local bot response', () => {
  const initial = createOfflineConnectFourGame('easy', 123);
  const next = advanceOfflineConnectFour(initial, 3);
  assert.equal(next.outcome, 'playing');
  assert.equal(next.position.move_history?.length, 2);
  assert.equal(next.position.move_history?.[0]?.seat, 1);
  assert.equal(next.position.move_history?.[1]?.seat, 2);
});

test('offline Connect Four stops immediately when the player wins', () => {
  let position = createConnectFour(1, 2, 7);
  for (const [column, seat] of [[0, 1], [6, 2], [1, 1], [6, 2], [2, 1], [5, 2]] as const) {
    position = dropConnectFourPiece(position, column, seat).position;
  }
  const game = { difficulty: 'normal' as const, position, outcome: 'playing' as const };
  const won = advanceOfflineConnectFour(game, 3);
  assert.equal(won.outcome, 'win');
  assert.equal(won.position.move_history?.at(-1)?.seat, 1);
  assert.equal(CONNECT_FOUR_REWARDS.normal.win.xp, 100);
});

test('offline Connect Four rejects a full column without changing the game', () => {
  const initial = createOfflineConnectFourGame('easy', 8);
  let position = initial.position;
  for (let row = 0; row < 6; row += 1) {
    position = dropConnectFourPiece(position, 0, row % 2 ? 2 : 1).position;
  }
  const game = { ...initial, position };
  assert.throws(() => advanceOfflineConnectFour(game, 0), /still has room/i);
  assert.equal(game.position.move_history?.length, 6);
});
