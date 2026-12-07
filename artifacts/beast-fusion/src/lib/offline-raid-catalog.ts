export type OfflineRaidCosmeticReward = {
  key: string;
  kind: string;
  name: string;
};

export type OfflineRaidBossSnapshot = {
  name: string;
  power: number;
  rarity: string;
  element: string;
  secondaryElement: string | null;
  tertiaryElement: string | null;
  abilityId: string | null;
};

export type OfflineRaidTemplate = {
  id: string;
  name: string;
  defaultDifficultyId: 'easy' | 'normal' | 'hard' | 'legendary' | 'nightmare';
  boss: OfflineRaidBossSnapshot;
  bossArt: string;
  backgroundArt: string | null;
  boostedElements: string[];
  injuryOdds: {
    fatigued: number;
    injured: number;
    wounded: number;
  };
  petPills: number;
  cosmetics: OfflineRaidCosmeticReward[];
};

// Read-only snapshot of the six currently available room-raid templates.
// HP and fixed rewards intentionally come from offline-raid-balance.ts.
export const OFFLINE_ROOM_RAID_CATALOG_EXPORTED_AT = '2026-12-07';

export const OFFLINE_ROOM_RAID_TEMPLATES: OfflineRaidTemplate[] = [
  {
    id: '8149b6e8-5339-42ee-962f-e1cf5343e6a4',
    name: 'Beholder',
    defaultDifficultyId: 'hard',
    boss: {
      name: 'Beholder',
      power: 0,
      rarity: 'legendary',
      element: 'Earth',
      secondaryElement: 'Air',
      tertiaryElement: null,
      abilityId: 'territorial',
    },
    bossArt: 'offline/raids/beholder-boss.webp',
    backgroundArt: 'offline/raids/beholder-background.webp',
    boostedElements: ['Air'],
    injuryOdds: { fatigued: 3, injured: 1.5, wounded: 0.5 },
    petPills: 0,
    cosmetics: [
      { key: 'footer-amethyst', kind: 'footer_color', name: 'Amethyst Card Footer' },
      { key: 'ember', kind: 'border', name: 'Ember Glow' },
    ],
  },
  {
    id: '5f1ec7ad-f28e-456e-94cb-badb0a0438b6',
    name: 'Crimson Wyvern',
    defaultDifficultyId: 'hard',
    boss: {
      name: 'Water Dragon',
      power: 5,
      rarity: 'common',
      element: 'Earth',
      secondaryElement: null,
      tertiaryElement: null,
      abilityId: null,
    },
    bossArt: 'offline/raids/crimson-wyvern-boss.webp',
    backgroundArt: null,
    boostedElements: ['Water'],
    injuryOdds: { fatigued: 3, injured: 1.5, wounded: 0.5 },
    petPills: 10,
    cosmetics: [
      { key: 'scales', kind: 'border', name: 'Dragon Scales' },
    ],
  },
  {
    id: '02b34885-c11f-47c9-a2f9-1d3510110992',
    name: 'Displacer Beast',
    defaultDifficultyId: 'hard',
    boss: {
      name: 'Displacer Beast',
      power: 2,
      rarity: 'epic',
      element: 'Earth',
      secondaryElement: null,
      tertiaryElement: null,
      abilityId: 'decoy',
    },
    bossArt: 'offline/raids/displacer-beast-boss.webp',
    backgroundArt: 'offline/raids/displacer-beast-background.webp',
    boostedElements: [],
    injuryOdds: { fatigued: 3, injured: 1.5, wounded: 0.5 },
    petPills: 0,
    cosmetics: [
      { key: 'footer-lilac', kind: 'footer_color', name: 'Lilac Card Footer' },
      { key: 'aurora-canopy', kind: 'border', name: 'Aurora Canopy' },
    ],
  },
  {
    id: '5f0c2687-46da-4f36-8447-8cd44ddc2e32',
    name: 'Minotaur',
    defaultDifficultyId: 'hard',
    boss: {
      name: 'Minotaur',
      power: 5,
      rarity: 'common',
      element: 'Earth',
      secondaryElement: null,
      tertiaryElement: null,
      abilityId: 'shove',
    },
    bossArt: 'offline/raids/minotaur-boss.webp',
    backgroundArt: 'offline/raids/minotaur-background.webp',
    boostedElements: ['Air'],
    injuryOdds: { fatigued: 3, injured: 1.5, wounded: 0.5 },
    petPills: 0,
    cosmetics: [],
  },
  {
    id: 'f120accb-85bd-4dd7-a948-52242c52e7ec',
    name: 'Mothman',
    defaultDifficultyId: 'hard',
    boss: {
      name: 'Mothman',
      power: 8,
      rarity: 'epic',
      element: 'Air',
      secondaryElement: 'Earth',
      tertiaryElement: null,
      abilityId: null,
    },
    bossArt: 'offline/raids/mothman-boss.webp',
    backgroundArt: 'offline/raids/mothman-background.webp',
    boostedElements: ['Air'],
    injuryOdds: { fatigued: 3, injured: 1.5, wounded: 0.5 },
    petPills: 15,
    cosmetics: [
      { key: 'biolume', kind: 'border', name: 'Bioluminescent Glow' },
      { key: 'moon', kind: 'sticker', name: 'Crescent Moon' },
    ],
  },
  {
    id: '519edf42-e338-4e24-9249-73c4b2b52f80',
    name: 'Royal Vampire Cédric',
    defaultDifficultyId: 'hard',
    boss: {
      name: 'Vampire',
      power: 0,
      rarity: 'mythical',
      element: 'Earth',
      secondaryElement: 'Air',
      tertiaryElement: null,
      abilityId: 'vampiric',
    },
    bossArt: 'offline/raids/royal-vampire-boss.webp',
    backgroundArt: 'offline/raids/royal-vampire-background.webp',
    boostedElements: ['Water'],
    injuryOdds: { fatigued: 3, injured: 1.5, wounded: 0.5 },
    petPills: 10,
    cosmetics: [
      {
        key: 'custom-sticker-ff4f6c24-37b0-4b2c-a3a1-e5c0316d06c2',
        kind: 'sticker',
        name: 'Royal Vampire Cedric',
      },
      { key: 'blazing-fire', kind: 'border', name: 'Blazing Fire' },
      { key: 'name-animated-sunset', kind: 'name_color', name: 'Animated Sunset' },
    ],
  },
];
