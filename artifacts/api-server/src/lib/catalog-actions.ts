import { createHmac } from 'node:crypto';
import {
  memoryAdminPage, memoryCatalog, treasureProfileFromMemory, treasureStateFromMemory,
} from './catalog-memory';
import { catalogRpc, CatalogRpcError } from './catalog-memory-rpc';
import { packMemoryOffer } from './catalog-pack-picker';
import { executeMemoryPackTransaction, type PreparedCatalogRecipient } from './catalog-pack-transaction';
import { withCatalogTransaction } from './catalog-sql';
import { cachedRewardActions, runCachedReward } from './catalog-reward-actions';
import { initializeCatalogOracle } from './catalog-oracle';
import { logger } from './logger';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const memoryCatalogActions = new Set([
  'bf_admin_catalog_filtered_sorted', 'bf_admin_catalog', 'bf_admin_removed_catalog', 'bf_open_crate_inventory_item',
  'bf_variant_catalog', 'bf_admin_fakimal_catalog', 'bf_admin_trophy_machines', 'bf_admin_trophy_machine_catalog',
  'bf_admin_trophy_list', 'bf_trophy_machine_prize_page', 'bf_trophy_state', 'bf_trophy_shop_snapshot',
  'bf_cosmetics_state', 'bf_medals_gems_shop_state', 'bf_medals_gems_shop_buy',
  'bf_treasure_state', 'bf_treasure_profile_showcase', 'bf_admin_treasure_list',
]);

export async function authorizeMemoryCatalog(authorization: string, search = '') {
  return catalogRpc<{ revision: number; search_lower: string }>(
    'bf_catalog_memory_authorize', { p_search: search }, authorization,
  );
}

export async function reloadMemoryCatalogForAdmin(authorization: string) {
  const access = await authorizeMemoryCatalog(authorization);
  memoryCatalog.invalidate();
  const catalog = await memoryCatalog.get(access.revision);
  return { ready: true, entries: catalog.animals.length, revision: catalog.revision };
}

async function openMemoryPack(user: string, args: Record<string, unknown>, authorization: string) {
  const request = args.p_request;
  const key = args.p_crate;
  if (typeof request !== 'string' || !UUID.test(request) || typeof key !== 'string' || !key ||
      args.p_include_state !== false ||
      Object.keys(args).some(field => !['p_request', 'p_crate', 'p_include_state'].includes(field))) {
    throw new CatalogRpcError('P0001', 'Invalid pack-opening request.');
  }
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new CatalogRpcError('UNAVAILABLE', 'Pack service is not configured.');
  const seed = createHmac('sha256', secret).update(`catalog:${user}:${key}:${request}`).digest('hex');
  if (['cosmetic', 'variant_pack', 'mythic_plus', 'unique'].includes(key)) {
    return runCachedReward(user, 'bf_open_crate_inventory_item', args);
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const catalog = await memoryCatalog.get();
    const pack = catalog.packsByKey.get(key);
    if (!pack) throw new CatalogRpcError('P0001', 'Unknown pack.');
    try {
      const result = await withCatalogTransaction(async db => {
        await db.query("select pg_advisory_xact_lock(hashtextextended('economy:'||$1,0))", [user]);
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
        // Prepare the recipient under the same account lock/transaction as
        // settlement, avoiding a separate REST read and stale-snapshot retries.
        const preparedResult = await db.query<{ value: PreparedCatalogRecipient }>(
          'select public.bf_catalog_memory_prepare($1::uuid) value',
          [user],
        );
        const prepared = preparedResult.rows[0]?.value;
        if (!prepared) throw new CatalogRpcError('UNAVAILABLE', 'Pack selection could not be prepared.');
        if (prepared.revision !== catalog.revision) {
          throw new CatalogRpcError('PBC02', 'The reward catalog changed during pack preparation.');
        }
        const offer = packMemoryOffer(catalog, pack, prepared.recipient);
        const oracle = await initializeCatalogOracle(db, catalog, seed, prepared.recipient);
        return executeMemoryPackTransaction(oracle, {
          user, request, key, catalog, prepared, offer, seed,
        });
      });
      logger.info({ draws: pack.card_count, catalogQueriesDuringSelection: 0,
        revision: catalog.revision }, 'Pack selected from server-memory catalog and settled');
      return result;
    } catch (error) {
      if (!(error instanceof CatalogRpcError)) throw error;
      if (['PBC01', 'PBC02', 'PBC03', 'PBC12'].includes(error.code) && attempt < 3) {
        if (error.code === 'PBC02' || error.code === 'PBC12') memoryCatalog.invalidate();
        continue;
      }
      throw error;
    }
  }
  throw new CatalogRpcError('UNAVAILABLE', 'The collection is changing. Your pack is safe; resume the same opening.');
}

export async function runMemoryCatalogAction(
  user: string, authorization: string, rpc: string, args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (cachedRewardActions.has(rpc as Parameters<typeof runCachedReward>[1])) {
    return runCachedReward(user, rpc as Parameters<typeof runCachedReward>[1], args);
  }
  if (rpc === 'bf_variant_catalog') return memoryVariantCatalogPage(user, args);
  if (rpc === 'bf_trophy_state') return memoryTrophyState(user, authorization, args);
  if (rpc === 'bf_trophy_shop_snapshot') return memoryTrophyShopSnapshot(user, authorization, args);
  if (rpc === 'bf_cosmetics_state') return memoryCosmeticsState(user, authorization, args);
  if (rpc === 'bf_treasure_state') return memoryTreasureState(authorization, args);
  if (rpc === 'bf_treasure_profile_showcase') return memoryTreasureProfileShowcase(authorization, args);
  if (rpc === 'bf_admin_treasure_list') return memoryAdminTreasureList(authorization, args);
  if (!memoryCatalogActions.has(rpc)) throw new CatalogRpcError('P0001', 'Unknown catalog action.');
  if (rpc === 'bf_medals_gems_shop_state') {
    if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid Medals / Gems Shop request.');
    return catalogRpc<Record<string, unknown>>(rpc, args, authorization);
  }
  if (rpc === 'bf_medals_gems_shop_buy') {
    const request = args.p_request_id;
    const rotationStart = args.p_rotation_start;
    const slot = args.p_slot;
    const currency = args.p_currency;
    if (Object.keys(args).length !== 4 ||
        typeof request !== 'string' || !UUID.test(request) ||
        typeof rotationStart !== 'string' || !Number.isFinite(Date.parse(rotationStart)) ||
        typeof slot !== 'number' || !Number.isInteger(slot) || slot < 1 || slot > 20 ||
        (currency !== 'medals' && currency !== 'gems')) {
      throw new CatalogRpcError('P0001', 'Invalid Medals / Gems Shop purchase.');
    }
    return catalogRpc<Record<string, unknown>>(rpc, args, authorization);
  }
  if (rpc === 'bf_open_crate_inventory_item') return openMemoryPack(user, args, authorization);
  if (rpc === 'bf_trophy_machine_prize_page') return memoryTrophyPrizePage(user, args);
  const access = await authorizeMemoryCatalog(authorization, String(args.p_search ?? ''));
  // PostgreSQL LIKE escape syntax is a legacy search edge case. Keep its exact
  // behavior rather than interpreting backslashes differently in JavaScript.
  if (String(args.p_search ?? '').includes('\\') ||
      (rpc === 'bf_admin_fakimal_catalog' &&
       JSON.stringify(args.p_payload ?? {}).includes('\\'))) {
    return catalogRpc<Record<string, unknown>>(rpc, args, authorization);
  }
  const catalog = await memoryCatalog.get(access.revision);
  if (rpc === 'bf_admin_fakimal_catalog') {
    if (args.p_action !== 'list') return catalogRpc<Record<string, unknown>>(rpc, args, authorization);
    return memoryFakimalPage(catalog, args.p_payload);
  }
  if (rpc === 'bf_admin_trophy_machines') {
    if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid Trophy Machine request.');
    return { machines: [...(catalog.trophy_machines ?? [])].sort((a, b) =>
      a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)) };
  }
  if (rpc === 'bf_admin_trophy_machine_catalog') {
    const machineId = args.p_machine_id;
    if (Object.keys(args).length !== 1 || typeof machineId !== 'string' || !catalog.trophyMachinesById.has(machineId)) {
      throw new CatalogRpcError('P0001', 'Choose a valid Trophy Machine.');
    }
    const entries = [...(catalog.trophies ?? [])]
      .filter(trophy => trophy.machine_id === machineId && trophy.is_public === true)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))
      .map(({ id, name, image_path, active, created_at, is_public, owner_id, machine_id }) =>
        ({ id, name, image_path, active, created_at, is_public, owner_id, machine_id }));
    return { entries, total: entries.length };
  }
  if (rpc === 'bf_admin_trophy_list') {
    if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid trophy catalog request.');
    const entries = [...(catalog.trophies ?? [])]
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))
      .map(({ id, name, image_path, active, created_at }) => ({ id, name, image_path, active, created_at }));
    return { entries, total: entries.length };
  }
  return memoryAdminPage(catalog,
    rpc === 'bf_admin_removed_catalog' ? { ...args, p_retired: true } : args, access.search_lower);
}

function memoryFakimalPage(catalog: Awaited<ReturnType<typeof memoryCatalog.get>>, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CatalogRpcError('P0001', 'Invalid Fakimal catalog request.');
  }
  const payload = value as Record<string, unknown>;
  const page = payload.page ?? 0;
  const pageSize = payload.page_size ?? 40;
  const search = typeof payload.search === 'string' ? payload.search.trim().slice(0, 100).toLocaleLowerCase() : '';
  if (Object.keys(payload).some(key => !['search', 'page', 'page_size'].includes(key)) ||
      !Number.isInteger(page) || Number(page) < 0 || Number(page) > 100_000 ||
      !Number.isInteger(pageSize) || Number(pageSize) < 1 || Number(pageSize) > 100 ||
      (payload.search !== undefined && typeof payload.search !== 'string')) {
    throw new CatalogRpcError('P0001', 'Invalid Fakimal catalog page.');
  }
  // The snapshot is already ordered by PostgreSQL's created_at/name/id rules.
  const rows = (catalog.fakimals ?? []).filter(fakimal => fakimal.name.toLocaleLowerCase().includes(search));
  const offset = Number(page) * Number(pageSize);
  return {
    total: rows.length,
    entries: rows.slice(offset, offset + Number(pageSize)).map(({
      id, name, element, secondary_element, tertiary_element, power, rarity, complex_ability_id,
      image_path, still_image_path, animated_image_path, created_at, updated_at,
    }) => ({ id, name, element, secondary_element, tertiary_element, power, rarity, complex_ability_id,
      image_path, still_image_path, animated_image_path, created_at, updated_at })),
    used_ability_ids: [...new Set((catalog.fakimals ?? []).filter(f => f.rarity === 'one_of_one' && f.complex_ability_id)
      .map(f => f.complex_ability_id!))],
  };
}

async function memoryTrophyPrizePage(user: string, args: Record<string, unknown>) {
  if (Object.keys(args).some(key => !['p_machine_id', 'p_page'].includes(key)) ||
      typeof args.p_machine_id !== 'string' ||
      !Number.isInteger(args.p_page ?? 0) || Number(args.p_page ?? 0) < 0 || Number(args.p_page ?? 0) > 100_000) {
    throw new CatalogRpcError('P0001', 'Invalid Trophy Machine prize page.');
  }
  const access = await catalogRpc<{ revision: number; owned: {
    id: string; quantity: number; invaluable_quantity: number; monochrome_quantity: number;
  }[] }>('bf_catalog_memory_trophy_access', { p_user: user });
  const catalog = await memoryCatalog.get(access.revision);
  if (!catalog.trophyMachinesById.has(args.p_machine_id)) {
    throw new CatalogRpcError('P0001', 'This Trophy Machine does not exist.');
  }
  const owned = new Map(access.owned.map(row => [row.id, row]));
  const entries = (catalog.trophies ?? []).filter(trophy =>
    trophy.machine_id === args.p_machine_id && trophy.active &&
    (trophy.is_public === true || trophy.owner_id === user) && trophy.is_public !== false)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const page = Number(args.p_page ?? 0), pageSize = 9;
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  return {
    machine_id: args.p_machine_id, page, page_size: pageSize, page_count: pageCount, total_count: entries.length,
    items: entries.slice(page * pageSize, (page + 1) * pageSize).map(trophy => {
      const inventory = owned.get(trophy.id);
      return { id: trophy.id, name: trophy.name, image_path: trophy.image_path, active: trophy.active,
        created_at: trophy.created_at, is_public: trophy.is_public, owner_id: trophy.owner_id,
        machine_id: trophy.machine_id, quantity: inventory?.quantity ?? 0,
        invaluable_quantity: inventory?.invaluable_quantity ?? 0,
        monochrome_quantity: inventory?.monochrome_quantity ?? 0 };
    }),
  };
}

type TrophyMemoryAccess = {
  revision: number;
  balance: number;
  medals_balance: number;
  gems_balance: number;
  owned: { id: string; quantity: number; invaluable_quantity: number; monochrome_quantity: number }[];
  favorite_ids: string[];
  spotlight_enabled: boolean;
  spotlight: Record<string, unknown> | null;
  free_spins: { machine_id: string; ready_at: string }[];
};

type CosmeticsMemoryAccess = {
  revision: number;
  items: { id: string; key: string; kind: string; name: string; symbol: string;
    card_id: string | null; acquired_at: string; sticker_x?: number; sticker_y?: number }[];
  free_outline_assignments: { card_id: string; key: string }[];
  borderless_card_ids: string[];
  rarity_effects_off_card_ids: string[];
};

async function memoryCosmeticsState(user: string, authorization: string, args: Record<string, unknown>) {
  if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid cosmetics request.');
  const access = await catalogRpc<CosmeticsMemoryAccess>('bf_cosmetics_memory_access', {}, authorization);
  const catalog = await memoryCatalog.get(access.revision);
  const cosmeticCatalog = (catalog.cosmetics ?? [])
    .map(({ key, kind, name, symbol }) => ({ key, kind, name: name ?? '', symbol: symbol ?? '' }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  const freeNames = (catalog.cosmetics ?? []).filter(item =>
    item.key === 'outline-black' || item.key === 'outline-white')
    .map(({ key, kind, name, symbol }) => ({ key, kind, name: name ?? '', symbol: symbol ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  return {
    catalog: cosmeticCatalog, items: access.items ?? [], free_name_outlines: freeNames,
    free_outline_assignments: access.free_outline_assignments ?? [],
    borderless_card_ids: access.borderless_card_ids ?? [],
    rarity_effects_off_card_ids: access.rarity_effects_off_card_ids ?? [],
  };
}

type TreasureMemoryAccess = {
  revision: number;
  owned: { id: string; quantity: number; acquired_at: string }[];
  favorite_ids: string[];
};

async function memoryTreasureState(authorization: string, args: Record<string, unknown>) {
  if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid treasure collection request.');
  const access = await catalogRpc<TreasureMemoryAccess>('bf_treasure_memory_access', {}, authorization);
  const catalog = await memoryCatalog.get(access.revision);
  try {
    return treasureStateFromMemory(catalog, access);
  } catch {
    throw new CatalogRpcError('UNAVAILABLE', 'The treasure catalog is refreshing. Please try again.');
  }
}

async function memoryTreasureProfileShowcase(authorization: string, args: Record<string, unknown>) {
  if (Object.keys(args).length !== 1 || typeof args.p_profile !== 'string' || !UUID.test(args.p_profile)) {
    throw new CatalogRpcError('P0001', 'Invalid treasure profile request.');
  }
  const access = await catalogRpc<{ revision: number; favorite_ids: string[] }>(
    'bf_treasure_profile_memory_access', { p_profile: args.p_profile }, authorization,
  );
  const catalog = await memoryCatalog.get(access.revision);
  try {
    return { entries: treasureProfileFromMemory(catalog, access) };
  } catch {
    throw new CatalogRpcError('UNAVAILABLE', 'The treasure catalog is refreshing. Please try again.');
  }
}

async function memoryAdminTreasureList(authorization: string, args: Record<string, unknown>) {
  if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid treasure catalog request.');
  const access = await authorizeMemoryCatalog(authorization);
  const catalog = await memoryCatalog.get(access.revision);
  if (!catalog.treasures) {
    throw new CatalogRpcError('UNAVAILABLE', 'The treasure catalog is refreshing. Please try again.');
  }
  const entries = [...catalog.treasures]
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return { entries, total: entries.length };
}

async function trophyMemoryData(user: string, authorization: string, args: Record<string, unknown>) {
  if (Object.keys(args).length) throw new CatalogRpcError('P0001', 'Invalid Trophy Machine request.');
  const access = await catalogRpc<TrophyMemoryAccess>('bf_trophy_memory_access', {}, authorization);
  const catalog = await memoryCatalog.get(access.revision);
  return { access, catalog };
}

async function memoryTrophyState(user: string, authorization: string, args: Record<string, unknown>) {
  const { access, catalog } = await trophyMemoryData(user, authorization, args);
  const visible = (catalog.trophies ?? []).filter(trophy =>
    trophy.is_public === true || trophy.owner_id === user)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const toTrophy = (trophy: typeof visible[number]) => ({
    id: trophy.id, name: trophy.name, image_path: trophy.image_path,
    active: trophy.active, created_at: trophy.created_at,
  });
  const owned = access.owned.map(row => {
    const trophy = catalog.trophiesById.get(row.id);
    if (!trophy || (trophy.is_public !== true && trophy.owner_id !== user)) {
      throw new CatalogRpcError('UNAVAILABLE', 'The Trophy catalog is refreshing. Please try again.');
    }
    return { ...toTrophy(trophy), quantity: row.quantity,
      invaluable_quantity: row.invaluable_quantity, monochrome_quantity: row.monochrome_quantity };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const machines = (catalog.trophy_machines ?? []).map(machine => ({
    id: machine.id, name: machine.name, roll_cost: machine.roll_cost, image_path: machine.image_path,
    active: machine.active, sort_order: machine.sort_order, created_at: machine.created_at,
  }));
  return { balance: access.balance, machines, catalog: visible.map(toTrophy), owned,
    favorite_ids: access.favorite_ids ?? [], spotlight_enabled: access.spotlight_enabled,
    spotlight: access.spotlight };
}

async function memoryTrophyShopSnapshot(user: string, authorization: string, args: Record<string, unknown>) {
  const { access, catalog } = await trophyMemoryData(user, authorization, args);
  const visible = (catalog.trophies ?? []).filter(trophy => trophy.active &&
    (trophy.is_public === true || trophy.owner_id === user) && trophy.is_public !== false);
  const owned = new Map(access.owned.map(row => [row.id, row]));
  const freeSpins = new Map((access.free_spins ?? []).map(row => [row.machine_id, row.ready_at]));
  const machines = (catalog.trophy_machines ?? []).map(machine => ({
    id: machine.id, name: machine.name, roll_cost: machine.roll_cost, image_path: machine.image_path,
    active: machine.active, sort_order: machine.sort_order, created_at: machine.created_at,
    free_spin_ready_at: freeSpins.get(machine.id) ?? null,
  }));
  const catalog_counts = machines.map(machine => {
    const prizes = visible.filter(trophy => trophy.machine_id === machine.id);
    return {
      machine_id: machine.id, available_count: prizes.length,
      standard_collected_count: prizes.filter(trophy => {
        const copies = owned.get(trophy.id);
        return Math.max((copies?.quantity ?? 0) - (copies?.invaluable_quantity ?? 0) -
          (copies?.monochrome_quantity ?? 0), 0) > 0;
      }).length,
    };
  });
  return {
    balance: access.balance, medals_balance: access.medals_balance, gems_balance: access.gems_balance,
    machines, catalog_counts, spotlight: access.spotlight, spotlight_enabled: access.spotlight_enabled,
  };
}

async function memoryVariantCatalogPage(user: string, args: Record<string, unknown>) {
  const allowed = new Set(['p_parent', 'p_search', 'p_page', 'p_page_size', 'p_all']);
  if (Object.keys(args).some(key => !allowed.has(key)) ||
      (args.p_parent !== undefined && args.p_parent !== null && typeof args.p_parent !== 'string') ||
      typeof args.p_search !== 'string' || args.p_search.length > 100 ||
      !Number.isInteger(args.p_page ?? 0) || Number(args.p_page ?? 0) < 0 || Number(args.p_page ?? 0) > 100000 ||
      (args.p_page_size !== undefined && ![20, 30, 40].includes(Number(args.p_page_size))) ||
      (args.p_all !== undefined && typeof args.p_all !== 'boolean')) {
    throw new CatalogRpcError('P0001', 'Invalid variant filter.');
  }
  const access = await catalogRpc<{ revision: number; is_admin: boolean; owned: { id: string; copies: number }[] }>(
    'bf_catalog_memory_variant_access', { p_user: user });
  const catalog = await memoryCatalog.get(access.revision);
  const owned = new Map(access.owned.map(row => [row.id, row.copies]));
  const ownedVariants = new Set(owned.keys());
  const ownedParents = new Set((catalog.variants ?? []).filter(v => ownedVariants.has(v.id))
    .map(v => v.parent_identity).filter((identity): identity is string => !!identity));
  const parent = args.p_parent as string | null | undefined;
  const query = String(args.p_search ?? '').replace(/[%_]/g, '').toLocaleLowerCase();
  const entries = (catalog.variants ?? []).filter(v => (v.active || access.is_admin) &&
    (parent == null || (parent === '__standalone__' ? v.parent_identity === null : v.parent_identity === parent)) &&
    (v.parent_identity === null || !v.retired ||
      (parent != null && parent !== '__standalone__' && (access.is_admin || ownedParents.has(v.parent_identity)))) &&
    (v.label ?? '').toLocaleLowerCase().includes(query))
    .map(v => ({
      id: v.id, parent_identity: v.parent_identity, parent_name: v.parent_name ?? 'Creature',
      label: v.label ?? '', image_path: v.image_path ?? null, active: v.active, founder_username: v.founder_username ?? null,
      discovered_at: v.discovered_at ?? null, owned: ownedVariants.has(v.id), owned_quantity: owned.get(v.id) ?? 0,
      can_submit: v.founder_id === user && ownedVariants.has(v.id), standalone: v.parent_identity === null,
      standalone_stats: v.standalone_stats ?? null, effective_stats: v.effective_stats ?? null,
      ranked_prize: v.ranked_prize, exclusive: v.exclusive, beastdoku_reward: v.beastdoku_reward,
      raid_event_id: v.raid_event_id, room_raid_template_id: v.room_raid_template_id,
      art_uploaded_at: v.art_uploaded_at ?? null,
    }));
  const page = Number(args.p_page ?? 0), pageSize = Number(args.p_page_size ?? 40);
  return { entries: args.p_all === true ? entries : entries.slice(page * pageSize, (page + 1) * pageSize),
    total: entries.length, standalone_cards: true };
}
