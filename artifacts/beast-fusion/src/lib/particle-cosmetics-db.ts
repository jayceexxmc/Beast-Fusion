import { useEffect, useState } from 'react';
import { requireDb } from './beast-db';
import type { PreparedApng } from './apng-assets';

export type CustomParticleAsset = {
  key: string;
  name: string;
  symbol: string;
  image_path: string;
  particle_duration_ms: number;
  exclusive: boolean;
};

let cachedCatalog: CustomParticleAsset[] | null = null;
let catalogPromise: Promise<CustomParticleAsset[]> | null = null;

function parseCatalog(data: unknown): CustomParticleAsset[] {
  if (!Array.isArray(data)) throw new Error('Particle catalog response was invalid.');
  return data.filter((entry): entry is CustomParticleAsset => {
    if (!entry || typeof entry !== 'object') return false;
    const value = entry as Partial<CustomParticleAsset>;
    return typeof value.key === 'string' &&
      typeof value.name === 'string' &&
      typeof value.image_path === 'string' &&
      Number.isInteger(value.particle_duration_ms) &&
      typeof value.exclusive === 'boolean';
  });
}

export function particleAssetUrl(path: string) {
  return `/api/storage/public-objects?path=${encodeURIComponent(path)}`;
}

export async function customParticleCatalog(force = false): Promise<CustomParticleAsset[]> {
  if (force) {
    cachedCatalog = null;
    catalogPromise = null;
  }
  if (cachedCatalog) return cachedCatalog;
  if (!catalogPromise) {
    catalogPromise = Promise.resolve(requireDb().rpc('bf_card_particle_catalog')).then(({ data, error }) => {
      if (error) throw error;
      cachedCatalog = parseCatalog(data);
      return cachedCatalog;
    }).catch((error) => {
      catalogPromise = null;
      throw error;
    });
  }
  return catalogPromise!;
}

export function useCustomParticleAsset(key?: string | null) {
  const [asset, setAsset] = useState<CustomParticleAsset | null>(null);
  useEffect(() => {
    let live = true;
    setAsset(null);
    if (!key?.startsWith('custom-particle-')) return () => { live = false; };
    customParticleCatalog().then((catalog) => {
      if (live) setAsset(catalog.find((item) => item.key === key) ?? null);
    }).catch(() => {
      if (live) setAsset(null);
    });
    return () => { live = false; };
  }, [key]);
  return asset;
}

export async function uploadParticleApng(prepared: PreparedApng) {
  const db = requireDb();
  const { data: sessionData, error: sessionError } = await db.auth.getSession();
  if (sessionError || !sessionData.session?.access_token) throw new Error('Sign in again before uploading.');
  const response = await fetch('/api/beast/admin/card-particle-assets/upload-url', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionData.session.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filename: prepared.file.name,
      size: prepared.file.size,
      content_type: 'image/apng',
    }),
  });
  const result = await response.json().catch(() => ({})) as { upload_url?: string; image_path?: string; error?: string };
  if (!response.ok || !result.upload_url || !result.image_path) {
    throw new Error(result.error || 'Could not prepare the APNG upload.');
  }
  const uploadResponse = await fetch(result.upload_url, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/apng' },
    body: prepared.file,
  });
  if (!uploadResponse.ok) throw new Error('The APNG upload did not finish. Please retry.');
  return result.image_path;
}

export async function saveParticleCosmetic(input: {
  key: string;
  display_name: string;
  image_path: string;
  particle_duration_ms: number;
  exclusive: boolean;
}) {
  const { error } = await requireDb().rpc('bf_admin_card_particle_save', { p_payload: input });
  if (error) throw error;
  await customParticleCatalog(true);
}
