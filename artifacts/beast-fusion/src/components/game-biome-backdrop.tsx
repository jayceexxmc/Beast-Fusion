import { GAME_BIOME_ART } from '@/lib/game-biome-art';
import type { BeastdokuBiome } from '@/lib/beastdoku-biomes';
import '../pages/beastdoku.css';

export function GameBiomeBackdrop({ biome, testId }: { biome: BeastdokuBiome; testId: string }) {
  return <>
    <div className="bdk-habitat" aria-hidden="true">
      <img key={biome.id} src={GAME_BIOME_ART[biome.id]} alt="" decoding="async" />
    </div>
    <figure className="bdk-vista" data-testid={testId} aria-hidden="true">
      <img key={biome.id} src={GAME_BIOME_ART[biome.id]} alt="" decoding="async" />
      <figcaption><b>{biome.name}</b><span>{biome.tagline}</span></figcaption>
    </figure>
  </>;
}
