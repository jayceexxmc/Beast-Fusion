import { useEffect, useState } from 'react';
import { requireDb } from './beast-db';
import { AVATAR_HAT_STYLES, type AvatarHatStyle } from './avatar-cosmetics';

export type AvatarHatCatalogItem = AvatarHatStyle & {
  cosmetic_type: 'hat';
  imagePath: string | null;
  isExclusive: boolean;
};

type HatRow = {
  cosmetic_key: string; display_name: string; image_path: string | null;
  image_scale: number | string; image_offset_x: number | string; image_offset_y: number | string;
  is_exclusive: boolean;
};

let styles: AvatarHatStyle[] = AVATAR_HAT_STYLES;
let rows: AvatarHatCatalogItem[] = [];
let loaded = false;
let failedUntil = 0;
let pending: Promise<AvatarHatCatalogItem[]> | null = null;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());

export async function loadAvatarHatCatalog(force = false): Promise<AvatarHatCatalogItem[]> {
  if (!force && loaded) return rows;
  if (!force && Date.now() < failedUntil) throw new Error('Avatar hat catalog is temporarily unavailable.');
  if (pending) return pending;

  pending = (async () => {
    const db = requireDb();
    const { data, error } = await db.from('bf_avatar_cosmetic_catalog')
      .select('cosmetic_key,display_name,image_path,image_scale,image_offset_x,image_offset_y,is_exclusive')
      .eq('cosmetic_type', 'hat')
      .order('display_name');
    if (error) throw new Error(error.message);

    const catalogRows = ((data ?? []) as HatRow[]).map((row): AvatarHatCatalogItem => {
      const imageUrl = row.image_path
        ? db.storage.from('avatar-hats').getPublicUrl(row.image_path).data.publicUrl
        : null;
      return {
        key: row.cosmetic_key,
        name: row.display_name,
        symbol: '',
        scale: 1,
        cosmetic_type: 'hat',
        imagePath: row.image_path,
        imageUrl,
        imageScale: Number(row.image_scale) || 1,
        imageOffsetX: Number(row.image_offset_x) || 0,
        imageOffsetY: Number(row.image_offset_y) || 0,
        isExclusive: row.is_exclusive === true,
      };
    });
    const byKey = new Map(catalogRows.map((row) => [row.key, row]));
    const builtin = AVATAR_HAT_STYLES.map((style) => {
      const row = byKey.get(style.key);
      return row ? { ...style, ...row } : { ...style, isExclusive: false };
    });
    const known = new Set(AVATAR_HAT_STYLES.map((style) => style.key));
    rows = catalogRows;
    styles = [...builtin, ...catalogRows.filter((row) => !known.has(row.key))];
    loaded = true;
    failedUntil = 0;
    publish();
    return rows;
  })();
  try {
    return await pending;
  } catch (error) {
    failedUntil = Date.now() + 30_000;
    throw error;
  } finally {
    pending = null;
  }
}

export function useAvatarHatStyles() {
  const [value, setValue] = useState(styles);
  useEffect(() => {
    let alive = true;
    const update = () => { if (alive) setValue(styles); };
    listeners.add(update);
    void loadAvatarHatCatalog().catch(() => undefined);
    return () => { alive = false; listeners.delete(update); };
  }, []);
  return value;
}

export function avatarHatImageUrl(path: string | null | undefined) {
  if (!path) return null;
  return requireDb().storage.from('avatar-hats').getPublicUrl(path).data.publicUrl;
}

export async function uploadAvatarHatImage(file: File, userId: string) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Use a PNG, JPEG, or WebP image. Transparent PNG or WebP is recommended.');
  }
  if (file.size < 1 || file.size > 8 * 1024 * 1024) throw new Error('Avatar hat artwork must be 8 MB or smaller.');
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `admin/${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await requireDb().storage.from('avatar-hats').upload(path, file, { contentType: file.type, cacheControl: '86400', upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeAvatarHatImage(path: string) {
  const { error } = await requireDb().storage.from('avatar-hats').remove([path]);
  if (error) throw new Error(error.message);
}

export async function saveAvatarHat(payload: {
  key: string; display_name: string; image_path: string; image_scale: number; image_offset_x: number; image_offset_y: number;
  is_exclusive: boolean;
}) {
  const { data, error } = await requireDb().rpc('bf_admin_avatar_hat_save', { p_payload: payload });
  if (error) throw new Error(error.message);
  loaded = false;
  return data as { key: string; display_name: string; image_path: string; image_scale: number; image_offset_x: number; image_offset_y: number; is_exclusive: boolean };
}

export async function refreshAvatarHatStyles() {
  const catalog = await loadAvatarHatCatalog(true);
  publish();
  return catalog;
}
