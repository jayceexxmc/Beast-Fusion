import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardRecord } from './beast-db';
import { findMissingFusionArtwork } from './fusion-art-recovery';

const ownerId = '11111111-1111-4111-8111-111111111111';
const parentA = '22222222-2222-4222-8222-222222222222';
const parentB = '33333333-3333-4333-8333-333333333333';

function card(overrides: Partial<CardRecord> & Pick<CardRecord, 'id' | 'category'>): CardRecord {
  return {
    owner_id: ownerId,
    name: overrides.id,
    image_path: null,
    element: 'Earth',
    power: 1,
    description: null,
    recipe: null,
    copies: 1,
    crop_x: 50,
    crop_y: 50,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('only no-art fusions without artwork history appear in recovery', () => {
  const parents = [
    card({ id: parentA, category: 'Animal', name: 'Parent A' }),
    card({ id: parentB, category: 'Animal', name: 'Parent B' }),
  ];
  const eligible = card({
    id: '44444444-4444-4444-8444-444444444444',
    category: 'Fusion',
    recipe: { parents: [parentA, parentB] },
    artwork_recovery_excluded: false,
  });
  const generatedEvenIfPathIsTemporarilyMissing = card({
    id: '55555555-5555-4555-8555-555555555555',
    category: 'Fusion',
    recipe: { parents: [parentA, parentB] },
    artwork_recovery_excluded: true,
  });
  const oldNoArtFusion = card({
    id: '66666666-6666-4666-8666-666666666666',
    category: 'Fusion',
    recipe: { parents: [parentA, parentB] },
  });

  const result = findMissingFusionArtwork([
    ...parents,
    eligible,
    generatedEvenIfPathIsTemporarilyMissing,
    oldNoArtFusion,
  ]);

  assert.deepEqual(result.map(item => item.card.id), [eligible.id, oldNoArtFusion.id]);
  assert.deepEqual(result[0].parentNames, ['Parent A', 'Parent B']);
});

test('artwork paths and incomplete recipes are never recovery candidates', () => {
  const parents = [
    card({ id: parentA, category: 'Animal' }),
    card({ id: parentB, category: 'Animal' }),
  ];
  const withPrivateArt = card({
    id: '77777777-7777-4777-8777-777777777777',
    category: 'Fusion',
    recipe: { parents: [parentA, parentB] },
    image_path: `${ownerId}/fusions/generated.jpg`,
  });
  const withSharedArt = card({
    id: '88888888-8888-4888-8888-888888888888',
    category: 'Fusion',
    recipe: { parents: [parentA, parentB] },
    shared_image_path: 'fusion-founders/public.jpg',
  });
  const invalidRecipe = card({ id: '99999999-9999-4999-8999-999999999999', category: 'Fusion', recipe: {} });

  assert.deepEqual(findMissingFusionArtwork([...parents, withPrivateArt, withSharedArt, invalidRecipe]), []);
});
