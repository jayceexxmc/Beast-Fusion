import { cardImageUrl, requireDb } from './beast-db';
import type { OwnedTrophy, Trophy, TrophyMachine, TrophyPurchase, TrophySpotlight } from '@/components/trophies-ui';
import { rankedCustomArtUrl } from './ranked-db';
import { retryTrophyRequest } from './trophy-retry';
import { catalogMemoryRpc } from './catalog-memory-api';

export type TrophyState = {
  balance: number;
  machines: TrophyMachine[];
  catalog: Trophy[];
  owned: OwnedTrophy[];
  favorite_ids: string[];
  spotlight?: TrophySpotlight;
  spotlight_enabled?: boolean;
};

export type TrophyMachineCatalogCount = {
  machine_id: string;
  available_count: number;
  standard_collected_count: number;
};

export type TrophyShopSnapshot = {
  balance: number;
  medals_balance: number;
  gems_balance: number;
  machines: TrophyMachine[];
  catalog_counts: TrophyMachineCatalogCount[];
  spotlight?: TrophySpotlight;
  spotlight_enabled?: boolean;
};

export type TrophyPrizePage = {
  machine_id: string;
  page: number;
  page_size: number;
  page_count: number;
  total_count: number;
  items: OwnedTrophy[];
};

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) {
    const status = (error as typeof error & { status?: number }).status;
    throw Object.assign(new Error(error.message), { code: error.code, status });
  }
  return data as T;
}

async function memoryRpc<T>(name: Parameters<typeof catalogMemoryRpc>[0], args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await catalogMemoryRpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
  return data as T;
}

async function withImageUrl<T extends Trophy>(trophy: T): Promise<T> {
  // Trophy paths are catalog-relative; the shared prefix routes them to the
  // private catalog-art bucket instead of the card-art bucket.
  let imageUrl = '';
  try {
    imageUrl = (await cardImageUrl(trophy.image_path ? `shared:${trophy.image_path}` : null)) ?? '';
  } catch {
    // A missing image should not hide trophy data or block a purchase receipt.
  }
  return { ...trophy, image_url: imageUrl };
}

async function withMachineImage(machine: TrophyMachine): Promise<TrophyMachine> {
  let imageUrl = '';
  try {
    imageUrl = (await cardImageUrl(machine.image_path ? `shared:${machine.image_path}` : null)) ?? '';
  } catch {
    // The machine remains usable with its built-in fallback artwork.
  }
  return {
    ...machine,
    image_url: imageUrl,
  };
}

async function withImageUrls<T extends Trophy>(trophies: T[]): Promise<T[]> {
  return Promise.all(trophies.map(withImageUrl));
}

export async function loadTrophyState(): Promise<TrophyState> {
  const state = await memoryRpc<Omit<TrophyState, 'catalog' | 'owned'> & { catalog: Trophy[]; owned: OwnedTrophy[] }>(
    'bf_trophy_state');
  const [machines, spotlightTrophy] = await Promise.all([
    Promise.all((state.machines ?? []).map(withMachineImage)),
    state.spotlight?.trophy ? withImageUrl(state.spotlight.trophy) : Promise.resolve(null),
  ]);
  const spotlight = state.spotlight ? { ...state.spotlight, trophy: spotlightTrophy } : undefined;
  // Keep catalogue/ownership data independent from signing hundreds of art URLs.
  // TrophyArt resolves artwork only when that trophy is actually rendered.
  return {
    ...state,
    machines,
    catalog: state.catalog ?? [],
    owned: state.owned ?? [],
    spotlight,
  };
}

export async function loadTrophyShopSnapshot(): Promise<TrophyShopSnapshot> {
  const state = await memoryRpc<TrophyShopSnapshot>('bf_trophy_shop_snapshot');
  const [machines, spotlightTrophy] = await Promise.all([
    Promise.all((state.machines ?? []).map(withMachineImage)),
    state.spotlight?.trophy ? withImageUrl(state.spotlight.trophy) : Promise.resolve(null),
  ]);
  return {
    ...state,
    machines,
    catalog_counts: state.catalog_counts ?? [],
    spotlight: state.spotlight ? { ...state.spotlight, trophy: spotlightTrophy } : undefined,
  };
}

export async function loadTrophyCurrencyBalances(): Promise<Pick<TrophyShopSnapshot, 'medals_balance' | 'gems_balance'>> {
  const state = await memoryRpc<Pick<TrophyShopSnapshot, 'medals_balance' | 'gems_balance'>>('bf_trophy_shop_snapshot');
  return {
    medals_balance: state.medals_balance,
    gems_balance: state.gems_balance,
  };
}

export function loadTrophyMachinePrizePage(machineId: string, page: number): Promise<TrophyPrizePage> {
  return memoryRpc<TrophyPrizePage>('bf_trophy_machine_prize_page', {
    p_machine_id: machineId,
    p_page: Math.max(0, Math.floor(page)),
  });
}

export async function buyRandomTrophy(requestId: string, machineId: string): Promise<TrophyPurchase> {
  return retryTrophyRequest(async () => {
    const purchase = await memoryRpc<TrophyPurchase>('bf_trophy_buy', { p_request_id: requestId, p_machine_id: machineId });
    return { ...purchase, trophy: await withImageUrl(purchase.trophy) };
  });
}

export type RetiredTrophyCurrency = 'gems' | 'medals';

export async function buyRetiredTrophy(
  requestId: string,
  machineId: string,
  currency: RetiredTrophyCurrency,
): Promise<TrophyPurchase> {
  return retryTrophyRequest(async () => {
    const purchase = await memoryRpc<TrophyPurchase>('bf_trophy_buy_retired', {
      p_request_id: requestId,
      p_machine_id: machineId,
      p_currency: currency,
    });
    return { ...purchase, trophy: await withImageUrl(purchase.trophy) };
  });
}

export async function claimFreeTrophy(requestId: string, machineId: string): Promise<TrophyPurchase> {
  return retryTrophyRequest(async () => {
    const receipt = await memoryRpc<TrophyPurchase>('bf_trophy_free_roll', { p_request_id: requestId, p_machine_id: machineId });
    return { ...receipt, trophy: await withImageUrl(receipt.trophy) };
  });
}

export type TrophyCraftResult = {
  trophy: OwnedTrophy;
  quantity: number;
  invaluable_quantity: number;
  monochrome_quantity: number;
  standard_quantity: number;
  already_applied: boolean;
};

export async function craftInvaluableTrophy(trophyId: string, requestId: string): Promise<TrophyCraftResult> {
  const result = await rpc<TrophyCraftResult>('bf_trophy_craft_invaluable', {
    p_trophy_id: trophyId,
    p_request_id: requestId,
  });
  return { ...result, trophy: await withImageUrl(result.trophy) };
}

export const setTrophyFavorites = (ids: string[]) =>
  rpc<{ favorite_ids: string[] }>('bf_trophy_set_favorites', { p_trophy_ids: ids });

export async function setTrophySpotlightEnabled(enabled: boolean): Promise<boolean> {
  const result = await rpc<{ spotlight_enabled: boolean }>('bf_trophy_set_spotlight_enabled', { p_enabled: enabled });
  if (typeof result?.spotlight_enabled !== 'boolean') throw new Error('The spotlight odds setting could not be saved.');
  return result.spotlight_enabled;
}

export async function loadTrophyShowcase(profileId: string): Promise<Trophy[]> {
  const trophies = await rpc<Trophy[]>('bf_trophy_profile_showcase', { p_profile: profileId });
  return withImageUrls(trophies);
}

export async function loadAdminTrophyCatalog(machineId?: string): Promise<Trophy[]> {
  const result = machineId
    ? await memoryRpc<{ entries: Trophy[] }>('bf_admin_trophy_machine_catalog', { p_machine_id: machineId })
    : await memoryRpc<{ entries: Trophy[] }>('bf_admin_trophy_list');
  return result.entries;
}

export async function saveAdminTrophy(input: { id?: string | null; machine_id?: string; name: string; image_path: string; active: boolean }): Promise<Trophy> {
  const trophy = input.machine_id
    ? await rpc<Trophy>('bf_admin_trophy_machine_trophy_save', {
      p_machine_id: input.machine_id,
      p_trophy_id: input.id ?? null,
      p_name: input.name,
      p_image_path: input.image_path,
      p_active: input.active,
    })
    : await rpc<Trophy>('bf_admin_trophy_save', {
      p_trophy_id: input.id ?? null,
      p_name: input.name,
      p_image_path: input.image_path,
      p_active: input.active,
    });
  return withImageUrl(trophy);
}

export async function loadAdminTrophyMachines(): Promise<TrophyMachine[]> {
  const { machines } = await memoryRpc<{ machines: TrophyMachine[] }>('bf_admin_trophy_machines');
  return Promise.all(machines.map(withMachineImage));
}

export async function saveAdminTrophyMachine(input: {
  id?: string | null;
  name: string;
  roll_cost: number;
  image_path: string | null;
  active: boolean;
}): Promise<TrophyMachine> {
  const machine = await rpc<TrophyMachine>('bf_admin_trophy_machine_save', {
    p_machine_id: input.id ?? null,
    p_name: input.name,
    p_roll_cost: input.roll_cost,
    p_image_path: input.image_path,
    p_active: input.active,
  });
  return withMachineImage(machine);
}

export type CustomTrophyRequest = {
  id: string; user_id: string; username?: string; status: 'pending' | 'approved' | 'rejected';
  name: string; image_path: string; image_url?: string; is_public: boolean; admin_note: string | null; created_at: string;
  trophy_id?: string | null;
};

export async function submitCustomTrophyVoucher(input: { voucher_id: string; name: string; image_path: string; is_public: boolean }) {
  return rpc<{ status: string; request_id: string }>('bf_custom_trophy_submit', {
    p_voucher_id: input.voucher_id,
    p_name: input.name,
    p_image_path: input.image_path,
    p_is_public: input.is_public,
  });
}

export async function loadAdminCustomTrophies(): Promise<CustomTrophyRequest[]> {
  const requests = await rpc<CustomTrophyRequest[]>('bf_admin_custom_trophy_requests');
  return Promise.all(requests.map(async request => ({
    ...request,
    image_url: (await rankedCustomArtUrl(request.image_path)) ?? '',
  }))) as Promise<CustomTrophyRequest[]>;
}

export function reviewCustomTrophy(id: string, approve: boolean, note: string) {
  return rpc<void>('bf_admin_custom_trophy_review', { p_id: id, p_approve: approve, p_note: note });
}
