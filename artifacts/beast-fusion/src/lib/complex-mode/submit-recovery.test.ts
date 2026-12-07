import assert from 'node:assert/strict';
import test from 'node:test';
import { submittedTurnIsVisible } from './submit-recovery';

const before = {
  match: { id: 'match-1', status: 'planning', version: 4 },
  state: { phase: 'planning', turn: 6, self: { locked: false } },
};

test('recognizes a locked turn after a rejected submit response', () => {
  assert.equal(submittedTurnIsVisible(before, {
    match: { id: 'match-1', status: 'planning', version: 5 },
    state: { phase: 'planning', turn: 6, self: { locked: true } },
  }), true);
});

test('recognizes a turn that advanced while the submit response failed', () => {
  assert.equal(submittedTurnIsVisible(before, {
    match: { id: 'match-1', status: 'planning', version: 6 },
    state: { phase: 'planning', turn: 7, self: { locked: false } },
  }), true);
});

test('recognizes completed Rogue Run matches only after rewards load', () => {
  const latest = {
    match: { id: 'match-1', status: 'complete', version: 5 },
    state: { phase: 'complete', turn: 7, self: { locked: false } },
  };
  assert.equal(submittedTurnIsVisible(before, { ...latest, roguelite: { rpSummary: { total_rp: 1 } } }), true);
  assert.equal(submittedTurnIsVisible(before, { ...latest, roguelite: { rpSummaryError: true } }), false);
  assert.equal(submittedTurnIsVisible(before, { ...latest, roguelite: {} }), false);
});

test('does not treat another match, unchanged state, or an unlocked plan as success', () => {
  assert.equal(submittedTurnIsVisible(before, {
    match: { id: 'match-2', status: 'planning', version: 5 },
    state: { phase: 'planning', turn: 6, self: { locked: true } },
  }), false);
  assert.equal(submittedTurnIsVisible(before, {
    match: { id: 'match-1', status: 'planning', version: 5 },
    state: { phase: 'planning', turn: 6, self: { locked: false } },
  }), false);
});
