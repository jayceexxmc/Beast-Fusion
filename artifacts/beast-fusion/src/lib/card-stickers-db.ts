import { useEffect, useState } from 'react';
import { requireDb } from './beast-db';

export type CardStickerCatalogItem = {
  key: string;
  name: string;
  symbol: string;
  imagePath: string;
  imageUrl: string;
  exclusive: boolean;
};

type StickerRow = { key: string; kind: string; name: string; symbol: string; image_path: string | null; exclusive?: boolean };

let catalog: CardStickerCatalogItem[] = [];
let imageByKey = new Map<string, string>();
let loaded = false;
let failedUntil = 0;
let pending: Promise<CardStickerCatalogItem[]> | null = null;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());

export async function loadCardStickerCatalog(force = false): Promise<CardStickerCatalogItem[]> {
  if (!force && loaded) return catalog;
  if (!force && Date.now() < failedUntil) throw new Error('Card sticker catalog is temporarily unavailable.');
  if (pending) {
    try { await pending; } catch (error) { if (!force) throw error; }
    if (!force) return catalog;
    return loadCardStickerCatalog(true);
  }

  pending = (async () => {
    const db = requireDb();
    const { data, error } = await db.from('bf_cosmetic_catalog')
      .select('key,kind,name,symbol,image_path,exclusive')
      .eq('kind', 'sticker')
      .order('name');
    if (error) throw new Error(error.message);
    const rows = ((data ?? []) as StickerRow[]).filter((row) => row.image_path);
    catalog = rows.map((row) => ({
      key: row.key,
      name: row.name,
      symbol: row.symbol,
      exclusive: row.exclusive === true,
      imagePath: row.image_path!,
      imageUrl: db.storage.from('card-stickers').getPublicUrl(row.image_path!).data.publicUrl,
    }));
    imageByKey = new Map(catalog.map((item) => [item.key, item.imageUrl]));
    loaded = true;
    failedUntil = 0;
    publish();
    return catalog;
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

export function useCardStickerImage(key: string | null | undefined) {
  const [, setVersion] = useState(0);
  useEffect(() => {
    if (!key?.startsWith('custom-sticker-')) return;
    let alive = true;
    const update = () => { if (alive) setVersion((value) => value + 1); };
    listeners.add(update);
    void loadCardStickerCatalog().catch(() => undefined);
    return () => { alive = false; listeners.delete(update); };
  }, [key]);
  return key ? imageByKey.get(key) ?? null : null;
}

export async function uploadCardStickerImage(file: File, userId: string) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Use a PNG, JPEG, or WebP image. Transparent PNG or WebP is recommended.');
  }
  if (file.size < 1 || file.size > 8 * 1024 * 1024) throw new Error('Sticker artwork must be 8 MB or smaller.');
  const extension = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
  const path = `admin/${userId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await requireDb().storage.from('card-stickers').upload(path, file, {
    contentType: file.type,
    cacheControl: '86400',
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeCardStickerImage(path: string) {
  const { error } = await requireDb().storage.from('card-stickers').remove([path]);
  if (error) throw new Error(error.message);
}

export async function saveCardSticker(payload: { key: string; display_name: string; image_path: string; exclusive: boolean }) {
  const { data, error } = await requireDb().rpc('bf_admin_card_sticker_save', { p_payload: payload });
  if (error) throw new Error(error.message);
  loaded = false;
  await loadCardStickerCatalog(true);
  return data as { key: string; display_name: string; image_path: string; exclusive: boolean };
}
