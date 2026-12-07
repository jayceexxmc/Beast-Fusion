import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMemoryCatalog, type CatalogSnapshot } from './catalog-memory';
import { buildCatalogOraclePlan, chooseOracleAnswer, cosmeticCandidates, illustratedCandidates, variantCandidates } from './catalog-special-picker';
import { memoryCatalogActions, runMemoryCatalogAction as runCatalogAction } from './catalog-actions';
import { CatalogRpcError } from './catalog-memory-rpc';
import { CatalogActionBody } from '@workspace/api-zod';
export { buildMemoryCatalog } from './catalog-memory';
export { packCandidates, chooseMemoryPackCard } from './catalog-pack-picker';
export { packMemoryOffer } from './catalog-pack-picker';
export { chooseOracleAnswer, specialPackOffer, variantCandidates, cosmeticCandidates, illustratedCandidates } from './catalog-special-picker';
export { initializeCatalogOracle } from './catalog-oracle';
export { executeMemoryPackTransaction } from './catalog-pack-transaction';
export { runMemoryCatalogAction } from './catalog-actions';

const base = { revision: 1, art_only: true, animals: [], admin: [], packs: [], rules: { crate_cost: 1 } } satisfies CatalogSnapshot;
test('cosmetic and treasure reads use the shared catalog action path', () => {
  assert.ok(memoryCatalogActions.has('bf_cosmetics_state'));
  assert.ok(memoryCatalogActions.has('bf_medals_gems_shop_state'));
  assert.ok(memoryCatalogActions.has('bf_medals_gems_shop_buy'));
  assert.ok(memoryCatalogActions.has('bf_treasure_state'));
  assert.ok(memoryCatalogActions.has('bf_treasure_profile_showcase'));
  assert.ok(memoryCatalogActions.has('bf_admin_treasure_list'));
});
test('Medals / Gems Shop actions pass the public catalog request schema', () => {
  for (const rpc of ['bf_medals_gems_shop_state', 'bf_medals_gems_shop_buy']) {
    assert.equal(CatalogActionBody.safeParse({ rpc, args: {} }).success, true);
  }
});
test('random cosmetics never include exclusive or free outlines', () => {
  const catalog = buildMemoryCatalog({ ...base, cosmetics: [
    { kind: 'border', key: 'outline-white', exclusive: false },
    { kind: 'border', key: 'outline-black', exclusive: false },
    { kind: 'border', key: 'exclusive', exclusive: true },
    { kind: 'border', key: 'normal', exclusive: false },
  ] });
  assert.deepEqual(cosmeticCandidates(catalog).map(c => c.key), ['normal']);
});
test('Medals / Gems Shop RPC rejects unexpected state and purchase inputs', async () => {
  await assert.rejects(
    runCatalogAction('shop-test-user', 'Bearer test', 'bf_medals_gems_shop_state', { p_search: 'anything' }),
    (error: unknown) => error instanceof CatalogRpcError && error.code === 'P0001',
  );
  await assert.rejects(
    runCatalogAction('shop-test-user', 'Bearer test', 'bf_medals_gems_shop_buy', {
      p_request_id: 'not-a-uuid',
      p_rotation_start: '2026-12-01T00:00:00.000Z',
      p_slot: 1,
      p_currency: 'medals',
    }),
    (error: unknown) => error instanceof CatalogRpcError && error.code === 'P0001',
  );
  await assert.rejects(
    runCatalogAction('shop-test-user', 'Bearer test', 'bf_medals_gems_shop_buy', {
      p_request_id: 'f9c44421-7648-4d3a-8994-fc8c6e5d6b3e',
      p_rotation_start: '2026-12-01T00:00:00.000Z',
      p_slot: '1',
      p_currency: 'gems',
    }),
    (error: unknown) => error instanceof CatalogRpcError && error.code === 'P0001',
  );
});
test('crate, milestone and ranked variants retain separate eligibility policies', () => {
  const common = { parent_identity: null as string | null, active: true, retired: false, ranked_prize: false, exclusive: false,
    raid_event_id: null, room_raid_template_id: null, has_art: true, discovered: false,
    animated: false, animal_parent: true, parent_has_card: false, parent_valid: true };
  const catalog = buildMemoryCatalog({ ...base, variants: [
    { ...common, id: 'normal', parent_identity: 'animal:a' }, { ...common, id: 'exclusive', exclusive: true },
    { ...common, id: 'claimed', discovered: true }, { ...common, id: 'animated', animated: true },
    { ...common, id: 'raid', raid_event_id: 'raid' }, { ...common, id: 'no-art', has_art: false },
    { ...common, id: 'ranked', ranked_prize: true, parent_identity: 'fusion:x' },
  ] });
  assert.deepEqual(variantCandidates(catalog, 'crate_variant').map(v => v.id), ['normal', 'claimed', 'animated']);
  assert.deepEqual(variantCandidates(catalog, 'ranked_variant', ['normal']).map(v => v.id), ['exclusive']);
  assert.deepEqual(variantCandidates(catalog, 'ranked_variant', [], true).map(v => v.id), ['animated']);
});
test('empty illustrated rewards return no choice, retaining canonical coin fallback', () => {
  const catalog = buildMemoryCatalog(base);
  const recipient = { owned: [], graded_catalog_ids: [], exclude_custom: false };
  assert.deepEqual(illustratedCandidates(catalog, recipient), []);
  assert.equal(chooseOracleAnswer(catalog, { policy: 'illustrated', slot: 0, signature: 's', user: null,
    params: {}, recipient, seed: 's', counter: 0, legacy_seed: false, claimed_variants: [] }).value, null);
});
test('Fakimal and Trophy Machine plans include only eligible cached catalog choices', () => {
  const catalog = buildMemoryCatalog({
    ...base,
    fakimals: [
      { id: 'regular', name: 'Regular', element: 'Air', secondary_element: null, tertiary_element: null,
        power: 2, rarity: 'rare', image_path: 'regular.webp', still_image_path: null,
        animated_image_path: null, complex_ability_id: 'ability-a', created_at: '2026-01-01', updated_at: '2026-01-01' },
      { id: 'no-art', name: 'No art', element: 'Air', secondary_element: null, tertiary_element: null,
        power: 2, rarity: 'common', image_path: null, still_image_path: null,
        animated_image_path: null, complex_ability_id: 'ability-b', created_at: '2026-01-02', updated_at: '2026-01-02' },
      { id: 'claimed', name: 'Claimed', element: 'Earth', secondary_element: null, tertiary_element: null,
        power: 10, rarity: 'one_of_one', image_path: 'claimed.webp', still_image_path: null,
        animated_image_path: null, complex_ability_id: 'ability-c', created_at: '2026-01-03', updated_at: '2026-01-03' },
      { id: 'unique', name: 'Unique', element: 'Water', secondary_element: null, tertiary_element: null,
        power: 10, rarity: 'one_of_one', image_path: null, still_image_path: 'unique.webp',
        animated_image_path: null, complex_ability_id: 'ability-d', created_at: '2026-01-04', updated_at: '2026-01-04' },
    ],
    trophy_machines: [{ id: 'machine', name: 'Machine', roll_cost: 100, image_path: 'machine.webp',
      active: true, sort_order: 1, created_at: '2026-01-01', updated_at: '2026-01-01' }],
    trophies: [
      { id: 'public', name: 'Public', image_path: 'public.webp', active: true, created_at: '2026-01-01',
        is_public: true, owner_id: null, machine_id: 'machine' },
      { id: 'private', name: 'Private', image_path: 'private.webp', active: true, created_at: '2026-01-02',
        is_public: false, owner_id: 'owner', machine_id: 'machine' },
      { id: 'inactive', name: 'Inactive', image_path: 'inactive.webp', active: false, created_at: '2026-01-03',
        is_public: true, owner_id: null, machine_id: 'machine' },
    ],
  });
  const plan = buildCatalogOraclePlan(catalog, { owned: [], graded_catalog_ids: [], exclude_custom: false }, 'request-seed',
    { fakimalClaimedIds: ['claimed'], includeFakimals: true, includeTrophies: true });
  assert.deepEqual(plan.selections['fakimal:ordinary'].map(row => row.id), ['regular']);
  assert.deepEqual(plan.selections['fakimal:one_of_one'].map(row => row.id), ['unique']);
  assert.deepEqual(plan.selections['trophy:machine'].map(row => row.id), ['public']);
});
