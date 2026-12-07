import { SHARED_ART_PREFIX } from './card-art-display';

export function tradingMarketVariantArtworkPath(imagePath: string | null): string | null {
  if (!imagePath) return null;
  return imagePath.startsWith(SHARED_ART_PREFIX) ? imagePath : `${SHARED_ART_PREFIX}${imagePath}`;
}
