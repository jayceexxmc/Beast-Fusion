import type { CSSProperties } from 'react';
import {
  Activity,
  Anchor,
  Asterisk,
  Award,
  Atom,
  Axe,
  BadgePercent,
  BadgeCheck,
  BatteryCharging,
  Binoculars,
  Bird,
  Bone,
  Brain,
  BrickWall,
  BookOpen,
  Castle,
  CircleDot,
  CircleDollarSign,
  Cloud,
  CloudLightning,
  CloudRain,
  Clover,
  Combine,
  Compass,
  Coins,
  Crosshair,
  Crown,
  Diamond,
  Dna,
  DoorOpen,
  Dumbbell,
  Eye,
  Feather,
  Flame,
  FlameKindling,
  Flag,
  Footprints,
  FlaskConical,
  FlaskRound,
  Gem,
  Gauge,
  HandCoins,
  Heart,
  HeartPulse,
  Hourglass,
  Infinity,
  Landmark,
  Layers,
  Layers2,
  Leaf,
  LifeBuoy,
  Link,
  Library,
  Magnet,
  Map,
  Medal,
  Mountain,
  MountainSnow,
  Mouse,
  Network,
  PackageOpen,
  PawPrint,
  Pickaxe,
  Pocket,
  Radio,
  RadioTower,
  Rocket,
  RotateCcw,
  Route,
  Ruler,
  Scale,
  Scroll,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldPlus,
  Shell,
  Sparkles,
  Swords,
  Tag,
  TentTree,
  Ticket,
  Timer,
  Trophy,
  TreePine,
  TriangleAlert,
  TrendingUp,
  Undo2,
  Wallet,
  WandSparkles,
  Waves,
  Wind,
  X,
  Zap,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { useEconomy } from '@/components/economy-provider';
import { useCratePackArt } from '@/components/use-crate-art';
import { roguelitePackArtworkPath, roguelitePackVisualId } from '@/lib/roguelite-pack-visual';
import boosterPackClosed from '@/assets/crate-booster-closed.webp';
import coinShieldArt from '@/assets/coin-shield.webp';
import coinStackArt from '@/assets/coin-stack.webp';
import fusionCellArt from '@/assets/fusion-cell.webp';
import './roguelite-item-visual.css';

type VisualKind = 'shop' | 'relic' | 'upgrade';

const packFamilies: Record<string, string> = {
  air_pack: 'air',
  earth_pack: 'earth',
  water_pack: 'water',
  wild_pack: 'general',
  mythic_pack: 'mythic',
  fusion_pack: 'general',
};
const upgradeIcons: Record<string, LucideIcon> = {
  power: Zap,
  ability: Sparkles,
  rarity: Gem,
  element: Waves,
};

const shopGlyphs: LucideIcon[] = [
  BookOpen,
  Compass,
  Feather,
  Flame,
  Gem,
  Layers,
  Leaf,
  Mountain,
  Shield,
  Sparkles,
  Swords,
  Waves,
];

const relicGlyphs: Record<string, LucideIcon> = {
  lucky_purse: Wallet,
  victory_dividend: Trophy,
  lane_investor: Route,
  boss_bounty: Crown,
  bargain_hunter: Tag,
  mythic_collector: Gem,
  treasure_map: Map,
  golden_ticket: Ticket,
  interest: TrendingUp,
  scavengers_coin: Coins,
  sharpened_claws: PawPrint,
  iron_hide: Shield,
  elemental_heart: Heart,
  giants_strength: Dumbbell,
  small_but_mighty: Mouse,
  evolution_stone: WandSparkles,
  bloodstone: Diamond,
  elemental_bond: Link,
  overcharger: Zap,
  ancient_core: CircleDot,
  architect_blueprint: Ruler,
  migration_charm: Bird,
  territorial_totem: Landmark,
  windrunner: Footprints,
  battlefield_compass: Eye,
  earthshaker: Mountain,
  lane_guardian: ShieldCheck,
  wild_passage: DoorOpen,
  reinforced_ground: BrickWall,
  threefold_crown: Award,
  guardian_angel: ShieldPlus,
  phoenix_feather: FlameKindling,
  protective_shell: Shell,
  emergency_rations: PackageOpen,
  last_resort: LifeBuoy,
  cleansing_stone: Sparkles,
  sturdy_bones: Bone,
  second_wind: Wind,
  revival_charm: HeartPulse,
  unbreakable_will: MountainSnow,
  extra_pocket: Pocket,
  prepared_mind: Brain,
  fortune_teller: Eye,
  ability_crystal: Asterisk,
  fusion_catalyst: FlaskConical,
  scouts_eye: Binoculars,
  event_magnet: Magnet,
  lucky_clover: Clover,
  trophy_hunter: Medal,
  relic_blocker: X,
  tidal_crown: Anchor,
  skyfeather: Cloud,
  earthen_core: Pickaxe,
  elemental_fusion: Combine,
  raincaller: CloudRain,
  storm_conductor: CloudLightning,
  stoneheart: TreePine,
  elemental_balance: Scale,
  overcurrent: BatteryCharging,
  prismatic_shard: Atom,
  last_word: Scroll,
  lane_specialist: Crosshair,
  strategic_retreat: Undo2,
  quick_deployment: Rocket,
  formation_tactics: UsersRound,
  reserve_forces: TentTree,
  lane_breaker: Axe,
  perfect_timing: Timer,
  second_placement: Layers2,
  ability_amplifier: RadioTower,
  echo_chamber: Radio,
  wild_instinct: Leaf,
  predators_trophy: Flame,
  toxic_catalyst: FlaskRound,
  guardians_oath: ShieldAlert,
  evolutionary_memory: Infinity,
  ability_collector: Library,
  unstable_mutation: Dna,
  chain_reaction: Network,
  desperate_measures: TriangleAlert,
  second_chance: RotateCcw,
  unyielding_formation: Layers,
  resilience_charm: Waves,
  final_stand: Flag,
  emergency_evolution: Activity,
  sacrificial_pact: HandCoins,
  iron_resolve: BookOpen,
  steamcore_heart: Gauge,
  royal_treasury: Castle,
  boss_slayer_medal: Swords,
  rogues_fortune: Feather,
  collectors_compass: Compass,
  mystery_merchant: BadgePercent,
  relic_hunter: Search,
  fusion_fortune: CircleDollarSign,
  veterans_experience: BadgeCheck,
  boss_preparation: Hourglass,
};

export function RogueliteTreasureChestIcon({ size = 18, className, style }: {
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return <svg
    className={className}
    style={style}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 9h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9Z" fill="currentColor" fillOpacity=".13" />
    <path d="M2.7 9 4 5.2A2.1 2.1 0 0 1 6 3.8h12a2.1 2.1 0 0 1 2 1.4L21.3 9H2.7Z" fill="currentColor" fillOpacity=".2" />
    <path d="M2.7 9h18.6M7 9v12m10-12v12m-6.8-6.5h3.6v3.4h-3.6z" />
    <path d="M11 13.4v.5h2v-.5" />
  </svg>;
}

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) {
    result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  }
  return result >>> 0;
}

function RogueliteShopPackArt({ id, visualId, family, label, className, compact }: {
  id: string;
  visualId: string;
  family: string;
  label: string;
  className: string;
  compact: boolean;
}) {
  const economy = useEconomy();
  const packClosedImagePath = roguelitePackArtworkPath(id, visualId, economy.state?.crates ?? []);
  const packArt = useCratePackArt(packClosedImagePath);
  const waitingForOffer = economy.loading && !economy.state;
  const isLoading = waitingForOffer || packArt.loading;

  return <span
    className={`${className} is-pack is-pack-${family}${isLoading ? ' is-pack-loading' : ''}`}
    role={compact ? undefined : 'img'}
    aria-label={compact ? undefined : `${label} artwork`}
    aria-hidden={compact || undefined}
    data-testid={compact ? undefined : `roguelite-visual-shop-${id}`}
  >
    {isLoading
      ? <span className="roguelite-pack-loading-mark" aria-hidden="true">BEAST<br />FUSION</span>
      : <img src={packArt.closed ?? boosterPackClosed} alt="" draggable={false} />}
  </span>;
}

export function RogueliteItemVisual({
  id,
  visualId: requestedVisualId,
  name,
  kind = 'shop',
  cursed = false,
  compact = false,
}: {
  id: string;
  visualId?: string;
  name?: string;
  kind?: VisualKind;
  cursed?: boolean;
  compact?: boolean;
}) {
  const visualId = roguelitePackVisualId(id, requestedVisualId);
  const packFamily = kind === 'shop' ? packFamilies[visualId] : undefined;
  const RelicGlyph = kind === 'relic' ? relicGlyphs[id] : undefined;
  const words = `${id} ${name ?? ''}`.toLowerCase();
  const seed = hash(id);
  const Glyph = kind === 'upgrade'
    ? upgradeIcons[id] ?? Sparkles
    : shopGlyphs[seed % shopGlyphs.length];
  const className = [
    'roguelite-item-visual',
    `roguelite-item-visual--${kind}`,
    `roguelite-item-visual--${id}`,
    compact ? 'is-compact' : '',
    cursed ? 'is-cursed' : '',
  ].filter(Boolean).join(' ');
  const style = { '--roguelite-visual-hue': String(seed % 360) } as CSSProperties;
  const label = name ?? id.replaceAll('_', ' ');

  if (packFamily) {
    return <RogueliteShopPackArt id={id} visualId={visualId} family={packFamily} label={label} className={className} compact={compact} />;
  }

  if (id === 'draft_pack_16') {
    return <span className={`${className} is-pack`} role={compact ? undefined : 'img'} aria-label={compact ? undefined : `${label} artwork`} aria-hidden={compact || undefined}>
      <img src={boosterPackClosed} alt="" draggable={false} />
    </span>;
  }

  if (id === 'bonus_life') {
    return <span className={`${className} is-resource`} role={compact ? undefined : 'img'} aria-label={compact ? undefined : `${label} artwork`} aria-hidden={compact || undefined}>
      <img src={coinShieldArt} alt="" draggable={false} />
      <Heart className="roguelite-life-mark" aria-hidden="true" />
    </span>;
  }

  if (RelicGlyph) {
    return <span
      className={`${className} is-relic-art`}
      style={style}
      role={compact ? undefined : 'img'}
      aria-label={compact ? undefined : `${label} relic artwork`}
      aria-hidden={compact || undefined}
      data-testid={compact ? undefined : `roguelite-visual-${kind}-${id}`}
    >
      <RelicGlyph aria-hidden="true" />
    </span>;
  }

  if (kind === 'shop' && (words.includes('fusion cell') || words.includes('fusion_cell'))) {
    return <span className={`${className} is-resource`} role={compact ? undefined : 'img'} aria-label={compact ? undefined : `${label} artwork`} aria-hidden={compact || undefined}>
      <img src={fusionCellArt} alt="" draggable={false} />
    </span>;
  }

  if (kind === 'relic' && /\b(coin|gold|wealth|bargain|fortune)\b/.test(words)) {
    return <span className={`${className} is-relic-image`} style={style} role={compact ? undefined : 'img'} aria-label={compact ? undefined : `${label} relic artwork`} aria-hidden={compact || undefined}>
      <img src={coinStackArt} alt="" draggable={false} />
    </span>;
  }

  if (kind === 'relic' && /\b(shield|guard|protect|armor|armour)\b/.test(words)) {
    return <span className={`${className} is-relic-image`} style={style} role={compact ? undefined : 'img'} aria-label={compact ? undefined : `${label} relic artwork`} aria-hidden={compact || undefined}>
      <img src={coinShieldArt} alt="" draggable={false} />
    </span>;
  }

  if (kind === 'relic' && /\b(cell|fusion)\b/.test(words)) {
    return <span className={`${className} is-relic-image`} style={style} role={compact ? undefined : 'img'} aria-label={compact ? undefined : `${label} relic artwork`} aria-hidden={compact || undefined}>
      <img src={fusionCellArt} alt="" draggable={false} />
    </span>;
  }

  return <span
    className={className}
    style={style}
    role={compact ? undefined : 'img'}
    aria-label={compact ? undefined : `${label}${kind === 'relic' ? ' relic' : ''} artwork`}
    aria-hidden={compact || undefined}
    data-testid={compact ? undefined : `roguelite-visual-${kind}-${id}`}
  >
    {kind === 'relic'
      ? <RogueliteTreasureChestIcon />
      : id === 'turn1_draw' || id === 'turn2_draw'
      ? <><Layers aria-hidden="true" /><small>{id === 'turn1_draw' ? 'T1' : 'T2'}</small></>
      : <Glyph aria-hidden="true" />}
  </span>;
}
