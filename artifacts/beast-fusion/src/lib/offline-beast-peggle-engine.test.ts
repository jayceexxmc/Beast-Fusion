import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOfflineBeastPeggleLevel,
  resolveOfflineBeastPeggleShot,
} from './offline-beast-peggle-engine';

test('offline Peggle creates a complete 25-objective local board with no card target', () => {
  const level = createOfflineBeastPeggleLevel({
    id: 'peg-level-1',
    runId: 'peg-run-1',
    seed: 'connected-bricks-v3:peg-seed-1',
    levelNumber: 1,
    streak: 0,
    runScore: 0,
    powerup: 'marker',
    cardTarget: null,
    now: '2026-12-08T12:00:00.000Z',
  });
  assert.equal(level.orange_total, 25);
  assert.equal(level.orange_remaining, 25);
  assert.equal(level.max_balls, 10);
  assert.equal(level.balls_remaining, 10);
  assert.equal(level.status, 'active');
  assert.equal(level.pegs.filter((peg) => peg.kind === 'orange').length, 25);
  assert.equal(level.pegs.some((peg) => peg.kind === 'card'), false);
});

test('offline Peggle adds one objective per five consecutive wins, capped at 76', () => {
  const fiveWinLevel = createOfflineBeastPeggleLevel({
    id: 'peg-level-6',
    runId: 'peg-run-1',
    seed: 'connected-bricks-v3:peg-seed-6',
    levelNumber: 6,
    streak: 5,
    runScore: 5_000,
    powerup: 'cannon',
    cardTarget: null,
  });
  const cappedLevel = createOfflineBeastPeggleLevel({
    id: 'peg-level-max',
    runId: 'peg-run-1',
    seed: 'connected-bricks-v3:peg-seed-max',
    levelNumber: 256,
    streak: 1_000,
    runScore: 200_000,
    powerup: 'savior',
    cardTarget: null,
  });
  assert.equal(fiveWinLevel.orange_total, 26);
  assert.equal(cappedLevel.orange_total, 76);
});

test('offline Peggle resolves a deterministic shot and keeps the saved board immutable', () => {
  const level = createOfflineBeastPeggleLevel({
    id: 'peg-level-shot',
    runId: 'peg-run-shot',
    seed: 'connected-bricks-v3:peg-shot-seed',
    levelNumber: 1,
    streak: 0,
    runScore: 0,
    powerup: 'marker',
    cardTarget: null,
    now: '2026-12-08T12:00:00.000Z',
  });
  const first = resolveOfflineBeastPeggleShot(level, 0.21, '2026-12-08T12:00:01.000Z');
  const replay = resolveOfflineBeastPeggleShot(level, 0.21, '2026-12-08T12:00:01.000Z');
  assert.deepEqual(first.shot, replay.shot);
  assert.deepEqual(first.level, replay.level);
  assert.equal(level.balls_remaining, 10);
  assert.equal(first.level.balls_remaining, first.shot.balls_remaining);
  assert.equal(first.level.score, first.shot.score_delta);
  assert.equal(first.level.shot_count, 1);
  assert.equal(
    first.level.pegs.filter((peg) => peg.kind === 'orange' && !peg.cleared).length,
    first.level.orange_remaining,
  );
});

test('offline Peggle rejects a shot after a run has ended or at an invalid angle', () => {
  const level = createOfflineBeastPeggleLevel({
    id: 'peg-level-invalid',
    runId: 'peg-run-invalid',
    seed: 'connected-bricks-v3:peg-invalid-seed',
    levelNumber: 1,
    streak: 0,
    runScore: 0,
    powerup: 'marker',
    cardTarget: null,
  });
  assert.throws(() => resolveOfflineBeastPeggleShot(level, 1.21), /valid launch angle/);
  assert.throws(() => resolveOfflineBeastPeggleShot({ ...level, status: 'lost' }, 0), /cannot launch/);
});
