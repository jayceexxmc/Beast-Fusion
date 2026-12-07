import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { CardCosmetics, CosmeticKind, StickerPlacement } from '@/lib/cosmetics-db';
import { useCardStickerImage } from '@/lib/card-stickers-db';
import { cardEffectVariation, cardEffects, cardEffectsForQuality, particleSubset, sameCardEffectAppearance, variantColorPhase, type CardEffectQuality, type CardEffectVariation, type EffectCard } from '@/lib/card-effects';
import { useCardEffectsEnabled } from '@/components/card-effects-toggle';
import { useCustomParticleAsset, particleAssetUrl } from '@/lib/particle-cosmetics-db';
import { shouldReduceMotion } from '@/lib/motion-preference';
import goldenCardFrame from '@/assets/golden-card-frame.webp';
import monochromeCardFrame from '@/assets/monochrome-card-frame.webp';
import './cosmetics.css';
import './cosmetics-borders.css';
import './cosmetics-motifs.css';
import './cosmetics-names.css';
import './cosmetics-duo.css';
import './card-effects.css';
import './cosmetics-expansion.css';
import cosmeticExpansion from '@/lib/card-cosmetic-expansion.json';
import './cosmetics-expansion-two.css';
import cosmeticExpansionTwo from '@/lib/card-cosmetic-expansion-two.json';
import './cosmetics-expansion-three.css';
import cosmeticExpansionThree from '@/lib/card-cosmetic-expansion-three.json';
import './cosmetics-particles-expansion.css';
import './cosmetics-particles-expansion-two.css';
import particleExpansion from '@/lib/card-particle-expansion.json';
import particleExpansionTwo from '@/lib/card-particle-expansion-two.json';
import './cosmetics-particles-expansion-three.css';
import particleExpansionThree from '@/lib/card-particle-expansion-three.json';

const EXP = [...cosmeticExpansion, ...cosmeticExpansionTwo, ...cosmeticExpansionThree] as { key: string; kind: 'border' | 'footer_color'; name: string; animated: boolean }[];
const expKeys = (kind: 'border' | 'footer_color', animated: boolean) => EXP.filter(e => e.kind === kind && e.animated === animated).map(e => e.key);

export const KIND_LABEL: Record<CosmeticKind, string> = {
  border: 'Border', sticker: 'Sticker', name_color: 'Name color',
  name_outline: 'Name outline', footer_color: 'Card footer color', particle: 'Particle effect',
};
const safe = (k?: string) => (k ? k.replace(/[^a-z0-9-]/gi, '') : '');

export const DUO_BORDER_KEYS = [
  'duo-stripe-ember-current','duo-stripe-rose-gold','duo-stripe-cobalt-citrus','duo-stripe-violet-tide',
  'duo-stripe-forest-sunset','duo-stripe-ink-ice','duo-stripe-coral-berry','duo-stripe-silver-lime',
  'duo-stripe-orchid-ocean','duo-stripe-ruby-smoke','duo-stripe-honey-slate','duo-stripe-peach-emerald',
  'duo-stripe-sapphire-flame','duo-stripe-mint-cocoa','duo-stripe-teal-lilac','duo-stripe-plum-copper',
  'duo-stripe-snow-scarlet',
  'duo-spots-strawberry-vanilla','duo-spots-sea-glass-copper','duo-spots-lemon-berry','duo-spots-cloudberry-moss',
  'duo-spots-tiger-moon','duo-spots-peacock-ivory','duo-spots-rose-ink','duo-spots-sunflower-navy',
  'duo-spots-jungle-orange','duo-spots-lavender-lemon','duo-spots-poppy-slate','duo-spots-turquoise-maroon',
  'duo-spots-plum-mint','duo-spots-opal-plum','duo-spots-melon-charcoal','duo-spots-gold-forest',
  'duo-spots-iceberry-indigo',
  'duo-half-sunset-seafoam','duo-half-ice-flame','duo-half-onyx-citrine','duo-half-lavender-evergreen',
  'duo-half-burgundy-blush','duo-half-cobalt-gold','duo-half-cloud-shadow','duo-half-mint-rose',
  'duo-half-ocean-pumpkin','duo-half-amethyst-snow','duo-half-fern-coral','duo-half-ruby-ivory',
  'duo-half-neon-indigo','duo-half-bronze-cyan','duo-half-black-white','duo-half-plum-chartreuse',
] as const;
export const DUO_NAME_KEYS = DUO_BORDER_KEYS.map(key => `name-${key}`);

export const STATIC_BORDER_KEYS = ['galaxy','rainbow','forest','ocean','ember','frost','gold','petal','obsidian','rose-quartz','amethyst','jade','sapphire','ruby','topaz','opal','marble','bamboo','desert','moss','coral','fern','moonstone','bronze','copper','steel','ivory','ink','checkerboard','scales',
  'rocks','fire','galaxy-stars','clouds','ocean-waves','ice-crystals','picket-fence','chainmail','silver','hearts','volcanic-stone','sunflowers',
  'topographic','fossil','stained-glass','reef','feathered','rune-carved','mosaic','thorned-vine',
  'zig-zag','swirly','braided','jagged','concave','squiggly','curvy', ...expKeys('border', false)] as const;
export const ALL_STATIC_BORDER_KEYS = [...STATIC_BORDER_KEYS, ...DUO_BORDER_KEYS] as const;
export const ANIMATED_BORDER_KEYS = ['aurora','nebula','starlight','comet','solar-flare','lava-flow','tide','rainfall','fireflies','lightning','prism-spin','hologram','neon-pulse','heartbeat','clockwork','snowfall','windstream','petal-drift','stardust','biolume',
  'blazing-fire','rolling-waves','storm-clouds','crystal-shimmer','electric-storm','meteor-shower','cosmic-drift','beating-hearts','molten-gold','silver-shine','enchanted-vines','northern-lights','birthday-confetti-border',
  'aurora-ribbons','copper-current','starlit-circuit', ...expKeys('border', true)] as const;
export const BORDER_KEYS = [...ALL_STATIC_BORDER_KEYS, ...ANIMATED_BORDER_KEYS];
const ANIM_SET = new Set<string>(ANIMATED_BORDER_KEYS);
export const isAnimatedBorder = (k?: string | null) => !!k && ANIM_SET.has(k);

export const ANIMATED_NAME_KEYS = ['animated-neon','animated-ocean','animated-forest','animated-flame','animated-rainbow','animated-galaxy','animated-gold','animated-ice','animated-sunset','animated-candy'] as const;
const ANIM_NAMES = new Set<string>(ANIMATED_NAME_KEYS);
const nameBase = (k?: string | null) => safe(k ?? '').replace(/^name-/, '');
export const isAnimatedName = (k?: string | null) => ANIM_NAMES.has(nameBase(k));
export const ANIMATED_FOOTER_KEYS = [
  'footer-aurora','footer-prism','footer-ember','footer-nebula','footer-tidal',
  'footer-candy','footer-opal','footer-citrus','footer-cosmic',
  'footer-frost-flow','footer-volcanic-flow','footer-solar-drift','footer-deep-current','footer-prismatic-surge',
  ...expKeys('footer_color', true),
] as const;
const ANIM_FOOTERS = new Set<string>(ANIMATED_FOOTER_KEYS);
export const PARTICLE_KEYS = [
  'particles-starlight','particles-embers','particles-bubbles','particles-fireflies',
  'particles-snowfall','particles-petals','particles-leaves','particles-lightning',
  'particles-hearts','particles-stardust','particles-crystals','particles-rainbow',
  ...(particleExpansion as { key: string }[]).map(e => e.key),
  ...(particleExpansionTwo as { key: string }[]).map(e => e.key),
  ...(particleExpansionThree as { key: string }[]).map(e => e.key),
] as const;
const PARTICLE_SET = new Set<string>(PARTICLE_KEYS);
/** Animated labels include border, name, footer, and particle styles. */
export const isAnimatedStyle = (kind: CosmeticKind, k?: string | null) =>
  kind === 'border' ? isAnimatedBorder(k)
    : kind === 'name_color' ? isAnimatedName(k)
      : kind === 'footer_color' ? !!k && ANIM_FOOTERS.has(k)
        : kind === 'particle' ? !!k && PARTICLE_SET.has(k) : false;

/** Border frame class; independent of rarity/element. Only from the card's own cosmetics. */
export function borderClass(c?: CardCosmetics | null) {
  const k = safe(c?.border);
  if (k === 'none') return 'rarity-border-hidden';
  return k ? `cos-border cos-b-${k}${ANIM_SET.has(k) ? ' cos-anim' : ''}` : '';
}
export function nameClass(c?: CardCosmetics | null) {
  const k = nameBase(c?.name_color);
  const outline = safe(c?.name_outline).replace(/^outline-/, '');
  if (!k && !outline) return '';
  return `${k ? `cos-name cos-n-${k}${ANIM_NAMES.has(k) ? ' cos-n-anim' : ''}` : 'cos-name'}${outline ? ` cos-outline-${outline}` : ''}`;
}
export function footerClass(c?: CardCosmetics | null, finishLocked = false) {
  if (finishLocked) return '';
  const k = safe(c?.footer_color);
  return k ? `cos-footer cos-f-${k}${ANIM_FOOTERS.has(k) ? ' cos-footer-anim' : ''}` : '';
}

/* ---------------- Standalone SVG sticker shapes (no backing disc) ---------------- */
const O = '#2a2320';
const face = (fill: string, ears: ReactNode, extra: ReactNode = null, eye = O) => <>
  {ears}<ellipse cx="12" cy="13.5" rx="8" ry="7.2" fill={fill} stroke={O} strokeWidth="1.2" />
  {extra}<circle cx="9" cy="12.5" r="1.2" fill={eye} /><circle cx="15" cy="12.5" r="1.2" fill={eye} />
</>;
const flag = (body: ReactNode) => <><path d="M4 2v20" stroke={O} strokeWidth="1.6" strokeLinecap="round" /><g><clipPath id="fc"><path d="M5 3h15v11H5z" /></clipPath><g clipPath="url(#fc)">{body}</g><path d="M5 3h15v11H5z" fill="none" stroke={O} strokeWidth="1" /></g></>;
const star5 = (cx: number, cy: number, r: number) => { const p: string[] = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.45 : r; p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`); } return p.join(' '); };

export const STICKER_SHAPES: Record<string, ReactNode> = {
  paw: <g fill="#8a5426" stroke={O} strokeWidth="1"><ellipse cx="12" cy="16" rx="5" ry="4.2" /><circle cx="6" cy="10" r="2.2" /><circle cx="9.5" cy="6.5" r="2.2" /><circle cx="14.5" cy="6.5" r="2.2" /><circle cx="18" cy="10" r="2.2" /></g>,
  star: <polygon points={star5(12, 12.5, 10)} fill="#f2b632" stroke={O} strokeWidth="1.2" strokeLinejoin="round" />,
  heart: <path d="M12 21s-8.5-5.3-8.5-11A4.6 4.6 0 0 1 12 7.4 4.6 4.6 0 0 1 20.5 10c0 5.7-8.5 11-8.5 11Z" fill="#e0475a" stroke={O} strokeWidth="1.2" />,
  moon: <path d="M15.5 3.2A9 9 0 1 0 20.8 16 7.2 7.2 0 0 1 15.5 3.2Z" fill="#f1dc8a" stroke={O} strokeWidth="1.2" />,
  leaf: <><path d="M4 20C4 9 11 4 20 4c0 9-5 16-16 16Z" fill="#5aa355" stroke={O} strokeWidth="1.2" /><path d="M5 19 15 9" stroke="#2c5e2b" strokeWidth="1.2" /></>,
  bolt: <path d="M13.5 2 4.5 13.5h6L9 22l10-12.5h-6.2Z" fill="#f7cf3c" stroke={O} strokeWidth="1.2" strokeLinejoin="round" />,
  flower: <><g fill="#f08cb6" stroke={O} strokeWidth="1">{[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="12" cy="6.5" rx="3.2" ry="4.3" transform={`rotate(${a} 12 12)`} />)}</g><circle cx="12" cy="12" r="2.8" fill="#f7cf3c" stroke={O} /></>,
  fish: <><path d="M3 12c3-5 10-6 14 0-4 6-11 5-14 0Z" fill="#3e98c0" stroke={O} strokeWidth="1.2" /><path d="M17 12l4-4v8Z" fill="#3e98c0" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><circle cx="8" cy="11" r="1" fill={O} /></>,
  knife: <><path d="M3 18 15.5 5.5c2-2 4.5-1.8 5.4-.9L7 18.5Z" fill="#d7dde2" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M6 17.5 8.5 20 5 23.5 2.5 21Z" fill="#7a4a24" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M9 14l7-7" stroke="#fff" strokeWidth=".9" opacity=".8" /></>,
  sparkles: <g fill="#f5c443" stroke={O} strokeWidth="1" strokeLinejoin="round"><path d="M10 2c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7Z" /><path d="M18.5 13c.4 2.3 1.2 3.1 3.5 3.5-2.3.4-3.1 1.2-3.5 3.5-.4-2.3-1.2-3.1-3.5-3.5 2.3-.4 3.1-1.2 3.5-3.5Z" fill="#9fd6f0" /></g>,
  'dog-face': face('#c98c4f', <><path d="M3.5 8c-1.5 3 0 8 2.5 8l1-8Z" fill="#7a4a24" stroke={O} /><path d="M20.5 8c1.5 3 0 8-2.5 8l-1-8Z" fill="#7a4a24" stroke={O} /></>, <><ellipse cx="12" cy="16.6" rx="3.2" ry="2.4" fill="#f1dfc4" /><ellipse cx="12" cy="15.4" rx="1.4" ry="1" fill={O} /></>),
  'cat-face': face('#e59a4a', <><path d="M4.5 10 5 3l5 4.5Z" fill="#e59a4a" stroke={O} strokeLinejoin="round" /><path d="M19.5 10 19 3l-5 4.5Z" fill="#e59a4a" stroke={O} strokeLinejoin="round" /></>, <><path d="M11 15.5h2l-1 1.2Z" fill="#d45a6a" /><path d="M5 15.5h3M5 17.3l3-.6M19 15.5h-3M19 17.3l-3-.6" stroke={O} strokeWidth=".7" /></>),
  'fox-face': <><path d="M3 4l5 5-2 4ZM21 4l-5 5 2 4Z" fill="#e0682a" stroke={O} strokeLinejoin="round" /><path d="M3 9c0-2 3-3 9-3s9 1 9 3l-9 12Z" fill="#e0682a" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M5 11l7 10 7-10c-2 1.5-4.5 2-7 2s-5-.5-7-2Z" fill="#fbefe0" /><circle cx="9" cy="11" r="1.1" fill={O} /><circle cx="15" cy="11" r="1.1" fill={O} /><circle cx="12" cy="19.4" r="1" fill={O} /></>,
  'bear-face': face('#8a5a34', <><circle cx="5.5" cy="7" r="2.8" fill="#8a5a34" stroke={O} /><circle cx="18.5" cy="7" r="2.8" fill="#8a5a34" stroke={O} /></>, <><ellipse cx="12" cy="16.4" rx="3" ry="2.4" fill="#d9b48a" /><ellipse cx="12" cy="15.5" rx="1.3" ry=".9" fill={O} /></>),
  'rabbit-face': face('#efe7dc', <><ellipse cx="8.5" cy="5" rx="2" ry="5" fill="#efe7dc" stroke={O} /><ellipse cx="15.5" cy="5" rx="2" ry="5" fill="#efe7dc" stroke={O} /><ellipse cx="8.5" cy="5" rx=".8" ry="3.4" fill="#f1a9b8" /><ellipse cx="15.5" cy="5" rx=".8" ry="3.4" fill="#f1a9b8" /></>, <path d="M11 15.5h2l-1 1.1Z" fill="#e07a8e" />),
  'owl-face': <><path d="M4 5l4 3h8l4-3v10a8 7 0 0 1-16 0Z" fill="#9a6a3c" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><circle cx="8.6" cy="12" r="3.2" fill="#fbf2d8" stroke={O} /><circle cx="15.4" cy="12" r="3.2" fill="#fbf2d8" stroke={O} /><circle cx="8.6" cy="12" r="1.4" fill={O} /><circle cx="15.4" cy="12" r="1.4" fill={O} /><path d="M11 15h2l-1 2.2Z" fill="#f0a53a" stroke={O} strokeWidth=".6" /></>,
  'panda-face': face('#f6f3ec', <><circle cx="5.5" cy="7" r="2.8" fill={O} /><circle cx="18.5" cy="7" r="2.8" fill={O} /></>, <><ellipse cx="9" cy="12.5" rx="2.2" ry="2.6" fill={O} transform="rotate(-20 9 12.5)" /><ellipse cx="15" cy="12.5" rx="2.2" ry="2.6" fill={O} transform="rotate(20 15 12.5)" /><ellipse cx="12" cy="16" rx="1.3" ry=".9" fill={O} /></>, '#fff'),
  'frog-face': <><circle cx="7.5" cy="7.5" r="3.3" fill="#6cbf4a" stroke={O} /><circle cx="16.5" cy="7.5" r="3.3" fill="#6cbf4a" stroke={O} /><ellipse cx="12" cy="14.5" rx="9" ry="6.5" fill="#6cbf4a" stroke={O} strokeWidth="1.2" /><circle cx="7.5" cy="7.5" r="1.5" fill={O} /><circle cx="16.5" cy="7.5" r="1.5" fill={O} /><path d="M7 15.5q5 3.5 10 0" fill="none" stroke={O} strokeWidth="1.1" strokeLinecap="round" /></>,
  'turtle-face': <><ellipse cx="12" cy="13" rx="7" ry="8" fill="#8cc06a" stroke={O} strokeWidth="1.2" /><circle cx="9" cy="11" r="1.6" fill="#fff" stroke={O} strokeWidth=".6" /><circle cx="15" cy="11" r="1.6" fill="#fff" stroke={O} strokeWidth=".6" /><circle cx="9.3" cy="11.2" r=".8" fill={O} /><circle cx="15.3" cy="11.2" r=".8" fill={O} /><path d="M9 16q3 2 6 0" fill="none" stroke={O} strokeLinecap="round" /><path d="M7 5.5q5-3 10 0" fill="none" stroke="#4f7a34" strokeWidth="1.4" /></>,
  butterfly: <><g stroke={O} strokeWidth="1.1" strokeLinejoin="round"><path d="M12 11C8 3 2 4 3 9s5 4 9 2Z" fill="#f08a3a" /><path d="M12 11c4-8 10-7 9-2s-5 4-9 2Z" fill="#f08a3a" /><path d="M12 12c-4 0-8 3-6 7s5-1 6-5Z" fill="#f2c24a" /><path d="M12 12c4 0 8 3 6 7s-5-1-6-5Z" fill="#f2c24a" /></g><path d="M12 7v12" stroke={O} strokeWidth="1.6" strokeLinecap="round" /></>,
  bee: <><ellipse cx="9" cy="7" rx="3.4" ry="2.6" fill="#dff0fb" stroke={O} /><ellipse cx="15" cy="7" rx="3.4" ry="2.6" fill="#dff0fb" stroke={O} /><ellipse cx="12" cy="14" rx="6.5" ry="5.5" fill="#f5c22e" stroke={O} strokeWidth="1.2" /><path d="M9 9.5v9M13 9v10" stroke={O} strokeWidth="1.8" /><circle cx="16" cy="13" r=".9" fill={O} /></>,
  whale: <><path d="M2 13c0-4 5-6 10-6s8 3 8 6c0 4-4 6-9 6S2 17 2 13Z" fill="#3f6fb0" stroke={O} strokeWidth="1.2" /><path d="M19 12c1-3 3-4 3-6-1.5 1-3 0-3.5 2" fill="#3f6fb0" stroke={O} strokeLinejoin="round" /><path d="M4 15c3 3 10 3 14 0" fill="#cfe2f2" /><circle cx="7" cy="12" r="1" fill={O} /><path d="M10 6c0-2 1-3 0-4M10 6c-1-1-2-1-3-1M10 6c1-1 2-1 3-1" stroke="#7fc0e6" strokeWidth="1.1" fill="none" strokeLinecap="round" /></>,
  octopus: <><path d="M5 12a7 7 0 0 1 14 0v2H5Z" fill="#c45a9a" stroke={O} strokeWidth="1.2" /><path d="M5.5 14c-1 3-3 4-3 6M9 14c0 3-1 5-2 7M12 14v7M15 14c0 3 1 5 2 7M18.5 14c1 3 3 4 3 6" stroke="#c45a9a" strokeWidth="2.2" strokeLinecap="round" fill="none" /><circle cx="9.5" cy="10" r="1.2" fill={O} /><circle cx="14.5" cy="10" r="1.2" fill={O} /></>,
  dolphin: <><path d="M2 15c3-7 10-10 16-7l2-3 .5 4c1.5 1.5 2 3 1.5 4l-2-.5c-3-2-8-1-12 3l1 3-3-2Z" fill="#5a8fc0" stroke={O} strokeWidth="1.1" strokeLinejoin="round" /><circle cx="17" cy="10.5" r=".9" fill={O} /></>,
  raindrop: <><path d="M12 2.5S5 11 5 15a7 7 0 0 0 14 0c0-4-7-12.5-7-12.5Z" fill="#4aa3df" stroke={O} strokeWidth="1.2" /><path d="M9 15a3 3 0 0 0 2.5 3" stroke="#e4f4fd" strokeWidth="1.4" fill="none" strokeLinecap="round" /></>,
  cloud: <path d="M7 19a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9a5 5 0 0 1-.5 10Z" fill="#f4f8fb" stroke={O} strokeWidth="1.2" />,
  sun: <><g stroke="#e8902a" strokeWidth="2" strokeLinecap="round">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} d="M12 1.8v3" transform={`rotate(${a} 12 12)`} />)}</g><circle cx="12" cy="12" r="5.5" fill="#f7c533" stroke={O} strokeWidth="1.2" /></>,
  snowflake: <g stroke="#3f8fc4" strokeWidth="1.8" strokeLinecap="round">{[0, 60, 120].map((a) => <g key={a} transform={`rotate(${a} 12 12)`}><path d="M12 2v20" /><path d="M9 4.5l3 2.5 3-2.5M9 19.5l3-2.5 3 2.5" fill="none" /></g>)}</g>,
  flame: <><path d="M12 22c-4.5 0-7-3-7-6.5C5 10 11 8 10 2c4 2 9 7 9 13 0 4-2.5 7-7 7Z" fill="#ea5a2a" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M12 21c-2 0-3.2-1.4-3.2-3.2 0-2.5 2.5-3.5 2.6-6 2 1.4 3.8 3.6 3.8 6 0 1.8-1.2 3.2-3.2 3.2Z" fill="#f7c533" /></>,
  mountain: <><path d="M1.5 20 9 6l4 6 2.5-3.5L22.5 20Z" fill="#6e7f8f" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M9 6 6.6 10.5l1.6-.8 1.3 1.2 1.3-1.2 1.2.3Z" fill="#fff" /></>,
  'rainbow-symbol': <g fill="none" strokeWidth="2.2" strokeLinecap="round"><path d="M2.5 19a9.5 9.5 0 0 1 19 0" stroke="#e5484d" /><path d="M5 19a7 7 0 0 1 14 0" stroke="#f2a33a" /><path d="M7.4 19a4.6 4.6 0 0 1 9.2 0" stroke="#3fb36b" /><path d="M9.8 19a2.2 2.2 0 0 1 4.4 0" stroke="#3a7be0" /></g>,
  anchor: <g fill="none" stroke="#2c4a7a" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="4.5" r="2" /><path d="M12 6.5V21M7.5 10h9M4 14c0 4 4 7 8 7s8-3 8-7" /><path d="M2.5 15.5 4 13.5l2 1.5M21.5 15.5 20 13.5l-2 1.5" /></g>,
  crown: <><path d="M3 18 2 7l5.5 4L12 4l4.5 7L22 7l-1 11Z" fill="#f2b632" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M3 18h18v2.5H3Z" fill="#d18f1c" stroke={O} /><circle cx="12" cy="14" r="1.5" fill="#e0475a" /></>,
  diamond: <><path d="M6 3h12l4 6-10 13L2 9Z" fill="#8fd6ef" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M2 9h20M9 3 7.5 9 12 22l4.5-13L15 3" fill="none" stroke="#3f8fb0" strokeWidth=".9" /></>,
  shield: <><path d="M12 2 20.5 5v6c0 6-4 9.5-8.5 11C7.5 20.5 3.5 17 3.5 11V5Z" fill="#3f6fb0" stroke={O} strokeWidth="1.2" strokeLinejoin="round" /><path d="M12 2v20M3.5 10h17" stroke="#f2c24a" strokeWidth="1.6" /></>,
  sword: <><path d="M14.5 3.5 21 3l-.5 6.5L9 21l-3-3Z" fill="#d7dde2" stroke={O} strokeWidth="1.1" strokeLinejoin="round" /><path d="M4 14l6 6M3 21l3-3" stroke="#8a5426" strokeWidth="2.4" strokeLinecap="round" /></>,
  feather: <><path d="M20 3C10 3 5 10 5 18l2 1c8 0 13-6 13-16Z" fill="#7fb8d8" stroke={O} strokeWidth="1.1" /><path d="M3 21 15 8" stroke={O} strokeWidth="1.2" strokeLinecap="round" /></>,
  clover: <><g fill="#3e9a4a" stroke={O} strokeWidth="1">{[0, 90, 180, 270].map((a) => <path key={a} d="M12 11.5C9 9 8.5 4.5 10.5 4.2c1.2-.2 1.5 1 1.5 1s.3-1.2 1.5-1c2 .3 1.5 4.8-1.5 7.3Z" transform={`rotate(${a} 12 11.5)`} />)}</g><path d="M12 12c1 4 3 7 5 9" stroke="#2c6a34" strokeWidth="1.4" fill="none" strokeLinecap="round" /></>,
  'flag-checkered': flag(<><path d="M5 3h15v11H5z" fill="#fff" />{[0, 1, 2, 3, 4].flatMap((x) => [0, 1, 2, 3].map((y) => (x + y) % 2 ? null : <rect key={`${x}${y}`} x={5 + x * 3} y={3 + y * 2.75} width="3" height="2.75" fill={O} />))}</>),
  'flag-rainbow': flag(<>{['#e5484d', '#f2a33a', '#f0d43a', '#3fb36b', '#3a7be0', '#8a4fd8'].map((c, i) => <rect key={c} x="5" y={3 + i * 1.84} width="15" height="1.9" fill={c} />)}</>),
  'flag-ocean': flag(<><path d="M5 3h15v11H5z" fill="#2b6fa8" /><path d="M5 9q2-1.6 3.75 0t3.75 0 3.75 0 3.75 0V14H5Z" fill="#7cc6e6" /><path d="M5 11.5q2-1.4 3.75 0t3.75 0 3.75 0 3.75 0V14H5Z" fill="#e8f6fb" /></>),
  'flag-sunrise': flag(<><path d="M5 3h15v11H5z" fill="#f7b04a" /><path d="M5 3h15v4H5z" fill="#e8653a" /><circle cx="12.5" cy="11.5" r="3.2" fill="#fde58a" /><path d="M5 11.5h15V14H5z" fill="#c9443a" /></>),
  'flag-forest': flag(<><path d="M5 3h15v11H5z" fill="#d9eccf" /><path d="M9 4.5 6 12h6ZM15.5 5l-3.2 7h6.4Z" fill="#2f6a46" /><path d="M5 12h15v2H5z" fill="#6a4a24" /></>),
  'flag-us': flag(<>{Array.from({ length: 7 }, (_, i) => <rect key={i} x="5" y={3 + i * 1.57} width="15" height=".79" fill="#c23a3a" />)}{Array.from({ length: 6 }, (_, i) => <rect key={`w${i}`} x="5" y={3.79 + i * 1.57} width="15" height=".78" fill="#fff" />)}<path d="M5 3h7v6H5z" fill="#2c3f7a" /><g fill="#fff">{[[6.4, 4.4], [8.5, 4.4], [10.6, 4.4], [7.4, 6], [9.6, 6], [6.4, 7.6], [8.5, 7.6], [10.6, 7.6]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r=".38" />)}</g></>),
  'flag-uk': flag(<><path d="M5 3h15v11H5z" fill="#2c3f7a" /><path d="M5 3l15 11M20 3 5 14" stroke="#fff" strokeWidth="2.4" /><path d="M5 3l15 11M20 3 5 14" stroke="#c23a3a" strokeWidth=".9" /><path d="M12.5 3v11M5 8.5h15" stroke="#fff" strokeWidth="3.4" /><path d="M12.5 3v11M5 8.5h15" stroke="#c23a3a" strokeWidth="1.8" /></>),
  'flag-japan': flag(<><path d="M5 3h15v11H5z" fill="#fbf7f0" /><circle cx="12.5" cy="8.5" r="3.1" fill="#c8102e" /></>),
  'flag-brazil': flag(<><path d="M5 3h15v11H5z" fill="#2f9a4a" /><path d="M12.5 4 19 8.5 12.5 13 6 8.5Z" fill="#f6d33a" /><circle cx="12.5" cy="8.5" r="2.6" fill="#2c3f8a" /><path d="M10 8q2.5-.8 5 .6" stroke="#fff" strokeWidth=".5" fill="none" /></>),
  'birthday-cake-sticker': <><path d="M4 14q0-2 3-2h10q3 0 3 2v6H4Z" fill="#f6b0c2" stroke={O} strokeWidth="1.1" /><path d="M4 15q2 2 4 0t4 0 4 0 4 0" fill="none" stroke="#fff0f4" strokeWidth="1.5" /><path d="M6 11V7m5 4V6m5 5V7" stroke="#79523c" strokeWidth="1.4" strokeLinecap="round" /><path d="M6 6q1.3-2 0-3-1.3 1 0 3Zm5-1q1.3-2 0-3-1.3 1 0 3Zm5 1q1.3-2 0-3-1.3 1 0 3Z" fill="#ffc84a" stroke="#d88734" strokeWidth=".6" /><path d="M3 20h18v2H3z" fill="#f4d36f" stroke={O} strokeWidth=".9" /></>,
  'flag-canada': flag(<><path d="M5 3h15v11H5z" fill="#fbf7f0" /><path d="M5 3h3.75v11H5zM16.25 3H20v11h-3.75z" fill="#d52b1e" /><path d="M12.5 4.6l.8 1.6 1-.5-.3 2 1.3-1 .3.8 1-.2-.4 1.5.6.3-2.4 1.8.2.8h-1.8v1.6h-.6V11h-1.8l.2-.8-2.4-1.8.6-.3-.4-1.5 1 .2.3-.8 1.3 1-.3-2 1 .5Z" fill="#d52b1e" /></>),
  'flag-france': flag(<><path d="M5 3h5v11H5Z" fill="#28519a" /><path d="M10 3h5v11h-5Z" fill="#fff" /><path d="M15 3h5v11h-5Z" fill="#e64c52" /></>),
  'flag-germany': flag(<><path d="M5 3h15v3.7H5Z" fill="#242323" /><path d="M5 6.7h15v3.7H5Z" fill="#d3413e" /><path d="M5 10.4h15V14H5Z" fill="#f3cc42" /></>),
  'flag-italy': flag(<><path d="M5 3h5v11H5Z" fill="#278952" /><path d="M10 3h5v11h-5Z" fill="#fff" /><path d="M15 3h5v11h-5Z" fill="#dc4a4d" /></>),
  'flag-spain': flag(<><path d="M5 3h15v2.5H5Z" fill="#bd353a" /><path d="M5 5.5h15v6H5Z" fill="#f2c645" /><path d="M5 11.5h15V14H5Z" fill="#bd353a" /><path d="M8 7.1v2.5m1-2.5v2.5" stroke="#ae3540" strokeWidth="1.4" /></>),
  'flag-mexico': flag(<><path d="M5 3h5v11H5Z" fill="#247b50" /><path d="M10 3h5v11h-5Z" fill="#fff" /><path d="M15 3h5v11h-5Z" fill="#d34b45" /><circle cx="12.5" cy="8.5" r="1.35" fill="#ae8750" /><path d="M11.5 9.7h2" stroke="#377c52" strokeWidth=".8" /></>),
  'flag-australia': flag(<><path d="M5 3h15v11H5Z" fill="#243c83" /><path d="M5 3h7v5H5Z" fill="#fff" /><path d="M5 3l7 5M12 3 5 8" stroke="#c43c4b" strokeWidth="1.3" /><path d="M15.5 7.1h.5v2h-.5Zm2.6 4h.5v2h-.5Z" fill="#fff" /></>),
  'flag-india': flag(<><path d="M5 3h15v3.65H5Z" fill="#e9893f" /><path d="M5 6.65h15v3.7H5Z" fill="#fff" /><path d="M5 10.35h15V14H5Z" fill="#38855b" /><circle cx="12.5" cy="8.5" r="1.4" fill="none" stroke="#41659b" strokeWidth=".75" /><path d="M12.5 7.1v2.8m-1.4-1.4h2.8" stroke="#41659b" strokeWidth=".5" /></>),
  'flag-south-korea': flag(<><path d="M5 3h15v11H5Z" fill="#fff" /><path d="M12.5 6a2.6 2.6 0 0 1 0 5.2 1.3 1.3 0 0 0 0-2.6A1.3 1.3 0 0 1 12.5 6Z" fill="#c94c59" /><path d="M12.5 11.2a2.6 2.6 0 0 1 0-5.2 1.3 1.3 0 0 0 0 2.6 1.3 1.3 0 0 1 0 2.6Z" fill="#385b9b" /><path d="M7 5l2 1.2m-2 .8 2 1.2m7 2 2 1.2m-2 .8 2 1.2" stroke="#282b37" strokeWidth=".8" /></>),
  'flag-ukraine': flag(<><path d="M5 3h15v5.5H5Z" fill="#357cca" /><path d="M5 8.5h15V14H5Z" fill="#f0d34c" /></>),
  'flag-earth': flag(<><path d="M5 3h15v11H5Z" fill="#22689a" /><circle cx="12.5" cy="8.5" r="4.1" fill="#5aad68" /><path d="M9 6.7h7M8.7 8.5h7.6M10 10.4h5M12.5 4.5c-2.1 2-2.1 6 0 8m0-8c2.1 2 2.1 6 0 8" stroke="#22689a" strokeWidth=".65" fill="none" /></>),
};
export const STICKER_KEYS = Object.keys(STICKER_SHAPES);

function PlacedSticker({
  placement,
  size,
  onPositionChange,
}: {
  placement: StickerPlacement;
  size: 'sm' | 'md' | 'lg';
  onPositionChange?: (id: string, x: number, y: number) => void;
}) {
  const customImage = useCardStickerImage(placement.key);
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const dragging = useRef<number | null>(null);
  const position = dragPosition ?? { x: placement.x, y: placement.y };
  const editable = Boolean(onPositionChange);
  const updateFromPointer = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const surface = event.currentTarget.closest('.creature-art, .cos-art-host') as HTMLElement | null;
    if (!surface) return null;
    const rect = surface.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.round(Math.max(5, Math.min(95, ((event.clientX - rect.left) / rect.width) * 100))),
      y: Math.round(Math.max(5, Math.min(95, ((event.clientY - rect.top) / rect.height) * 100))),
    };
  };
  const beginDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!onPositionChange || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = event.pointerId;
  };
  const moveDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (dragging.current !== event.pointerId) return;
    const next = updateFromPointer(event);
    if (next) setDragPosition(next);
  };
  const finishDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (dragging.current !== event.pointerId) return;
    const next = updateFromPointer(event) ?? dragPosition ?? { x: placement.x, y: placement.y };
    dragging.current = null;
    setDragPosition(next);
    onPositionChange?.(placement.id, next.x, next.y);
  };
  const shape = STICKER_SHAPES[placement.key] ?? STICKER_SHAPES.star;
  const name = placement.key.replace(/-/g, ' ');
  return <span
    className={`cos-sticker cos-s-${safe(placement.key)} ${size}${editable ? ' is-draggable' : ''}`}
    aria-label={`${name} sticker${editable ? ', drag to reposition' : ''}`}
    role="img"
    data-testid={`sticker-${safe(placement.key)}`}
    data-sticker-id={placement.id}
    data-sticker-x={position.x}
    data-sticker-y={position.y}
    style={{ left: `${position.x}%`, top: `${position.y}%` }}
    onPointerDown={beginDrag}
    onPointerMove={moveDrag}
    onPointerUp={finishDrag}
    onPointerCancel={finishDrag}
  >
    {customImage ? <img src={customImage} alt="" aria-hidden="true" /> : <svg viewBox="0 0 24 24" aria-hidden="true">{shape}</svg>}
  </span>;
}

export function CosmeticSticker({
  cosmetics,
  size = 'md',
  onPositionChange,
}: {
  cosmetics?: CardCosmetics | null;
  size?: 'sm' | 'md' | 'lg';
  onPositionChange?: (id: string, x: number, y: number) => void;
}) {
  const placements = cosmetics?.stickers?.length
    ? cosmetics.stickers
    : cosmetics?.sticker
      ? [{ id: `legacy:${cosmetics.sticker}`, key: cosmetics.sticker, x: 4, y: 50 }]
      : [];
  return <>{placements.map((placement) => <PlacedSticker
    key={placement.id}
    placement={placement}
    size={size}
    onPositionChange={onPositionChange}
  />)}</>;
}

/** Automatic rarity/variant overlays. Render as the last child of a positioned card surface. */
const MYTHIC_GLINTS = ([
  ['7%', '9%', 9, '0s'], ['22%', '15%', 8, '-0.12s'], ['38%', '7%', 10, '-0.23s'],
  ['52%', '18%', 9, '-0.35s'], ['69%', '10%', 8, '-0.47s'], ['84%', '16%', 10, '-0.58s'],
  ['94%', '9%', 8, '-0.70s'], ['12%', '29%', 9, '-0.82s'], ['29%', '25%', 8, '-0.93s'],
  ['47%', '32%', 10, '-1.05s'], ['64%', '28%', 8, '-1.17s'], ['80%', '34%', 9, '-1.28s'],
  ['92%', '26%', 8, '-1.40s'], ['6%', '47%', 9, '-1.52s'], ['21%', '42%', 8, '-1.63s'],
  ['38%', '50%', 10, '-1.75s'], ['55%', '44%', 8, '-1.87s'], ['71%', '51%', 9, '-1.98s'],
  ['89%', '46%', 8, '-2.10s'], ['13%', '62%', 9, '-2.22s'], ['32%', '58%', 8, '-2.33s'],
  ['50%', '65%', 10, '-2.45s'], ['68%', '60%', 8, '-2.57s'], ['85%', '64%', 9, '-2.68s'],
  ['9%', '73%', 7, '-2.80s'], ['25%', '82%', 6, '-2.92s'], ['43%', '75%', 7, '-3.04s'],
  ['59%', '86%', 6, '-3.16s'], ['77%', '73%', 7, '-3.28s'], ['94%', '83%', 6, '-3.40s'],
  ['15%', '94%', 6, '-3.52s'], ['34%', '87%', 7, '-3.64s'], ['51%', '92%', 6, '-3.76s'],
  ['69%', '94%', 7, '-3.88s'], ['85%', '88%', 6, '-4.00s'], ['96%', '93%', 7, '-4.12s'],
] as const).filter((_, index) => index % 4 !== 0);
const RARITY_GLINT_POSITIONS = Array.from({ length: 36 }, (_, index) => {
  const column = index % 6;
  const row = Math.floor(index / 6);
  return {
    left: `${7 + column * 17 + (row % 2 ? 3 : 0)}%`,
    top: `${7 + row * 8 + ((column + row) % 3) * 2}%`,
  };
});
const LEGENDARY_GLINTS = RARITY_GLINT_POSITIONS.map((position, index) => ({
  ...position,
  size: 5 + (index % 2),
  delay: index ? `${(-index * 0.09).toFixed(2)}s` : '0s',
}));
const LEGENDARY_SUNBURSTS = Array.from({ length: 50 }, (_, index) => {
  const seed = index + 1;
  return {
    left: `${4 + ((seed * 73 + 17) % 93)}%`,
    top: `${5 + ((seed * 47 + 29) % 89)}%`,
    size: 3 + ((seed * 5) % 3),
    delay: `-${(((seed * 37 + 13) % 85) / 10).toFixed(1)}s`,
    duration: `${(1.4 + ((seed * 11) % 18) / 10).toFixed(1)}s`,
    rotation: `${(seed * 137) % 360}deg`,
  };
});
let variantParticleSeed = 0x51a7c3;
const variantParticleRandom = () => {
  variantParticleSeed = (Math.imul(variantParticleSeed, 1664525) + 1013904223) >>> 0;
  return variantParticleSeed / 0x1_0000_0000;
};
const VARIANT_VS = Array.from({ length: 18 }, (_, index) => ({
  left: `${(8 + variantParticleRandom() * 84).toFixed(1)}%`,
  top: `${(8 + variantParticleRandom() * 84).toFixed(1)}%`,
  size: 8 + (index % 3) * 2,
  delay: `${-((index * 37) % 46) / 10}s`,
  rotation: `${(index * 47) % 42 - 21}deg`,
}));
const EPIC_CONFETTI = Array.from({ length: 36 }, (_, index) => {
  const column = index % 6;
  const row = Math.floor(index / 6);
  const jitterX = ((index * 19) % 13) - 6;
  const jitterY = ((index * 23) % 13) - 6;
  return {
    left: `${Math.max(4, Math.min(94, 5 + column * 16 + jitterX))}%`,
    top: `${Math.max(5, Math.min(95, 4 + row * 17 + jitterY))}%`,
    width: `${3 + (index % 5)}px`,
    height: `${2 + (index % 4)}px`,
    delay: `${-((index * 17) % 35) / 10}s`,
    angle: `${((index * 37) % 80) - 40}deg`,
  };
});
const VERDANT_PARTICLES = Array.from({ length: 28 }, (_, index) => {
  const column = index % 7;
  const row = Math.floor(index / 7);
  return {
    left: `${7 + column * 14 + (row % 2 ? 3 : 0)}%`,
    top: `${4 + row * 7 + ((column + row) % 3) * 2}%`,
    size: 4 + (index % 3),
    delay: index ? `${(-index * 0.14).toFixed(2)}s` : '0s',
    duration: `${3.2 + (index % 5) * 0.25}s`,
  };
});
const FUSION_PARTICLES = Array.from({ length: 18 }, (_, index) => ({
  left: `${8 + ((index * 37) % 84)}%`,
  top: `${8 + ((index * 29) % 78)}%`,
  hue: `${(index * 47) % 360}`,
  delay: `${-((index * 13) % 31) / 10}s`,
}));
const GOLDEN_POP_SPARKLES = [
  ['14%', '15%', '3px', '-0.18s', '0.82s'],
  ['34%', '29%', '4px', '-0.61s', '0.94s'],
  ['53%', '12%', '3px', '-0.37s', '0.78s'],
  ['76%', '22%', '4px', '-0.82s', '1.02s'],
  ['22%', '41%', '3px', '-0.48s', '0.88s'],
  ['65%', '39%', '3px', '-0.73s', '0.84s'],
  ['88%', '43%', '3px', '-0.26s', '0.96s'],
  ['45%', '44%', '3px', '-0.94s', '0.8s'],
] as const;
function rareTriangleLayout(card?: EffectCard | null, variationSeed?: string | null) {
  let seed = 2166136261;
  for (const char of variationSeed ?? card?.id ?? '') seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  // Stratified cells prevent per-card random placements from clustering in one corner.
  return Array.from({ length: 16 }, (_, index) => {
    const column = index % 4;
    const row = Math.floor(index / 4);
    const jitterX = (next() - 0.5) * 6.5;
    const jitterY = (next() - 0.5) * 5;
    const hue = Math.round(190 + next() * 45);
    const lightness = Math.round(70 + next() * 15);
    return {
      left: `${(11 + column * 26 + jitterX).toFixed(1)}%`,
      top: `${(8 + row * 28 + jitterY).toFixed(1)}%`,
      size: `${(9 + next() * 8).toFixed(1)}px`,
      delay: `-${(next() * 6.8).toFixed(2)}s`,
      duration: `${(4.4 + next() * 2.4).toFixed(2)}s`,
      rotation: `${Math.round(next() * 359)}deg`,
      color: `hsl(${hue} 92% ${lightness}%)`,
    };
  });
}
const PARTICLE_SHAPES = ['star', 'diamond', 'circle', 'cross'] as const;
function particleShapeClass(variation: CardEffectVariation | null, index: number) {
  return variation ? `cfx-particle-shape-${PARTICLE_SHAPES[(variation.shapeVariant + index) % PARTICLE_SHAPES.length]}` : undefined;
}
function scaledDimension(value: number | string, scale: number) {
  if (typeof value === 'number') return Number((value * scale).toFixed(2));
  const match = value.match(/^(-?[\d.]+)(.*)$/);
  return match ? `${(Number(match[1]) * scale).toFixed(2)}${match[2]}` : value;
}
function variedDuration(baseDuration: string, variation: CardEffectVariation | null) {
  const seconds = Number.parseFloat(baseDuration);
  return variation && Number.isFinite(seconds)
    ? `${(seconds / variation.speedMultiplier).toFixed(2)}s`
    : baseDuration;
}
function variedDelay(baseDelay: string, variation: CardEffectVariation | null, index: number) {
  const seconds = Number.parseFloat(baseDelay);
  return variation && Number.isFinite(seconds)
    ? `${(seconds - variation.phaseOffsetSeconds - (index % 5) * 0.035).toFixed(2)}s`
    : baseDelay;
}
function particleMotionStyle(variation: CardEffectVariation, index: number): React.CSSProperties {
  const angle = (variation.directionDegrees + index * 137.5) * Math.PI / 180;
  const distance = 4 + ((index + variation.shapeVariant) % 4) * 2;
  return {
    ['--cfx-particle-drift-x' as string]: `${(Math.cos(angle) * distance).toFixed(1)}px`,
    ['--cfx-particle-drift-y' as string]: `${(Math.sin(angle) * distance).toFixed(1)}px`,
  } as React.CSSProperties;
}
/** Decorative frame for Golden card finishes; separate from the optional animated effects. */
export function GoldenCardFrame() {
  return <span className="card-finish-frame-overlay" style={{ backgroundImage: `url("${goldenCardFrame}")` }} aria-hidden="true" />;
}
export function MonochromeCardFrame() {
  return <span className="card-finish-frame-overlay" style={{ backgroundImage: `url("${monochromeCardFrame}")` }} aria-hidden="true" />;
}

type CardEffectsProps = {
  card?: EffectCard | null;
  visible?: boolean;
  showMythicSweep?: boolean;
  quality?: CardEffectQuality;
  /** Split specimen finish paint into its actual art viewport, not a card-height percentage. */
  finishLayer?: 'all' | 'artwork' | 'frame';
  /** Opt in to stable per-copy particle variation; used by Complex Mode only. */
  variationSeed?: string | null;
  /** Use an explicitly supplied local preference instead of the shared card-effects setting. */
  forceEnabled?: boolean;
  /** Render every other decorative particle in dense layouts such as the Complex Mode hand. */
  reduceParticles?: boolean;
};

function equalCardEffectsProps(previous: CardEffectsProps, next: CardEffectsProps) {
  return sameCardEffectAppearance(previous.card, next.card)
    && previous.visible === next.visible
    && previous.showMythicSweep === next.showMythicSweep
    && previous.quality === next.quality
    && previous.finishLayer === next.finishLayer
    && previous.variationSeed === next.variationSeed
    && previous.forceEnabled === next.forceEnabled
    && previous.reduceParticles === next.reduceParticles;
}

export const CardEffects = memo(function CardEffects({
  card,
  visible = true,
  showMythicSweep = true,
  quality = 'full',
  finishLayer = 'all',
  variationSeed,
  forceEnabled,
  reduceParticles = false,
}: CardEffectsProps) {
  const sharedEnabled = useCardEffectsEnabled();
  const enabled = forceEnabled ?? sharedEnabled;
  if (!enabled || !visible) return null;
  const fx = cardEffects(card);
  if (!fx.length) return null;
  const variation = variationSeed ? cardEffectVariation(variationSeed) : null;
  const renderedFx = cardEffectsForQuality(fx, quality).filter(effect => {
    const finish = effect === 'golden' || effect === 'monochrome';
    return finishLayer === 'artwork' ? finish : finishLayer === 'frame' ? !finish : true;
  });
  if (finishLayer === 'artwork' && !renderedFx.length) return null;
  const variant = fx.includes('variant');
  return <span className={`cfx${finishLayer === 'artwork' ? ' cfx-artwork-finish' : ''}${quality === 'grid' ? ' cfx-grid' : ''}${showMythicSweep ? '' : ' cfx-no-mythic-sweep'}`} aria-hidden="true" data-effects={fx.join(' ')} data-rarity={card?.rarity?.toLowerCase() ?? 'common'} data-variant-phase={variant ? variantColorPhase(card) : undefined} data-particle-variation={variation?.shapeVariant}>
    {variant && finishLayer !== 'artwork' && <span className="cfx-variant-frame" />}
    {variant && finishLayer !== 'artwork' && quality === 'full' && <span className="cfx-variant-particles">
      {particleSubset(VARIANT_VS, reduceParticles).map(({ left, top, size, delay, rotation }, index) =>
        <i key={`variant-v-${index}`} className="cfx-variant-v" style={{
          left, top,
          fontSize: variation ? scaledDimension(size, variation.particleScale) : size,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variation ? variedDuration('3.2s', variation) : undefined,
          ['--variant-angle' as string]: rotation,
          ...(variation ? particleMotionStyle(variation, index) : {}),
        } as React.CSSProperties}>V</i>)}
    </span>}
    {renderedFx.filter((effect) => effect !== 'variant').map((f) => <span key={f} className={`cfx-layer cfx-${f}`}>
      {quality === 'full' && f === 'mythic-sparkles' && particleSubset(MYTHIC_GLINTS, reduceParticles).map(([left, top, size, delay], index) =>
        <i key={index} className={particleShapeClass(variation, index)} style={{
          left, top,
          width: variation ? scaledDimension(size, variation.particleScale) : size,
          height: variation ? scaledDimension(size, variation.particleScale) : size,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variation ? variedDuration('2.8s', variation) : undefined,
          ...(variation ? particleMotionStyle(variation, index) : {}),
        }} />)}
      {quality === 'full' && f === 'legendary-sparkles' && particleSubset(LEGENDARY_GLINTS, reduceParticles).map(({ left, top, size, delay }, index) =>
        <i key={index} className={particleShapeClass(variation, index)} style={{
          left, top,
          width: variation ? scaledDimension(size, variation.particleScale) : size,
          height: variation ? scaledDimension(size, variation.particleScale) : size,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variation ? variedDuration('3.4s', variation) : undefined,
          ...(variation ? particleMotionStyle(variation, index) : {}),
        }} />)}
      {quality === 'full' && f === 'legendary-sparkles' && particleSubset(LEGENDARY_SUNBURSTS, reduceParticles).map(({ left, top, size, delay, duration, rotation }, index) =>
        <i key={`sunburst-${index}`} className="cfx-legendary-sunburst" style={{
          left, top,
          width: variation ? scaledDimension(size, variation.particleScale) : size,
          height: variation ? scaledDimension(size, variation.particleScale) : size,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variedDuration(duration, variation),
          ['--sunburst-rotation' as string]: rotation,
          ...(variation ? particleMotionStyle(variation, index) : {}),
        } as React.CSSProperties} />)}
      {quality === 'full' && f === 'epic-confetti' && particleSubset(EPIC_CONFETTI, reduceParticles).map(({ left, top, width, height, delay, angle }, index) =>
        <i key={index} className={particleShapeClass(variation, index)} style={{
          left, top,
          width: variation ? scaledDimension(width, variation.particleScale) : width,
          height: variation ? scaledDimension(height, variation.particleScale) : height,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variation ? variedDuration('3.4s', variation) : undefined,
          ['--confetti-angle' as string]: angle,
          ...(variation ? particleMotionStyle(variation, index) : {}),
        } as React.CSSProperties} />)}
      {quality === 'full' && f === 'verdant-particles' && particleSubset(VERDANT_PARTICLES, reduceParticles).map(({ left, top, size, delay, duration }, index) =>
        <i key={index} className={particleShapeClass(variation, index)} style={{
          left, top,
          width: variation ? scaledDimension(size, variation.particleScale) : size,
          height: variation ? scaledDimension(size, variation.particleScale) : size,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variedDuration(duration, variation),
          ...(variation ? particleMotionStyle(variation, index) : {}),
        }} />)}
      {quality === 'full' && f === 'fusion-swirl' && <>
        {[0, 1, 2].map((index) => <i key={`orbit-${index}`} className={`cfx-fusion-orbit orbit-${index + 1}`} aria-hidden="true" />)}
        {particleSubset(FUSION_PARTICLES, reduceParticles).map(({ left, top, hue, delay }, index) =>
          <i key={`particle-${index}`} className={`cfx-fusion-particle ${particleShapeClass(variation, index) ?? ''}`} style={{
            left, top,
            width: variation ? scaledDimension(3, variation.particleScale) : undefined,
            height: variation ? scaledDimension(3, variation.particleScale) : undefined,
            animationDelay: variedDelay(delay, variation, index),
            animationDuration: variation ? variedDuration('3.6s', variation) : undefined,
            ['--fusion-hue' as string]: hue,
            ...(variation ? particleMotionStyle(variation, index) : {}),
          } as React.CSSProperties} />)}
      </>}
      {quality === 'full' && f === 'golden' && particleSubset(GOLDEN_POP_SPARKLES, reduceParticles).map(([left, top, size, delay, duration], index) =>
        <i key={`pop-${index}`} className="cfx-golden-pop-sparkle" style={{
          left, top,
          width: variation ? scaledDimension(size, variation.particleScale) : size,
          height: variation ? scaledDimension(size, variation.particleScale) : size,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variedDuration(duration, variation),
          ...(variation ? particleMotionStyle(variation, index) : {}),
        }} />)}
      {quality === 'full' && f === 'rare-triangles' && particleSubset(rareTriangleLayout(card, variationSeed), reduceParticles).map(({ left, top, size, delay, duration, rotation, color }, index) =>
        <svg key={`triangle-${index}`} className="cfx-rare-triangle" viewBox="0 0 24 24" style={{
          left, top,
          width: variation ? scaledDimension(size, variation.particleScale) : size,
          height: variation ? scaledDimension(size, variation.particleScale) : size,
          color,
          animationDelay: variedDelay(delay, variation, index),
          animationDuration: variedDuration(duration, variation),
          ['--triangle-angle' as string]: rotation,
          ...(variation ? particleMotionStyle(variation, index) : {}),
        } as React.CSSProperties} aria-hidden="true">
          <path d="M12 2.5 21.5 20H2.5L12 2.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>)}
    </span>)}
    {quality === 'full' && showMythicSweep && fx.includes('mythic-rainbow-sheen') && [1, 2, 3].map((index) =>
      <i key={`mythic-sweep-${index}`} className={`cfx-mythic-rainbow-sweep cfx-mythic-rainbow-sweep-${index}`} />)}
  </span>;
}, equalCardEffectsProps);

const PARTICLE_POSITIONS = Array.from({ length: 11 }, (_, index) => ({
  left: `${8 + ((index * 37) % 84)}%`,
  top: `${9 + ((index * 29) % 76)}%`,
  size: `${3 + (index % 3)}px`,
  delay: `${-((index * 7) % 24) / 10}s`,
  hue: `${(index * 41) % 360}`,
}));
const playedParticleRevealTokens = new Set<string>();
function markParticleRevealPlayed(token: string) {
  playedParticleRevealTokens.add(token);
  if (playedParticleRevealTokens.size > 2000) {
    const oldest = playedParticleRevealTokens.values().next().value;
    if (oldest) playedParticleRevealTokens.delete(oldest);
  }
}
function ParticlePattern({ styleKey, swatch = false, quality = 'full', reduceParticles = false }: {
  styleKey: string;
  swatch?: boolean;
  quality?: CardEffectQuality;
  reduceParticles?: boolean;
}) {
  const basePositions = quality === 'grid' ? PARTICLE_POSITIONS.slice(0, 4) : PARTICLE_POSITIONS;
  const positions = particleSubset(basePositions, reduceParticles);
  return <span className={`cos-particle-layer cos-p-${safe(styleKey)}${swatch ? ' cos-particle-swatch' : ''}`} aria-hidden="true">
    {positions.map(({ left, top, size, delay, hue }, index) =>
      <i key={index} style={{ left, top, width: size, height: size, animationDelay: delay, ['--particle-hue' as string]: hue } as React.CSSProperties} />)}
  </span>;
}

/** Personal particle cosmetic. It overlays only the artwork viewport and never changes card art or geometry. */
type CardParticlesProps = {
  cosmetics?: CardCosmetics | null;
  revealToken?: string | number;
  visible?: boolean;
  quality?: CardEffectQuality;
  forceEnabled?: boolean;
  reduceParticles?: boolean;
};

export const CardParticles = memo(function CardParticles({ cosmetics, revealToken, visible = true, quality = 'full', forceEnabled, reduceParticles = false }: CardParticlesProps) {
  const sharedEnabled = useCardEffectsEnabled();
  const enabled = forceEnabled ?? sharedEnabled;
  const k = safe(cosmetics?.particle);
  const custom = useCustomParticleAsset(enabled && visible && !shouldReduceMotion() && k.startsWith('custom-particle-') ? k : null);
  const token = revealToken == null ? null : String(revealToken);
  const reducedMotion = shouldReduceMotion();
  const [loadedToken, setLoadedToken] = useState<string | null>(null);
  const [finishedToken, setFinishedToken] = useState<string | null>(null);
  useEffect(() => {
    setLoadedToken(null);
    setFinishedToken(null);
  }, [token, custom?.image_path]);
  useEffect(() => {
    if (!token || loadedToken !== token || !custom) return;
    const timer = window.setTimeout(() => setFinishedToken(token), custom.particle_duration_ms + 120);
    return () => window.clearTimeout(timer);
  }, [token, loadedToken, custom]);

  if (!enabled || !visible) return null;
  if (custom) {
    if (reducedMotion) return null;
    const playKey = token ? `${custom.key}:${token}` : '';
    if (!token || finishedToken === token || (playedParticleRevealTokens.has(playKey) && loadedToken !== token)) return null;
    return <img
      key={`${custom.key}:${token}`}
      className="cos-particle-apng"
      src={particleAssetUrl(custom.image_path)}
      alt=""
      aria-hidden="true"
      onLoad={() => { markParticleRevealPlayed(playKey); setLoadedToken(token); }}
      onError={() => setFinishedToken(token)}
    />;
  }
  if (!PARTICLE_SET.has(k)) return null;
  return <ParticlePattern styleKey={k} quality={quality} reduceParticles={reduceParticles} />;
}, (previous, next) =>
  previous.cosmetics?.particle === next.cosmetics?.particle
  && previous.revealToken === next.revealToken
  && previous.visible === next.visible
  && previous.quality === next.quality
  && previous.forceEnabled === next.forceEnabled
  && previous.reduceParticles === next.reduceParticles
);

function CustomParticleSwatch({ styleKey, label }: { styleKey: string; label?: string }) {
  const asset = useCustomParticleAsset(styleKey);
  return <span className="cos-swatch particle" role="img" aria-label={`${label ?? styleKey} particle effect`}>
    {asset ? <img className="cos-particle-swatch-apng" src={particleAssetUrl(asset.image_path)} alt="" aria-hidden="true" /> : <ParticlePattern styleKey={styleKey} swatch />}
  </span>;
}

/** Swatch preview of a style for inventory rows. */
export function CosmeticSwatch({ kind, styleKey, label }: { kind: CosmeticKind; styleKey: string; label?: string }) {
  if (kind === 'border') return <span role="img" aria-label={`${label ?? styleKey} border${isAnimatedBorder(styleKey) ? ', animated' : ''}`} className={`cos-swatch ${borderClass({ border: styleKey })}`} />;
  if (kind === 'sticker') return <span className="cos-swatch sticker"><CosmeticSticker cosmetics={{ sticker: styleKey }} size="md" /></span>;
  if (kind === 'footer_color') return <span className={`cos-swatch footer ${footerClass({ footer_color: styleKey })}`} role="img" aria-label={`${label ?? styleKey} card footer color`} />;
  if (kind === 'particle') return styleKey.startsWith('custom-particle-')
    ? <CustomParticleSwatch styleKey={styleKey} label={label} />
    : <span className="cos-swatch particle" role="img" aria-label={`${label ?? styleKey} particle effect`}><ParticlePattern styleKey={styleKey} swatch /></span>;
  if (kind === 'name_outline') return <span className="cos-swatch name outline" role="img" aria-label={`${label ?? styleKey} name outline`}>
    <span className={nameClass({ name_color: 'blue', name_outline: styleKey })} aria-hidden="true">Aa</span>
  </span>;
  return <span className="cos-swatch name" role="img" aria-label={`${label ?? styleKey} name style`}>
    <span className={nameClass({ name_color: styleKey })} aria-hidden="true">Aa</span>
  </span>;
}
