import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardRecord } from './beast-db';
import { filterAndSortCollectionCards, type CollectionCardFilters } from './collection-card-query';

const card = (id: string, overrides: Partial<CardRecord> = {}) => ({
  id,
  owner_id: 'owner',
  name: id,
  image_path: null,
  element: 'Air',
  power: 1,
  category: 'Animal',
  description: '',
  recipe: null,
  copies: 1,
  crop_x: 50,
  crop_y: 50,
  created_at: '2026-01-01T00:00:00.000Z',
  rarity: 'common',
  species: id,
  art_seed: 1,
  ...overrides,
}) satisfies CardRecord;

const filters: CollectionCardFilters = {
  search: '',
  element: 'All',
  category: 'All',
  rarity: 'All',
  finish: 'All',
  origin: 'all',
  fusionArt: 'all',
  sort: 'newest',
};

test('Collection filters compose before sorting and pagination', () => {
  const cards = [
    card('Water Fakimal', { element: 'Water', category: 'Fakimal', rarity: 'rare' }),
    card('Air animal', { element: 'Air' }),
    card('Rare Air Fakimal', { element: 'Air', category: 'Fakimal', rarity: 'rare', is_golden: true }),
  ];

  assert.deepEqual(filterAndSortCollectionCards(cards, {
    ...filters,
    search: 'rare',
    element: 'Air',
    category: 'Fakimal',
    rarity: 'rare',
    finish: 'golden',
    sort: 'name',
  }).map(item => item.id), ['Rare Air Fakimal']);
});

test('all Collection sort options apply the same order to showcase cards', () => {
  const cards = [
    card('Z', { name: 'Z', element: 'Water', power: 2, rarity: 'common', created_at: '2026-03-01T00:00:00.000Z' }),
    card('A', {
      name: 'A', element: 'Earth', power: 8, rarity: 'rare', complex_ability_id: 'pack', created_at: '2026-01-01T00:00:00.000Z',
      graded_copies: [{ id: 'grade-a', card_id: 'A', grade: 10, grade_status: 'graded', result_due_at: null, pending_regrade: false, regrade_count: 0, created_at: '2026-01-01T00:00:00.000Z', in_trade: false }],
    }),
    card('B', {
      name: 'B', element: 'Air', power: 5, rarity: 'epic', created_at: '2026-02-01T00:00:00.000Z',
      graded_copies: [{ id: 'grade-b', card_id: 'B', grade: 5, grade_status: 'graded', result_due_at: null, pending_regrade: false, regrade_count: 0, created_at: '2026-02-01T00:00:00.000Z', in_trade: false }],
    }),
  ];

  const idsBySort = (sort: CollectionCardFilters['sort']) =>
    filterAndSortCollectionCards(cards, { ...filters, sort }).map(item => item.id);

  assert.deepEqual(idsBySort('name'), ['A', 'B', 'Z']);
  assert.deepEqual(idsBySort('ability'), ['A', 'B', 'Z']);
  assert.deepEqual(idsBySort('power'), ['A', 'B', 'Z']);
  assert.deepEqual(idsBySort('element'), ['B', 'A', 'Z']);
  assert.deepEqual(idsBySort('rarity'), ['B', 'A', 'Z']);
  assert.deepEqual(idsBySort('grade'), ['A', 'B', 'Z']);
  assert.deepEqual(idsBySort('newest'), ['Z', 'B', 'A']);
  assert.deepEqual(idsBySort('oldest'), ['A', 'B', 'Z']);
});
