/** Automatic card-surface overlays. Dependency-free so it can be checked with plain Node. */
export type EffectCard = {
  id?: string | null;
  rarity?: string | null; category?: string | null; variant_id?: string | null;
  is_golden?: boolean | null; is_monochrome?: boolean | null;
  cosmetics?: { particle?: string | null; rarity_effects?: 'off' | null } | null;
  element?: string | null; secondary_element?: string | null; tertiary_element?: string | null;
};
const distinctElements = (c: EffectCard) => new Set([c.element, c.secondary_element, c.tertiary_element].filter(Boolean)).size;
/** Mythical rarity (authoritative card rarity). */
export const isMythicalCard = (c?: EffectCard | null) => !!c && c.rarity === 'mythical';
/** Triple-element Mythical Fusion: real third element, three distinct elements, Fusion category. */
export const isTripleMythicalFusion = (c?: EffectCard | null) =>
  !!c && isMythicalCard(c) && c.category === 'Fusion' && !!c.tertiary_element && distinctElements(c) === 3;
/** Variant: only the authoritative equipped variant_id. */
export const isVariantCard = (c?: EffectCard | null) => !!c && typeof c.variant_id === 'string' && c.variant_id.length > 0;
export type CardEffect = 'mythic-sparkles' | 'mythic-rainbow-sheen' | 'hologram' | 'legendary-sparkles' | 'verdant-particles' | 'verdant-sheen' | 'rare-sheen' | 'rare-triangles' | 'epic-hologram' | 'epic-confetti' | 'sparkle' | 'variant' | 'fusion-swirl' | 'golden' | 'monochrome';
export type CardEffectQuality = 'full' | 'grid';
export type CardEffectVariation = {
  hueDegrees: number;
  saturationPercent: number;
  particleScale: number;
  speedMultiplier: number;
  directionDegrees: number;
  shapeVariant: number;
  phaseOffsetSeconds: number;
};

/** Only compare the card fields that affect rarity/finish overlay output. */
export function sameCardEffectAppearance(a?: EffectCard | null, b?: EffectCard | null): boolean {
  if (a === b) return true;
  if (!a || !b) return !a && !b;
  return a.id === b.id
    && a.rarity === b.rarity
    && a.category === b.category
    && a.variant_id === b.variant_id
    && a.is_golden === b.is_golden
    && a.is_monochrome === b.is_monochrome
    && a.cosmetics?.rarity_effects === b.cosmetics?.rarity_effects
    && a.element === b.element
    && a.secondary_element === b.secondary_element
    && a.tertiary_element === b.tertiary_element;
}

/** Stable, restrained per-copy variation keeps same-rarity cards from animating identically. */
export function cardEffectVariation(cardId?: string | null): CardEffectVariation {
  if (!cardId) return {
    hueDegrees: 0,
    saturationPercent: 100,
    particleScale: 1,
    speedMultiplier: 1,
    directionDegrees: 0,
    shapeVariant: 0,
    phaseOffsetSeconds: 0,
  };
  let hash = 2166136261;
  for (const char of cardId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return {
    hueDegrees: (hash % 9 - 4) * 9,
    saturationPercent: 90 + ((hash >>> 8) % 31),
    particleScale: 0.78 + ((hash >>> 4) % 45) / 100,
    speedMultiplier: 0.78 + ((hash >>> 10) % 45) / 100,
    directionDegrees: (hash >>> 16) % 360,
    shapeVariant: (hash >>> 25) % 4,
    phaseOffsetSeconds: ((hash >>> 21) % 16) / 10,
  };
}
const GRID_CARD_EFFECTS = new Set<CardEffect>([
  'mythic-rainbow-sheen',
  'hologram',
  'verdant-sheen',
  'rare-sheen',
  'epic-hologram',
  'variant',
  'fusion-swirl',
  'golden',
  'monochrome',
]);
/** Keep the main finish visible in card grids while skipping particle-heavy overlays. */
export function cardEffectsForQuality(effects: readonly CardEffect[], quality: CardEffectQuality = 'full'): CardEffect[] {
  return quality === 'full' ? [...effects] : effects.filter(effect => GRID_CARD_EFFECTS.has(effect));
}
/** Keep alternating particles for compact hand cards while preserving their spread across each pattern. */
export function particleSubset<T>(particles: readonly T[], reduceParticles: boolean): readonly T[] {
  return reduceParticles ? particles.filter((_, index) => index % 2 === 0) : particles;
}
/** Stable per-variant phase so foil cards cycle through the palette at different offsets. */
export function variantColorPhase(c?: EffectCard | null): number {
  const variantId = c?.variant_id;
  if (!variantId) return 0;
  let hash = 2166136261;
  for (const char of variantId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash % 8;
}
export function cardEffects(c?: EffectCard | null): CardEffect[] {
  const out: CardEffect[] = [];
  const finished = Boolean(c?.is_golden || c?.is_monochrome);
  const variant = isVariantCard(c);
  const rarityEffectsOff = c?.cosmetics?.rarity_effects === 'off';
  if (!finished && !rarityEffectsOff) {
    if (c?.category === 'Fusion') out.push('fusion-swirl');
    if (isMythicalCard(c)) out.push('mythic-rainbow-sheen', ...(!variant ? ['mythic-sparkles' as const] : []));
    else if (c?.rarity === 'legendary') out.push('hologram', ...(!variant ? ['legendary-sparkles' as const] : []));
    else if (c?.rarity === 'epic') out.push('epic-hologram', ...(!variant ? ['epic-confetti' as const] : []));
    else if (c?.rarity === 'rare' && !variant) out.push('rare-sheen', 'rare-triangles');
    else if (c?.rarity === 'uncommon') out.push(...(!variant ? ['verdant-particles' as const] : []), 'verdant-sheen');
    if (isTripleMythicalFusion(c)) out.push('sparkle');
    if (variant) out.push('variant');
  }
  if (c?.is_golden) out.push('golden');
  if (c?.is_monochrome) out.push('monochrome');
  return out;
}
