import { requireDb } from './beast-db';
import { catalogMemoryRpc } from './catalog-memory-api';

export type TreasureRarity =
  | 'common'
  | 'uncommon'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'mythical'
  | 'one_of_one';

export type TreasureCatalogItem = {
  id: string;
  name: string;
  rarity: TreasureRarity;
  image_path: string;
  sell_value: number;
  active: boolean;
  created_at?: string;
  image_url?: string;
};

export type OwnedTreasure = TreasureCatalogItem & {
  quantity: number;
  acquired_at: string;
};

export type TreasureState = {
  owned: OwnedTreasure[];
  favorite_ids: string[];
};

export type TreasureSaleReceipt = {
  treasure_id: string;
  quantity: number;
  coins_awarded: number;
  coins_remaining: number;
  already_applied: boolean;
};

export type TreasureProfileEntry = Pick<
  TreasureCatalogItem,
  'id' | 'name' | 'rarity' | 'image_path'
>;

const TREASURE_BUCKET = 'care-treasures';

function withImageUrl<T extends { image_path: string }>(item: T): T & { image_url: string } {
  return { ...item, image_url: treasureImageUrl(item.image_path) };
}

export function treasureImageUrl(imagePath: string): string {
  return requireDb().storage.from(TREASURE_BUCKET).getPublicUrl(imagePath).data.publicUrl;
}

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

async function memoryRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await catalogMemoryRpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function loadTreasureState(): Promise<TreasureState> {
  const state = await memoryRpc<TreasureState>('bf_treasure_state');
  if (!state || !Array.isArray(state.owned) || !Array.isArray(state.favorite_ids)) {
    throw new Error('Your treasure collection could not be confirmed. Please retry.');
  }
  return { ...state, owned: state.owned.map(withImageUrl) };
}

export async function setTreasureFavorites(ids: string[]): Promise<{ favorite_ids: string[] }> {
  return rpc('bf_treasure_set_favorites', { p_treasure_ids: ids });
}

export async function sellTreasure(
  treasureId: string,
  quantity: number,
  requestId: string,
): Promise<TreasureSaleReceipt> {
  return rpc('bf_treasure_sell', {
    p_treasure_id: treasureId,
    p_quantity: quantity,
    p_request_id: requestId,
  });
}

export async function loadTreasureProfileShowcase(profileId: string): Promise<TreasureProfileEntry[]> {
  const result = await memoryRpc<{ entries: TreasureProfileEntry[] }>('bf_treasure_profile_showcase', {
    p_profile: profileId,
  });
  const entries = result?.entries;
  if (!Array.isArray(entries)) throw new Error('The treasure showcase could not be loaded.');
  return entries.map(withImageUrl);
}

export async function loadAdminTreasureCatalog(): Promise<TreasureCatalogItem[]> {
  const result = await memoryRpc<{ entries: TreasureCatalogItem[] }>('bf_admin_treasure_list');
  if (!result || !Array.isArray(result.entries)) {
    throw new Error('The treasure catalog could not be loaded.');
  }
  return result.entries.map(withImageUrl);
}

export async function saveAdminTreasure(input: {
  id?: string | null;
  display_name: string;
  rarity: TreasureRarity;
  image_path: string;
  sell_value: number;
  active: boolean;
}): Promise<TreasureCatalogItem> {
  const result = await rpc<TreasureCatalogItem>('bf_admin_treasure_save', {
    p_payload: input,
  });
  return withImageUrl(result);
}

export async function uploadTreasureImage(file: File, userId: string): Promise<string> {
  if (file.type !== 'image/png') throw new Error('Treasure artwork must be a PNG image.');
  if (file.size < 1 || file.size > 8 * 1024 * 1024) {
    throw new Error('Treasure artwork must be 8 MB or smaller.');
  }
  const path = `admin/${userId}/${crypto.randomUUID()}.png`;
  const { error } = await requireDb().storage.from(TREASURE_BUCKET).upload(path, file, {
    contentType: 'image/png',
    cacheControl: '86400',
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeTreasureImage(path: string): Promise<void> {
  const { error } = await requireDb().storage.from(TREASURE_BUCKET).remove([path]);
  if (error) throw new Error(error.message);
}
