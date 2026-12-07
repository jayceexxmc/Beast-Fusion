export const SHARED_ART_PREFIX = 'shared:';

export function normalizeCardCropZoom(value?: number | null): number {
  const zoom = Number(value);
  return Number.isFinite(zoom) ? Math.max(1, Math.min(2.5, zoom)) : 1;
}

export type CardArtDisplayInput = {
  id?: string | null;
  owner_id?: string | null;
  category?: string | null;
  image_path?: string | null;
  shared_image_path?: string | null;
  discovery_private_image_path?: string | null;
  discovery_art_status?: string | null;
};

export type FusionArtSource = 'uploaded' | 'generated' | 'other';

function isGeneratedFusionArt(card: CardArtDisplayInput) {
  const path = card.image_path;
  if (card.category !== 'Fusion' || !path || !card.owner_id || !card.id) return false;
  if (path === `${card.owner_id}/reward-fusions/${card.id}.jpg`) return true;
  const prefix = `${card.owner_id}/fusions/`;
  const taggedGeneratedPrefix = `${prefix}generated/`;
  if (path.startsWith(taggedGeneratedPrefix)) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/i
      .test(path.slice(taggedGeneratedPrefix.length));
  }
  return path === `${prefix}${card.id}.jpg`;
}

export function fusionArtSource(card: CardArtDisplayInput): FusionArtSource | null {
  if (card.category !== 'Fusion' || !card.image_path) return null;
  if (isGeneratedFusionArt(card)) return 'generated';
  if (!card.owner_id || !card.id) return 'other';

  const path = card.image_path;
  const ownedCardPrefix = `${card.owner_id}/${card.id}/`;
  if (
    path.startsWith(`${card.owner_id}/fusions/uploaded/`)
    || path.startsWith(`${ownedCardPrefix}uploaded/`)
    || path.startsWith(`${ownedCardPrefix}cloudflare-crops/`)
  ) return 'uploaded';
  if (path.startsWith(`${ownedCardPrefix}cloudflare-retries/`)) return 'generated';

  // Fusion art created before its source was encoded in the path cannot be
  // reliably distinguished from a player-uploaded JPEG.
  if (path.startsWith(`${card.owner_id}/fusions/`) && /\.jpe?g$/i.test(path)) return 'other';
  return 'uploaded';
}

/**
 * Founder previews are private only while review is pending or revision is requested.
 * After approval, generated fusion art yields to the newly shared catalog artwork,
 * while a player's own uploaded image remains their personal choice.
 */
export function cardDisplayArtPath(card: CardArtDisplayInput): string | null {
  if (
    card.discovery_private_image_path
    && (card.discovery_art_status === 'pending' || card.discovery_art_status === 'revision')
  ) {
    return `discovery:${card.discovery_private_image_path}`;
  }
  if (card.shared_image_path && isGeneratedFusionArt(card)) {
    return `${SHARED_ART_PREFIX}${card.shared_image_path}`;
  }
  if (card.image_path) return card.image_path;
  return card.shared_image_path ? `${SHARED_ART_PREFIX}${card.shared_image_path}` : null;
}
