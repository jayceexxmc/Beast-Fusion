// Shared puzzle/peg-board habitats. Pure metadata stays independent of asset bundlers.
export type BeastdokuBiomeId = 'beach' | 'jungle' | 'desert' | 'deep-sea' | 'volcanic'
  | 'sky' | 'night-sky' | 'forest' | 'river' | 'pond' | 'lake' | 'lagoon'
  | 'rocky-mountain' | 'japanese-garden' | 'tundra' | 'snow-mountain' | 'bog' | 'swamp' | 'savanna'
  | 'crystal-cavern' | 'aurora' | 'glacier' | 'island' | 'night-desert' | 'pirate-harbor'
  | 'snowy-forest' | 'storm-field' | 'canyon' | 'coral-reef' | 'sky-isles' | 'waterfall'
  | PeggleSceneBiomeId;
export type PeggleSceneBiomeId = 'twilight-orchard' | 'cinder-valley' | 'violet-spires'
  | 'sapphire-grotto' | 'solar-flare-ridge' | 'midnight-bloom' | 'glasswing-cavern'
  | 'amethyst-badlands' | 'glacial-aurora' | 'sunscorch-desert' | 'inferno-caldera'
  | 'dune-moonrise' | 'abyssal-current' | 'thunderstone-range' | 'sakura-lantern-shrine'
  | 'orchid-monsoon' | 'mirage-canyon' | 'baobab-savannah' | 'moonlit-coral-reef';
export type BeastdokuBiome = { id: BeastdokuBiomeId; name: string; tagline: string };

export const BEASTDOKU_BIOMES: readonly BeastdokuBiome[] = [
  { id: 'beach', name: 'Turtle Cove Beach', tagline: 'Warm sand, tide pools and a slow surf.' },
  { id: 'jungle', name: 'Canopy Jungle', tagline: 'Misty falls under a deep green roof.' },
  { id: 'desert', name: 'Dune Sea Desert', tagline: 'Golden dunes and quiet mesas at dusk.' },
  { id: 'deep-sea', name: 'Deep Sea Trench', tagline: 'Blue depths and drifting lights below the waves.' },
  { id: 'volcanic', name: 'Volcanic Highlands', tagline: 'Ember-lit stone beneath a smoking summit.' },
  { id: 'sky', name: 'Open Sky', tagline: 'Sunlit clouds above a wide blue world.' },
  { id: 'night-sky', name: 'Night Sky', tagline: 'A quiet horizon beneath a canopy of stars.' },
  { id: 'forest', name: 'Woodland Forest', tagline: 'Soft sunlight between old trees and ferns.' },
  { id: 'river', name: 'Winding River', tagline: 'Clear water flowing through a green valley.' },
  { id: 'pond', name: 'Lily Pond', tagline: 'Still water, lily pads and small ripples.' },
  { id: 'lake', name: 'Mountain Lake', tagline: 'Open water reflecting the distant peaks.' },
  { id: 'lagoon', name: 'Hidden Lagoon', tagline: 'Turquoise shallows sheltered by tropical cliffs.' },
  { id: 'rocky-mountain', name: 'Rocky Mountain', tagline: 'Weathered ridges high above the valley.' },
  { id: 'japanese-garden', name: 'Japanese Garden', tagline: 'A stone path beside a peaceful garden pond.' },
  { id: 'tundra', name: 'Arctic Tundra', tagline: 'Low grasses beneath a cool, open sky.' },
  { id: 'snow-mountain', name: 'Snow Mountain', tagline: 'Fresh snow on bright alpine slopes.' },
  { id: 'bog', name: 'Misty Bog', tagline: 'Mossy pools and low mist across the moor.' },
  { id: 'swamp', name: 'Cypress Swamp', tagline: 'Still channels winding between shaded roots.' },
  { id: 'savanna', name: 'Golden Savanna', tagline: 'Warm grasslands beneath spreading acacia trees.' },
  { id: 'crystal-cavern', name: 'Crystal Cavern', tagline: 'Luminous minerals lighting a quiet underground world.' },
  { id: 'aurora', name: 'Northern Aurora', tagline: 'Ribbons of light above a peaceful northern wilderness.' },
  { id: 'glacier', name: 'Glacier Fjord', tagline: 'Blue ice meeting still, cold water.' },
  { id: 'island', name: 'Driftwood Island', tagline: 'A sheltered tropical shore beyond the open sea.' },
  { id: 'night-desert', name: 'Moonlit Desert', tagline: 'Cool moonlight tracing the dunes.' },
  { id: 'pirate-harbor', name: 'Pirate Harbor', tagline: 'Distant sailing ships resting in a sheltered harbor.' },
  { id: 'snowy-forest', name: 'Snowpine Forest', tagline: 'Fresh snow resting on the evergreen branches.' },
  { id: 'storm-field', name: 'Storm Prairie', tagline: 'Wind sweeping the grass beneath dramatic clouds.' },
  { id: 'canyon', name: 'Sandstone Canyon', tagline: 'Warm stone walls surrounding a winding valley.' },
  { id: 'coral-reef', name: 'Coral Reef', tagline: 'Living coral beneath clear turquoise water.' },
  { id: 'sky-isles', name: 'Floating Sky Isles', tagline: 'Green islands drifting above a sea of clouds.' },
  { id: 'waterfall', name: 'Waterfall Basin', tagline: 'Cascading water flowing into a lush, quiet pool.' },
  { id: 'twilight-orchard', name: 'Twilight Orchard', tagline: 'Glowing fruit beside a quiet dusk-lit channel.' },
  { id: 'cinder-valley', name: 'Cinder Valley', tagline: 'Cool ash and turquoise steam across an ancient basin.' },
  { id: 'violet-spires', name: 'Violet Spires', tagline: 'Lavender stone needles rising into the dawn.' },
  { id: 'sapphire-grotto', name: 'Sapphire Grotto', tagline: 'Daylight touching a deep blue underground pool.' },
  { id: 'solar-flare-ridge', name: 'Solar Flare Ridge', tagline: 'A brilliant solar halo above glass-dark stone.' },
  { id: 'midnight-bloom', name: 'Midnight Bloom', tagline: 'Luminous flowers lighting a secluded night meadow.' },
  { id: 'glasswing-cavern', name: 'Glasswing Cavern', tagline: 'Translucent mineral wings above still water.' },
  { id: 'amethyst-badlands', name: 'Amethyst Badlands', tagline: 'Purple terraces and sculpted hoodoos at dusk.' },
  { id: 'glacial-aurora', name: 'Glacial Aurora', tagline: 'Bright aurora ribbons over fractured blue ice.' },
  { id: 'sunscorch-desert', name: 'Sunscorch Desert', tagline: 'Sun-white salt and an arch above the dry lakebed.' },
  { id: 'inferno-caldera', name: 'Inferno Caldera', tagline: 'Dark stone rings surrounding a molten heart.' },
  { id: 'dune-moonrise', name: 'Dune Moonrise', tagline: 'Silver-blue ridges beneath a rising amber moon.' },
  { id: 'abyssal-current', name: 'Abyssal Current', tagline: 'Luminous currents sweeping through a silent trench.' },
  { id: 'thunderstone-range', name: 'Thunderstone Range', tagline: 'Lightning flashing behind sharp basalt towers.' },
  { id: 'sakura-lantern-shrine', name: 'Sakura Lantern Shrine', tagline: 'Golden lanterns along a blossom-strewn stairway.' },
  { id: 'orchid-monsoon', name: 'Orchid Monsoon', tagline: 'Orchid blossoms beneath a curtain of tropical rain.' },
  { id: 'mirage-canyon', name: 'Mirage Canyon', tagline: 'Pale canyon walls reflected in a shimmering salt pan.' },
  { id: 'baobab-savannah', name: 'Baobab Savannah', tagline: 'An ancient baobab reflected beneath the evening stars.' },
  { id: 'moonlit-coral-reef', name: 'Moonlit Coral Reef', tagline: 'Silver moonbeams beneath a dark coral arch.' },
] as const;

export const DEFAULT_BEASTDOKU_BIOME: BeastdokuBiome = BEASTDOKU_BIOMES[0];
/** Frozen release catalogs: adding artwork must not remap a saved puzzle. */
export const BEASTDOKU_BIOME_CATALOGS = {
  1: ['beach', 'jungle', 'desert'],
  2: [
    'beach', 'jungle', 'desert', 'deep-sea', 'volcanic', 'sky', 'night-sky',
    'forest', 'river', 'pond', 'lake', 'lagoon', 'rocky-mountain',
    'japanese-garden', 'tundra', 'snow-mountain', 'bog', 'swamp', 'savanna',
  ],
  3: [
    'beach', 'jungle', 'desert', 'deep-sea', 'volcanic', 'sky', 'night-sky',
    'forest', 'river', 'pond', 'lake', 'lagoon', 'rocky-mountain',
    'japanese-garden', 'tundra', 'snow-mountain', 'bog', 'swamp', 'savanna',
    'crystal-cavern', 'aurora', 'glacier', 'island', 'night-desert', 'pirate-harbor',
    'snowy-forest', 'storm-field', 'canyon', 'coral-reef', 'sky-isles', 'waterfall',
  ],
  4: [
    'beach', 'jungle', 'desert', 'deep-sea', 'volcanic', 'sky', 'night-sky',
    'forest', 'river', 'pond', 'lake', 'lagoon', 'rocky-mountain',
    'japanese-garden', 'tundra', 'snow-mountain', 'bog', 'swamp', 'savanna',
    'crystal-cavern', 'aurora', 'glacier', 'island', 'night-desert', 'pirate-harbor',
    'snowy-forest', 'storm-field', 'canyon', 'coral-reef', 'sky-isles', 'waterfall',
    'twilight-orchard', 'cinder-valley', 'violet-spires', 'sapphire-grotto',
    'solar-flare-ridge', 'midnight-bloom', 'glasswing-cavern', 'amethyst-badlands',
    'glacial-aurora', 'sunscorch-desert', 'inferno-caldera', 'dune-moonrise',
    'abyssal-current', 'thunderstone-range', 'sakura-lantern-shrine', 'orchid-monsoon',
    'mirage-canyon', 'baobab-savannah', 'moonlit-coral-reef',
  ],
} as const satisfies Record<number, readonly BeastdokuBiomeId[]>;

/** FNV-1a 32-bit hash with a final avalanche mix for even distribution. */
export function hashPuzzleId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Stable per-puzzle biome: same id gives the same biome on every device. */
export function beastdokuBiomeFor(puzzleId: string | null | undefined, catalogVersion = 1): BeastdokuBiome {
  if (!puzzleId) return DEFAULT_BEASTDOKU_BIOME;
  // Missing metadata belongs to a cached puzzle from the original release.
  const catalog = catalogVersion >= 4 ? BEASTDOKU_BIOME_CATALOGS[4]
    : catalogVersion === 3 ? BEASTDOKU_BIOME_CATALOGS[3]
    : catalogVersion === 2 ? BEASTDOKU_BIOME_CATALOGS[2] : BEASTDOKU_BIOME_CATALOGS[1];
  const biomeId = catalog[hashPuzzleId(puzzleId) % catalog.length];
  return BEASTDOKU_BIOMES.find(biome => biome.id === biomeId)!;
}
