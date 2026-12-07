import assert from 'node:assert/strict';
import test from 'node:test';
import { sortTrophyWarsInventoryChoices, type TrophyWarsInventoryChoice } from './trophy-wars-sort';

const trophies = [
  { id: 'old', name: 'Old Trophy', created_at: '2024-01-01T00:00:00Z', acquired_at: '2026-03-01T00:00:00Z' },
  { id: 'new', name: 'New Trophy', created_at: '2025-01-01T00:00:00Z', acquired_at: '2025-09-01T00:00:00Z' },
  { id: 'middle', name: 'Middle Trophy', created_at: '2024-06-01T00:00:00Z', acquired_at: '2026-01-01T00:00:00Z' },
  { id: 'done', name: 'Completed Trophy', created_at: '2023-01-01T00:00:00Z', acquired_at: '2024-01-01T00:00:00Z' },
];

const choices: TrophyWarsInventoryChoice[] = [
  { trophy_id: 'old', form: 'standard', stockKey: 'old:standard', label: 'Old Trophy · Standard' },
  { trophy_id: 'new', form: 'standard', stockKey: 'new:standard', label: 'New Trophy · Standard' },
  { trophy_id: 'middle', form: 'monochrome', stockKey: 'middle:monochrome', label: 'Middle Trophy · Monochrome' },
  { trophy_id: 'middle', form: 'invaluable', stockKey: 'middle:invaluable', label: 'Middle Trophy · Invaluable' },
  { trophy_id: 'done', form: 'standard', stockKey: 'done:standard', label: 'Completed Trophy · Standard' },
];

const wins = [
  { trophy_id: 'old', wins: 19 },
  { trophy_id: 'new', wins: 3 },
  { trophy_id: 'middle', wins: 12 },
  { trophy_id: 'done', wins: 23 },
];

test('newest sort uses acquisition date rather than catalog creation date', () => {
  assert.deepEqual(
    sortTrophyWarsInventoryChoices(choices, trophies, wins, 'newest').map((choice) => choice.trophy_id),
    ['old', 'middle', 'middle', 'new', 'done'],
  );
});

test('wins sort puts trophies closest to the 20-win feat first', () => {
  assert.deepEqual(
    sortTrophyWarsInventoryChoices(choices, trophies, wins, 'wins').map((choice) => choice.trophy_id),
    ['old', 'middle', 'middle', 'new', 'done'],
  );
});

test('Monochrome sort groups Monochrome choices before other forms', () => {
  assert.equal(sortTrophyWarsInventoryChoices(choices, trophies, wins, 'monochrome')[0]?.form, 'monochrome');
});

test('Invaluable sort groups Invaluable choices before other forms', () => {
  assert.equal(sortTrophyWarsInventoryChoices(choices, trophies, wins, 'invaluable')[0]?.form, 'invaluable');
});
