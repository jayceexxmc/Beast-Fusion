import { SHARED_ART_PREFIX } from './beast-db';

export type CrateArtFamily = 'earth' | 'water' | 'air' | 'epic' | 'mythic' | 'general';
export type CrateArt = { family: CrateArtFamily; closed: string; open: string };
const path = (name: string) => `${SHARED_ART_PREFIX}crate-opening/${name}-transparent-v1.webp`;
const ART: Record<CrateArtFamily, CrateArt> = {
  earth: { family: 'earth', closed: path('earth_closed'), open: path('earth_open') },
  water: { family: 'water', closed: path('water_closed'), open: path('water_open') },
  air: { family: 'air', closed: path('air_closed'), open: path('air_open') },
  epic: { family: 'epic', closed: path('epic_closed'), open: path('epic_open') },
  mythic: { family: 'mythic', closed: path('mythic_closed'), open: path('mythic_open') },
  general: { family: 'general', closed: path('general_closed'), open: path('general_open') },
};

/** Each default crate tier uses transparent family art; Mythic and Mythic+ share galaxy art. */
export function crateArt(crateKey?: string): CrateArt | null {
  if (crateKey === 'mythic' || crateKey === 'mythic_plus') return ART.mythic;
  if (crateKey === 'epic' || crateKey === 'enchanted') return ART.epic;
  return ART[crateKey === 'earth' || crateKey === 'water' || crateKey === 'air' ? crateKey : 'general'];
}
