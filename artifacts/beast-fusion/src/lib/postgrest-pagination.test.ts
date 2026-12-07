import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchAllPostgrestPages } from './postgrest-pagination';

test('reads every page without omitting rows beyond the default API limit', async () => {
  const source = Array.from({ length: 2_347 }, (_, id) => id);
  const ranges: [number, number][] = [];
  const rows = await fetchAllPostgrestPages(async (from, to) => {
    ranges.push([from, to]);
    return source.slice(from, to + 1);
  }, 500);

  assert.deepEqual(rows, source);
  assert.deepEqual(ranges, [[0, 499], [500, 999], [1000, 1499], [1500, 1999], [2000, 2499]]);
});

test('handles an exact page boundary and rejects invalid page sizes', async () => {
  let reads = 0;
  const rows = await fetchAllPostgrestPages(async (from, to) => {
    reads++;
    return [0, 1, 2, 3].slice(from, to + 1);
  }, 4);
  assert.deepEqual(rows, [0, 1, 2, 3]);
  assert.equal(reads, 2);
  await assert.rejects(() => fetchAllPostgrestPages(async () => [], 0), RangeError);
});
