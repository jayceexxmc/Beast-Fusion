import { catalogRpc } from './catalog-memory-rpc';
import { logger } from './logger';

export const CATALOG_REFRESH_MS = 5 * 60_000;
export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'mythical', 'legendary'] as const;
export type CatalogRarity = typeof RARITIES[number];
export type AdminCatalogRow = Record<string, unknown> & {
  id: string; identity: string; name: string; element: string; rarity: string;
  retired: boolean; category: string;
};
export type MemoryAnimal = {
  id: string; name: string; element: string; power: number; rarity: CatalogRarity;
  species: string; art_seed: number; scientific_name: string | null; source_url: string | null;
  retired: boolean; exclusive: boolean; has_art: boolean; custom: boolean; listed: boolean; exclusive_eligible: boolean;
  public_custom: boolean; ability_id: string | null;
  created_at?: string; shared_image_path?: string | null; art_uploaded_at?: string | null;
  name_override?: string | null; element_override?: string | null;
  power_override?: number | null; rarity_override?: string | null; admin_search_name?: string;
};
export type MemoryPack = {
  key: string; name: string; element: string | null; rarity_weights: number[] | null;
  fusion_only: boolean; card_count: number; guaranteed_new_cards: number;
  guaranteed_duplicate_cards: number; duplicate_chance: number;
  fixed_cost: number | null; cost_multiplier: number; enabled: boolean;
  exclusive_card_ids: string[]; [key: string]: unknown;
};
export type MemoryFakimal = {
  id: string; name: string; element: string; secondary_element: string | null; tertiary_element: string | null;
  power: number; rarity: string; image_path: string | null; still_image_path: string | null;
  animated_image_path: string | null; complex_ability_id: string | null; created_at: string; updated_at: string;
};
export type MemoryTrophy = {
  id: string; name: string; image_path: string; active: boolean; created_at: string; updated_at?: string;
  is_public: boolean | null; owner_id: string | null; machine_id: string;
};
export type MemoryTrophyMachine = {
  id: string; name: string; roll_cost: number; image_path: string; active: boolean; sort_order: number;
  created_at: string; updated_at: string;
};
export type MemoryTreasure = {
  id: string; name: string; rarity: string; image_path: string; sell_value: number; active: boolean;
  created_at: string; updated_at?: string;
};
export type CatalogSnapshot = {
  cosmetics?: { kind: string; key: string; name?: string; symbol?: string; image_path?: string | null;
    exclusive: boolean; particle_duration_ms?: number | null }[];
  treasures?: MemoryTreasure[];
  fakimals?: MemoryFakimal[];
  trophies?: MemoryTrophy[];
  trophy_machines?: MemoryTrophyMachine[];
  variants?: { id: string; parent_identity: string | null; parent_name?: string | null; label?: string;
    image_path?: string | null; active: boolean; founder_username?: string | null; founder_id?: string | null;
    discovered_at?: string | null; retired: boolean; ranked_prize: boolean; exclusive: boolean;
    beastdoku_reward?: boolean; art_uploaded_at?: string | null; effective_stats?: Record<string, unknown> | null;
    raid_event_id: string | null; room_raid_template_id: string | null; has_art: boolean; standalone_stats?: Record<string, unknown> | null;
    discovered?: boolean; animated?: boolean; animal_parent?: boolean; parent_has_card?: boolean; parent_valid: boolean }[];
  global_variant_parents?: string[];
  fusions?: { identity: string; rarity: CatalogRarity; retired: boolean }[];
  revision: number; art_only: boolean; animals: MemoryAnimal[];
  packs: MemoryPack[]; rules: { crate_cost: number };
  admin_from_animals?: boolean;
  admin_orders?: { name: string[]; newest: string[]; art: string[] };
  admin: { kind: 'animal' | 'fusion' | 'starter'; search_name: string; name_rank: number;
    newest_rank: number; art_rank: number; entry: AdminCatalogRow }[];
};
export type MemoryCatalog = CatalogSnapshot & {
  byId: ReadonlyMap<string, MemoryAnimal>;
  byRarity: ReadonlyMap<string, readonly MemoryAnimal[]>;
  packsByKey: ReadonlyMap<string, MemoryPack>;
  fakimalsById: ReadonlyMap<string, MemoryFakimal>;
  trophiesById: ReadonlyMap<string, MemoryTrophy>;
  trophyMachinesById: ReadonlyMap<string, MemoryTrophyMachine>;
  treasuresById: ReadonlyMap<string, MemoryTreasure>;
  loadedAt: number;
};

/** Atomic replacement: readers never see half a refreshed catalog. */
export function buildMemoryCatalog(snapshot: CatalogSnapshot, loadedAt = Date.now()): MemoryCatalog {
  if (!Number.isSafeInteger(snapshot.revision) || !Array.isArray(snapshot.animals) ||
      !Array.isArray(snapshot.admin) || !Array.isArray(snapshot.packs)) {
    throw new Error('Invalid catalog snapshot.');
  }
  const byId = new Map<string, MemoryAnimal>();
  const byRarity = new Map<string, MemoryAnimal[]>(RARITIES.map(rarity => [rarity, []]));
  const fakimalsById = new Map<string, MemoryFakimal>();
  const trophiesById = new Map<string, MemoryTrophy>();
  const trophyMachinesById = new Map<string, MemoryTrophyMachine>();
  const treasuresById = new Map<string, MemoryTreasure>();
  for (const animal of snapshot.animals) {
    if (byId.has(animal.id) || !byRarity.has(animal.rarity)) throw new Error('Invalid catalog identity or rarity.');
    byId.set(animal.id, animal);
    byRarity.get(animal.rarity)!.push(animal);
  }
  for (const fakimal of snapshot.fakimals ?? []) {
    if (!fakimal.id || fakimalsById.has(fakimal.id)) throw new Error('Invalid Fakimal catalog identity.');
    fakimalsById.set(fakimal.id, fakimal);
  }
  for (const trophy of snapshot.trophies ?? []) {
    if (!trophy.id || trophiesById.has(trophy.id)) throw new Error('Invalid trophy catalog identity.');
    trophiesById.set(trophy.id, trophy);
  }
  for (const machine of snapshot.trophy_machines ?? []) {
    if (!machine.id || trophyMachinesById.has(machine.id)) throw new Error('Invalid Trophy Machine identity.');
    trophyMachinesById.set(machine.id, machine);
  }
  for (const treasure of snapshot.treasures ?? []) {
    if (!treasure.id || treasuresById.has(treasure.id)) throw new Error('Invalid treasure catalog identity.');
    treasuresById.set(treasure.id, treasure);
  }
  // Parent validity is assembled in RAM, not through thousands of scalar SQL
  // catalog lookups during startup.
  const validParents = new Set([
    ...snapshot.animals.map(a => `animal:${a.id}`),
    ...(snapshot.fusions ?? []).map(f => f.identity),
    ...snapshot.admin.filter(a => a.kind === 'starter').map(a => a.entry.identity),
  ]);
  let admin = snapshot.admin;
  if (snapshot.admin_from_animals) {
    if (!snapshot.admin_orders) throw new Error('Catalog sort orders are missing.');
    const orders = snapshot.admin_orders;
    const nameRanks = new Map(orders.name.map((key, index) => [key, index]));
    const newestRanks = new Map(orders.newest.map((key, index) => [key, index]));
    const artRanks = new Map(orders.art.map((key, index) => [key, index]));
    admin = [
      ...snapshot.admin,
      ...snapshot.animals.map(animal => ({
        kind: 'animal' as const, search_name: animal.admin_search_name!,
        name_rank: 0, newest_rank: 0, art_rank: 0,
        entry: {
          id: animal.id, identity: `animal:${animal.id}`, name: animal.name_override ?? animal.name,
          element: animal.element_override ?? animal.element, secondary_element: null,
          power: animal.power_override ?? animal.power, rarity: animal.rarity_override ?? animal.rarity,
          art_seed: animal.art_seed, category: 'Animal', shared_image_path: animal.shared_image_path,
          retired: animal.retired, exclusive: animal.exclusive, created_at: animal.created_at,
          species: animal.species, scientific_name: animal.scientific_name,
          art_uploaded_at: animal.art_uploaded_at, complex_ability_id: animal.ability_id,
        },
      })),
    ].map(row => {
      const key = `${row.kind}:${row.entry.id}`;
      const name = nameRanks.get(key), newest = newestRanks.get(key), art = artRanks.get(key);
      if (name == null || newest == null || art == null || typeof row.search_name !== 'string') {
        throw new Error('Invalid catalog sort identity.');
      }
      return { ...row, name_rank: name, newest_rank: newest, art_rank: art };
    });
  }
  const parentEntries = new Map(admin.map(row => [row.entry.identity, row.entry]));
  return {
    ...snapshot, variants: snapshot.variants?.map(v => {
      const parent = v.parent_identity === null ? null :
        parentEntries.get(v.parent_identity);
      const stats = v.standalone_stats ?? (parent ? {
        name: parent.name, element: parent.element, secondary_element: parent.secondary_element ?? null,
        power: parent.power, rarity: parent.rarity, category: parent.category,
        recipe: parent.recipe,
      } : null);
      if (stats && v.ranked_prize) {
        const otherElements = ['Air', 'Water', 'Earth'].filter(e => e !== stats.element);
        return { ...v, parent_name: parent?.name ?? 'Originals', parent_valid: v.parent_identity === null || validParents.has(v.parent_identity),
          effective_stats: { ...stats, rarity: 'mythical', secondary_element: otherElements[0], tertiary_element: otherElements[1] } };
      }
      return { ...v, parent_name: parent?.name ?? (v.parent_identity === null ? 'Originals' : 'Creature'),
        parent_has_card: v.parent_identity !== null &&
          (v.parent_identity.startsWith('animal:') || (snapshot.global_variant_parents ?? []).includes(v.parent_identity)),
        parent_valid: v.parent_identity === null || validParents.has(v.parent_identity), effective_stats: stats };
    }), admin, byId, byRarity, loadedAt,
    packsByKey: new Map(snapshot.packs.map(pack => [pack.key, pack])),
    fakimalsById, trophiesById, trophyMachinesById, treasuresById,
  };
}

export type TreasureInventoryAccess = {
  owned: { id: string; quantity: number; acquired_at: string }[];
  favorite_ids: string[];
};

/** Combine a shared catalog snapshot with only the current player's private rows. */
export function treasureStateFromMemory(
  catalog: Pick<MemoryCatalog, 'treasuresById'>,
  access: TreasureInventoryAccess,
) {
  const owned = access.owned.map(item => {
    const treasure = catalog.treasuresById.get(item.id);
    if (!treasure) throw new Error('The treasure catalog is refreshing. Please try again.');
    return { ...treasure, quantity: item.quantity, acquired_at: item.acquired_at };
  }).sort((a, b) => a.rarity.localeCompare(b.rarity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { owned, favorite_ids: [...access.favorite_ids] };
}

export function treasureProfileFromMemory(
  catalog: Pick<MemoryCatalog, 'treasuresById'>,
  access: { favorite_ids: string[] },
) {
  return access.favorite_ids.map(id => {
    const treasure = catalog.treasuresById.get(id);
    if (!treasure) throw new Error('The treasure catalog is refreshing. Please try again.');
    return { id: treasure.id, name: treasure.name, rarity: treasure.rarity, image_path: treasure.image_path };
  });
}

export function createMemoryCatalog(load: () => Promise<CatalogSnapshot>, now = Date.now) {
  let current: MemoryCatalog | undefined;
  let inFlight: Promise<MemoryCatalog> | undefined;
  let generation = 0;
  const reload = (): Promise<MemoryCatalog> => {
    if (inFlight) return inFlight;
    const startedGeneration = generation;
    const pending = load().then(snapshot => {
      const next = buildMemoryCatalog(snapshot, now());
      if (startedGeneration === generation) current = next;
      return next;
    }).finally(() => { if (inFlight === pending) inFlight = undefined; });
    inFlight = pending;
    return pending;
  };
  return {
    async get(revision?: number) {
      if (current && (revision === undefined || revision === current.revision) &&
          now() - current.loadedAt < CATALOG_REFRESH_MS) return current;
      let next = await reload();
      // A write invalidated a load already in progress. Never serve that load.
      if (!current || next.revision !== current.revision || (revision !== undefined && next.revision < revision)) {
        next = await reload();
      }
      if (revision !== undefined && next.revision < revision) throw new Error('Catalog refresh is behind the database.');
      return next;
    },
    invalidate() { generation += 1; current = undefined; },
    reload,
  };
}

export const memoryCatalog = createMemoryCatalog(
  async () => {
    const result = await catalogRpc<{ base: CatalogSnapshot; special: Partial<CatalogSnapshot> }>(
      'bf_catalog_memory_snapshot_extended', {});
    return { ...result.base, ...result.special };
  },
);

export function startMemoryCatalog(): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async () => {
    try {
      const catalog = await memoryCatalog.reload();
      logger.info({
        animals: catalog.animals.length, fakimals: catalog.fakimals?.length ?? 0,
        trophies: catalog.trophies?.length ?? 0, trophyMachines: catalog.trophy_machines?.length ?? 0,
        cosmetics: catalog.cosmetics?.length ?? 0, treasures: catalog.treasures?.length ?? 0,
        revision: catalog.revision,
      }, 'Server-memory catalog loaded');
    } catch (error) {
      logger.warn({ code: error instanceof Error && 'code' in error ? error.code : 'CATALOG_UNAVAILABLE' },
        'Server-memory catalog refresh failed; existing game endpoints remain available.');
    } finally {
      if (!stopped) timer = setTimeout(() => void refresh(), CATALOG_REFRESH_MS);
    }
  };
  void refresh();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

/** Rank keys come from PostgreSQL, preserving its exact collation/null ordering.
 * Paging these arrays never sends SQL OFFSET or scans the catalog in Postgres. */
export function memoryAdminPage(catalog: MemoryCatalog, args: Record<string, unknown>, searchLower: string) {
  const kind = args.p_kind;
  const page = args.p_page;
  const retired = args.p_retired ?? false;
  const sort = args.p_sort ?? 'name';
  const element = args.p_element ?? null;
  const rarity = args.p_rarity ?? null;
  if (!['animal', 'fusion', 'starter'].includes(String(kind)) ||
      !Number.isInteger(page) || Number(page) < 0 || Number(page) > 100_000 ||
      typeof retired !== 'boolean' || !['name', 'newest', 'newest_art'].includes(String(sort)) ||
      String(args.p_search ?? '').length > 100 ||
      (element !== null && !['Air', 'Water', 'Earth'].includes(String(element))) ||
      (rarity !== null && !RARITIES.includes(rarity as CatalogRarity)) ||
      (kind !== 'animal' && (element !== null || rarity !== null || sort !== 'name'))) {
    throw new Error('Invalid catalog filter.');
  }
  const rank = sort === 'newest_art' ? 'art_rank' : sort === 'newest' ? 'newest_rank' : 'name_rank';
  const rows = catalog.admin.filter(row => row.kind === kind && row.entry.retired === retired &&
    row.search_name.includes(searchLower) && (element === null || row.entry.element === element) &&
    (rarity === null || row.entry.rarity === rarity)).sort((a, b) => a[rank] - b[rank]);
  const offset = Number(page) * 40;
  return { entries: rows.slice(offset, offset + 40).map(row => row.entry), total: rows.length };
}
