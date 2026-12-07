export type FakimalArtworkSources = {
  image_path?: string | null;
  image_url?: string | null;
  fakimal_still_art_path?: string | null;
  fakimal_still_art_url?: string | null;
  fakimal_animated_art_path?: string | null;
  fakimal_animated_art_url?: string | null;
};

export function artworkForCardFx<T extends FakimalArtworkSources>(
  appearance: T | undefined,
  cardFxEnabled: boolean,
  forceAnimated = false,
): T | undefined {
  if (!appearance) return appearance;
  const preferAnimation = cardFxEnabled || forceAnimated;
  const preferredPath = preferAnimation
    ? appearance.fakimal_animated_art_path
    : appearance.fakimal_still_art_path;
  const preferredUrl = preferAnimation
    ? appearance.fakimal_animated_art_url
    : appearance.fakimal_still_art_url;
  if (!preferredPath && !preferredUrl) return appearance;
  return {
    ...appearance,
    image_path: preferredPath ?? null,
    image_url: preferredUrl ?? null,
  };
}
