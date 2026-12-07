const packOfferKeys: Record<string, string> = {
  air_pack: 'air',
  earth_pack: 'earth',
  water_pack: 'water',
  wild_pack: 'wild',
  mythic_pack: 'mythic',
  fusion_pack: 'fusion',
};

export function roguelitePackVisualId(id: string, requestedVisualId?: string | null) {
  if (id === 'mythic_pack' || id.startsWith('ability_mythic_pack_')) return 'mythic_pack';
  return requestedVisualId ?? id;
}

export function roguelitePackArtworkPath(
  id: string,
  requestedVisualId: string | null | undefined,
  offers: { key: string; pack_closed_image_path?: string | null }[],
) {
  const visualId = roguelitePackVisualId(id, requestedVisualId);
  const offerKey = packOfferKeys[visualId] ?? visualId;
  return offers.find((offer) => offer.key === offerKey)?.pack_closed_image_path ?? null;
}
