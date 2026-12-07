import test from 'node:test';
import assert from 'node:assert/strict';
import { compareAdminVariants } from './admin-variant-sort';

const variant = (id: string, art_uploaded_at: string | null, parent_name = id, image_path: string | null = 'catalog/art.png') =>
  ({ id, parent_name, label: 'Variant', image_path, art_uploaded_at });

test('newest artwork comes first regardless of animal name', () => {
  const rows = [variant('a', '2026-01-01T00:00:00Z'), variant('z', '2026-11-01T00:00:00Z')];
  assert.deepEqual(rows.sort((a, b) => compareAdminVariants(a, b, 'newest_art')).map(v => v.id), ['z', 'a']);
});

test('missing art, unknown dates and invalid dates sort after dated artwork', () => {
  const rows = [variant('a', null), variant('b', 'invalid'), variant('c', '2026-12-01', 'c', null), variant('z', '2026-01-01')];
  assert.deepEqual(rows.sort((a, b) => compareAdminVariants(a, b, 'newest_art')).map(v => v.id), ['z', 'a', 'b', 'c']);
});

test('matching artwork dates have a stable alphabetical and ID tiebreak', () => {
  const rows = [variant('b', '2026-01-01', 'Same'), variant('a', '2026-01-01', 'Same')];
  assert.deepEqual(rows.sort((a, b) => compareAdminVariants(a, b, 'newest_art')).map(v => v.id), ['a', 'b']);
});

test('the existing alphabetical option ignores artwork age', () => {
  assert.ok(compareAdminVariants(variant('a', '2025-01-01'), variant('z', '2026-01-01'), 'name') < 0);
});
