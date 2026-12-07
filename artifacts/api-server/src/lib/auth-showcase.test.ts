import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleShowcase, showcasePool, type ShowcaseCandidate } from './auth-showcase';

test('all rarities are represented with a two-thirds Fusion majority and no duplicate identities', () => {
  const pool: ShowcaseCandidate[] = [];
  for (const rarity of ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'] as const) {
    for (const category of ['Fusion', 'Animal'] as const) {
    for (let i = 0; i < 30; i++) pool.push({
        id: `${rarity}:${category}:${i}`, name: 'Catalog card', category, rarity, element: 'Air', power: i,
        image_path: `catalog/${i}.webp`,
      });
    }
  }
  const sample = sampleShowcase(pool);
  assert.equal(sample.length, 144);
  assert.equal(new Set(sample.map(card => card.id)).size, 144);
  assert.equal(sample.filter(card => card.category === 'Fusion').length, 96);
  assert.equal(new Set(sample.map(card => card.rarity)).size, 6);
});

test('scarce Fusion rarities fall back to real Animals, never fake cards', () => {
  const animal: ShowcaseCandidate = { id: 'a', name: 'Animal', category: 'Animal', rarity: 'epic', element: 'Water', power: 4, image_path: 'catalog/a.webp' };
  assert.deepEqual(sampleShowcase([animal]), [animal]);
  assert.deepEqual(sampleShowcase([]), []);
});

test('Fusion priority survives an uneven real catalog rarity distribution', () => {
  const pool: ShowcaseCandidate[] = [];
  for (let i = 0; i < 12; i++) pool.push({
    id: `fusion:${i}`, name: 'Fusion', category: 'Fusion', rarity: 'common', element: 'Air', power: 3, image_path: `catalog/${i}.png`,
  });
  for (const rarity of ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'] as const) {
    for (let i = 0; i < 20; i++) pool.push({
      id: `${rarity}:${i}`, name: 'Animal', category: 'Animal', rarity, element: 'Air', power: 3, image_path: `catalog/${i}.png`,
    });
  }
  const sample = sampleShowcase(pool);
  assert.equal(new Set(sample.map(card => card.rarity)).size, 6);
  assert.equal(sample.filter(card => card.category === 'Fusion').length, 12);
  assert.equal(sample.filter(card => card.category === 'Animal').length, 6);
});

test('only active approved shared catalog artwork is exposed; private and retired paths are excluded', () => {
  const shared = ['good', 'private', 'retired', 'traversal'].map((id) => ({
    identity: `fusion:${id}`, name: null, element: null, power: null, rarity: null,
    retired: id === 'retired',
    image_path: id === 'private' ? 'user/secret.webp' : id === 'traversal' ? 'catalog/../secret.webp' : `catalog/${id}.webp`,
  }));
  const fusions = ['good', 'private', 'retired', 'traversal', 'no-art'].map(id => ({
    identity: `fusion:${id}`, name: 'Public fusion', element: 'Earth', power: 3, rarity: 'mythic',
  }));
  const pool = showcasePool(shared, [], fusions);
  assert.equal(pool.length, 1);
  assert.equal(pool[0].id, 'fusion:good');
  assert.equal(pool[0].rarity, 'mythical');
  const approved = { ...shared[0], image_path: '00000000-0000-0000-0000-000000000001/approved.png' };
  assert.equal(showcasePool([approved], [], fusions).length, 1);
});
