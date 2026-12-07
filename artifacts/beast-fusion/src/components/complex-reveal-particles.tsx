import {
  Anchor, ArrowDown, ArrowUp, Ban, Biohazard, Bone, Bug, ChevronsUp, CircleDot, Coins, Copy, Crosshair, Crown,
  Droplet, Droplets, Egg, Eye, EyeOff, Feather, FlaskConical, Flame, Footprints, Gem, Ghost, Hand, Heart, HeartPulse,
  Hourglass, Layers, Leaf, Link, Lock, Magnet, Moon, Mountain, Move, Plus, Radar, RefreshCw, Repeat, Scissors, Shield, Skull,
  ShieldCheck, ShieldPlus, Sparkles, Sprout, Star, Sun, Snowflake, Sword, Swords, Target, Triangle, Users, Waves, Wind, Zap,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import type { ComplexRevealEffectKind } from '@/lib/complex-mode/reveal-effects';
import {
  ABILITY_BATTLE_PALETTES, abilityBattleParticles, complexAbilityBattleEffect,
  type AbilityBattleEffect, type AbilityBattleGlyph,
} from '@/lib/complex-mode/ability-battle-effects';
import './complex-ability-battle-effects.css';

const GLYPHS: Record<AbilityBattleGlyph, typeof Plus> = {
  plus: Plus, heart: Heart, heartPulse: HeartPulse, shield: Shield, shieldCheck: ShieldCheck, shieldPlus: ShieldPlus,
  swords: Swords, sword: Sword, leaf: Leaf, sprout: Sprout, zap: Zap, skull: Skull, droplet: Droplet, droplets: Droplets,
  egg: Egg, copy: Copy, magnet: Magnet, wind: Wind, eye: Eye, eyeOff: EyeOff, ghost: Ghost, flame: Flame, crown: Crown,
  users: Users, footprints: Footprints, anchor: Anchor, waves: Waves, feather: Feather, target: Target,
  crosshair: Crosshair, lock: Lock, ban: Ban, bug: Bug, repeat: Repeat, move: Move, radar: Radar, biohazard: Biohazard,
  flask: FlaskConical, hourglass: Hourglass, gem: Gem, coins: Coins, mountain: Mountain, bone: Bone, arrowUp: ArrowUp,
  arrowDown: ArrowDown, chevronsUp: ChevronsUp, sparkles: Sparkles, star: Star, link: Link, moon: Moon, sun: Sun,
  snowflake: Snowflake, triangle: Triangle, circleDot: CircleDot, scissors: Scissors, refresh: RefreshCw, layers: Layers,
  hand: Hand,
};

const FALLBACK: Record<ComplexRevealEffectKind, AbilityBattleEffect> = {
  healing: { silhouette: 'healing', motion: 'rise', glyph: 'plus', motif: 'plus', accent: 'heart', palette: 'verdant', count: 10, cue: '' },
  protection: { silhouette: 'protection', motion: 'dome', glyph: 'shield', motif: 'shield', accent: 'shield', palette: 'tide', count: 10, cue: '' },
  attack: { silhouette: 'damage', motion: 'strike', glyph: 'swords', motif: 'swords', accent: 'sword', palette: 'ember', count: 10, cue: '' },
  growth: { silhouette: 'buff', motion: 'rise', glyph: 'leaf', motif: 'leaf', accent: 'sprout', palette: 'moss', count: 10, cue: '' },
  movement: { silhouette: 'movement', motion: 'sweep', glyph: 'move', motif: 'move', accent: 'wind', palette: 'frost', count: 9, cue: '' },
  arcane: { silhouette: 'arcane', motion: 'spiral', glyph: 'sparkles', motif: 'sparkles', accent: 'star', palette: 'orchid', count: 10, cue: '' },
  power: { silhouette: 'buff', motion: 'burst', glyph: 'arrowUp', motif: 'arrowUp', accent: 'star', palette: 'gold', count: 10, cue: '' },
  control: { silhouette: 'control', motion: 'orbit', glyph: 'lock', motif: 'lock', accent: 'ban', palette: 'slate', count: 10, cue: '' },
};

export function ComplexRevealParticles({ kind, abilityId, animationId }: {
  kind: ComplexRevealEffectKind;
  abilityId: string;
  animationId: string;
}) {
  const effect = complexAbilityBattleEffect(abilityId) ?? FALLBACK[kind];
  const palette = ABILITY_BATTLE_PALETTES[effect.palette];
  const Main = GLYPHS[effect.glyph];
  const Accent = GLYPHS[effect.accent];
  const particles = abilityBattleParticles(effect.motion, effect.count);
  return <div
    className={`complex-reveal-particles cabx cabx--${effect.motion} cabx--${effect.silhouette} complex-reveal-particles--${kind}`}
    aria-hidden="true"
    data-testid={`complex-reveal-particles-${abilityId}`}
    data-animation-id={animationId}
    data-ability-motion={effect.motion}
    data-ability-silhouette={effect.silhouette}
    style={{ '--cabx-primary': palette.primary, '--cabx-secondary': palette.secondary } as CSSProperties}
  >
    <span className="cabx-wash" />
    <span className="cabx-core"><Main size={26} strokeWidth={2.4} />{effect.cue && <b>{effect.cue}</b>}</span>
    {particles.map((p, index) => {
      const Icon = p.accent ? Accent : Main;
      return <span
        className={`cabx-particle${p.accent ? ' cabx-particle--accent' : ''}`}
        key={`${animationId}-${index}`}
        style={{
          '--fx': `${p.fromX}px`, '--fy': `${p.fromY}px`, '--tx': `${p.toX}px`, '--ty': `${p.toY}px`,
          '--d': `${p.delay}ms`, '--r': `${p.rotate}deg`, '--s': p.scale,
        } as CSSProperties}
      ><Icon size={p.accent ? 13 : 17} strokeWidth={2.6} /></span>;
    })}
  </div>;
}
