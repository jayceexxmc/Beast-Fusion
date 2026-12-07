import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isWeeklyMinigame,
  weeklyBoardHref,
  weeklyBoardInfo,
  weeklyBoardKey,
  weeklyBoardOptions,
} from './minigame-weekly-config';

test('difficulty boards use distinct keys and labels', () => {
  assert.equal(weeklyBoardKey('chess', 'easy'), 'chess_easy');
  assert.equal(weeklyBoardKey('chess', 'hard'), 'chess_hard');
  assert.equal(weeklyBoardInfo('checkers_normal')?.name, 'Checkers · Normal');
  assert.equal(weeklyBoardInfo('beastdoku_easiest')?.name, 'Beastdoku · Easiest');
  assert.deepEqual(weeklyBoardOptions('beastdoku').map(option => option.value), ['easiest', 'easy', 'normal', 'combined']);
});

test('Connect Four separates each bot difficulty from multiplayer wins', () => {
  assert.equal(weeklyBoardKey('connect_four', 'easy'), 'connect_four_easy');
  assert.equal(weeklyBoardKey('connect_four', 'online'), 'connect_four_online');
  assert.equal(weeklyBoardInfo('connect_four_online')?.name, 'Connect Four · Multiplayer');
  assert.match(weeklyBoardInfo('connect_four_hard')?.rule ?? '', /Hard bot/);
});

test('Chess and Checkers keep separate multiplayer boards alongside solo difficulty boards', () => {
  for (const game of ['chess', 'checkers'] as const) {
    assert.deepEqual(weeklyBoardOptions(game).map(option => option.value), ['easy', 'normal', 'hard', 'online', 'combined']);
    assert.equal(weeklyBoardKey(game, 'online'), `${game}_online`);
    const board = weeklyBoardInfo(`${game}_online`);
    assert.equal(board?.name, `${game === 'chess' ? 'Chess' : 'Checkers'} · Multiplayer`);
    assert.match(board?.rule ?? '', /player-versus-player/);
    assert.equal(weeklyBoardHref(game, 'online'), `/minigames/leaderboard/${game}?difficulty=online`);
  }
});

test('combined historical boards remain accessible without accepting new results', () => {
  const board = weeklyBoardInfo(weeklyBoardKey('chess', 'combined'));
  assert.equal(board?.archivedCombined, true);
  assert.match(board?.rule ?? '', /before difficulty boards were separated/);
  assert.equal(isWeeklyMinigame('chess'), true);
  assert.equal(isWeeklyMinigame('chess_easy'), true);
  assert.equal(isWeeklyMinigame('chess_impossible'), false);
});

test('board links retain the chosen week and difficulty', () => {
  assert.equal(
    weeklyBoardHref('checkers', 'hard', '2026-10-19'),
    '/minigames/leaderboard/checkers?difficulty=hard&week=2026-10-19',
  );
  assert.equal(
    weeklyBoardHref('blackjack'),
    '/minigames/leaderboard/blackjack',
  );
});
