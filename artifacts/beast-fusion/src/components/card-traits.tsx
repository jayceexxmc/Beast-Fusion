import { useId } from 'react';
import { cardElements } from '@/lib/card-elements';
import type { ElementType, Rarity } from '@/lib/beast-db';
import { CARD_RARITIES, normalizeRarity, RARITY_LABEL } from '@/lib/card-rarity';
export { CARD_RARITIES, normalizeRarity, RARITIES, RARITY_LABEL } from '@/lib/card-rarity';
import './card-traits.css';

const RARITY_SHAPE: Record<Rarity, string> = { common: 'brown circle', uncommon: 'green square', rare: 'blue triangle', epic: 'purple diamond', legendary: 'golden star', mythical: 'rainbow star', one_of_one: 'white 1 with a rainbow outline' };
const VARIANT_RARITY_FILL: Record<Rarity, string> = {
  common: '#8a5a33',
  uncommon: '#55b96a',
  rare: '#2f6cc0',
  epic: '#7b3fb6',
  legendary: '#e9b52c',
  mythical: '#8a4fd8',
  one_of_one: '#ef49c2',
};
function ElementSymbol({ element, size }: { element: ElementType; size: number }) {
  return <svg className={`element-symbol element-symbol-${element.toLowerCase()}`} width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    {element === 'Earth' ? <>
      <circle cx="10" cy="10" r="8.8" fill="#8a5a33" stroke="#fff" strokeWidth="1.4" />
      <path d="m3.6 13.6 3.7-4 2.1 1.8 3.6-4.2 3.4 4 1.2-.9v3.1H3.6Z" fill="none" stroke="#fff" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
    </> : element === 'Air' ? <>
      <circle cx="10" cy="10" r="8.8" fill="#fff" stroke="#c6d6df" strokeWidth="1.1" />
      <path d="M3.7 6.4h9.2c2.7 0 2.7-3.1.3-3.1M2.8 10h13.3c3 0 3 3.4.3 3.4M5 13.7h7.2c2.4 0 2.4 3 .2 3" fill="none" stroke="#318bc9" strokeWidth="1.65" strokeLinecap="round" />
    </> : <>
      <circle cx="10" cy="10" r="8.8" fill="#287fc4" stroke="#dff5ff" strokeWidth="1.1" />
      <path d="M10 3.5c-1.3 2.2-5.1 6.1-5.1 9.1a5.1 5.1 0 0 0 10.2 0c0-3-3.8-6.9-5.1-9.1Z" fill="none" stroke="#fff" strokeWidth="1.55" strokeLinejoin="round" />
      <path d="M7 13.1c.5 1.3 1.4 2 2.7 2.1" fill="none" stroke="#fff" strokeWidth="1.15" strokeLinecap="round" />
    </>}
  </svg>;
}

/** SVG rarity symbol. Variant cards keep a gold edge, rarity-colored center, and outlined V. */
export function RaritySymbol({ rarity, size = 14, variant = false }: { rarity?: string | null; size?: number; variant?: boolean }) {
  const isVariant = variant || rarity === 'variant';
  const r = normalizeRarity(rarity === 'variant' ? undefined : rarity);
  const gid = useId().replace(/:/g, '');
  const renderedSize = size * 1.0025;
  const variantFill = r === 'legendary' ? `url(#variant-gold-${gid})` : r === 'mythical' ? `url(#variant-rainbow-${gid})` : r === 'one_of_one' ? `url(#variant-one-of-one-${gid})` : VARIANT_RARITY_FILL[r];
  const label = isVariant ? `Variant mark, ${RARITY_LABEL[r]} color with a gold outline and white V` : `${RARITY_LABEL[r]} rarity (${RARITY_SHAPE[r]})`;
  return <svg width={renderedSize} height={renderedSize} viewBox="0 0 20 20" role="img" aria-label={label} className="rarity-svg" data-testid={`icon-rarity-${isVariant ? 'variant' : r}`}>
    <title>{label}</title>
    {isVariant && <>
      <defs>
        {r === 'legendary' && <linearGradient id={`variant-gold-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe27a" /><stop offset=".55" stopColor="#e9b52c" /><stop offset="1" stopColor="#b9821a" />
        </linearGradient>}
        {r === 'mythical' && <linearGradient id={`variant-rainbow-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e5484d" /><stop offset=".22" stopColor="#f2a33a" /><stop offset=".42" stopColor="#f0d43a" />
          <stop offset=".6" stopColor="#3fb36b" /><stop offset=".8" stopColor="#3a7be0" /><stop offset="1" stopColor="#8a4fd8" />
        </linearGradient>}
        {r === 'one_of_one' && <linearGradient id={`variant-one-of-one-${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff4a58" /><stop offset=".2" stopColor="#ffb83e" /><stop offset=".4" stopColor="#f6ed47" />
          <stop offset=".6" stopColor="#42e38b" /><stop offset=".8" stopColor="#44bfff" /><stop offset="1" stopColor="#bd58f6" />
        </linearGradient>}
      </defs>
      <path d="M10 1.6 17.1 5.7v8.6L10 18.4l-7.1-4.1V5.7Z" fill={variantFill} stroke="#c3942c" strokeWidth="2" strokeLinejoin="round" />
      <path d="m6.3 6.7 3.7 6.7 3.7-6.7" fill="none" stroke="#17202a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m6.3 6.7 3.7 6.7 3.7-6.7" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </>}
    {!isVariant && r === 'common' && <circle cx="10" cy="10" r="7.5" fill="#8a5a33" stroke="#fff" strokeWidth="2" />}
    {!isVariant && r === 'uncommon' && <rect x="3" y="3" width="14" height="14" rx="1.5" fill="#55b96a" stroke="#fff" strokeWidth="2" />}
    {!isVariant && r === 'rare' && <path d="M10 2.4 18 17H2Z" fill="#2f6cc0" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />}
    {!isVariant && r === 'epic' && <path d="M10 1.8 18.2 10 10 18.2 1.8 10Z" fill="#7b3fb6" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />}
    {!isVariant && r === 'legendary' && <>
      <defs><linearGradient id={`gd${gid}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe27a" /><stop offset=".55" stopColor="#e9b52c" /><stop offset="1" stopColor="#b9821a" />
      </linearGradient></defs>
      <path d="m10 1.5 2.5 5.6 6.1.6-4.6 4.1 1.3 6-5.3-3.1-5.3 3.1 1.3-6L1.4 7.7l6.1-.6Z" fill={`url(#gd${gid})`} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
    </>}
    {!isVariant && r === 'mythical' && <>
      <defs><linearGradient id={`rb${gid}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#e5484d" /><stop offset=".22" stopColor="#f2a33a" /><stop offset=".42" stopColor="#f0d43a" />
        <stop offset=".6" stopColor="#3fb36b" /><stop offset=".8" stopColor="#3a7be0" /><stop offset="1" stopColor="#8a4fd8" />
      </linearGradient></defs>
      <path d="m10 1.5 2.5 5.6 6.1.6-4.6 4.1 1.3 6-5.3-3.1-5.3 3.1 1.3-6L1.4 7.7l6.1-.6Z" fill={`url(#rb${gid})`} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
    </>}
    {!isVariant && r === 'one_of_one' && <>
      <defs><linearGradient className="one-of-one-symbol-gradient" id={`one-of-one-${gid}`} x1="0" y1="0" x2="1" y2="1">
        {['#ff4a58', '#ffb83e', '#f6ed47', '#42e38b', '#44bfff', '#8262ff', '#dc58f6', '#ff4a58'].map((color, index) =>
          <stop key={index} offset={index / 7} stopColor={color} style={{ animationDelay: `-${index}s` }} />)}
      </linearGradient></defs>
      <text x="10" y="17" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="19" fontWeight="900"
        fill="#fff" stroke={`url(#one-of-one-${gid})`} strokeWidth="2.7" strokeLinejoin="round" paintOrder="stroke fill">1</text>
    </>}
  </svg>;
}

/** Separate category mark; fusion is a card type, not a rarity tier. */
export function FusionSymbol({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Fusion card" className="fusion-symbol" data-testid="icon-fusion">
    <defs>
      <linearGradient id="fusion-core-gradient" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ff5f73" /><stop offset=".22" stopColor="#ffbe4c" /><stop offset=".42" stopColor="#f7ee58" />
        <stop offset=".62" stopColor="#50dfa0" /><stop offset=".8" stopColor="#45baff" /><stop offset="1" stopColor="#ba67ff" />
      </linearGradient>
    </defs>
    <ellipse cx="12" cy="12" rx="9" ry="4.2" fill="none" stroke="url(#fusion-core-gradient)" strokeWidth="1.7" transform="rotate(-35 12 12)" />
    <ellipse cx="12" cy="12" rx="9" ry="4.2" fill="none" stroke="url(#fusion-core-gradient)" strokeWidth="1.7" transform="rotate(35 12 12)" />
    <circle cx="12" cy="12" r="3.4" fill="#fff6c6" stroke="url(#fusion-core-gradient)" strokeWidth="2" />
    <circle cx="4.7" cy="6.8" r="1.15" fill="#64d8ff" /><circle cx="19.2" cy="17.2" r="1.15" fill="#ff70bd" />
  </svg>;
}

/** Fakimal type marker: white F with a black outline. */
export function FakimalSymbol({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Fakimal card" className="fakimal-symbol" data-testid="icon-fakimal">
    <text x="12" y="17.25" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="17" fontWeight="900"
      fill="#fff" stroke="#000" strokeWidth="2.8" strokeLinejoin="round" paintOrder="stroke fill">F</text>
  </svg>;
}

export function RarityBadge({ rarity, compact = false, fusion = false, fakimal = false, variant = false }: { rarity?: string | null; compact?: boolean; fusion?: boolean; fakimal?: boolean; variant?: boolean }) {
  const r = normalizeRarity(rarity);
  return <span className={`rarity-badge r-${r} ${compact ? 'compact' : ''} ${variant ? 'is-variant' : ''}`} data-testid={`badge-rarity-${variant ? 'variant' : r}`}>
    {fusion && <FusionSymbol size={compact ? 13 : 14} />}
    {fakimal && !(compact && r === 'one_of_one') && <FakimalSymbol size={compact ? 13 : 14} />}
    <RaritySymbol rarity={r} variant={variant} size={compact ? r === 'one_of_one' ? 18 : 12 : 13} />{!compact && <span>{variant ? 'Variant' : RARITY_LABEL[r]}</span>}
  </span>;
}

export function ElementPills({ card, power, small = false }: { card: { element: string; secondary_element?: string | null; tertiary_element?: string | null }; power?: number; small?: boolean }) {
  const els = cardElements({ element: card.element as ElementType, secondary_element: (card.secondary_element || null) as ElementType | null, tertiary_element: (card.tertiary_element || null) as ElementType | null });
  return <span className="el-pills" aria-label={`Elements: ${els.join(' and ')}`}>
    {els.map((e, i) => <span key={e} className={`pill ${e.toLowerCase()} ${small ? 'sm' : ''}`} data-testid={`pill-element-${e.toLowerCase()}`}><ElementSymbol element={e} size={small ? 12 : 16} />{e}{power != null && i === els.length - 1 ? ` ${power}` : ''}</span>)}
  </span>;
}

export function CardTraits({ card, power }: { card: { element: string; secondary_element?: string | null; rarity?: string | null; category?: string | null; variant_id?: string | null; standalone_variant_id?: string | null }; power?: number }) {
  const variant = Boolean(card.variant_id || card.standalone_variant_id);
  return <span className="card-traits"><RarityBadge rarity={card.rarity} compact fusion={card.category === 'Fusion'} fakimal={card.category === 'Fakimal'} variant={variant} /><ElementPills card={card} power={power} small /></span>;
}

/* -------- Procedural creature art (deterministic from species + art_seed) -------- */
function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const BASE: Record<string, number> = { Air: 95, Water: 188, Earth: 30 };
const AQUA = /fish|squid|whale|shark|jelly|ray|eel|octo|cuttle|beluga|megalodon|angler|seal|dolphin|orca|crab|lobster|shrimp|otter|turtle|manatee|walrus|urchin|seahorse|narwhal|axolotl|frog|salmon|trout|piranha|clam|nautilus|plesio|mosasaur/i;
const WING = /bird|owl|hawk|eagle|bat|moth|butterfly|parrot|crane|heron|kite|falcon|swan|duck|goose|gull|pelican|crow|raven|sparrow|finch|robin|pigeon|dodo|ptero|bee|wasp|dragonfly|flamingo|stork|vulture|condor|hummingbird|kiwi|penguin|ostrich|emu|peacock|toucan|albatross|archaeopteryx/i;
const DINO = /saur|raptor|triceratops|rex|dino|mammoth|stegosaur|ankylo|brachio|diplodoc|iguanodon|smilodon|dimetrodon|parasaur/i;
const SNAKE = /snake|python|cobra|viper|worm|serpent|anaconda|boa|mamba/i;

export function hasProceduralArt(card: { species?: string | null; art_seed?: number | null }) { return Boolean(card.species) || card.art_seed != null; }

export function ProceduralArt({ species, seed, element, secondary, label }: { species?: string | null; seed?: number | null; element: string; secondary?: string | null; label?: string }) {
  const name = species || label || element;
  const r = rng(hashStr(name.toLowerCase()) ^ Math.imul((seed ?? 0) + 1, 2654435761));
  const gid = useId().replace(/:/g, '');
  const h1 = (BASE[element] ?? 120) + Math.round((r() - 0.5) * 40);
  const h2 = secondary ? (BASE[secondary] ?? 120) : h1 + 30 + Math.round(r() * 40);
  const body = `hsl(${(h1 + Math.round(hashStr(name) % 60) - 30 + 360) % 360} ${32 + Math.round(r() * 30)}% ${30 + Math.round(r() * 14)}%)`;
  const accent = `hsl(${(h2 + 360) % 360} ${48 + Math.round(r() * 30)}% ${58 + Math.round(r() * 12)}%)`;
  const bgA = `hsl(${h1} 40% 88%)`; const bgB = `hsl(${h2} 42% 82%)`;
  const kind = AQUA.test(name) ? 'aqua' : WING.test(name) ? 'wing' : DINO.test(name) ? 'dino' : SNAKE.test(name) ? 'snake' : 'beast';
  const pattern = Math.floor(r() * 3); const eye = 3 + r() * 2.5; const ear = Math.floor(r() * 3);
  const tilt = (r() - 0.5) * 10; const bodyW = 42 + r() * 16; const bodyH = 24 + r() * 12;
  const spots = Array.from({ length: 4 + Math.floor(r() * 4) }, () => ({ x: 70 + r() * 50, y: 72 + r() * 26, s: 2 + r() * 4 }));
  const dots = Array.from({ length: 5 }, () => ({ x: 14 + r() * 152, y: 12 + r() * 60, s: 1 + r() * 2.4 }));
  return <svg className="creature-illustration proc-art" viewBox="0 0 180 160" role="img" aria-label={`Field sketch of ${name}`}>
    <defs><linearGradient id={`bg${gid}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={bgA} /><stop offset="1" stopColor={bgB} /></linearGradient>
      <clipPath id={`cl${gid}`}><ellipse cx="90" cy="86" rx={bodyW} ry={bodyH} /></clipPath></defs>
    <rect width="180" height="160" fill={`url(#bg${gid})`} opacity=".55" />
    {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.s} fill={accent} opacity=".5" />)}
    <ellipse cx="90" cy="138" rx="56" ry="7" fill={body} opacity=".14" />
    <g transform={`rotate(${tilt} 90 86)`}>
      {kind === 'aqua' && <>
        <path d={`M${90 + bodyW - 4} 86 l26 -18 v36z`} fill={accent} />
        <path d={`M80 ${86 - bodyH + 2} q12 -18 26 -2z`} fill={accent} opacity=".85" />
        {name.match(/squid|octo|cuttle|jelly/i) && [0, 1, 2, 3].map((i) => <path key={i} d={`M${66 + i * 12} ${86 + bodyH - 4} q${(i % 2 ? 6 : -6)} 18 ${i % 2 ? -2 : 2} 34`} stroke={body} strokeWidth="4" fill="none" strokeLinecap="round" />)}
      </>}
      {kind === 'wing' && <>
        <path d={`M86 80 q-30 -${30 + r() * 16} -58 -6 q28 4 52 24z`} fill={accent} />
        <path d={`M${90 + bodyW - 8} 92 l22 4 -18 10z`} fill={body} />
      </>}
      {kind === 'dino' && <>
        {Array.from({ length: 5 }, (_, i) => <path key={i} d={`M${62 + i * 12} ${86 - bodyH + 3} l6 -${10 + r() * 8} l6 ${10}`} fill={accent} />)}
        <path d={`M${90 - bodyW + 4} 92 q-28 6 -36 -10 q16 14 36 0z`} fill={body} />
        <rect x="68" y={86 + bodyH - 6} width="9" height="20" rx="3" fill={body} /><rect x="104" y={86 + bodyH - 6} width="9" height="20" rx="3" fill={body} />
      </>}
      {kind === 'snake' && <path d="M30 110 q30 -40 60 -10 t60 -14" stroke={body} strokeWidth="16" fill="none" strokeLinecap="round" />}
      {kind === 'beast' && <>
        <path d={`M${90 - bodyW + 6} 84 q-24 -${10 + r() * 22} -30 ${r() * 10}`} stroke={body} strokeWidth="7" fill="none" strokeLinecap="round" />
        <rect x="66" y={86 + bodyH - 8} width="9" height="20" rx="4" fill={body} /><rect x="108" y={86 + bodyH - 8} width="9" height="20" rx="4" fill={body} />
      </>}
      {kind !== 'snake' && <ellipse cx="90" cy="86" rx={bodyW} ry={bodyH} fill={body} />}
      {kind !== 'snake' && <g clipPath={`url(#cl${gid})`}>
        {pattern === 0 && spots.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.s} fill={accent} opacity=".7" />)}
        {pattern === 1 && [0, 1, 2, 3].map((i) => <rect key={i} x={70 + i * 14} y="50" width="5" height="80" fill={accent} opacity=".55" transform={`rotate(14 ${70 + i * 14} 86)`} />)}
        {pattern === 2 && <ellipse cx="90" cy={86 + bodyH * .55} rx={bodyW * .8} ry={bodyH * .5} fill="#fff6dc" opacity=".45" />}
      </g>}
      {/* head */}
      <g transform={`translate(${kind === 'snake' ? 148 : 90 + bodyW * .78} ${kind === 'snake' ? 84 : 72})`}>
        {kind === 'beast' && ear === 0 && <><path d="M-12 -10 l-4 -18 12 10z" fill={body} /><path d="M6 -12 l6 -17 4 15z" fill={body} /></>}
        {kind === 'beast' && ear === 1 && <><ellipse cx="-10" cy="-14" rx="6" ry="9" fill={body} /><ellipse cx="9" cy="-14" rx="6" ry="9" fill={body} /></>}
        {kind === 'dino' && <path d="M-4 -14 l4 -14 4 14z" fill={accent} />}
        <ellipse cx="0" cy="0" rx={kind === 'aqua' ? 0.1 : 17} ry={kind === 'aqua' ? 0.1 : 15} fill={body} />
        {kind === 'wing' && <path d="M14 -2 l14 4 -14 5z" fill={accent} />}
        <circle cx={kind === 'aqua' ? -14 : 4} cy={kind === 'aqua' ? 8 : -3} r={eye} fill="#fff8df" />
        <circle cx={kind === 'aqua' ? -13 : 5} cy={kind === 'aqua' ? 8 : -3} r={eye * .55} fill="#1d2e2a" />
      </g>
    </g>
  </svg>;
}
