import type { BeastdokuBiomeId } from './beastdoku-biomes';

/** Native board accents follow the painting, independently of system light/dark mode. */
const HUES: Record<BeastdokuBiomeId, number> = {
  beach: 192, jungle: 151, desert: 27, 'deep-sea': 204, volcanic: 12,
  sky: 211, 'night-sky': 250, forest: 95, river: 180, pond: 165,
  lake: 208, lagoon: 183, 'rocky-mountain': 35, 'japanese-garden': 36,
  tundra: 215, 'snow-mountain': 206, bog: 88, swamp: 134, savanna: 38,
  'crystal-cavern': 276, aurora: 178, glacier: 192, island: 174,
  'night-desert': 226, 'pirate-harbor': 202, 'snowy-forest': 206,
  'storm-field': 210, canyon: 20, 'coral-reef': 185, 'sky-isles': 208, waterfall: 155,
  'twilight-orchard': 285, 'cinder-valley': 215, 'violet-spires': 275,
  'sapphire-grotto': 204, 'solar-flare-ridge': 32, 'midnight-bloom': 278,
  'glasswing-cavern': 174, 'amethyst-badlands': 303, 'glacial-aurora': 190,
  'sunscorch-desert': 35, 'inferno-caldera': 350, 'dune-moonrise': 222,
  'abyssal-current': 202, 'thunderstone-range': 263, 'sakura-lantern-shrine': 335,
  'orchid-monsoon': 173, 'mirage-canyon': 203, 'baobab-savannah': 283,
  'moonlit-coral-reef': 220,
};

export function gameBiomeColors(id: BeastdokuBiomeId) {
  const hue = HUES[id];
  const accentHue = (hue + 25) % 360;
  return {
    paper: `hsla(${hue}, 28%, 13%, .95)`,
    alternate: `hsla(${hue}, 28%, 17%, .95)`,
    ink: 'hsl(45, 35%, 94%)',
    lightPiece: 'hsl(45, 35%, 94%)',
    darkPiece: 'hsl(225, 30%, 10%)',
    redPiece: 'hsl(8, 66%, 44%)',
    user: `hsl(${accentHue}, 80%, 82%)`,
    line: `hsl(${hue}, 26%, 39%)`,
    region: `hsl(${accentHue}, 56%, 72%)`,
    selected: `hsl(${hue}, 34%, 28%)`,
    peer: `hsl(${hue}, 28%, 22%)`,
    lightSquare: `hsla(${hue}, 28%, 75%, .88)`,
    darkSquare: `hsla(${hue}, 28%, 18%, .88)`,
    veil: `hsla(${hue}, 30%, 10%, .82)`,
  };
}
