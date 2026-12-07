import type { Challenge } from './beast-db';

export type ScoringCard = { element: string; secondary_element?: string | null; tertiary_element?: string | null; category: string; rarity?: string | null; power: number };
export type PointPart = { label: string; points: number };
export const ARENA_REVEAL_MS = 6500;
export function highestPowerInHand(cards: readonly { power: number }[]): number | null {
  if (!cards.length) return null;
  return cards.reduce((highest, card) => Math.max(highest, card.power), Number.NEGATIVE_INFINITY);
}
export function cardPointParts(card: ScoringCard, challenge: Challenge, turn: number, opponents?: ScoringCard[]): PointPart[] {
  const multiplier = turn === 6 ? 2 : 1;
  const elements = challenge.biomes?.length ? challenge.biomes : [challenge.biome];
  const owned = [card.element, card.secondary_element, card.tertiary_element];
  const parts: PointPart[] = elements.filter(e => owned.includes(e)).map(e => ({ label: e, points: 2 * multiplier }));
  if (['mythical', 'mythic'].includes((card.rarity || '').toLowerCase())) parts.push({ label: 'Mythic', points: multiplier });
  if (challenge.ranked && challenge.category && (challenge.category === 'Fusion') === (card.category === 'Fusion')) parts.push({ label: challenge.category === 'Fusion' ? 'Fusion' : 'Animal', points: multiplier });
  const powerHit = challenge.rank === 'Range' ? challenge.powers?.includes(card.power)
    : opponents && opponents.every(other => challenge.rank === 'Highest' ? card.power >= other.power : card.power <= other.power);
  if (powerHit) parts.push({ label: 'Power', points: multiplier });
  return parts;
}
export function cardPointPreview(card: ScoringCard, challenge: Challenge, turn: number) {
  const multiplier = turn === 6 ? 2 : 1;
  // Ties score too: no legal card can beat 0 for Lowest or 10 for Highest.
  const powerGuaranteed = (challenge.rank === 'Lowest' && card.power === 0)
    || (challenge.rank === 'Highest' && card.power === 10) ? multiplier : 0;
  const guaranteed = cardPointParts(card, challenge, turn).reduce((sum, part) => sum + part.points, 0) + powerGuaranteed;
  const conditional = challenge.rank === 'Range' || powerGuaranteed ? 0 : multiplier;
  return { guaranteed, conditional, powerGuaranteed,
    text: `${guaranteed} pts${powerGuaranteed ? ` (includes +${powerGuaranteed} Power guaranteed)` : conditional ? ` +${conditional} if Power wins` : ''}` };
}
export function arenaPlace(scores: number[], seat: number): number {
  return 1 + scores.filter(score => score > (scores[seat] ?? 0)).length;
}
export function ordinal(place: number) { return `${place}${place === 1 ? 'st' : place === 2 ? 'nd' : place === 3 ? 'rd' : 'th'}`; }
