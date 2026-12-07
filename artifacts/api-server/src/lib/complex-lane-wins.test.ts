import assert from 'node:assert/strict';
import test from 'node:test';
import { countLaneWinsForPlayer } from './complex-lane-wins';

test('counts wins from the per-player lane-total shape, including lowest-wins lanes', () => {
  const lanes = [
    { id: 'left', factor: 'highest_wins' },
    { id: 'middle', factor: 'highest_wins' },
    { id: 'right', factor: 'lowest_wins' },
  ];
  const totals = {
    'player-1': { left: 12, middle: 4, right: 3 },
    'player-2': { left: 8, middle: 9, right: 5 },
  };

  assert.equal(countLaneWinsForPlayer(lanes, totals, 'player-1', 'player-2'), 2);
  assert.equal(countLaneWinsForPlayer(lanes, totals, 'player-2', 'player-1'), 1);
});

test('does not count tied lanes or lanes absent from the turn totals', () => {
  assert.equal(countLaneWinsForPlayer(
    [{ id: 'left', factor: 'highest_wins' }, { id: 'middle', factor: 'lowest_wins' }],
    { 'player-1': { left: 4 }, 'player-2': { left: 4, middle: 0 } },
    'player-1',
    'player-2',
  ), 0);
});

test('an occupied side beats an empty side in Lowest Wins, while two empty sides tie', () => {
  const lanes = [{ id: 'left', factor: 'lowest_wins' }];
  const totals = {
    'player-1': { left: 16 },
    'player-2': { left: 0 },
  };
  const board = [{ ownerId: 'player-1', lane: 'left' }];

  assert.equal(countLaneWinsForPlayer(lanes, totals, 'player-1', 'player-2', board), 1);
  assert.equal(countLaneWinsForPlayer(lanes, totals, 'player-2', 'player-1', board), 0);
  assert.equal(countLaneWinsForPlayer(lanes, {
    'player-1': { left: 0 },
    'player-2': { left: 0 },
  }, 'player-1', 'player-2', []), 0);

  assert.equal(countLaneWinsForPlayer(lanes, {
    'player-1': { left: 4 },
    'player-2': { left: 8 },
  }, 'player-1', 'player-2', [
    { ownerId: 'player-1', lane: 'left' },
    { ownerId: 'player-2', lane: 'left' },
  ]), 1);
});

test('Stampede lane wins use card counts instead of Power totals', () => {
  const board = [
    { ownerId: 'player-1', lane: 'left' },
    { ownerId: 'player-1', lane: 'left' },
    { ownerId: 'player-2', lane: 'left' },
    { ownerId: 'player-2', lane: 'middle' },
    { ownerId: 'player-1', lane: 'middle', destroyed: true },
  ];
  const totals = {
    'player-1': { left: 1, middle: 100 },
    'player-2': { left: 100, middle: 1 },
  };

  assert.equal(countLaneWinsForPlayer([
    { id: 'left', factor: 'stampede' },
    { id: 'middle', factor: 'stampede' },
  ], totals, 'player-1', 'player-2', board), 1);
});
