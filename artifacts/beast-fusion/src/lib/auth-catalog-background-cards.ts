import type { AuthShowcaseCard } from '@workspace/api-client-react';

const MAX_CARDS = 144;
const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythical'] as const;

function shuffle<T>(list: T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Keep every rarity present, favor Fusions when available, and fill with unique animals otherwise. */
export function pickAuthShowcaseCards(cards: AuthShowcaseCard[]): AuthShowcaseCard[] {
  const valid = cards.filter((card) => card && card.image_url);
  const pool = shuffle(valid);
  const chosen = new Set<AuthShowcaseCard>();
  for (const rarity of RARITIES) {
    const hit = pool.find((card) => card.rarity === rarity && card.category === 'Fusion')
      ?? pool.find((card) => card.rarity === rarity);
    if (hit) chosen.add(hit);
  }
  const fusions = pool.filter((card) => card.category === 'Fusion' && !chosen.has(card));
  const animals = pool.filter((card) => card.category !== 'Fusion' && !chosen.has(card));
  const fusionCount = () => [...chosen].filter((card) => card.category === 'Fusion').length;

  for (const fusion of fusions) {
    if (chosen.size >= MAX_CARDS || fusionCount() >= 11) break;
    chosen.add(fusion);
  }
  for (const animal of animals) {
    if (chosen.size >= MAX_CARDS) break;
    if (fusionCount() > 0 && fusionCount() <= (chosen.size + 1) / 2) break;
    chosen.add(animal);
  }
  for (const fusion of fusions) {
    if (chosen.size >= MAX_CARDS) break;
    chosen.add(fusion);
  }
  return shuffle([...chosen]);
}
