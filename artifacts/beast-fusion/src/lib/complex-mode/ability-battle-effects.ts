import type { ComplexAbilityId } from './rules';

/** Trajectory language: each motion tells the player WHAT the ability does. */
export type AbilityBattleMotion =
  | 'burst'     // radiate outward (aura / empower)
  | 'rise'      // lift upward (buff / growth)
  | 'rain'      // fall onto the lane (debuff / spray)
  | 'drain'     // pulled inward from enemies (steal / absorb)
  | 'strike'    // diagonal slash across (damage)
  | 'orbit'     // circle the card (passive / watch)
  | 'dome'      // arc closing overhead (protection)
  | 'zigzag'    // jagged bolt (zap / sting)
  | 'sweep'     // horizontal dash (movement / relocation)
  | 'spiral'    // inward spiral (arcane / copy / nullify)
  | 'slam'      // heavy drop with impact (crush / mass)
  | 'split'     // two groups part (split / escape)
  | 'clone';    // echo copies sideways (summons / copies)

export type AbilityBattleGlyph =
  | 'plus' | 'heart' | 'heartPulse' | 'shield' | 'shieldCheck' | 'shieldPlus' | 'swords' | 'sword'
  | 'leaf' | 'sprout' | 'zap' | 'skull' | 'droplet' | 'droplets' | 'egg' | 'copy' | 'magnet'
  | 'wind' | 'eye' | 'eyeOff' | 'ghost' | 'flame' | 'crown' | 'users' | 'footprints' | 'anchor'
  | 'waves' | 'feather' | 'target' | 'crosshair' | 'lock' | 'ban' | 'bug' | 'repeat' | 'move'
  | 'radar' | 'biohazard' | 'flask' | 'hourglass' | 'gem' | 'coins' | 'mountain' | 'bone'
  | 'arrowUp' | 'arrowDown' | 'chevronsUp' | 'sparkles' | 'star' | 'link' | 'moon' | 'sun'
  | 'snowflake' | 'triangle' | 'circleDot' | 'scissors' | 'refresh' | 'layers' | 'hand';

export type AbilityBattlePalette =
  | 'verdant' | 'tide' | 'ember' | 'venom' | 'storm' | 'gold' | 'dusk' | 'frost'
  | 'blood' | 'moss' | 'coral' | 'ivory' | 'abyss' | 'amber' | 'orchid' | 'slate';

export type AbilityBattleSilhouette =
  | 'healing' | 'protection' | 'damage' | 'poison' | 'zap' | 'movement' | 'summon'
  | 'control' | 'steal' | 'buff' | 'arcane' | 'destroy';

export type AbilityBattleEffect = {
  silhouette: AbilityBattleSilhouette;
  motion: AbilityBattleMotion;
  glyph: AbilityBattleGlyph;
  /** Primary motif silhouette (same value as glyph), exposed for tests. */
  motif: AbilityBattleGlyph;
  accent: AbilityBattleGlyph;
  palette: AbilityBattlePalette;
  /** Particles rendered (bounded 6..14). */
  count: number;
  /** Short readable caption shown on the core badge. */
  cue: string;
};

export const ABILITY_BATTLE_PALETTES: Record<AbilityBattlePalette, { primary: string; secondary: string }> = {
  verdant: { primary: '#6ff2a0', secondary: '#e9ffb8' },
  tide: { primary: '#5fd2ff', secondary: '#c9f6ff' },
  ember: { primary: '#ff8a5c', secondary: '#ffd27a' },
  venom: { primary: '#b7f04a', secondary: '#7a4dd8' },
  storm: { primary: '#ffe766', secondary: '#7fd8ff' },
  gold: { primary: '#ffd36b', secondary: '#fff1c2' },
  dusk: { primary: '#c98cff', secondary: '#ffb3d9' },
  frost: { primary: '#a8e8ff', secondary: '#f2fbff' },
  blood: { primary: '#ff5f6d', secondary: '#ffb0a0' },
  moss: { primary: '#a7d86b', secondary: '#f3e3a0' },
  coral: { primary: '#ff9db0', secondary: '#ffe0c4' },
  ivory: { primary: '#f3ead2', secondary: '#c9b98f' },
  abyss: { primary: '#5aa0ff', secondary: '#9cf0d8' },
  amber: { primary: '#ffb547', secondary: '#ff7a4a' },
  orchid: { primary: '#e48bff', secondary: '#8be0ff' },
  slate: { primary: '#b7c4ff', secondary: '#e1e6ff' },
};

const e = (
  silhouette: AbilityBattleSilhouette, motion: AbilityBattleMotion, glyph: AbilityBattleGlyph,
  accent: AbilityBattleGlyph, palette: AbilityBattlePalette, count: number, cue: string,
): AbilityBattleEffect => ({ silhouette, motion, glyph, motif: glyph, accent, palette, count, cue });

export const COMPLEX_ABILITY_BATTLE_EFFECTS: Record<ComplexAbilityId, AbilityBattleEffect> = {
  herd: e('summon', 'clone', 'users', 'footprints', 'moss', 8, 'Herd'),
  pack_leader: e('buff', 'rise', 'crown', 'users', 'gold', 10, 'Lead'),
  allogenic: e('summon', 'split', 'layers', 'plus', 'tide', 8, 'Slot+'),
  hoard: e('buff', 'drain', 'coins', 'gem', 'gold', 12, 'Hoard'),
  nullified: e('control', 'spiral', 'ban', 'lock', 'slate', 10, 'Null'),
  sprayer: e('poison', 'rain', 'droplets', 'arrowDown', 'venom', 14, 'Spray'),
  grouper: e('buff', 'orbit', 'users', 'plus', 'tide', 10, 'Group'),
  devour: e('destroy', 'drain', 'bone', 'skull', 'blood', 10, 'Devour'),
  consumer: e('steal', 'spiral', 'skull', 'gem', 'amber', 12, 'Consume'),
  protector: e('protection', 'dome', 'shieldCheck', 'shield', 'tide', 11, 'Guard'),
  brooder: e('summon', 'slam', 'egg', 'sprout', 'coral', 7, 'Egg'),
  klepto: e('steal', 'drain', 'hand', 'coins', 'amber', 10, 'Steal'),
  mimicry: e('arcane', 'clone', 'copy', 'repeat', 'orchid', 10, 'Mimic'),
  thanatosis: e('protection', 'orbit', 'moon', 'hourglass', 'slate', 8, 'Still'),
  autotomy: e('movement', 'split', 'scissors', 'triangle', 'coral', 10, 'Split'),
  batesian_mimicry: e('arcane', 'orbit', 'eyeOff', 'hourglass', 'dusk', 8, 'Hidden'),
  decoy: e('protection', 'drain', 'target', 'crosshair', 'ember', 10, 'Decoy'),
  healer: e('healing', 'rise', 'heartPulse', 'plus', 'verdant', 12, 'Heal'),
  forager: e('buff', 'rise', 'leaf', 'sprout', 'moss', 9, 'Forage'),
  crusher: e('destroy', 'slam', 'mountain', 'skull', 'ember', 10, 'Crush'),
  pack: e('summon', 'clone', 'footprints', 'users', 'amber', 12, 'Pack'),
  leech: e('steal', 'drain', 'droplet', 'heart', 'blood', 10, 'Leech'),
  farmer: e('buff', 'rise', 'sprout', 'sun', 'moss', 8, 'Farm'),
  zombificate: e('control', 'sweep', 'skull', 'magnet', 'venom', 10, 'Turn'),
  torpor: e('protection', 'spiral', 'refresh', 'moon', 'frost', 10, 'Invert'),
  poisonous: e('poison', 'burst', 'biohazard', 'droplet', 'venom', 14, 'Poison'),
  commander: e('buff', 'burst', 'crown', 'star', 'gold', 10, '+Play'),
  pronking: e('movement', 'sweep', 'chevronsUp', 'footprints', 'moss', 9, 'Leap'),
  traveler: e('movement', 'sweep', 'footprints', 'move', 'ivory', 9, 'Travel'),
  blast: e('damage', 'burst', 'flame', 'target', 'ember', 14, 'Blast'),
  supporter: e('healing', 'rise', 'plus', 'users', 'verdant', 10, 'Support'),
  rally: e('buff', 'burst', 'users', 'plus', 'gold', 10, 'Rally'),
  eco_builder: e('arcane', 'spiral', 'mountain', 'leaf', 'moss', 12, 'Terraform'),
  carrion: e('buff', 'rain', 'bone', 'feather', 'ivory', 10, 'Carrion'),
  immune: e('protection', 'dome', 'shieldPlus', 'ban', 'ivory', 10, 'Immune'),
  overclock: e('buff', 'zigzag', 'flame', 'hourglass', 'amber', 12, 'Overclock'),
  phase: e('movement', 'sweep', 'ghost', 'layers', 'dusk', 9, 'Phase'),
  vampiric: e('steal', 'drain', 'heart', 'moon', 'blood', 12, 'Drain'),
  sentry: e('control', 'orbit', 'eye', 'lock', 'slate', 10, 'Sentry'),
  catalyst: e('arcane', 'burst', 'flask', 'sparkles', 'orchid', 12, 'React'),
  mirage: e('arcane', 'clone', 'ghost', 'sparkles', 'coral', 9, 'Mirage'),
  resonant: e('buff', 'orbit', 'circleDot', 'sparkles', 'abyss', 12, 'Resonate'),
  synergy_link: e('buff', 'orbit', 'link', 'plus', 'verdant', 10, 'Link'),
  submerged: e('protection', 'rain', 'waves', 'shield', 'abyss', 10, 'Submerge'),
  geyser: e('control', 'rise', 'waves', 'arrowUp', 'tide', 14, 'Geyser'),
  overburden: e('damage', 'slam', 'anchor', 'arrowDown', 'slate', 10, 'Burden'),
  tithe: e('steal', 'sweep', 'coins', 'hand', 'gold', 8, 'Tithe'),
  reclaim: e('healing', 'spiral', 'refresh', 'heart', 'verdant', 10, 'Reclaim'),
  spike_trap: e('damage', 'slam', 'triangle', 'crosshair', 'ember', 9, 'Trap'),
  magnetize: e('movement', 'drain', 'magnet', 'move', 'storm', 10, 'Pull'),
  overgrowth: e('healing', 'rise', 'sprout', 'leaf', 'verdant', 14, 'Overgrow'),
  ambusher: e('buff', 'strike', 'eye', 'swords', 'dusk', 9, 'Ambush'),
  berserk: e('buff', 'burst', 'flame', 'swords', 'blood', 12, 'Rage'),
  reinforcer: e('healing', 'sweep', 'shieldPlus', 'plus', 'tide', 10, 'Reinforce'),
  opportunist: e('buff', 'rise', 'coins', 'eye', 'amber', 8, 'Seize'),
  blood_pact: e('healing', 'burst', 'droplet', 'heart', 'blood', 12, 'Pact'),
  predator: e('damage', 'strike', 'crosshair', 'sword', 'blood', 10, 'Hunt'),
  shell: e('protection', 'dome', 'shield', 'gem', 'moss', 10, 'Shell'),
  thick_skin: e('protection', 'dome', 'layers', 'shield', 'ivory', 9, 'Thick'),
  intimidate: e('control', 'rain', 'skull', 'arrowDown', 'dusk', 9, 'Fear'),
  pack_hunter: e('damage', 'clone', 'swords', 'footprints', 'blood', 10, 'Hunt'),
  lone_hunter: e('buff', 'strike', 'star', 'sword', 'frost', 8, 'Alone'),
  colony: e('summon', 'orbit', 'bug', 'users', 'amber', 14, 'Colony'),
  alpha: e('buff', 'burst', 'crown', 'chevronsUp', 'ember', 10, 'Alpha'),
  ambush: e('damage', 'strike', 'swords', 'eyeOff', 'ember', 10, 'Ambush'),
  pursuit: e('movement', 'sweep', 'target', 'footprints', 'blood', 9, 'Pursue'),
  scavenge: e('steal', 'rain', 'feather', 'bone', 'moss', 10, 'Scavenge'),
  camouflage: e('protection', 'spiral', 'eyeOff', 'leaf', 'moss', 10, 'Hide'),
  escape_artist: e('movement', 'split', 'wind', 'move', 'frost', 10, 'Escape'),
  regenerate: e('healing', 'spiral', 'heartPulse', 'refresh', 'verdant', 11, 'Regen'),
  venomous: e('poison', 'drain', 'bug', 'droplet', 'venom', 10, 'Venom'),
  toxic: e('poison', 'orbit', 'flask', 'biohazard', 'venom', 10, 'Toxic'),
  sting: e('zap', 'zigzag', 'bug', 'triangle', 'amber', 9, 'Sting'),
  agile: e('movement', 'sweep', 'feather', 'wind', 'frost', 9, 'Agile'),
  migratory: e('movement', 'sweep', 'feather', 'arrowDown', 'tide', 10, 'Migrate'),
  territorial: e('buff', 'dome', 'mountain', 'crosshair', 'amber', 10, 'Claim'),
  trample: e('damage', 'slam', 'footprints', 'arrowDown', 'ember', 12, 'Trample'),
  massive: e('buff', 'slam', 'mountain', 'chevronsUp', 'ivory', 10, 'Massive'),
  heavy: e('buff', 'slam', 'anchor', 'lock', 'slate', 9, 'Heavy'),
  soar: e('movement', 'rise', 'feather', 'wind', 'frost', 10, 'Soar'),
  dive: e('movement', 'rain', 'arrowDown', 'waves', 'abyss', 9, 'Dive'),
  inflate: e('protection', 'burst', 'circleDot', 'shield', 'coral', 10, 'Inflate'),
  play_dead: e('protection', 'orbit', 'ghost', 'moon', 'slate', 8, 'Feign'),
  zap: e('zap', 'zigzag', 'zap', 'zap', 'storm', 12, 'Zap'),
  echolocation: e('control', 'burst', 'radar', 'eye', 'abyss', 10, 'Reveal'),
  lickback: e('damage', 'zigzag', 'droplet', 'swords', 'coral', 9, 'Lick'),
  freeze: e('control', 'dome', 'snowflake', 'lock', 'frost', 12, 'Freeze'),
  vore: e('destroy', 'slam', 'bone', 'biohazard', 'blood', 12, 'Vore'),
  resurrect: e('healing', 'spiral', 'heartPulse', 'sparkles', 'orchid', 12, 'Revive'),
  execution: e('destroy', 'strike', 'skull', 'crosshair', 'ember', 12, 'Execute'),
  shove: e('movement', 'sweep', 'move', 'layers', 'storm', 12, 'Shove'),
  nip_the_bud: e('destroy', 'strike', 'skull', 'crosshair', 'blood', 10, 'Nip'),
  tidal_splash: e('movement', 'sweep', 'waves', 'droplets', 'tide', 12, 'Tidal'),
  eruption: e('damage', 'slam', 'flame', 'mountain', 'amber', 14, 'Erupt'),
  puff_away: e('movement', 'split', 'wind', 'feather', 'frost', 10, 'Puff'),
  starry_way: e('buff', 'orbit', 'star', 'sparkles', 'gold', 12, 'Starry'),
  assimilation: e('steal', 'drain', 'layers', 'hand', 'amber', 12, 'Assimilate'),
  possession: e('arcane', 'spiral', 'ghost', 'copy', 'orchid', 12, 'Possess'),
  big_step: e('movement', 'slam', 'footprints', 'mountain', 'moss', 12, 'Step'),
  kings_decree: e('control', 'dome', 'crown', 'lock', 'gold', 10, 'Decree'),
  stardust: e('buff', 'burst', 'sparkles', 'star', 'orchid', 14, 'Stardust'),
  kamoflauge: e('protection', 'spiral', 'eyeOff', 'refresh', 'moss', 10, 'Reflect'),
  grav_shift: e('movement', 'sweep', 'move', 'waves', 'abyss', 12, 'Shift'),
  beam_blast: e('control', 'zigzag', 'zap', 'eye', 'storm', 12, 'Reveal'),
  wind_slicer: e('damage', 'strike', 'wind', 'scissors', 'slate', 12, 'Slice'),
  comet_strike: e('damage', 'burst', 'sun', 'sparkles', 'orchid', 14, 'Comet'),
};

export const COMPLEX_ABILITY_BATTLE_EFFECT_IDS = Object.keys(COMPLEX_ABILITY_BATTLE_EFFECTS) as ComplexAbilityId[];

/** Unique identity per ability: motion + glyph pair + palette. */
export function abilityBattleEffectSignature(effect: AbilityBattleEffect): string {
  return `${effect.motion}:${effect.glyph}:${effect.accent}:${effect.palette}`;
}

export function complexAbilityBattleEffect(abilityId: string): AbilityBattleEffect | null {
  return Object.prototype.hasOwnProperty.call(COMPLEX_ABILITY_BATTLE_EFFECTS, abilityId)
    ? COMPLEX_ABILITY_BATTLE_EFFECTS[abilityId as ComplexAbilityId]
    : null;
}

export type AbilityBattleParticle = {
  fromX: number; fromY: number; toX: number; toY: number;
  delay: number; rotate: number; scale: number; accent: boolean;
};

const MAX_PARTICLES = 14;
export const ABILITY_BATTLE_PARTICLE_DURATION_MS = 700;
export const ABILITY_BATTLE_MAX_DELAY_MS = 480;
export const ABILITY_BATTLE_CORE_DURATION_MS = 1150;
/** Every element finishes by this time. */
export const ABILITY_BATTLE_TOTAL_MS = 1200;

/** Deterministic trajectories; particle duration plus delay fits inside the 1200ms reveal budget. */
export function abilityBattleParticles(motion: AbilityBattleMotion, requested: number): AbilityBattleParticle[] {
  const n = Math.max(6, Math.min(MAX_PARTICLES, requested));
  const out: AbilityBattleParticle[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = i / n;
    const a = t * Math.PI * 2;
    const jitter = ((i * 37) % 11) - 5;
    const accent = i % 3 === 0;
    let p: Omit<AbilityBattleParticle, 'accent'>;
    switch (motion) {
      case 'burst': p = { fromX: 0, fromY: 0, toX: Math.cos(a) * 78, toY: Math.sin(a) * 70, delay: (i % 4) * 30, rotate: jitter * 4, scale: 1 }; break;
      case 'rise': p = { fromX: (t - .5) * 110, fromY: 60, toX: (t - .5) * 90 + jitter, toY: -70 - (i % 3) * 12, delay: i * 38, rotate: 0, scale: 1 }; break;
      case 'rain': p = { fromX: (t - .5) * 120, fromY: -90, toX: (t - .5) * 120 + jitter * 2, toY: 50 + (i % 3) * 10, delay: (i % 5) * 70, rotate: 0, scale: .9 }; break;
      case 'drain': p = { fromX: Math.cos(a) * 92, fromY: Math.sin(a) * 82, toX: 0, toY: 0, delay: i * 34, rotate: -jitter * 6, scale: .7 }; break;
      case 'strike': p = { fromX: -80 + t * 30, fromY: -70 + t * 30, toX: 60 + t * 30, toY: 50 + t * 30, delay: i * 26, rotate: 45, scale: 1 }; break;
      case 'orbit': p = { fromX: Math.cos(a) * 58, fromY: Math.sin(a) * 52, toX: Math.cos(a + 1.6) * 64, toY: Math.sin(a + 1.6) * 58, delay: i * 22, rotate: 90, scale: .85 }; break;
      case 'dome': { const da = Math.PI + t * Math.PI; p = { fromX: Math.cos(da) * 30, fromY: 20, toX: Math.cos(da) * 70, toY: Math.sin(da) * 64 + 10, delay: i * 30, rotate: 0, scale: 1 }; break; }
      case 'zigzag': p = { fromX: (i % 2 ? 22 : -22), fromY: -80 + t * 150, toX: (i % 2 ? -18 : 18), toY: -70 + t * 150, delay: i * 30, rotate: i % 2 ? 20 : -20, scale: 1 }; break;
      case 'sweep': p = { fromX: -100, fromY: (t - .5) * 60, toX: 100, toY: (t - .5) * 40 + jitter, delay: i * 40, rotate: 0, scale: .9 }; break;
      case 'spiral': p = { fromX: Math.cos(a) * 88, fromY: Math.sin(a) * 80, toX: Math.cos(a + 2.4) * 10, toY: Math.sin(a + 2.4) * 10, delay: i * 36, rotate: 220, scale: .6 }; break;
      case 'slam': p = { fromX: (t - .5) * 40, fromY: -100, toX: (t - .5) * 150, toY: 52 - Math.abs(t - .5) * 30, delay: 120 + (i % 4) * 25, rotate: jitter * 3, scale: 1.1 }; break;
      case 'split': { const side = i % 2 ? 1 : -1; p = { fromX: 0, fromY: (t - .5) * 50, toX: side * (70 + (i % 3) * 12), toY: (t - .5) * 70, delay: (i >> 1) * 40, rotate: side * 25, scale: .9 }; break; }
      case 'clone': { const side = i % 2 ? 1 : -1; const step = 1 + (i >> 1) % 3; p = { fromX: 0, fromY: 0, toX: side * step * 30, toY: ((i >> 1) % 2 ? -1 : 1) * step * 12, delay: step * 90, rotate: 0, scale: 1 - step * .12 }; break; }
    }
    out.push({ ...p, delay: Math.min(ABILITY_BATTLE_MAX_DELAY_MS, Math.round(p.delay)), accent });
  }
  return out;
}
