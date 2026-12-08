import snapshot from './offline-animal-catalog.json';

export type OfflineAnimalCatalogEntry = {
  id: string;
  name: string;
  element: 'Air' | 'Earth' | 'Water';
  power: number;
  rarity: string;
  species: string;
  art_seed: number;
};

const bundledSnapshot = snapshot as {
  schemaVersion: number;
  exportedAt: string;
  source: string;
  animals: OfflineAnimalCatalogEntry[];
};

if (bundledSnapshot.schemaVersion !== 1 || !Array.isArray(bundledSnapshot.animals)) {
  throw new Error('The bundled animal catalog has an unsupported format.');
}

export const OFFLINE_ANIMAL_CATALOG_EXPORTED_AT = bundledSnapshot.exportedAt;
export const OFFLINE_ANIMAL_CATALOG: readonly OfflineAnimalCatalogEntry[] = bundledSnapshot.animals;
