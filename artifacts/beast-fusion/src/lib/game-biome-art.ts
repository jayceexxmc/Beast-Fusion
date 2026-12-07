import { BEASTDOKU_BIOMES, type BeastdokuBiomeId } from './beastdoku-biomes';

// All four web games use these exact asset URLs, never separately generated copies.
const artwork = import.meta.glob<string>('../assets/beastdoku-biomes/*.webp', {
  eager: true, query: '?url', import: 'default',
});

export const GAME_BIOME_ART = Object.fromEntries(BEASTDOKU_BIOMES.map(({ id }) => {
  const image = artwork[`../assets/beastdoku-biomes/${id}.webp`];
  if (!image) throw new Error(`Missing shared habitat artwork: ${id}`);
  return [id, image];
})) as Record<BeastdokuBiomeId, string>;
