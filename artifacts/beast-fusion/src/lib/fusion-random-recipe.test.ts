import assert from 'node:assert/strict';
import test from 'node:test';
import { findRandomUndiscoveredRecipe } from './fusion-random-recipe';

test('random recipe search returns only a recipe reported as undiscovered', async () => {
  const checked: string[][] = [];
  const result = await findRandomUndiscoveredRecipe(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
    2,
    async ids => {
      checked.push(ids);
      return { exists: [...ids].sort().join(':') !== 'a:c' };
    },
  );

  assert.deepEqual(new Set(result), new Set(['a', 'c']));
  assert.ok(checked.length > 0);
  assert.ok(checked.every(ids => ids.length === 2 && new Set(ids).size === 2));
});

test('random recipe search returns null when every available recipe is discovered', async () => {
  let checks = 0;
  const result = await findRandomUndiscoveredRecipe(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    3,
    async () => { checks += 1; return { exists: true }; },
  );

  assert.equal(result, null);
  assert.equal(checks, 1);
});

test('small ingredient pools are fully checked rather than randomly skipping a rare new recipe', async () => {
  const checkedKeys = new Set<string>();
  const result = await findRandomUndiscoveredRecipe(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    2,
    async ids => {
      checkedKeys.add([...ids].sort().join(':'));
      return { exists: [...ids].sort().join(':') !== 'b:c' };
    },
  );

  assert.deepEqual(new Set(result), new Set(['b', 'c']));
  assert.deepEqual(checkedKeys, new Set(['a:b', 'a:c', 'b:c']));
});

test('distinct-element pair search only checks cards with different primary elements', async () => {
  const elementById: Record<string, string> = { a: 'Air', b: 'Air', c: 'Earth', d: 'Water' };
  const checked: string[][] = [];
  const result = await findRandomUndiscoveredRecipe(
    Object.entries(elementById).map(([id, element]) => ({ id, element })),
    2,
    async ids => {
      checked.push(ids);
      return { exists: false };
    },
    true,
  );

  assert.ok(result);
  assert.equal(new Set(result.map(id => elementById[id])).size, 2);
  assert.ok(checked.every(ids => new Set(ids.map(id => elementById[id])).size === 2));
});

test('distinct-element trio search only checks three different primary elements', async () => {
  const elementById: Record<string, string> = { a: 'Air', b: 'Air', c: 'Earth', d: 'Water' };
  const checked: string[][] = [];
  const result = await findRandomUndiscoveredRecipe(
    Object.entries(elementById).map(([id, element]) => ({ id, element })),
    3,
    async ids => {
      checked.push(ids);
      return { exists: false };
    },
    true,
  );

  assert.ok(result);
  assert.equal(new Set(result.map(id => elementById[id])).size, 3);
  assert.ok(checked.every(ids => new Set(ids.map(id => elementById[id])).size === 3));
});

test('distinct-element searches return unavailable without checking when too few elements exist', async () => {
  let checks = 0;
  const result = await findRandomUndiscoveredRecipe(
    [{ id: 'a', element: 'Air' }, { id: 'b', element: 'Air' }, { id: 'c', element: 'Earth' }],
    3,
    async () => { checks += 1; return { exists: false }; },
    true,
  );

  assert.equal(result, null);
  assert.equal(checks, 0);
});
