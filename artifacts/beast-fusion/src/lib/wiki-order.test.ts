import assert from 'node:assert/strict';
import test from 'node:test';
import { sortWikiCategories, sortWikiEntries } from './wiki-order';

test('Wiki entries sort alphabetically by name without mutating their source', () => {
  const entries = [{ name: 'Trophies' }, { name: 'coins' }, { name: 'Food' }];
  assert.deepEqual(sortWikiEntries(entries).map((entry) => entry.name), ['coins', 'Food', 'Trophies']);
  assert.deepEqual(entries.map((entry) => entry.name), ['Trophies', 'coins', 'Food']);
});

test('Wiki categories sort alphabetically by visible label', () => {
  const categories = [{ label: 'XP & levels' }, { label: 'Cards & crates' }, { label: 'Resources' }];
  assert.deepEqual(sortWikiCategories(categories).map((category) => category.label), [
    'Cards & crates',
    'Resources',
    'XP & levels',
  ]);
});
