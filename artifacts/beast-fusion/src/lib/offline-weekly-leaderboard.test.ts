import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceOfflineQuizWeeklyBoard,
  createOfflineQuizWeeklyBoard,
  isOfflineQuizWeeklyBoard,
  markOfflineQuizBoardRewardClaimed,
  offlineEasternWeekStart,
  offlineQuizBoardReward,
  offlineQuizBoardSlot,
  offlineWeeklyGameBoardReward,
  rankOfflineQuizBoard,
  recordOfflineWeeklyBoardWin,
  recordOfflineQuizWeeklyScore,
} from './offline-weekly-leaderboard';

test('offline quiz leaderboard weeks use the Eastern Monday calendar across DST', () => {
  assert.equal(offlineEasternWeekStart(new Date('2026-03-08T16:00:00.000Z')), '2026-03-02');
  assert.equal(offlineEasternWeekStart(new Date('2026-03-09T03:30:00.000Z')), '2026-03-02');
  assert.equal(offlineEasternWeekStart(new Date('2026-03-09T04:30:00.000Z')), '2026-03-09');
  assert.equal(offlineEasternWeekStart(new Date('2026-03-09T05:30:00.000Z')), '2026-03-09');
  assert.equal(offlineQuizBoardSlot(new Date('2026-03-09T05:30:00.000Z'), '2026-03-09'), 1);
});

test('a local weekly board creates explicit simulated opponents and stable scores', () => {
  const board = createOfflineQuizWeeklyBoard('2026-12-07', new Date('2026-12-07T15:00:00.000Z'));
  const same = createOfflineQuizWeeklyBoard('2026-12-07', new Date('2026-12-07T15:00:00.000Z'));
  assert.equal(board.bots.length, 100);
  assert.deepEqual(board.bots, same.bots);
  assert.equal(new Set(board.bots.map((bot) => bot.id)).size, 100);
  assert.ok(board.bots.every((bot) => bot.name.length > 0 && bot.score >= 0 && bot.score <= 50));
  assert.equal(isOfflineQuizWeeklyBoard(board), true);
});

test('bot scores progress over the week while a local player can improve their weekly score', () => {
  const monday = new Date('2026-12-07T14:00:00.000Z');
  const initial = advanceOfflineQuizWeeklyBoard(null, monday);
  const midweek = advanceOfflineQuizWeeklyBoard(initial, new Date('2026-12-10T18:00:00.000Z'));
  assert.ok(midweek.lastSimulatedSlot > initial.lastSimulatedSlot);
  assert.notDeepEqual(midweek.bots, initial.bots);

  const scored = recordOfflineQuizWeeklyScore(midweek, '2026-12-07', 18, new Date('2026-12-10T18:00:00.000Z'));
  assert.equal(scored.playerScore, 18);
  assert.equal(recordOfflineQuizWeeklyScore(scored, '2026-12-07', 12).playerScore, 18);
  assert.equal(recordOfflineQuizWeeklyScore(scored, '2026-12-07', 125).playerScore, 125);
  assert.equal(recordOfflineQuizWeeklyScore(scored, '2026-11-30', 50), scored);
  assert.equal(rankOfflineQuizBoard(scored).some((entry) => !entry.simulated && entry.score === 18), true);
});

test('difficulty-specific game boards simulate rivals and count only local wins', () => {
  const monday = new Date('2026-12-07T14:00:00.000Z');
  const initial = advanceOfflineQuizWeeklyBoard(null, monday, 'chess_easy');
  const otherBoard = advanceOfflineQuizWeeklyBoard(null, monday, 'chess_hard');
  assert.equal(initial.boardKey, 'chess_easy');
  assert.equal(initial.bots.length, 100);
  assert.notDeepEqual(initial.bots, otherBoard.bots);
  const next = recordOfflineWeeklyBoardWin(initial, new Date('2026-12-07T15:00:00.000Z'));
  assert.equal(next.playerScore, 1);
  assert.equal(rankOfflineQuizBoard(next).some((entry) => !entry.simulated && entry.score === 1), true);
  assert.deepEqual(offlineWeeklyGameBoardReward(1, 1, 'chess_easy'), {
    coins: 20_000, mythics: 3, blessedCrates: 0, unownedCards: 0,
  });
  assert.equal(isOfflineQuizWeeklyBoard(next), true);
});

test('Beastdoku keeps independent weekly win boards for its three stored difficulty tiers', () => {
  const now = new Date('2026-12-07T15:00:00.000Z');
  for (const key of ['beastdoku_easiest', 'beastdoku_easy', 'beastdoku_normal'] as const) {
    const board = advanceOfflineQuizWeeklyBoard(null, now, key);
    assert.equal(board.boardKey, key);
    assert.equal(board.playerScore, 0);
    assert.equal(board.bots.length, 100);
    assert.equal(isOfflineQuizWeeklyBoard(board), true);
    const scored = recordOfflineWeeklyBoardWin(board, now);
    assert.equal(scored.playerScore, 1);
    assert.deepEqual(offlineWeeklyGameBoardReward(1, 1, key), {
      coins: 20_000, mythics: 3, blessedCrates: 0, unownedCards: 0,
    });
  }
});

test('Beast Peggle tracks the highest level score among 100 simulated rivals without prizes', () => {
  const monday = new Date('2026-12-07T15:00:00.000Z');
  const initial = advanceOfflineQuizWeeklyBoard(null, monday, 'beast_peggle');
  assert.equal(initial.bots.length, 100);
  assert.ok(initial.bots.every((bot) => bot.score >= 0 && bot.score <= 50_000));
  const first = recordOfflineQuizWeeklyScore(initial, initial.weekStart, 24_000, monday);
  const lower = recordOfflineQuizWeeklyScore(first, first.weekStart, 19_000, monday);
  const higher = recordOfflineQuizWeeklyScore(lower, lower.weekStart, 35_000, monday);
  assert.equal(first.playerScore, 24_000);
  assert.equal(lower.playerScore, 24_000);
  assert.equal(higher.playerScore, 35_000);
  assert.equal(offlineWeeklyGameBoardReward(1, 35_000, 'beast_peggle'), null);
  assert.equal(isOfflineQuizWeeklyBoard(higher), true);
});

test('a new Eastern week finalizes the previous board and keeps the claim record', () => {
  const previous = recordOfflineQuizWeeklyScore(
    createOfflineQuizWeeklyBoard('2026-11-30', new Date('2026-12-06T20:00:00.000Z')),
    '2026-11-30',
    25,
    new Date('2026-12-06T20:00:00.000Z'),
  );
  const next = advanceOfflineQuizWeeklyBoard(previous, new Date('2026-12-07T06:30:00.000Z'));
  assert.equal(next.weekStart, '2026-12-07');
  assert.equal(next.history.length, 1);
  assert.equal(next.history[0]?.weekStart, '2026-11-30');
  assert.equal(next.history[0]?.score, 25);
  assert.ok(next.history[0]?.position);
  assert.equal(next.history[0]?.settledAt, '2026-12-07T06:00:00.000Z');
  const receipt = { coins: 20_000, mythics: 3 };
  const claimed = markOfflineQuizBoardRewardClaimed(next, '2026-11-30', receipt);
  assert.equal(claimed.history[0]?.claimed, true);
  assert.deepEqual(claimed.history[0]?.receipt, receipt);
});

test('Animal Art Quiz weekly prizes match the normal ladder and remove the player gate', () => {
  assert.deepEqual(offlineQuizBoardReward(1, 1), {
    coins: 20_000, mythics: 3, blessedCrates: 1, unownedCards: 0,
  });
  assert.deepEqual(offlineQuizBoardReward(10, 50), {
    coins: 11_000, mythics: 3, blessedCrates: 1, unownedCards: 0,
  });
  assert.deepEqual(offlineQuizBoardReward(11, 50), {
    coins: 10_000, mythics: 1, blessedCrates: 0, unownedCards: 0,
  });
  assert.deepEqual(offlineQuizBoardReward(100, 50), {
    coins: 10_000, mythics: 1, blessedCrates: 0, unownedCards: 0,
  });
  assert.deepEqual(offlineQuizBoardReward(101, 1), {
    coins: 5_000, mythics: 0, blessedCrates: 0, unownedCards: 1,
  });
  assert.equal(offlineQuizBoardReward(1, 0), null);
});

