import assert from 'node:assert/strict';
import test from 'node:test';
import type { MiniState } from '@workspace/game-engines';
import {
  BOARD_MOVE_TIMEOUT_MS, boardResignationDue, forfeitBoardRoom, initializeBoardRoom, playBoardRoom,
} from './minigame-board-engine';

function boardState(game: 'chess' | 'checkers'): MiniState {
  return initializeBoardRoom({
    game,
    step: 0,
    current_seat: 0,
    deadline: new Date(Date.now() + 60_000).toISOString(),
    players: [
      { seat: 0, name: 'Player A', is_bot: false, status: 'playing' },
      { seat: 1, name: 'Player B', is_bot: false, status: 'playing' },
    ],
    deck: [], discard: [], active_color: 'red', direction: 1, drawn_id: null,
    war_reveal: [], war_pot: 0, dealer: [], message: 'Ready.',
  } as unknown as MiniState);
}

test('Chess player rooms alternate seats and reject moves from the wrong seat', () => {
  const startedAt = Date.now();
  const initial = boardState('chess');
  assert.ok(Math.abs(Date.parse(initial.deadline) - startedAt - BOARD_MOVE_TIMEOUT_MS) < 1_000);
  assert.throws(() => playBoardRoom(initial, 1, { from: 'e7', to: 'e5' }), /other player/i);
  const afterWhite = playBoardRoom(initial, 0, { from: 'e2', to: 'e4' });
  assert.equal(afterWhite.step, 1);
  assert.equal(afterWhite.current_seat, 1);
  const afterBlack = playBoardRoom(afterWhite, 1, { from: 'e7', to: 'e5' });
  assert.equal(afterBlack.step, 2);
  assert.equal(afterBlack.current_seat, 0);
});

test('Chess and Checkers resign after three minutes without a move', () => {
  const now = Date.now();
  for (const game of ['chess', 'checkers'] as const) {
    const state = boardState(game);
    assert.equal(boardResignationDue(state, [
      { seat: 0, is_bot: false, last_seen_at: new Date(now).toISOString() },
      { seat: 1, is_bot: false, last_seen_at: new Date(now).toISOString() },
    ], now), null);
    const expired = { ...state, deadline: new Date(now - 1).toISOString() };
    assert.deepEqual(boardResignationDue(expired, [
      { seat: 0, is_bot: false, last_seen_at: new Date(now).toISOString() },
      { seat: 1, is_bot: false, last_seen_at: new Date(now).toISOString() },
    ], now), { seat: 0, cause: 'ran out of time' });
  }
});

test('A dropped player resigns after the room heartbeat expires, even when it is not their turn', () => {
  const now = Date.now();
  const state = boardState('checkers');
  assert.deepEqual(boardResignationDue(state, [
    { seat: 0, is_bot: false, last_seen_at: new Date(now).toISOString() },
    { seat: 1, is_bot: false, last_seen_at: new Date(now - 46_000).toISOString() },
  ], now), { seat: 1, cause: 'lost connection' });
});

test('Checkers player rooms accept a complete legal jump path and alternate turns', () => {
  const initial = boardState('checkers');
  const move = initial.checkers_position?.legal_moves[0];
  assert.ok(move);
  const afterMove = playBoardRoom(initial, 0, { path: move.path });
  assert.equal(afterMove.step, 1);
  assert.equal(afterMove.current_seat, 1);
  assert.throws(() => playBoardRoom(afterMove, 0, { path: afterMove.checkers_position!.legal_moves[0]!.path }), /other player/i);
});

test('A player who leaves a board room forfeits and awards the other player the win', () => {
  const result = forfeitBoardRoom(boardState('chess'), 0);
  assert.equal(result.results?.find(player => player.seat === 1)?.outcome, 'win');
  assert.equal(result.results?.find(player => player.seat === 1)?.coins, 20);
  assert.equal(result.results?.find(player => player.seat === 0)?.outcome, 'loss');
  assert.equal(result.results?.find(player => player.seat === 0)?.coins, 5);
  assert.match(result.message ?? '', /resigned/i);
});
