import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  buildMemoryCatalog, createMemoryCatalog, memoryAdminPage, treasureProfileFromMemory,
  treasureStateFromMemory, CATALOG_REFRESH_MS,
  type CatalogSnapshot, type MemoryAnimal, type MemoryPack } from './catalog-memory';
import { packCandidates, chooseMemoryPackCard, seededCatalogInt, type RewardRecipient } from './catalog-pack-picker';
export { buildMemoryCatalog, createMemoryCatalog, memoryAdminPage } from './catalog-memory';
export { packCandidates, chooseMemoryPackCard, packMemoryOffer } from './catalog-pack-picker';
export { executeMemoryPackTransaction } from './catalog-pack-transaction';

const animal = (id: string, changes: Partial<MemoryAnimal> = {}): MemoryAnimal => ({
  id, name: id, element: 'Air', power: 3, rarity: 'common', species: id, art_seed: 1,
  scientific_name: null, source_url: null, retired: false, exclusive: false, has_art: true,
  custom: false, listed: true, public_custom: false, exclusive_eligible: false, ability_id: null, ...changes,
});
const pack: MemoryPack = {
  key: 'wild', name: 'Wild', element: null, rarity_weights: [6, 3, 1, 0, 0, 0],
  fusion_only: false, card_count: 3, guaranteed_new_cards: 0, guaranteed_duplicate_cards: 0,
  duplicate_chance: 30, fixed_cost: 250, cost_multiplier: 1, enabled: true, exclusive_card_ids: [],
};
const empty: RewardRecipient = { owned: [], graded_catalog_ids: [], exclude_custom: false };
const snapshot = (): CatalogSnapshot => ({
  revision: 1, art_only: true, animals: [animal('a'), animal('b', { rarity: 'uncommon' })],
  packs: [pack], rules: { crate_cost: 250 }, admin: [],
});

test('one startup load serves concurrent readers; expiration causes one refresh', async () => {
  let loads = 0, time = 0;
  const cache = createMemoryCatalog(async () => { loads++; return snapshot(); }, () => time);
  const rows = await Promise.all(Array.from({ length: 10 }, () => cache.get()));
  assert.equal(loads, 1);
  assert.ok(rows.every(row => row === rows[0]));
  time = CATALOG_REFRESH_MS + 1;
  await Promise.all([cache.get(), cache.get()]);
  assert.equal(loads, 2);
});

test('revision changes force reload and invalidation during a load cannot resurrect stale data', async () => {
  let revision = 1;
  let complete: ((value: CatalogSnapshot) => void) | undefined;
  let pending = false;
  const cache = createMemoryCatalog(async () => {
    if (pending) { pending = false; return new Promise<CatalogSnapshot>(resolve => { complete = resolve; }); }
    return { ...snapshot(), revision };
  });
  await cache.get();
  revision = 2;
  assert.equal((await cache.get(2)).revision, 2);
  pending = true;
  const load = cache.reload();
  cache.invalidate();
  revision = 3;
  complete!({ ...snapshot(), revision: 2 });
  await load;
  assert.equal((await cache.get(3)).revision, 3);
});

test('one catalog revision refreshes animals, Fakimals, trophies, variants and cosmetics together', async () => {
  let current: CatalogSnapshot = {
    ...snapshot(), cosmetics: [], fakimals: [], trophies: [], trophy_machines: [], variants: [],
  };
  const cache = createMemoryCatalog(async () => current);
  const anotherProcessCache = createMemoryCatalog(async () => current);
  const [original, anotherOriginal] = await Promise.all([cache.get(), anotherProcessCache.get()]);
  assert.deepEqual(original.animals.map(row => row.id), ['a', 'b']);
  assert.equal(anotherOriginal.revision, original.revision);
  assert.deepEqual(original.cosmetics, []);
  assert.deepEqual(original.fakimals, []);
  assert.deepEqual(original.trophies, []);
  assert.deepEqual(original.variants, []);

  current = {
    ...current,
    revision: 2,
    animals: [...current.animals, animal('imported-animal')],
    cosmetics: [{ kind: 'sticker', key: 'new-sticker', name: 'New Sticker', symbol: '✦', exclusive: false }],
    fakimals: [{
      id: 'new-fakimal', name: 'New Fakimal', element: 'Air', secondary_element: null, tertiary_element: null,
      power: 5, rarity: 'rare', image_path: null, still_image_path: null, animated_image_path: null,
      complex_ability_id: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    }],
    trophies: [{
      id: 'new-trophy', name: 'New Trophy', image_path: 'new-trophy.webp', active: true,
      created_at: '2026-12-01T00:00:00Z', is_public: true, owner_id: null, machine_id: 'machine-1',
    }],
    trophy_machines: [{
      id: 'machine-1', name: 'New Machine', roll_cost: 10, image_path: 'machine.webp',
      active: true, sort_order: 1, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    }],
    variants: [{
      id: 'new-variant', parent_identity: null, label: 'New Variant', image_path: 'variant.webp',
      active: true, retired: false, ranked_prize: false, exclusive: false, beastdoku_reward: false,
      raid_event_id: null, room_raid_template_id: null, has_art: true, parent_valid: true,
    }],
  };
  const [refreshed, anotherRefreshed] = await Promise.all([cache.get(2), anotherProcessCache.get(2)]);
  assert.equal(refreshed.revision, 2);
  assert.equal(anotherRefreshed.revision, 2);
  assert.equal(refreshed.byId.get('imported-animal')?.name, 'imported-animal');
  assert.equal(refreshed.fakimalsById.get('new-fakimal')?.name, 'New Fakimal');
  assert.equal(refreshed.trophiesById.get('new-trophy')?.name, 'New Trophy');
  assert.equal(refreshed.trophyMachinesById.get('machine-1')?.name, 'New Machine');
  assert.equal(refreshed.variants?.find(row => row.id === 'new-variant')?.label, 'New Variant');
  assert.equal(refreshed.cosmetics?.find(row => row.key === 'new-sticker')?.name, 'New Sticker');
  assert.equal(refreshed.byId.has('imported-animal'), true);
  assert.equal(anotherRefreshed.byId.has('imported-animal'), true);
  assert.equal(original.byId.has('imported-animal'), false);
  assert.equal('owned' in refreshed, false);
  assert.equal('balances' in refreshed, false);
});

test('cosmetic and treasure catalogs refresh by revision while treasure ownership stays account-scoped', async () => {
  let current: CatalogSnapshot = {
    ...snapshot(),
    cosmetics: [{ kind: 'sticker', key: 'leaf', name: 'Leaf', symbol: '🍃', exclusive: false }],
    treasures: [{
      id: 'treasure-a', name: 'Amber', rarity: 'rare', image_path: 'amber.png',
      sell_value: 40, active: true, created_at: '2026-12-01T00:00:00Z',
    }],
  };
  const cache = createMemoryCatalog(async () => current);
  const first = await cache.get();
  const firstPlayer = treasureStateFromMemory(first, {
    owned: [{ id: 'treasure-a', quantity: 2, acquired_at: '2026-12-01T01:00:00Z' }],
    favorite_ids: ['treasure-a'],
  });
  const secondPlayer = treasureStateFromMemory(first, { owned: [], favorite_ids: [] });
  assert.deepEqual(first.cosmetics?.map(item => item.key), ['leaf']);
  assert.deepEqual(firstPlayer.owned.map(item => [item.id, item.quantity]), [['treasure-a', 2]]);
  assert.deepEqual(firstPlayer.favorite_ids, ['treasure-a']);
  assert.deepEqual(secondPlayer, { owned: [], favorite_ids: [] });
  assert.deepEqual(treasureProfileFromMemory(first, { favorite_ids: ['treasure-a'] }), [{
    id: 'treasure-a', name: 'Amber', rarity: 'rare', image_path: 'amber.png',
  }]);
  assert.deepEqual(treasureProfileFromMemory(first, { favorite_ids: [] }), []);

  current = {
    ...current,
    revision: 2,
    cosmetics: [...current.cosmetics!, {
      kind: 'border', key: 'new-border', name: 'New Border', symbol: '◇', exclusive: false,
    }],
    treasures: [
      { ...current.treasures![0], name: 'Amber Updated', sell_value: 75 },
      { id: 'treasure-b', name: 'Glass', rarity: 'epic', image_path: 'glass.png',
        sell_value: 100, active: true, created_at: '2026-12-01T02:00:00Z' },
    ],
  };
  const refreshed = await cache.get(2);
  assert.deepEqual(refreshed.cosmetics?.map(item => item.key), ['leaf', 'new-border']);
  assert.equal(refreshed.treasuresById.get('treasure-a')?.sell_value, 75);
  assert.equal(refreshed.treasuresById.get('treasure-b')?.name, 'Glass');
  assert.deepEqual(treasureStateFromMemory(refreshed, {
    owned: [{ id: 'treasure-a', quantity: 2, acquired_at: '2026-12-01T01:00:00Z' }],
    favorite_ids: ['treasure-a'],
  }).owned.map(item => [item.id, item.name, item.quantity]), [['treasure-a', 'Amber Updated', 2]]);
});

test('failed refresh never replaces the complete previous snapshot', async () => {
  let fail = false;
  const cache = createMemoryCatalog(async () => { if (fail) throw new Error('offline'); return snapshot(); });
  const first = await cache.get();
  fail = true;
  await assert.rejects(cache.reload());
  assert.equal(await cache.get(), first);
});

test('catalog arrays exclude retired, unlisted, artless and disallowed custom/graded animals', () => {
  const catalog = buildMemoryCatalog({
    ...snapshot(), animals: [
      animal('good'), animal('retired', { retired: true }), animal('missing', { has_art: false }),
      animal('private', { custom: true, listed: false }), animal('custom', { custom: true }),
      animal('graded'),
    ],
  });
  assert.deepEqual(packCandidates(catalog, pack, { ...empty, exclude_custom: true, graded_catalog_ids: ['graded'] })
    .map(row => row.catalog_id), ['good']);
});

test('exclusive animals require the pack allowlist and keep custom preference rules', () => {
  const catalog = buildMemoryCatalog({ ...snapshot(), animals: [
    animal('exclusive', { exclusive: true, exclusive_eligible: true }),
    animal('private', { exclusive: true, exclusive_eligible: true, custom: true, public_custom: true }),
  ] });
  assert.equal(packCandidates(catalog, pack, empty).length, 0);
  assert.deepEqual(packCandidates(catalog, { ...pack, exclusive_card_ids: ['exclusive', 'private'] },
    { ...empty, exclude_custom: true }).map(row => row.catalog_id), ['exclusive']);
});

test('owned finished/graded/capped cards never become ordinary duplicates or new species', () => {
  const catalog = buildMemoryCatalog({ ...snapshot(), animals: [animal('a'), animal('b'), animal('c'), animal('d')] });
  const owned = ['a', 'b', 'c', 'd'].map((source, index) => ({
    id: `copy-${index}`, source_catalog_id: source, rarity: 'common' as const, element: 'Air',
    category: 'Animal', copies: index === 2 ? 99 : 1, is_golden: index === 0,
    is_monochrome: index === 1, graded: index === 3, retired: false, has_art: true, starter: false,
  }));
  assert.equal(packCandidates(catalog, pack, { ...empty, owned }).length, 0);
});

test('uniform index chooses within the rolled rarity rather than weighting it by its species count', () => {
  const catalog = buildMemoryCatalog({ ...snapshot(), animals: [animal('a'), animal('b'), animal('c')] });
  const seen: string[] = [];
  for (let index = 0; index < 3; index++) {
    const picked = chooseMemoryPackCard(catalog, { signature: 'x', key: 'wild', prefer_duplicate: false,
      use_rarity: true, recipient: empty, seed: 'seed', counter: 0, slot: 0, legacy_seed: false }, size => {
      assert.equal(size, 3); return index;
    });
    seen.push(picked.catalog_id!);
  }
  assert.deepEqual(seen, ['a', 'b', 'c']);
});

test('seeded random stream matches the saved PostgreSQL MD5/modulo algorithm', () => {
  for (const limit of [1, 6, 100, 10000, 2147483647]) for (let counter = 0; counter < 10; counter++) {
    const expected = Number.parseInt(createHash('md5').update(`seed:${counter}`).digest('hex').slice(0, 8), 16) % limit;
    assert.equal(seededCatalogInt('seed', counter, limit), expected);
  }
});

test('admin pages preserve database-provided ordering, total and page jumps without SQL OFFSET', () => {
  const catalog = buildMemoryCatalog({ ...snapshot(), admin: Array.from({ length: 83 }, (_, i) => ({
    kind: 'animal', search_name: `name ${i}`, name_rank: i, newest_rank: 82 - i, art_rank: i,
    entry: { id: String(i), identity: `animal:${i}`, name: `Name ${i}`, element: 'Air',
      rarity: 'common', retired: false, category: 'Animal' },
  })) });
  const args = { p_kind: 'animal', p_page: 2, p_retired: false, p_sort: 'name' };
  const result = memoryAdminPage(catalog, args, '');
  assert.equal(result.total, 83);
  assert.deepEqual(result.entries.map(row => row.id), ['80', '81', '82']);
  assert.equal(memoryAdminPage(catalog, { ...args, p_page: 0, p_sort: 'newest' }, '').entries[0].id, '82');
  assert.throws(() => memoryAdminPage(catalog, { ...args, p_page: -1 }, ''));
});

test('compact snapshots retain overrides, exact database ordering and retired entries', () => {
  const source = snapshot();
  source.admin_from_animals = true;
  source.admin_orders = { name: ['animal:b', 'animal:a'], newest: ['animal:a', 'animal:b'],
    art: ['animal:b', 'animal:a'] };
  source.animals = source.animals.map(row => ({ ...row, admin_search_name: row.id,
    name_override: row.id === 'a' ? 'Renamed animal' : null, retired: row.id === 'b',
    created_at: '2026-11-29T00:00:00+00:00', shared_image_path: null, art_uploaded_at: null }));
  const catalog = buildMemoryCatalog(source);
  assert.equal(catalog.admin.find(row => row.entry.id === 'a')?.entry.name, 'Renamed animal');
  const removed = memoryAdminPage(catalog, { p_kind: 'animal', p_page: 0, p_retired: true }, '');
  assert.deepEqual(removed.entries.map(row => row.id), ['b']);
  assert.equal(catalog.admin.find(row => row.entry.id === 'b')?.name_rank, 0);
  assert.throws(() => buildMemoryCatalog({ ...source, admin_orders: { ...source.admin_orders!, art: [] } }));
});
