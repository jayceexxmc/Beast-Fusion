import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowDownRight, Bookmark, Check, ChevronRight, Coins, Flame, LockKeyhole, Pencil, Plus, RotateCw, Skull, Sparkles, Swords, Trophy, X } from 'lucide-react';
import { useLocation } from 'wouter';
import { cardImageUrl, requireDb } from '@/lib/beast-db';
import { CARD_RARITIES, ElementPills, normalizeRarity, RARITY_LABEL, RaritySymbol } from '@/components/card-traits';
import { ALL_COMPLEX_ABILITIES, complexPowerPotentialLabel } from '@/lib/complex-mode/rules';
import { rogueliteCardImagePath } from '@/lib/roguelite-card-art';
import { roguelitePackArtworkPath } from '@/lib/roguelite-pack-visual';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { recoverRogueliteDraftPack, toRogueliteDraftCardRecord, visibleRogueliteShopItems, type RogueliteDraftCard } from '@/lib/roguelite-draft-pack';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { RogueliteItemVisual, RogueliteTreasureChestIcon } from '@/components/roguelite-item-visual';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { SpecimenCard } from '@/components/specimen-card';
import { TrophyAwardReveal } from '@/components/trophies-ui';
import { FakimalPackShop } from '@/components/fakimal-pack-shop';
import { PlayerAvatar } from '@/components/player-avatar';
import { RogueliteEncounterChoices, type RogueEncounter, type RogueEncounterSet } from '@/components/roguelite-encounter-choices';
import { RogueliteTreasureReward, type RogueliteTreasureRewardData } from '@/components/roguelite-treasure-reward';
import { useEconomy } from '@/components/economy-provider';
import { RogueCardArtPreview } from '@/components/roguelite-card-art-preview';
import { RogueliteDeckEditor } from '@/components/roguelite-deck-editor';
import { UnsavedDeckPrompt } from '@/components/unsaved-deck-prompt';
import { rogueliteDeckIssues, rogueliteRarityLimit, rogueliteRunUpgradeLabels, uniqueRogueliteCardIds, uniqueRogueliteSourceCards } from '@/lib/roguelite-deck-editor';
import { rogueliteSavedDeckBlockReason } from '@/lib/roguelite-deck-rules';
import { shouldWarnForUnsavedDeck } from '@/lib/unsaved-deck-prompt';
import { consumeRoguelitePostBattleEvent, continueToRogueliteShop } from '@/lib/roguelite-post-battle-event';
import { rogueliteUpgradeCost, type RogueliteUpgradeKind } from '@/lib/roguelite-upgrade-pricing';
import { resolveRogueliteEventCard, resolveRogueliteEventPowerUpgradeCard } from '@/lib/roguelite-event-card';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { ROGUELITE_RUN_CARDS_CHANGED } from '@/lib/roguelite-run-events';
import type { CrateOpening } from '@/lib/economy-db';
import './complex-mode.css';
import './complex-roguelite.css';

type RogueCard = RogueliteDraftCard & {
  run_copies?: number;
  source_card_id?: string;
  copy_number?: number;
  copy_count?: number;
  fixed_power?: number;
  run_modifier?: { power?: number; ability_id?: string; rarity?: string; elements?: string[]; fixed_power?: number };
};
type RogueSavedDeck = { id: string; name: string; card_ids: string[]; copy_ids: string[] };
type RogueDeckNameEditor =
  | { kind: 'create'; value: string }
  | { kind: 'rename'; deckId: string; value: string; placement: 'saved-list' | 'editor-top' | 'editor-bottom' };
type RogueBossPreview = {
  run_id: string;
  level: number;
  optional: boolean;
  boss_number: number;
  name: string;
  archetype: string;
  personality: string;
  avatar_path: string;
  cursed_relics: Pick<RogueRelic, 'id' | 'name' | 'description'>[];
};
type RogueRelic = { id: string; name: string; description: string; cursed: boolean; locked: boolean };
type RogueShopItem = { id: string; name: string; description: string; cost: number; original_cost?: number; event_discount?: boolean; mystery_discount?: boolean; currency?: 'coins' | 'RP'; kind: string; purchased: boolean; saved?: boolean; visual_id?: string };
type RogueEventChoice = string | { id?: string; value?: string; choice?: string; title?: string; label?: string; name?: string; description?: string };
type RogueCosmeticReward = { type: 'border' | 'hat'; key: string; name: string };
type RogueTrophyReward = { id: string; name: string; image_path?: string | null };
type RoguePackReward = { name: string; visual_id?: string | null; cards: RogueCard[] };
type RoguePackReceipt = { id: string; name: string; kind: string; visual_id?: string | null; cost?: number };
type RogueEvent = {
  id: string;
  type: string;
  title: string;
  description: string;
  choices: RogueEventChoice[];
  battle_id?: string;
  card_reward_id?: string | null;
  pack_reward?: RoguePackReward | null;
  cosmetic_reward?: RogueCosmeticReward | null;
  relic_reward?: Pick<RogueRelic, 'id' | 'name' | 'description'> | null;
  trophy_reward?: RogueTrophyReward | null;
};
type RogueBattle = { id: string; match_id: string | null; boss: boolean; optional?: boolean; opponent_name: string };
type RogueDraftRarityShare = { rarity: string; count: number; percentage: number };
type RogueDraftRarityPool = { total_cards: number; shares: RogueDraftRarityShare[] };
type RogueRun = {
  id: string;
  status: string;
  level: number;
  streak: number;
  rogue_points: number;
  bonus_lives: number;
  phoenix_retry_pending?: boolean;
  wallet_coins: number;
  deck: RogueCard[];
  obtained_cards: RogueCard[];
  upgrades: Record<string, boolean | number>;
  card_modifiers: Record<string, { power?: number; ability_id?: string; rarity?: string; elements?: string[]; fixed_power?: number }>;
  saved_decks: RogueSavedDeck[];
  main_deck_id: string | null;
  relics: RogueRelic[];
  shop: RogueShopItem[];
  event: RogueEvent | null;
  pending_battle: RogueBattle | null;
  last_result: null | { outcome: string; points_earned: number; streak: number; summary: string; coins?: number; account_xp?: number; reward_bonus_multiplier?: number; bonus_coins?: number; relic_reward?: Pick<RogueRelic, 'id' | 'name' | 'description'> | null; card_rewards?: RogueCard[]; pack_reward?: RoguePackReward | null; treasure_reward?: RogueliteTreasureRewardData | null };
  bosses_defeated: number;
  battles_won: number;
  cards_played: number;
  lanes_won: number;
  updated_at: string;
};
type RogueResponse = { run: RogueRun | null; leaderboard: { position: number; username: string; highest_floor: number; highest_streak: number; bosses_defeated: number; battles_won: number }[]; draft_pack?: RogueCard[]; pack_item?: RoguePackReceipt | null };
type RogueAction = 'buy_shop_item' | 'buy_bonus_life' | 'save_relic' | 'save_pack' | 'reroll_shop' | 'upgrade_card' | 'edit_deck' | 'create_deck' | 'rename_deck' | 'set_main_deck' | 'choose_event' | 'skip_boss' | 'forfeit_run';
type RogueUpgrade = RogueliteUpgradeKind;
type PendingRogueUpgrade = { cardId: string; upgrade: RogueUpgrade };

const ROGUE_UPGRADE_DETAILS: Record<RogueUpgrade, { title: string; buttonLabel: string; description: string }> = {
  power: {
    title: 'Add +1 Power',
    buttonLabel: 'Power +1',
    description: 'Increase this card’s Power by 1 for this run. Each card can receive up to 6 upgrades; the price rises by 10 RP after each Power purchase this run.',
  },
  ability: {
    title: 'Randomize ability',
    buttonLabel: 'Reroll ability',
    description: 'Give this card a different random ability for this run.',
  },
  rarity: {
    title: 'Increase rarity',
    buttonLabel: 'Rarity +1',
    description: 'Raise this card by one rarity tier for this run only.',
  },
  element: {
    title: 'Add an element',
    buttonLabel: 'Add element',
    description: 'Add one random element this card does not already have, for this run.',
  },
};
const ROGUE_COLLECTION_PAGE_SIZE = 30;
const ROGUELITE_ENTRY_COST = 2000;
const BONUS_LIFE_RP_COST = 100;
const BONUS_LIFE_COIN_COST = 10_000;

function requestId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function errorText(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message.trim()) {
    return error.message.trim();
  }
  return 'Something interrupted this run. Try again.';
}
function isTransientBattleStartError(error: unknown) {
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== 'object') return false;
  const detail = error as { code?: unknown; status?: unknown; name?: unknown };
  const code = String(detail.code ?? '');
  const status = Number(detail.status);
  const name = String(detail.name ?? '');
  return name === 'AbortError' || name === 'TimeoutError'
    || status === 408 || status === 429 || status >= 500
    || code === '57014' || code.startsWith('08') || /^PGRST00[0-9]$/.test(code);
}
function startRunErrorText(error: unknown) {
  const name = error && typeof error === 'object' && 'name' in error ? String(error.name) : '';
  if (name === 'AbortError' || name === 'TimeoutError') {
    return 'The start request timed out. Refresh this page before retrying; the new run may already have started.';
  }
  return errorText(error);
}
function normalizedChoice(choice: RogueEventChoice, index: number) {
  if (typeof choice === 'string') return { key: choice, title: choice, description: '' };
  const key = choice.value ?? choice.choice ?? choice.id ?? choice.label ?? choice.title ?? choice.name ?? String(index);
  return {
    key,
    title: choice.title ?? choice.label ?? choice.name ?? choice.choice ?? choice.value ?? 'Choice',
    description: choice.description ?? '',
  };
}

function RogueDeckNameForm({
  id,
  value,
  onChange,
  onSubmit,
  onCancel,
  busy,
  submitLabel,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
  submitLabel: string;
}) {
  return <form className="rogue-deck-name-form" onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
    <label htmlFor={id}>Deck name <span>Up to 40 characters</span></label>
    <input
      id={id}
      type="text"
      value={value}
      maxLength={40}
      autoComplete="off"
      onChange={(event) => onChange(event.currentTarget.value)}
      aria-label="Deck name"
      data-testid={`input-rogue-deck-name-${id}`}
    />
    <button type="submit" className="rogue-btn small" disabled={busy || !value.trim()}>{submitLabel}</button>
    <button type="button" className="rogue-btn secondary small" onClick={onCancel} disabled={busy}>Cancel</button>
  </form>;
}

function RogueliteCosmeticReward({ reward }: { reward: RogueCosmeticReward }) {
  const cosmeticType = reward.type === 'border' ? 'Avatar border' : 'Avatar hat';
  return <div className="rogue-cosmetic-reward" data-testid="panel-rogue-cosmetic-reward">
    <div className="rogue-cosmetic-reward-avatar" role="img" aria-label={`${reward.name} ${cosmeticType.toLowerCase()} preview`}>
      <PlayerAvatar
        name={reward.name}
        borderKey={reward.type === 'border' ? reward.key : undefined}
        hatKey={reward.type === 'hat' ? reward.key : undefined}
        size={54}
        decorative
      />
    </div>
    <div className="rogue-cosmetic-reward-copy">
      <span>{cosmeticType} unlocked</span>
      <strong>{reward.name}</strong>
    </div>
  </div>;
}

function RogueliteRelicReward({ relic }: { relic: NonNullable<RogueEvent['relic_reward']> }) {
  return <div className="rogue-list-item rogue-relic-item" data-testid="panel-rogue-event-relic">
    <RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" />
    <div className="rogue-list-item-copy">
      <strong>{relic.name}</strong>
      <p>{relic.description}</p>
    </div>
  </div>;
}
function RogueliteTrophyReward({ trophy }: { trophy: NonNullable<RogueEvent['trophy_reward']> }) {
  return <TrophyAwardReveal
    trophy={trophy}
    description="Added to your collection."
    testId="panel-rogue-event-trophy-reward"
  />;
}
function RogueliteEventCardReward({ card, ownerId, testId, status = 'Added to this run' }: { card: RogueCard; ownerId: string; testId: string; status?: string }) {
  const specimen = toRogueliteDraftCardRecord({
    ...card,
    power: card.fixed_power ?? card.power,
  }, ownerId);
  return <div className="rogue-event-card-reward" data-testid={testId}>
    <div className="rogue-kicker">{card.fixed_power != null
      ? `Run copy fixed at ${card.fixed_power} Power · collection copy stays normal`
      : 'Card added to your run and collection'}</div>
    <RewardCardPreview
      item={specimen}
      className="reward-card-preview-trigger--stacked rogue-event-card-preview"
      testId={`${testId}-preview`}
      showComplexAbilityFooter
    >
      <SpecimenCard
        item={specimen}
        status={card.fixed_power != null ? `Fixed ${card.fixed_power} Power in this run` : status}
        testId={`${testId}-visual`}
      />
    </RewardCardPreview>
  </div>;
}
function RogueliteBossPackReward({ reward, ownerId }: { reward: RoguePackReward; ownerId: string }) {
  return <section className="rogue-boss-pack-reward" data-testid="panel-rogue-boss-pack-reward">
    <div className="rogue-boss-pack-heading">
      <RogueliteItemVisual id={reward.visual_id ?? 'wild_pack'} visualId={reward.visual_id ?? 'wild_pack'} name={reward.name} kind="shop" />
      <span><small>Victory pack reward</small><strong>{reward.name}</strong><em>{reward.cards.length} cards added to your run and collection</em></span>
    </div>
    <div className="rogue-boss-pack-cards">
      {reward.cards.map((card, index) => <RogueliteEventCardReward
        key={`${card.id}-${index}`}
        card={card}
        ownerId={ownerId}
        status="Run copy"
        testId={`panel-rogue-boss-pack-card-${index + 1}`}
      />)}
    </div>
  </section>;
}
function RogueliteEventPowerUpgrade({ card, ownerId, testId }: { card: RogueCard; ownerId: string; testId: string }) {
  const specimen = toRogueliteDraftCardRecord(card, ownerId);
  return <div className="rogue-event-card-reward rogue-event-power-upgrade" data-testid={testId}>
    <div className="rogue-kicker">Card upgraded · +1 Run Power</div>
    <RewardCardPreview
      item={specimen}
      className="reward-card-preview-trigger--stacked rogue-event-card-preview"
      testId={`${testId}-preview`}
      showComplexAbilityFooter
    >
      <SpecimenCard
        item={specimen}
        status="Power increased for this run"
        testId={`${testId}-visual`}
      />
    </RewardCardPreview>
  </div>;
}
function statusLabel(status: string) {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function isTerminal(status: string) {
  return ['complete', 'completed', 'won', 'lost', 'forfeited', 'failed', 'ended'].includes(status.toLowerCase());
}
function rogueliteCollectionChanged(previousRun: RogueRun | null, nextRun: RogueRun | null) {
  if (!nextRun?.obtained_cards?.length) return false;
  const countBySource = (cards: RogueCard[]) => {
    const counts = new Map<string, number>();
    for (const card of cards) {
      const sourceId = card.source_card_id ?? card.id;
      counts.set(sourceId, (counts.get(sourceId) ?? 0) + (card.run_copies ?? 1));
    }
    return counts;
  };
  const previousCopies = countBySource(previousRun?.obtained_cards ?? []);
  const nextCopies = countBySource(nextRun.obtained_cards);
  return [...nextCopies].some(([sourceId, count]) => count > (previousCopies.get(sourceId) ?? 0));
}
function rogueUpgradeMaxed(card: RogueCard, upgrade: RogueUpgrade) {
  if (upgrade === 'power') return (card.run_modifier?.power ?? 0) >= 6;
  if (upgrade === 'rarity') return !['common', 'uncommon', 'rare', 'epic', 'legendary'].includes(normalizeRarity(card.rarity));
  if (upgrade === 'element') return (card.elements?.length ?? 0) >= 3;
  return false;
}
function createDraftOpening(
  run: RogueRun,
  cards: RogueCard[],
  ownerId: string,
  openingId = run.id,
  cost = 2000,
  packName = 'Complex Roguelite Draft Pack',
  packClosedImagePath?: string | null,
): CrateOpening | null {
  if (!cards.length) return null;
  return {
    id: `roguelite-draft-${openingId}`,
    request_id: openingId,
    cost,
    cards: cards.map((card) => toRogueliteDraftCardRecord(card, ownerId)),
    created_at: run.updated_at,
    crate_key: cards.length === 16 ? 'roguelite_draft_pack' : 'wild',
    crate_name: packName,
    crate_closed_image_path: null,
    crate_pack_closed_image_path: packClosedImagePath ?? null,
  };
}
const ROGUE_VICTORY_PACK_REQUEST_PREFIX = 'roguelite-victory-pack:';
const ROGUE_VICTORY_PACK_SEEN_PREFIX = 'beast-fusion:roguelite-victory-pack-seen:';
const ROGUE_EVENT_PACK_REQUEST_PREFIX = 'roguelite-event-pack:';
const ROGUE_EVENT_PACK_SEEN_PREFIX = 'beast-fusion:roguelite-event-pack-seen:';
function createVictoryPackOpening(run: RogueRun, reward: RoguePackReward, ownerId: string, packClosedImagePath?: string | null) {
  return createDraftOpening(
    run,
    reward.cards,
    ownerId,
    `${ROGUE_VICTORY_PACK_REQUEST_PREFIX}${run.id}:${run.battles_won}`,
    0,
    reward.name,
    packClosedImagePath,
  );
}
function createEventPackOpening(run: RogueRun, event: RogueEvent, ownerId: string, packClosedImagePath?: string | null) {
  const reward = event.pack_reward;
  if (!reward?.cards.length || !event.battle_id) return null;
  return createDraftOpening(
    run,
    reward.cards,
    ownerId,
    `${ROGUE_EVENT_PACK_REQUEST_PREFIX}${run.id}:${event.battle_id}`,
    0,
    reward.name,
    packClosedImagePath,
  );
}
function hasSeenRogueliteVictoryPack(requestId: string) {
  try {
    return window.localStorage.getItem(`${ROGUE_VICTORY_PACK_SEEN_PREFIX}${requestId}`) === 'true';
  } catch {
    return false;
  }
}
function markRogueliteVictoryPackSeen(requestId: string) {
  try {
    window.localStorage.setItem(`${ROGUE_VICTORY_PACK_SEEN_PREFIX}${requestId}`, 'true');
  } catch {
    // The reveal can still be reopened during this page session.
  }
}
function hasSeenRogueliteEventPack(requestId: string) {
  try {
    return window.localStorage.getItem(`${ROGUE_EVENT_PACK_SEEN_PREFIX}${requestId}`) === 'true';
  } catch {
    return false;
  }
}
function markRogueliteEventPackSeen(requestId: string) {
  try {
    window.localStorage.setItem(`${ROGUE_EVENT_PACK_SEEN_PREFIX}${requestId}`, 'true');
  } catch {
    // The receipt remains available from the active run state.
  }
}
function CardArtwork({ card, compact = false, upgradeArt = false, showRarity = false }: { card: RogueCard; compact?: boolean; upgradeArt?: boolean; showRarity?: boolean }) {
  const [src, setSrc] = useState('');
  const upgradeRarity = normalizeRarity(card.run_modifier?.rarity ?? card.rarity);
  const upgradeElements = [...new Set([...(card.elements ?? []), ...(card.run_modifier?.elements ?? [])])].slice(0, 3);
  const artPath = rogueliteCardImagePath(card.image_path);
  useEffect(() => {
    let mounted = true;
    if (!artPath) { setSrc(''); return () => { mounted = false; }; }
    void cardImageUrl(artPath).then((url) => { if (mounted) setSrc(url ?? ''); }).catch(() => { if (mounted) setSrc(''); });
    return () => { mounted = false; };
  }, [card.category, card.image_path]);
  return compact
    ? <div
        className={`rogue-card-mini-art${upgradeArt ? ' is-upgrade-art' : ''}${showRarity ? ' has-rarity' : ''}`}
        role="img"
        aria-label={upgradeArt || showRarity ? `Artwork of ${card.name}, ${RARITY_LABEL[upgradeRarity]} rarity` : `Artwork of ${card.name}`}
      >
        {src ? <CardArtworkMedia src={src} path={artPath} alt="" loading="eager" onError={() => setSrc('')} /> : card.name.slice(0, 2).toUpperCase()}
        {(upgradeArt || showRarity) && <span className={showRarity ? 'rogue-obtained-art-rarity' : 'rogue-upgrade-art-rarity'} aria-hidden="true"><RaritySymbol rarity={upgradeRarity} size={12} /></span>}
        {upgradeArt && upgradeElements.length > 0 && <span className="rogue-upgrade-art-elements">
          <ElementPills
            card={{
              element: upgradeElements[0],
              secondary_element: upgradeElements[1] ?? null,
              tertiary_element: upgradeElements[2] ?? null,
            }}
            small
          />
        </span>}
      </div>
    : <div className="rogue-card-tile">
        {src && <CardArtworkMedia src={src} path={artPath} alt="" loading="lazy" />}
        <span className="rogue-card-power" data-testid={`value-rogue-d4-power-${card.id}`}>
          {card.run_modifier?.fixed_power != null
            ? `Fixed Power ${card.run_modifier.fixed_power}`
            : complexPowerPotentialLabel(normalizeRarity(card.run_modifier?.rarity ?? card.rarity))}
        </span>
        <div className="rogue-card-tile-info">
          <strong title={card.name}>{card.name}</strong>
          <span>{card.rarity}{card.elements?.length ? ` · ${card.elements.join(' / ')}` : ''}</span>
          {!!card.run_modifier?.power && <span className="rogue-card-upgrade">Run Power +{card.run_modifier.power}</span>}
          {card.run_modifier?.ability_id && <span className="rogue-card-upgrade">Ability · {card.run_modifier.ability_id.replaceAll('_', ' ')}</span>}
          {card.run_modifier?.rarity && <span className="rogue-card-upgrade">Run rarity · {card.run_modifier.rarity}</span>}
          {!!card.run_modifier?.elements?.length && <span className="rogue-card-upgrade">Run element · {card.run_modifier.elements.join(' / ')}</span>}
        </div>
      </div>;
}

function DraftRarityOdds({
  pool,
  loading,
  error,
  source,
}: {
  pool: RogueDraftRarityPool | null;
  loading: boolean;
  error: string;
  source: 'starting' | 'shop';
}) {
  return <div className="rogue-draft-odds" data-testid={`panel-rogue-draft-odds-${source}`}>
    <div className="rogue-draft-odds-heading">
      <strong>Draft rarity odds</strong>
      <span>{loading ? 'Updating pool…' : `${(pool?.total_cards ?? 0).toLocaleString()} eligible cards`}</span>
    </div>
    {error
      ? <p className="rogue-draft-odds-note is-error" role="status">Current rarity odds could not be loaded. Refresh the page to try again.</p>
      : <div className="rogue-draft-odds-list" aria-label="Rarity share of eligible cards">
          {(pool?.shares ?? []).map((share) => {
            const label = RARITY_LABEL[share.rarity as keyof typeof RARITY_LABEL] ?? statusLabel(share.rarity);
            return <span className="rogue-draft-odds-chip" key={share.rarity} data-testid={`value-rogue-draft-odds-${source}-${share.rarity}`}>
              <span>{label}</span>
              <b>{share.percentage.toFixed(1)}%</b>
              <small>{share.count.toLocaleString()}</small>
            </span>;
          })}
        </div>}
    {!error && <p className="rogue-draft-odds-note">
      Percentages show each rarity’s share of eligible cards, not a guaranteed pack mix.
      {source === 'starting'
        ? ' Starting drafts cap at 5 per rarity and 2 Mythicals; deck ability limits can also affect selection.'
        : ' Shop drafts exclude cards already collected this run; there is no rarity cap.'}
    </p>}
  </div>;
}

export function ComplexRoguelitePage({ userId, refresh }: { userId: string; refresh: () => void }) {
  const [location, setLocation] = useLocation();
  const { state: economyState, walletBalance, loading: economyLoading, error: economyError, reload: reloadEconomy } = useEconomy();
  const economyCratesRef = useRef(economyState?.crates ?? []);
  useEffect(() => { economyCratesRef.current = economyState?.crates ?? []; }, [economyState?.crates]);
  const getPackClosedImagePath = useCallback(
    (id: string, visualId?: string | null) => roguelitePackArtworkPath(id, visualId, economyCratesRef.current),
    [],
  );
  const [snapshot, setSnapshot] = useState<RogueResponse | null>(null);
  const [obtainedCardsPage, setObtainedCardsPage] = useState(0);
  const [draftOpeningData, setDraftOpeningData] = useState<CrateOpening | null>(null);
  const [draftOpeningMode, setDraftOpeningMode] = useState<'tap' | 'summary'>('tap');
  const [draftOpeningVisible, setDraftOpeningVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const lastActionErrorRef = useRef<string | null>(null);
  const [startRunFeedback, setStartRunFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [draftRarityPool, setDraftRarityPool] = useState<RogueDraftRarityPool | null>(null);
  const [draftRarityPoolLoading, setDraftRarityPoolLoading] = useState(true);
  const [draftRarityPoolError, setDraftRarityPoolError] = useState('');
  const [pendingUpgrade, setPendingUpgrade] = useState<PendingRogueUpgrade | null>(null);
  const [forfeitConfirmOpen, setForfeitConfirmOpen] = useState(false);
  const forfeitTriggerRef = useRef<HTMLButtonElement>(null);
  const forfeitCancelRef = useRef<HTMLButtonElement>(null);
  const forfeitDialogRef = useRef<HTMLElement>(null);
  const forfeitSubmittingRef = useRef(false);
  const [editingDeck, setEditingDeck] = useState(false);
  const [editingDeckId, setEditingDeckId] = useState('deck-1');
  const [draftCardIds, setDraftCardIds] = useState<string[]>([]);
  const [creatingSavedDeck, setCreatingSavedDeck] = useState(false);
  const [deckNameEditor, setDeckNameEditor] = useState<RogueDeckNameEditor | null>(null);
  const [savedDeckCreateFeedback, setSavedDeckCreateFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [unsavedDeckWarningOpen, setUnsavedDeckWarningOpen] = useState(false);
  const [unsavedDeckWarningError, setUnsavedDeckWarningError] = useState('');
  const dismissedDeckFingerprintRef = useRef<string | null>(null);
  const previousDraftFingerprintRef = useRef('');
  const pendingDeckActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const savedDeckEditorRef = useRef<HTMLDivElement>(null);
  const scrollToCreatedDeckRef = useRef(false);
  const [startingBattle, setStartingBattle] = useState(false);
  const [battleMessage, setBattleMessage] = useState('');
  const [battleError, setBattleError] = useState(false);
  const [postBattleEventVisible, setPostBattleEventVisible] = useState(false);
  const [postBattleEvent, setPostBattleEvent] = useState<RogueEvent | null>(null);
  const [suppressedRunEventBattleId, setSuppressedRunEventBattleId] = useState<string | null>(null);
  const victoryPackRevealQueuedRef = useRef(false);
  const queuedDraftOpeningRef = useRef<CrateOpening | null>(null);
  const returnToShopAfterPackQueueRef = useRef(false);
  const postBattleEventDialogRef = useRef<HTMLElement>(null);
  const shopPanelRef = useRef<HTMLElement>(null);
  const eventChoiceRequestRef = useRef<{ choice: string; request: string } | null>(null);
  const [bossPreview, setBossPreview] = useState<RogueBossPreview | null>(null);
  const [bossPreviewLoading, setBossPreviewLoading] = useState(false);
  const [bossPreviewError, setBossPreviewError] = useState('');
  const [bossAvatarUrl, setBossAvatarUrl] = useState('');
  const [encounterOpen, setEncounterOpen] = useState(false);
  const [encounterSet, setEncounterSet] = useState<RogueEncounterSet | null>(null);
  const [encounterLoading, setEncounterLoading] = useState(false);
  const [encounterError, setEncounterError] = useState('');
  const [encounterChoosingId, setEncounterChoosingId] = useState<string | null>(null);
  const encounterChooseRequestRef = useRef<{ key: string; request: string } | null>(null);
  const encounterLoadTokenRef = useRef(0);
  const encounterChoosingRef = useRef(false);
  const closePostBattleEvent = useCallback(() => {
    setPostBattleEventVisible(false);
    if (victoryPackRevealQueuedRef.current) {
      victoryPackRevealQueuedRef.current = false;
      setDraftOpeningVisible(true);
    }
  }, []);

  useEffect(() => {
    if (!pendingUpgrade) return;
    const releaseScrollLock = lockPageScroll();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) setPendingUpgrade(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [busy, pendingUpgrade]);

  useEffect(() => {
    if (!forfeitConfirmOpen) return;
    const releaseScrollLock = lockPageScroll();
    const focusFrame = window.requestAnimationFrame(() => forfeitCancelRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        setForfeitConfirmOpen(false);
        window.requestAnimationFrame(() => forfeitTriggerRef.current?.focus());
      } else if (event.key === 'Tab') {
        const focusable = forfeitDialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      releaseScrollLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [busy, forfeitConfirmOpen]);

  const run = snapshot?.run ?? null;
  const entryBalance = walletBalance ?? economyState?.balance ?? null;
  const entryBalanceVerified = !economyLoading && !economyError && entryBalance !== null;
  const entryBalanceShortfall = entryBalanceVerified ? Math.max(0, ROGUELITE_ENTRY_COST - entryBalance) : 0;
  const deckIds = useMemo(() => run?.deck.map((card) => card.id) ?? [], [run?.deck]);
  const displayedDeckIds = useMemo(
    () => uniqueRogueliteCardIds(deckIds, run?.obtained_cards ?? []),
    [deckIds, run?.obtained_cards],
  );
  const uniqueObtainedCards = useMemo(
    () => uniqueRogueliteSourceCards(run?.obtained_cards ?? [], deckIds),
    [deckIds, run?.obtained_cards],
  );
  const obtainedCardsTotal = uniqueObtainedCards.length;
  const obtainedCardsPageCount = Math.max(1, Math.ceil(obtainedCardsTotal / ROGUE_COLLECTION_PAGE_SIZE));
  const safeObtainedCardsPage = Math.min(obtainedCardsPage, obtainedCardsPageCount - 1);
  const obtainedCardsPageStart = safeObtainedCardsPage * ROGUE_COLLECTION_PAGE_SIZE;
  const obtainedCardsOnPage = uniqueObtainedCards.slice(
    obtainedCardsPageStart,
    obtainedCardsPageStart + ROGUE_COLLECTION_PAGE_SIZE,
  );
  const draftOpenings = useMemo(
    () => draftOpeningData ? [draftOpeningData] : [],
    [draftOpeningData],
  );
  const leaderboard = snapshot?.leaderboard ?? [];
  useEffect(() => {
    setObtainedCardsPage(0);
  }, [run?.id]);
  const savedDecks = run?.saved_decks ?? [];
  const mainDeckId = run?.main_deck_id ?? savedDecks[0]?.id ?? 'deck-1';
  const selectedMainDeck = savedDecks.find((deck) => deck.id === mainDeckId);
  const savedDeckBlockReasons = useMemo(() => new Map(
    savedDecks.map((deck) => [
      deck.id,
      rogueliteSavedDeckBlockReason(deck, run?.obtained_cards ?? [], run?.battles_won ?? 0),
    ]),
  ), [run?.battles_won, run?.obtained_cards, savedDecks]);
  const mainDeckIssue = run?.main_deck_id && !selectedMainDeck
    ? 'The deck marked Main is missing from this run. Choose another saved deck before preparing a battle.'
    : selectedMainDeck
      ? savedDeckBlockReasons.get(selectedMainDeck.id)
        ?? (selectedMainDeck.copy_ids.length === deckIds.length
          && selectedMainDeck.copy_ids.every((id, index) => id === deckIds[index])
          ? null
          : 'The cards in this run do not match the deck marked Main. Select it again before preparing a battle.')
      : null;
  const editingSavedDeck = savedDecks.find((deck) => deck.id === editingDeckId);
  const editingDeckCardIds = uniqueRogueliteCardIds(
    editingSavedDeck?.copy_ids ?? (editingDeckId === mainDeckId ? deckIds : []),
    run?.obtained_cards ?? [],
  );
  const cardsById = useMemo(() => new Map([...(run?.obtained_cards ?? []), ...(run?.deck ?? [])].map((card) => [card.id, card])), [run?.obtained_cards, run?.deck]);
  const currentRunDeckIssues = useMemo(
    () => run ? rogueliteDeckIssues(deckIds, run.obtained_cards, run.battles_won) : [],
    [deckIds, run],
  );
  const draftDeckFingerprint = JSON.stringify(draftCardIds);
  const savedDeckFingerprint = JSON.stringify(editingDeckCardIds);
  const draftDeckFingerprintRef = useRef(draftDeckFingerprint);
  draftDeckFingerprintRef.current = draftDeckFingerprint;
  const savedDeckFingerprintRef = useRef(savedDeckFingerprint);
  savedDeckFingerprintRef.current = savedDeckFingerprint;
  const editingDeckRef = useRef(editingDeck);
  editingDeckRef.current = editingDeck;
  useEffect(() => {
    if (!editingDeck || !scrollToCreatedDeckRef.current) return;
    scrollToCreatedDeckRef.current = false;
    window.requestAnimationFrame(() => savedDeckEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }, [editingDeck, editingDeckId]);
  const routeLocationRef = useRef(location);
  routeLocationRef.current = location;
  useEffect(() => {
    if (previousDraftFingerprintRef.current === draftDeckFingerprint) return;
    previousDraftFingerprintRef.current = draftDeckFingerprint;
    dismissedDeckFingerprintRef.current = null;
  }, [draftDeckFingerprint]);
  const dismissUnsavedDeckWarning = useCallback(() => {
    dismissedDeckFingerprintRef.current = draftDeckFingerprintRef.current;
    pendingDeckActionRef.current = null;
    setUnsavedDeckWarningOpen(false);
  }, []);
  const requestUnsavedDeckAction = useCallback((action: () => void | Promise<void>) => {
    if (!editingDeckRef.current || !shouldWarnForUnsavedDeck(
      draftDeckFingerprintRef.current,
      savedDeckFingerprintRef.current,
      dismissedDeckFingerprintRef.current,
    )) {
      void action();
      return;
    }
    pendingDeckActionRef.current = action;
    setUnsavedDeckWarningError('');
    setUnsavedDeckWarningOpen(true);
  }, []);
  const deckRarityCounts = useMemo(() => {
    const counts = Object.fromEntries(CARD_RARITIES.map((rarity) => [rarity, 0])) as Record<string, number>;
    displayedDeckIds.forEach((id) => {
      const card = cardsById.get(id);
      if (card) counts[normalizeRarity(card.rarity)] = (counts[normalizeRarity(card.rarity)] ?? 0) + 1;
    });
    return counts;
  }, [cardsById, displayedDeckIds]);
  const currentRarityLimit = rogueliteRarityLimit(run?.battles_won ?? 0);
  const maxDeckSize = 16;
  const terminal = run ? isTerminal(run.status) : false;
  const bossPreviewOptional = Boolean(run?.pending_battle?.optional || run?.event?.id === 'optional_boss');
  const bossPreviewNeeded = Boolean(run && !terminal && run.status === 'active' && (
    run.event?.id === 'optional_boss'
    || run.pending_battle?.boss
    || (!run.pending_battle && run.level % 10 === 0)
  ));
  const bossPreviewMatches = Boolean(
    bossPreviewNeeded && bossPreview
      && bossPreview.run_id === run?.id
      && bossPreview.level === run?.level
      && bossPreview.optional === bossPreviewOptional,
  );
  const canEnterBossBattle = !bossPreviewNeeded || bossPreviewMatches;
  const postBattleEventNeedsChoice = Boolean(
    postBattleEvent?.choices?.length && (run?.status === 'active' || run?.status === 'awaiting_life'),
  );
  const displayedRunEvent = run?.event
    && (!suppressedRunEventBattleId || run.event.battle_id !== suppressedRunEventBattleId)
    ? run.event
    : null;
  const displayedRunEventCard = resolveRogueliteEventCard(displayedRunEvent, run?.obtained_cards ?? []);
  const postBattleEventCard = resolveRogueliteEventCard(postBattleEvent, run?.obtained_cards ?? []);
  const displayedRunEventUpgradeCard = resolveRogueliteEventPowerUpgradeCard(
    displayedRunEvent, run?.deck ?? [], run?.obtained_cards ?? [],
  );
  const postBattleEventUpgradeCard = resolveRogueliteEventPowerUpgradeCard(
    postBattleEvent, run?.deck ?? [], run?.obtained_cards ?? [],
  );

  const loadBossPreview = useCallback(async () => {
    if (!run || !bossPreviewNeeded) {
      setBossPreview(null);
      setBossPreviewError('');
      setBossPreviewLoading(false);
      return;
    }
    setBossPreviewLoading(true);
    setBossPreviewError('');
    try {
      const { data, error } = await requireDb().rpc('bf_roguelite_boss_preview', {
        p_run: run.id,
        p_level: run.level,
        p_optional: bossPreviewOptional,
      });
      if (error) throw error;
      setBossPreview(data as RogueBossPreview);
    } catch (error) {
      setBossPreview(null);
      setBossPreviewError(errorText(error));
    } finally {
      setBossPreviewLoading(false);
    }
  }, [bossPreviewNeeded, bossPreviewOptional, run?.id, run?.level]);

  useEffect(() => { void loadBossPreview(); }, [loadBossPreview]);

  useEffect(() => {
    let live = true;
    setBossAvatarUrl('');
    if (!bossPreview?.avatar_path) return () => { live = false; };
    const imagePath = bossPreview.avatar_path.startsWith('shared:')
      ? bossPreview.avatar_path
      : `shared:${bossPreview.avatar_path}`;
    void cardImageUrl(imagePath)
      .then((url) => { if (live) setBossAvatarUrl(url ?? ''); })
      .catch(() => { if (live) setBossAvatarUrl(''); });
    return () => { live = false; };
  }, [bossPreview?.avatar_path]);

  useEffect(() => {
    if (!postBattleEventVisible) return;
    const releaseScrollLock = lockPageScroll();
    const focusables = () => postBattleEventDialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ) ?? [];
    focusables()[0]?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !postBattleEventNeedsChoice && !busy) {
        closePostBattleEvent();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !postBattleEventDialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !postBattleEventDialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [busy, closePostBattleEvent, postBattleEventNeedsChoice, postBattleEventVisible]);

  const loadState = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setLoadError('');
    try {
      const { data, error } = await requireDb().rpc('bf_roguelite_state');
      if (error) throw error;
      const response = data as RogueResponse;
      const pendingPostBattleEvent = consumeRoguelitePostBattleEvent();
      const currentEvent = response.run?.event ?? null;
      const eventPackOpening = response.run && currentEvent?.type === 'pack'
        ? createEventPackOpening(
          response.run,
          currentEvent,
          userId,
          currentEvent.pack_reward?.visual_id
            ? getPackClosedImagePath(
              currentEvent.pack_reward.visual_id,
              currentEvent.pack_reward.visual_id,
            )
            : null,
        )
        : null;
      const hasEventPackReceipt = Boolean(eventPackOpening);
      const shouldShowEventPackReveal = Boolean(
        eventPackOpening && !hasSeenRogueliteEventPack(eventPackOpening.request_id),
      );
      if (pendingPostBattleEvent) {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        const eventMatchesBattle = Boolean(
          pendingPostBattleEvent.battleId
          && currentEvent?.battle_id === pendingPostBattleEvent.battleId,
        );
        setPostBattleEventVisible(Boolean(response.run) && !hasEventPackReceipt);
        setPostBattleEvent(eventMatchesBattle ? currentEvent : null);
        setSuppressedRunEventBattleId(currentEvent?.battle_id ?? null);
      }
      if (hasEventPackReceipt && currentEvent) {
        setPostBattleEventVisible(false);
        setPostBattleEvent(currentEvent);
        setSuppressedRunEventBattleId(currentEvent.battle_id ?? null);
      }
      setSnapshot(response);
      if (!response.run) {
        victoryPackRevealQueuedRef.current = false;
        queuedDraftOpeningRef.current = null;
        returnToShopAfterPackQueueRef.current = false;
        setDraftOpeningData(null);
        setDraftOpeningMode('tap');
        setDraftOpeningVisible(false);
      } else {
        const victoryReward = response.run.last_result?.pack_reward ?? null;
        const victoryOpening = victoryReward
          ? createVictoryPackOpening(
            response.run,
            victoryReward,
            userId,
            victoryReward.visual_id
              ? getPackClosedImagePath(victoryReward.visual_id, victoryReward.visual_id)
              : null,
          )
          : null;
        const shouldShowVictoryReveal = Boolean(
          victoryOpening && !hasSeenRogueliteVictoryPack(victoryOpening.request_id),
        );
        if (shouldShowEventPackReveal && eventPackOpening) {
          queuedDraftOpeningRef.current = shouldShowVictoryReveal ? victoryOpening : null;
          returnToShopAfterPackQueueRef.current = true;
          victoryPackRevealQueuedRef.current = false;
          setDraftOpeningMode('tap');
          setDraftOpeningData(eventPackOpening);
          setDraftOpeningVisible(true);
        } else if (shouldShowVictoryReveal && victoryOpening) {
          queuedDraftOpeningRef.current = null;
          setDraftOpeningMode('tap');
          setDraftOpeningData(victoryOpening);
          const waitForEventClose = Boolean(
            (pendingPostBattleEvent && !hasEventPackReceipt) || victoryPackRevealQueuedRef.current,
          );
          victoryPackRevealQueuedRef.current = waitForEventClose;
          setDraftOpeningVisible(!waitForEventClose);
        } else if (eventPackOpening) {
          queuedDraftOpeningRef.current = null;
          setDraftOpeningMode('tap');
          setDraftOpeningData(eventPackOpening);
          setDraftOpeningVisible(false);
        } else if (!shouldShowVictoryReveal) void (async () => {
          try {
            const { data: draftReceipt, error: draftReceiptError } = await requireDb()
              .rpc('bf_roguelite_latest_pack_receipt')
              .abortSignal(AbortSignal.timeout(10_000));
            if (draftReceiptError) {
              setFeedback({ text: `Run loaded, but its saved pack reveal could not be checked: ${errorText(draftReceiptError)}`, error: true });
            } else if (draftReceipt) {
              const receipt = draftReceipt as { request_id: string; draft_pack: RogueCard[]; pack_item?: RoguePackReceipt | null };
              if (receipt.draft_pack?.length === 16 || receipt.draft_pack?.length === 3) {
                const opening = createDraftOpening(
                  response.run!,
                  receipt.draft_pack,
                  userId,
                  receipt.request_id,
                  receipt.pack_item?.cost ?? 0,
                  receipt.pack_item?.name ?? (receipt.draft_pack.length === 16 ? 'Complex Roguelite Draft Pack' : 'Roguelite Pack'),
                  receipt.pack_item
                    ? getPackClosedImagePath(receipt.pack_item.id, receipt.pack_item.visual_id)
                    : null,
                );
                if (opening) {
                  setDraftOpeningMode('tap');
                  setDraftOpeningData((current) => current?.request_id === receipt.request_id ? current : opening);
                }
              } else {
                setDraftOpeningData(null);
                setDraftOpeningMode('tap');
                setDraftOpeningVisible(false);
              }
            } else {
              setDraftOpeningData(null);
              setDraftOpeningMode('tap');
              setDraftOpeningVisible(false);
            }
          } catch (draftError) {
            setFeedback({ text: `Run loaded, but its saved pack reveal could not be checked: ${errorText(draftError)}`, error: true });
          }
        })();
      }
    } catch (error) {
      setLoadError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [userId, getPackClosedImagePath]);

  useEffect(() => { void loadState(); }, [loadState]);
  useEffect(() => {
    const reloadRunCards = () => { void loadState(true); };
    window.addEventListener(ROGUELITE_RUN_CARDS_CHANGED, reloadRunCards);
    return () => window.removeEventListener(ROGUELITE_RUN_CARDS_CHANGED, reloadRunCards);
  }, [loadState]);

  const draftOddsRunId = run && !terminal ? run.id : null;
  const draftOddsCardCount = run && !terminal ? run.obtained_cards.length : 0;
  useEffect(() => {
    if (loading) return;
    let current = true;
    setDraftRarityPoolLoading(true);
    setDraftRarityPoolError('');
    void (async () => {
      try {
        const { data, error } = await requireDb().rpc('bf_roguelite_draft_rarity_shares', { p_run: draftOddsRunId });
        if (error) throw error;
        const pool = data as RogueDraftRarityPool | null;
        if (!pool || typeof pool.total_cards !== 'number' || !Array.isArray(pool.shares)) {
          throw new Error('The server returned incomplete rarity odds.');
        }
        if (!current) return;
        setDraftRarityPool(pool);
      } catch (error) {
        if (current) setDraftRarityPoolError(errorText(error));
      } finally {
        if (current) setDraftRarityPoolLoading(false);
      }
    })();
    return () => { current = false; };
  }, [loading, draftOddsRunId, draftOddsCardCount, userId]);

  useEffect(() => {
    if (!run || editingDeck) return;
    setDraftCardIds(editingDeckCardIds);
  }, [run?.id, run?.updated_at, editingDeck, editingDeckCardIds]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank') return;
      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin) return;
      const href = target.pathname + target.search + target.hash;
      if (href === routeLocationRef.current) return;
      if (!editingDeckRef.current || !shouldWarnForUnsavedDeck(
        draftDeckFingerprintRef.current,
        savedDeckFingerprintRef.current,
        dismissedDeckFingerprintRef.current,
      )) return;
      event.preventDefault();
      event.stopPropagation();
      requestUnsavedDeckAction(() => setLocation(href));
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!editingDeckRef.current || !shouldWarnForUnsavedDeck(
        draftDeckFingerprintRef.current,
        savedDeckFingerprintRef.current,
        dismissedDeckFingerprintRef.current,
      )) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onPopState = (event: PopStateEvent) => {
      if (!editingDeckRef.current || !shouldWarnForUnsavedDeck(
        draftDeckFingerprintRef.current,
        savedDeckFingerprintRef.current,
        dismissedDeckFingerprintRef.current,
      )) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.history.pushState(window.history.state, '', routeLocationRef.current);
      pendingDeckActionRef.current = () => window.history.back();
      setUnsavedDeckWarningError('');
      setUnsavedDeckWarningOpen(true);
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('popstate', onPopState, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('popstate', onPopState, true);
    };
  }, [requestUnsavedDeckAction, setLocation]);

  const performRpc = useCallback(async (
    action: RogueAction,
    payload: Record<string, unknown> = {},
    requestOverride?: string,
  ) => {
    const previousRun = snapshot?.run ?? null;
    setBusy(true);
    setFeedback(null);
    lastActionErrorRef.current = null;
    try {
      const request = requestOverride ?? requestId();
      let actionRequest = requireDb().rpc('bf_roguelite_action', {
        p_request: request,
        p_action: action,
        p_payload: payload,
      });
      if (action === 'choose_event') actionRequest = actionRequest.abortSignal(AbortSignal.timeout(30_000));
      const { data, error } = await actionRequest;
      if (error) throw error;
      const response = data as RogueResponse;
      if (action === 'set_main_deck') {
        const selectedId = String(payload.deck_id ?? '');
        const selected = response.run?.saved_decks.find((deck) => deck.id === selectedId);
        const activeCopyIds = response.run?.deck.map((card) => card.id) ?? [];
        if (!response.run || response.run.main_deck_id !== selectedId || !selected) {
          throw new Error('The server did not confirm this deck as Main. Refresh the run before starting a battle.');
        }
        const selectedIssue = rogueliteSavedDeckBlockReason(selected, response.run.obtained_cards, response.run.battles_won);
        if (selectedIssue) throw new Error(selectedIssue);
        if (selected.copy_ids.length !== activeCopyIds.length
          || selected.copy_ids.some((id, index) => id !== activeCopyIds[index])) {
          throw new Error('The selected Main deck did not become the active battle deck. Refresh the run before starting a battle.');
        }
      }
      setSnapshot(response);
      const collectionChanged = rogueliteCollectionChanged(previousRun, response.run);
      if (collectionChanged) void refresh();
      if (action === 'buy_bonus_life' && payload.currency === 'coins') void refresh();
      const shopItem = action === 'buy_shop_item'
        ? previousRun?.shop.find((item) => item.id === String(payload.item_id))
        : undefined;
      const packItem = shopItem ?? response.pack_item ?? null;
      const packSize = packItem?.kind === 'draft_pack' ? 16 : 3;
      const boughtPack = action === 'buy_shop_item'
        && ['draft_pack', 'pack', 'ability_pack', 'ability_mythic_pack'].includes(packItem?.kind ?? '');
      if (boughtPack) {
        const receivedCards = response.draft_pack?.length === packSize
          ? response.draft_pack
          : recoverRogueliteDraftPack<RogueCard>(previousRun, response.run, packSize);
        const packCost = packItem?.cost ?? 0;
        const packName = packItem?.name ?? (packSize === 16 ? 'Complex Roguelite Draft Pack' : 'Roguelite Pack');
        const opening = response.run && receivedCards.length === packSize
          ? createDraftOpening(
            response.run,
            receivedCards,
            userId,
            request,
            packCost,
            packName,
            packItem ? getPackClosedImagePath(packItem.id, packItem.visual_id) : null,
          )
          : null;
        if (opening) {
          setDraftOpeningMode('tap');
          setDraftOpeningData(opening);
          setDraftOpeningVisible(true);
          setFeedback({ text: `${packName} purchased. Reveal your new cards.`, error: false });
        } else {
          setFeedback({
            text: `The ${packName} purchase succeeded and its cards are saved to this run, but the reveal could not be recovered. Check Cards obtained; do not buy it again.`,
            error: true,
          });
        }
      } else {
        setFeedback({
          text: action === 'edit_deck'
            ? 'Your saved run deck is updated.'
            : action === 'create_deck'
              ? 'Saved deck created from your main deck.'
              : action === 'set_main_deck'
                ? 'Main deck changed. Battles and upgrades now use this deck.'
            : action === 'rename_deck'
              ? 'Deck name saved.'
            : action === 'save_pack'
              ? previousRun?.shop.find((item) => item.id === String(payload.item_id))?.saved
                ? 'Pack removed from your saved offers.'
                : 'Pack saved through the next shop refresh.'
            : action === 'reroll_shop'
              ? 'Shop offers rerolled. Saved packs stayed in place.'
            : action === 'buy_bonus_life'
              ? payload.source === 'defeat'
                ? 'Bonus Life purchased. Retry this battle to continue the run.'
                : 'Bonus Life purchased.'
            : collectionChanged
              ? 'New cards were added to your collection.'
              : 'Run updated.',
          error: false,
        });
      }
      if (action === 'edit_deck') setEditingDeck(false);
      return true;
    } catch (error) {
      const message = errorText(error);
      lastActionErrorRef.current = message;
      setFeedback({ text: message, error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }, [snapshot, userId, refresh, getPackClosedImagePath]);

  const confirmForfeitRun = async () => {
    if (!run || terminal || busy || forfeitSubmittingRef.current) return;
    forfeitSubmittingRef.current = true;
    try {
      const completed = await performRpc('forfeit_run');
      if (completed) setForfeitConfirmOpen(false);
    } finally {
      forfeitSubmittingRef.current = false;
    }
  };

  const startRun = async () => {
    if (entryBalanceShortfall > 0) {
      setStartRunFeedback({
        text: `You need ${entryBalanceShortfall.toLocaleString()} more coins to start a run. Your current balance is ${entryBalance?.toLocaleString() ?? 0} coins.`,
        error: true,
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    setStartRunFeedback(null);
    try {
      const request = requestId();
      const rpc = requireDb().rpc('bf_roguelite_start', { p_request: request });
      const { data, error } = await rpc.abortSignal(AbortSignal.timeout(45_000));
      if (error) throw error;
      const response = data as RogueResponse;
      if (!response?.run) throw new Error('The server did not return a run. Refresh the page and try again.');
      setSnapshot(response);
      void refresh();
      void reloadEconomy();
      if (response.run && response.draft_pack?.length) {
        setDraftOpeningMode('tap');
        setDraftOpeningData(createDraftOpening(response.run, response.draft_pack, userId));
        setDraftOpeningVisible(true);
      }
      setStartRunFeedback({
        text: 'Run started. Your first Complex battle is waiting.',
        error: false,
      });
    } catch (error) {
      setStartRunFeedback({ text: startRunErrorText(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  const closeEncounterDialog = useCallback(() => {
    if (encounterChoosingRef.current) return;
    encounterLoadTokenRef.current++;
    setEncounterOpen(false);
    setEncounterLoading(false);
    setEncounterError('');
  }, []);
  const loadEncounters = useCallback(async () => {
    const token = ++encounterLoadTokenRef.current;
    setEncounterLoading(true);
    setEncounterError('');
    try {
      let result: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { data, error } = await requireDb().rpc('bf_roguelite_encounters').abortSignal(AbortSignal.timeout(20_000));
          if (error) throw error;
          result = data;
          break;
        } catch (error) {
          if (attempt === 1 || !isTransientBattleStartError(error)) throw error;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      const set = result as RogueEncounterSet | null;
      if (!set || !Array.isArray(set.choices)) throw new Error('No opponents were returned for this floor.');
      if (token !== encounterLoadTokenRef.current) return;
      setEncounterSet(set);
    } catch (error) {
      if (token !== encounterLoadTokenRef.current) return;
      setEncounterSet(null);
      setEncounterError(errorText(error));
    } finally {
      if (token === encounterLoadTokenRef.current) setEncounterLoading(false);
    }
  }, []);
  // Reset encounters across account/run/floor boundaries.
  useEffect(() => {
    encounterLoadTokenRef.current++;
    encounterChooseRequestRef.current = null;
    encounterChoosingRef.current = false;
    setEncounterChoosingId(null);
    setEncounterSet(null);
    setEncounterOpen(false);
    setEncounterError('');
    setEncounterLoading(false);
  }, [userId, run?.id, run?.level]);
  useEffect(() => {
    if (!encounterOpen || !run) return;
    if (run.status !== 'active' || run.pending_battle?.match_id || run.event?.id === 'optional_boss') setEncounterOpen(false);
  }, [encounterOpen, run]);

  const consumePreparedBattle = (preparedData: unknown) => {
    const prepared = preparedData as { run: RogueRun; battle: RogueBattle };
    if (!prepared?.battle?.match_id || !prepared?.battle?.id || !prepared?.run?.id) {
      throw new Error('The Roguelite service did not prepare a battle. Your run is unchanged; try again.');
    }
    if (prepared.run) setSnapshot((current) => ({ run: prepared.run, leaderboard: current?.leaderboard ?? [] }));
    const matchId = prepared.battle.match_id;
    setBattleMessage(`Opening the prepared encounter against ${prepared.battle.opponent_name || 'your opponent'}…`);
    setBattleError(false);
    setLocation(`/complex-mode?match=${encodeURIComponent(matchId)}&mode=roguelite`);
  };

  const chooseEncounter = async (encounter: RogueEncounter) => {
    if (encounterChoosingRef.current || !encounterSet || !run) return;
    if (encounterSet.run_id !== run.id || encounterSet.level !== run.level) {
      setEncounterError('This floor changed. Reload the opponents and choose again.');
      setEncounterSet(null);
      return;
    }
    const key = `${userId}:${encounterSet.run_id}:${encounterSet.level}:${encounter.id}`;
    if (encounterChooseRequestRef.current?.key !== key) encounterChooseRequestRef.current = { key, request: requestId() };
    const request = encounterChooseRequestRef.current.request;
    const contextToken = encounterLoadTokenRef.current;
    encounterChoosingRef.current = true;
    setEncounterChoosingId(encounter.id);
    setEncounterError('');
    try {
      let preparedData: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const { data, error } = await requireDb().rpc('bf_roguelite_choose_encounter', { p_request: request, p_choice: encounter.id })
            .abortSignal(AbortSignal.timeout(30_000));
          if (error) throw error;
          preparedData = data;
          break;
        } catch (error) {
          if (attempt === 2 || !isTransientBattleStartError(error)) throw error;
          await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
        }
      }
      if (contextToken !== encounterLoadTokenRef.current) return;
      consumePreparedBattle(preparedData);
      encounterChooseRequestRef.current = null;
      encounterChoosingRef.current = false;
      setEncounterOpen(false);
    } catch (error) {
      if (contextToken !== encounterLoadTokenRef.current) return;
      if (!isTransientBattleStartError(error)) encounterChooseRequestRef.current = null;
      setEncounterError(errorText(error));
    } finally {
      if (contextToken === encounterLoadTokenRef.current) {
        encounterChoosingRef.current = false;
        setEncounterChoosingId(null);
      }
    }
  };

  const prepareBattle = async () => {
    if (run?.status === 'active' && !run.pending_battle?.match_id && run.event?.id !== 'optional_boss') {
      setBattleMessage('');
      setBattleError(false);
      setFeedback(null);
      setEncounterOpen(true);
      const fresh = encounterSet && encounterSet.run_id === run.id && encounterSet.level === run.level;
      if (!fresh) await loadEncounters();
      return;
    }
    setStartingBattle(true);
    setBattleMessage('');
    setBattleError(false);
    setFeedback(null);
    try {
      const resumableMatchId = run?.status === 'active' ? run.pending_battle?.match_id : null;
      if (resumableMatchId) {
        setBattleMessage('Continuing your current match…');
        setLocation(`/complex-mode?match=${encodeURIComponent(resumableMatchId)}&mode=roguelite`);
        return;
      }
      const request = requestId();
      let preparedData: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const { data, error } = await requireDb().rpc('bf_roguelite_prepare_battle', { p_request: request })
            .abortSignal(AbortSignal.timeout(30_000));
          if (error) throw error;
          preparedData = data;
          break;
        } catch (error) {
          if (attempt === 1 || !isTransientBattleStartError(error)) throw error;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      consumePreparedBattle(preparedData);
    } catch (error) {
      const message = errorText(error);
      setBattleMessage(message);
      setBattleError(true);
      setFeedback({ text: message, error: true });
    } finally {
      setStartingBattle(false);
    }
  };

  const draftDeckIssues = useMemo(
    () => run ? rogueliteDeckIssues(draftCardIds, run.obtained_cards, run.battles_won) : ['The run is not ready yet.'],
    [draftCardIds, run],
  );
  const saveDeck = async (): Promise<boolean> => {
    if (draftCardIds.length !== maxDeckSize) {
      setFeedback({ text: `Choose exactly ${maxDeckSize} cards before saving.`, error: true });
      setUnsavedDeckWarningError(`Choose exactly ${maxDeckSize} cards before saving.`);
      return false;
    }
    if (draftDeckIssues.length) {
      setFeedback({ text: draftDeckIssues[0], error: true });
      setUnsavedDeckWarningError(draftDeckIssues[0]);
      return false;
    }
    const didSave = await performRpc('edit_deck', { deck_id: editingDeckId, copy_ids: draftCardIds });
    if (!didSave) setUnsavedDeckWarningError('The deck could not be saved. Fix any listed issue and try again.');
    return didSave;
  };
  const saveDeckAndContinue = async () => {
    const didSave = await saveDeck();
    if (!didSave) return;
    setUnsavedDeckWarningOpen(false);
    const action = pendingDeckActionRef.current;
    pendingDeckActionRef.current = null;
    if (action) await action();
  };
  const discardDeckDraft = () => {
    setDraftCardIds(editingDeckCardIds);
    setEditingDeck(false);
  };
  const openDeckEditor = (deckId: string) => requestUnsavedDeckAction(() => {
    const deck = savedDecks.find((item) => item.id === deckId);
    setEditingDeckId(deckId);
    setDraftCardIds(uniqueRogueliteCardIds(
      deck?.copy_ids ?? (deckId === mainDeckId ? deckIds : []),
      run?.obtained_cards ?? [],
    ));
    setEditingDeck(true);
  });
  const beginCreateSavedDeck = () => requestUnsavedDeckAction(() => {
    if (!run) return;
    if (savedDecks.length >= 3) {
      setSavedDeckCreateFeedback({ text: 'You can save up to three decks in one run.', error: true });
      return;
    }
    if (displayedDeckIds.length !== maxDeckSize || currentRunDeckIssues.length > 0) {
      setSavedDeckCreateFeedback({ text: `Complete a legal ${maxDeckSize}-card deck with distinct cards before adding another.`, error: true });
      return;
    }
    setSavedDeckCreateFeedback(null);
    setDeckNameEditor({ kind: 'create', value: `Deck ${savedDecks.length + 1}` });
  });
  const saveDeckName = async () => {
    if (!deckNameEditor) return;
    const deckName = deckNameEditor.value.trim();
    if (!deckName) {
      setSavedDeckCreateFeedback({ text: 'Enter a name for this deck.', error: true });
      return;
    }
    if (deckName.length > 40) {
      setSavedDeckCreateFeedback({ text: 'Deck names can be up to 40 characters.', error: true });
      return;
    }
    setSavedDeckCreateFeedback(null);
    if (deckNameEditor.kind === 'rename') {
      const changed = await performRpc('rename_deck', { deck_id: deckNameEditor.deckId, name: deckName });
      if (changed) {
        setDeckNameEditor(null);
        setSavedDeckCreateFeedback({ text: `${deckName} saved.`, error: false });
      }
      return;
    }
    if (!run || savedDecks.length >= 3 || displayedDeckIds.length !== maxDeckSize || currentRunDeckIssues.length > 0) return;
    setCreatingSavedDeck(true);
    try {
      const created = await performRpc('create_deck', { name: deckName });
      if (!created) {
        const cause = lastActionErrorRef.current;
        setSavedDeckCreateFeedback({
          text: cause ? `The deck could not be created: ${cause}` : 'The deck could not be created. Try again.',
          error: true,
        });
        return;
      }
      const deckId = `deck-${savedDecks.length + 1}`;
      setDeckNameEditor(null);
      setEditingDeckId(deckId);
      setDraftCardIds([...deckIds]);
      scrollToCreatedDeckRef.current = true;
      setEditingDeck(true);
      setSavedDeckCreateFeedback({ text: `${deckName} was created from your current deck. You can edit it now.`, error: false });
    } finally {
      setCreatingSavedDeck(false);
    }
  };
  const beginRenameDeck = (deckId: string, placement: Extract<RogueDeckNameEditor, { kind: 'rename' }>['placement']) => {
    const deck = savedDecks.find((item) => item.id === deckId);
    if (!deck) return;
    setSavedDeckCreateFeedback(null);
    setDeckNameEditor({ kind: 'rename', deckId, value: deck.name, placement });
  };
  const setMainDeck = (deckId: string) => requestUnsavedDeckAction(async () => {
    const deck = savedDecks.find((item) => item.id === deckId);
    if (!deck) {
      setFeedback({ text: 'This saved deck is no longer available. Refresh the run and try again.', error: true });
      return;
    }
    const blockReason = rogueliteSavedDeckBlockReason(deck, run?.obtained_cards ?? [], run?.battles_won ?? 0);
    if (blockReason) {
      setFeedback({ text: blockReason, error: true });
      return;
    }
    const changed = await performRpc('set_main_deck', { deck_id: deckId });
    if (!changed) return;
    setEditingDeckId(deckId);
    setEditingDeck(false);
  });
  const startBattleAfterDeckDecision = () => requestUnsavedDeckAction(() => {
    discardDeckDraft();
    return prepareBattle();
  });
  const chooseRunEvent = async (choice: string) => {
    if (!eventChoiceRequestRef.current || eventChoiceRequestRef.current.choice !== choice) {
      eventChoiceRequestRef.current = { choice, request: requestId() };
    }
    const request = eventChoiceRequestRef.current.request;
    const completed = await performRpc('choose_event', { choice }, request);
    if (!completed) return;
    if (eventChoiceRequestRef.current?.request === request) eventChoiceRequestRef.current = null;
    closePostBattleEvent();
    if (choice === 'fight_boss') {
      setFeedback({ text: 'Boss encounter ready. Review its relics and set your main deck before entering.', error: false });
    }
  };
  const continueToShop = () => {
    continueToRogueliteShop(
      closePostBattleEvent,
      shopPanelRef.current,
      (callback) => window.requestAnimationFrame(callback),
    );
  };

  const hasResumableBattle = run?.status === 'active' && Boolean(run.pending_battle?.match_id);
  const floorTenBossLoss = Boolean(
    run?.status === 'awaiting_life'
      && run.level === 10
      && run.pending_battle?.boss
      && !run.pending_battle.optional
      && run.last_result?.outcome.toLowerCase() === 'loss',
  );
  const canRetryBattle = !run
    || run.status !== 'awaiting_life'
    || run.bonus_lives > 0
    || Boolean(run.phoenix_retry_pending);
  const canOfferDefeatLifePurchase = Boolean(
    run?.status === 'awaiting_life'
    && run.last_result?.outcome.toLowerCase() === 'loss'
    && run.bonus_lives < 3,
  );
  const startBattleLabel = startingBattle
    ? (hasResumableBattle ? 'Opening match…' : 'Preparing encounter…')
    : hasResumableBattle
      ? 'Continue match'
      : run?.status === 'awaiting_life'
        ? canRetryBattle
          ? floorTenBossLoss ? 'Try the Boss again' : 'Retry this battle'
          : 'No Bonus Lives'
        : 'Enter the battle';
  const shop = visibleRogueliteShopItems(run?.shop ?? [], run?.level ?? 1);
  const savedPackCount = shop.filter((item) => ['pack', 'ability_pack', 'ability_mythic_pack'].includes(item.kind) && item.saved).length;
  const cardsToUpgrade = useMemo(
    () => uniqueRogueliteSourceCards(run?.deck ?? [], deckIds),
    [deckIds, run?.deck],
  );
  const selectedUpgradeCard = pendingUpgrade ? cardsToUpgrade.find((card) => card.id === pendingUpgrade.cardId) : undefined;
  const selectedUpgradeDetails = pendingUpgrade ? ROGUE_UPGRADE_DETAILS[pendingUpgrade.upgrade] : undefined;
  const completedPowerUpgradePurchases = typeof run?.upgrades.power_upgrade_purchases === 'number'
    ? run.upgrades.power_upgrade_purchases
    : 0;
  const selectedUpgradeCost = pendingUpgrade
    ? rogueliteUpgradeCost(pendingUpgrade.upgrade, completedPowerUpgradePurchases)
    : 0;
  const missingUpgradePoints = selectedUpgradeDetails ? Math.max(0, selectedUpgradeCost - (run?.rogue_points ?? 0)) : 0;

  return <main className="rogue-page" data-testid="page-complex-roguelite">
    <RogueliteEncounterChoices
      open={encounterOpen}
      level={encounterSet?.level ?? run?.level ?? null}
      encounters={encounterSet && run && encounterSet.run_id === run.id && encounterSet.level === run.level ? encounterSet.choices : []}
      loading={encounterLoading}
      error={encounterError}
      choosingId={encounterChoosingId}
      ownerId={userId}
      onChoose={(encounter) => void chooseEncounter(encounter)}
      onRetry={() => void loadEncounters()}
      onClose={closeEncounterDialog}
    />
    <div className="rogue-shell">
      <header className="rogue-topline">
        <div className="rogue-brand"><span className="rogue-brand-mark"><Swords size={17} /></span><span>Beast Fusion</span></div>
        <span className="rogue-mode-tag">Persistent run · Complex mode</span>
      </header>

      <section className="rogue-hero" aria-labelledby="rogue-page-title">
        <div className="rogue-hero-copy">
          <div className="rogue-eyebrow">A run forged one battle at a time</div>
          <h1 className="rogue-title" id="rogue-page-title">Complex <em>Roguelite</em></h1>
          <p className="rogue-intro">Draft a 16-card roster. Outlast the climb. Wins add to your streak, every battle can change your next fight.</p>
        </div>
        <div className="rogue-mark" aria-hidden="true"><Flame /></div>
      </section>
      <div className="rogue-status-line"><span className={`rogue-status-dot${run ? '' : ' is-idle'}`} /><span data-testid="value-rogue-run-status">{run ? statusLabel(run.status) : 'No active run'}</span></div>
      {draftOpeningData && !draftOpeningVisible && <div className="rogue-feedback rogue-draft-reopen" role="status" data-testid="panel-rogue-draft-reopen">
        <span>Your latest {draftOpeningData.crate_name ?? 'pack'} is saved. Review those exact cards again at any time.</span>
        <button type="button" className="rogue-btn secondary small" onClick={() => setDraftOpeningVisible(true)} data-testid="button-rogue-reopen-draft-pack">Review {draftOpeningData.cards.length} cards</button>
      </div>}

      {loading && <div className="rogue-loading-state" aria-label="Loading run state" data-testid="state-rogue-loading">
        <div className="rogue-skeleton" /><div className="rogue-skeleton" /><div className="rogue-skeleton" />
      </div>}
      {!loading && loadError && <section className="rogue-error" role="alert" data-testid="state-rogue-error">
        <strong>Run state could not be reached</strong>
        <p>{loadError}</p>
        <button type="button" className="rogue-btn secondary" onClick={() => void loadState()} data-testid="button-rogue-retry"><RotateCw size={14} />Try again</button>
      </section>}

      {!loading && !loadError && !run && <section className="rogue-empty-run" data-testid="state-rogue-empty">
        <div>
          <div className="rogue-kicker">No run in progress</div>
          <h2>Nothing is won before the first draft.</h2>
          <p>Start with one Bonus Life, draft your 16-card deck, collect relics, and push for the highest level you can survive. Cards collected here are also added to your collection; your run deck stays separate from saved Complex Mode decks.</p>
          <div className="rogue-actions">
            <button type="button" className="rogue-btn" onClick={() => void startRun()} disabled={busy || entryBalanceShortfall > 0} data-testid="button-rogue-start-run">
              {busy ? <RotateCw size={15} /> : <Swords size={15} />}{busy ? 'Opening the run…' : 'Start a run'}
            </button>
            <div className="rogue-entry-cost" data-testid="panel-rogue-entry-cost">
              <strong><Coins size={14} /> Entry cost: {ROGUELITE_ENTRY_COST.toLocaleString()} coins</strong>
              {entryBalanceVerified
                ? entryBalanceShortfall > 0
                  ? <span className="is-insufficient">Your balance is {entryBalance?.toLocaleString()} coins. You need {entryBalanceShortfall.toLocaleString()} more.</span>
                  : <span>Your balance: {entryBalance?.toLocaleString()} coins</span>
                : <span>Your balance will be checked before the server starts the run.</span>}
            </div>
          </div>
          <DraftRarityOdds pool={draftRarityPool} loading={draftRarityPoolLoading} error={draftRarityPoolError} source="starting" />
          {startRunFeedback && <div className={`rogue-feedback${startRunFeedback.error ? ' is-error' : ''}`} role={startRunFeedback.error ? 'alert' : 'status'} data-testid="feedback-rogue-start-run">{startRunFeedback.text}</div>}
        </div>
        <div className="rogue-empty-icon" aria-hidden="true"><Flame /></div>
      </section>}
      {!loading && !loadError && !run && <FakimalPackShop userId={userId} mode="roguelite" onPurchased={async () => { await loadState(true); refresh(); }} />}

      {!loading && !loadError && run && <>
        <nav className="rogue-jump-nav" aria-label="Jump to a Roguelite run section" data-testid="nav-rogue-run-shortcuts">
          <span>Jump to</span>
          {[
            { target: 'rogue-deck-section', label: 'Edit deck', tone: 'deck' },
            { target: 'rogue-upgrade-section', label: 'Upgrade cards', tone: 'upgrade' },
            { target: 'rogue-shop-section', label: 'Shop', tone: 'shop' },
            { target: 'rogue-collection-section', label: 'Collection', tone: 'collection' },
            { target: 'rogue-relics-section', label: 'Relics', tone: 'relics' },
          ].map(({ target, label, tone }) => <button
            type="button"
            key={target}
            onClick={() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            data-rogue-shortcut={tone}
            data-testid={`button-rogue-jump-${target.replace('rogue-', '')}`}
          >{label}</button>)}
        </nav>
        <div className="rogue-run-grid">
          <div className="rogue-primary">
            <section className={`rogue-panel${terminal ? ' rogue-complete' : ''}`} data-testid="panel-rogue-current-run">
              <div className="rogue-panel-heading">
                <div><div className="rogue-kicker">Run ledger</div><h2>{terminal ? 'Run complete' : 'Your current climb'}</h2><p>These numbers follow this run, battle after battle.</p></div>
                <span className="rogue-run-identity" data-testid="value-rogue-run-level"><Flame />Floor {run.level}</span>
              </div>
              <div className="rogue-metrics">
                <div className="rogue-metric"><span>Consecutive wins</span><strong data-testid="value-rogue-streak">{run.streak}</strong></div>
                <div className="rogue-metric is-points"><span>Rogue Points</span><strong data-testid="value-rogue-points">{run.rogue_points}</strong></div>
                <div className="rogue-metric"><span>Bonus lives</span><strong data-testid="value-rogue-lives">{run.bonus_lives}</strong></div>
                <div className="rogue-metric"><span>Cards Obtained</span><strong data-testid="value-rogue-obtained-stat">{obtainedCardsTotal}</strong></div>
              </div>
              {(run.upgrades.turn1_draw || run.upgrades.turn2_draw) && <div className="rogue-run-upgrades" data-testid="panel-rogue-run-upgrades">
                <strong>Battle upgrades</strong>
                {run.upgrades.turn1_draw && <span>+1 card on Turn 1</span>}
                {run.upgrades.turn2_draw && <span>+1 card on Turn 2</span>}
              </div>}
              {run.last_result && <div className="rogue-result" data-testid="panel-rogue-last-result">
                <div className="rogue-result-mark">{run.last_result.outcome.toLowerCase() === 'win' ? <Trophy size={17} /> : <AlertTriangle size={16} />}</div>
                <div className="rogue-result-copy">
                  <strong data-testid="value-rogue-last-outcome">{statusLabel(run.last_result.outcome)} · {run.last_result.points_earned} Rogue Points</strong>
                  <p>{run.last_result.summary}</p>
                </div>
                {run.last_result.relic_reward && <RogueliteRelicReward relic={run.last_result.relic_reward} />}
                {run.last_result.card_rewards?.map((card, index) => <RogueliteEventCardReward
                  key={`${card.id}-${index}`}
                  card={card}
                  ownerId={userId}
                  testId={`panel-rogue-settlement-card-${index + 1}`}
                />)}
                {run.last_result.pack_reward && <RogueliteBossPackReward reward={run.last_result.pack_reward} ownerId={userId} />}
                {run.last_result.treasure_reward && <RogueliteTreasureReward reward={run.last_result.treasure_reward} testId="panel-rogue-treasure-reward" />}
                {canOfferDefeatLifePurchase && <div className="rogue-bonus-life-offer" data-testid="panel-rogue-defeat-life-offer">
                  <div>
                    <strong>Keep this run going</strong>
                    <p>Buy a Bonus Life to retry this battle. You can also forfeit the run instead.</p>
                  </div>
                  <div className="rogue-bonus-life-balances">
                    <span>{run.rogue_points} RP</span>
                    <span>{run.wallet_coins.toLocaleString()} coins</span>
                  </div>
                  <div className="rogue-bonus-life-actions">
                    <button
                      type="button"
                      className="rogue-btn"
                      onClick={() => void performRpc('buy_bonus_life', { source: 'defeat', currency: 'RP' })}
                      disabled={busy || run.rogue_points < BONUS_LIFE_RP_COST}
                      data-testid="button-rogue-defeat-buy-life-rp"
                    ><Sparkles size={14} />Buy · 100 RP</button>
                    <button
                      type="button"
                      className="rogue-btn"
                      onClick={() => void performRpc('buy_bonus_life', { source: 'defeat', currency: 'coins' })}
                      disabled={busy || run.wallet_coins < BONUS_LIFE_COIN_COST}
                      data-testid="button-rogue-defeat-buy-life-coins"
                    ><Coins size={14} />Buy · 10,000 coins</button>
                  </div>
                </div>}
              </div>}
              {!terminal && run.pending_battle
                ? <div className="rogue-run-strip" style={{ marginTop: 15 }}>
                    <div className="rogue-run-strip-copy"><strong>{run.pending_battle.boss ? 'Boss encounter' : 'Next Complex battle'}</strong><span data-testid="value-rogue-opponent">{run.pending_battle.opponent_name} · {run.pending_battle.boss ? 'Boss' : 'Complex opponent'}</span></div>
                    <button type="button" className="rogue-btn" onClick={startBattleAfterDeckDecision} disabled={startingBattle || busy || terminal || !canRetryBattle || (!hasResumableBattle && displayedDeckIds.length !== 16) || (!hasResumableBattle && currentRunDeckIssues.length > 0) || (!hasResumableBattle && Boolean(mainDeckIssue)) || !canEnterBossBattle} data-testid="button-rogue-enter-battle">
                      {startingBattle ? <RotateCw size={15} /> : <Swords size={15} />}{startBattleLabel}
                    </button>
                  </div>
                : <div className="rogue-run-strip" style={{ marginTop: 15 }}>
                    <div className="rogue-run-strip-copy"><strong>{terminal ? 'The climb is over' : 'Ready for the next battle'}</strong><span>{terminal ? 'Your highest run level is recorded on the leaderboard.' : 'Prepare a new opponent for this floor.'}</span></div>
                    {!terminal && <button type="button" className="rogue-btn" onClick={startBattleAfterDeckDecision} disabled={startingBattle || busy || displayedDeckIds.length !== 16 || currentRunDeckIssues.length > 0 || Boolean(mainDeckIssue) || !canEnterBossBattle} data-testid="button-rogue-enter-battle">
                      {startingBattle ? <RotateCw size={15} /> : <Swords size={15} />}{startingBattle ? 'Preparing encounter…' : 'Prepare battle'}
                    </button>}
                  </div>}
              {battleMessage && <div className={`rogue-feedback${battleError ? ' is-error' : ''}`} role={battleError ? 'alert' : 'status'} data-testid={battleError ? 'error-rogue-battle-start' : 'feedback-rogue-battle'}>{battleMessage}</div>}
              {floorTenBossLoss && <div className="rogue-actions">
                <button
                  type="button"
                  className="rogue-btn secondary small"
                  onClick={() => {
                    if (window.confirm('Skip the Floor 10 Boss and continue at Floor 11? Any unspent Bonus Life will be kept.')) {
                      void performRpc('skip_boss');
                    }
                  }}
                  disabled={busy || startingBattle}
                  data-testid="button-rogue-skip-floor-ten-boss"
                ><ArrowDownRight size={13} />Skip Boss · Floor 11</button>
                {!canRetryBattle && <span className="rogue-lock-note">No Bonus Lives remain. You can skip this Boss to continue.</span>}
              </div>}
              {run.pending_battle?.boss && run.pending_battle.optional && !terminal && <div className="rogue-actions">
                <button type="button" className="rogue-btn secondary small" onClick={() => { if (window.confirm('Skip this boss encounter?')) void performRpc('skip_boss'); }} disabled={busy} data-testid="button-rogue-skip-boss"><ArrowDownRight size={13} />Skip boss</button>
              </div>}
              {run.status === 'awaiting_life' && canRetryBattle && <p className="rogue-lock-note" data-testid="text-rogue-retry-deck-hint">
                Before retrying, edit your main deck or select another saved deck. The retry will use the deck marked Main.
              </p>}
              {terminal && <div className="rogue-actions">
                <button type="button" className="rogue-btn" onClick={() => void startRun()} disabled={busy} aria-busy={busy} data-testid="button-rogue-new-run">
                  {busy ? <RotateCw size={14} /> : <Swords size={14} />}{busy ? 'Starting new run…' : 'Start another run'}
                </button>
              </div>}
              {terminal && <DraftRarityOdds pool={draftRarityPool} loading={draftRarityPoolLoading} error={draftRarityPoolError} source="starting" />}
              {startRunFeedback && <div className={`rogue-feedback${startRunFeedback.error ? ' is-error' : ''}`} role={startRunFeedback.error ? 'alert' : 'status'} data-testid="feedback-rogue-start-run">{startRunFeedback.text}</div>}
            </section>

            <section id="rogue-deck-section" className="rogue-panel complex-deck-slots" data-rogue-section="deck" data-testid="panel-rogue-deck">
              <div className="rogue-panel-heading">
                <div>
                  <div className="rogue-kicker">Run-only loadout</div>
                  <div className="rogue-deck-title-row">
                    <h2>{editingDeck ? editingSavedDeck?.name ?? 'Saved deck' : savedDecks.find((deck) => deck.id === mainDeckId)?.name ?? 'Main Deck'}</h2>
                    {editingDeck && <button
                      type="button"
                      className="rogue-btn secondary small rogue-deck-title-rename"
                      onClick={() => beginRenameDeck(editingDeckId, 'editor-top')}
                      disabled={busy || terminal}
                      data-testid="button-rename-rogue-deck-editor-top"
                    ><Pencil size={13} />Rename deck</button>}
                  </div>
                  <p>Only cards obtained during this run can be placed in saved decks. The main deck is used for battles and upgrades.</p>
                </div>
                <button type="button" className="rogue-btn secondary small" onClick={() => {
                  if (editingDeck) requestUnsavedDeckAction(discardDeckDraft);
                  else openDeckEditor(mainDeckId);
                }} disabled={busy || terminal} data-testid="button-rogue-edit-deck">{editingDeck ? <X size={13} /> : <Sparkles size={13} />}{editingDeck ? 'Close editor' : 'Edit main deck'}</button>
              </div>
              {editingDeck && deckNameEditor?.kind === 'rename' && deckNameEditor.deckId === editingDeckId && deckNameEditor.placement === 'editor-top' && <RogueDeckNameForm
                id={`rogue-deck-name-${editingDeckId}-top`}
                value={deckNameEditor.value}
                onChange={(value) => setDeckNameEditor((current) => current?.kind === 'rename' && current.deckId === editingDeckId ? { ...current, value } : current)}
                onSubmit={() => void saveDeckName()}
                onCancel={() => { setDeckNameEditor(null); setSavedDeckCreateFeedback(null); }}
                busy={busy}
                submitLabel="Save name"
              />}
              {savedDeckCreateFeedback && <div
                className={`rogue-feedback${savedDeckCreateFeedback.error ? ' is-error' : ''}`}
                role={savedDeckCreateFeedback.error ? 'alert' : 'status'}
                data-testid="feedback-rogue-create-deck"
              >{savedDeckCreateFeedback.text}</div>}
              {mainDeckIssue && <div className="rogue-feedback is-error" role="alert" data-testid="error-rogue-main-deck">{mainDeckIssue}</div>}
              {!editingDeck && savedDecks.length > 0 && <div className="rogue-saved-decks" role="group" aria-label="Saved Roguelite decks" data-testid="list-rogue-saved-decks">
                {savedDecks.map((deck) => {
                  const blockReason = savedDeckBlockReasons.get(deck.id) ?? null;
                   const copyCount = uniqueRogueliteCardIds(deck.copy_ids ?? [], run?.obtained_cards ?? []).length;
                  return <div className="rogue-saved-deck-group" key={deck.id}>
                  <div className={`rogue-saved-deck${deck.id === mainDeckId ? ' is-main' : ''}`} data-testid={`row-rogue-saved-deck-${deck.id}`}>
                    <div className="rogue-saved-deck-copy"><strong>{deck.name}</strong><span>{copyCount}/16 cards · {deck.id === mainDeckId ? 'Main deck' : 'Saved deck'}</span></div>
                    <div className="rogue-saved-deck-actions">
                      <button type="button" className="rogue-btn secondary small" onClick={() => openDeckEditor(deck.id)} disabled={busy} data-testid={`button-edit-rogue-saved-deck-${deck.id}`}>Edit</button>
                      <button type="button" className="rogue-btn secondary small" onClick={() => beginRenameDeck(deck.id, 'saved-list')} disabled={busy || terminal} data-testid={`button-rename-rogue-saved-deck-${deck.id}`}>Rename</button>
                      {deck.id !== mainDeckId && <button type="button" className="rogue-btn small" onClick={() => setMainDeck(deck.id)} disabled={busy || startingBattle || Boolean(blockReason)} aria-describedby={blockReason ? `text-rogue-main-deck-reason-${deck.id}` : undefined} title={blockReason ?? undefined} data-testid={`button-set-rogue-main-deck-${deck.id}`}>Make main</button>}
                    </div>
                  </div>
                  {deck.id !== mainDeckId && blockReason && <p className="rogue-lock-note" id={`text-rogue-main-deck-reason-${deck.id}`} role="status" data-testid={`text-rogue-main-deck-reason-${deck.id}`}>{blockReason}</p>}
                  {deckNameEditor?.kind === 'rename' && deckNameEditor.deckId === deck.id && deckNameEditor.placement === 'saved-list' && <RogueDeckNameForm
                    id={`rogue-deck-name-${deck.id}`}
                    value={deckNameEditor.value}
                    onChange={(value) => setDeckNameEditor((current) => current?.kind === 'rename' && current.deckId === deck.id ? { ...current, value } : current)}
                    onSubmit={() => void saveDeckName()}
                    onCancel={() => { setDeckNameEditor(null); setSavedDeckCreateFeedback(null); }}
                    busy={busy}
                    submitLabel="Save name"
                  />}
                  </div>;
                })}
                <button
                  type="button"
                  className="rogue-btn secondary small rogue-add-saved-deck"
                  onClick={beginCreateSavedDeck}
                  disabled={busy || startingBattle || creatingSavedDeck || savedDecks.length >= 3 || displayedDeckIds.length !== maxDeckSize || currentRunDeckIssues.length > 0}
                  title={displayedDeckIds.length !== maxDeckSize || currentRunDeckIssues.length > 0 ? `Complete a legal ${maxDeckSize}-card deck with distinct cards first.` : 'Create a copy of your current deck.'}
                  data-testid="button-add-rogue-saved-deck"
                >
                  {creatingSavedDeck ? <RotateCw size={13} /> : <Plus size={13} />}
                  {creatingSavedDeck ? 'Creating deck…' : savedDecks.length >= 3 ? 'Three decks saved' : 'Add another deck'}
                </button>
                {deckNameEditor?.kind === 'create' && <RogueDeckNameForm
                  id="rogue-deck-name-new"
                  value={deckNameEditor.value}
                  onChange={(value) => setDeckNameEditor((current) => current?.kind === 'create' ? { ...current, value } : current)}
                  onSubmit={() => void saveDeckName()}
                  onCancel={() => { setDeckNameEditor(null); setSavedDeckCreateFeedback(null); }}
                  busy={busy || creatingSavedDeck}
                  submitLabel={creatingSavedDeck ? 'Creating…' : 'Create deck'}
                />}
                {savedDecks.length < 3 && (displayedDeckIds.length !== maxDeckSize || currentRunDeckIssues.length > 0) && <span className="rogue-lock-note" data-testid="text-rogue-add-deck-requirement">
                  Complete a legal {maxDeckSize}-card deck with distinct cards before adding another.
                </span>}
              </div>}
              {editingDeck ? <div ref={savedDeckEditorRef} tabIndex={-1} data-testid="panel-rogue-saved-deck-editor">
                <RogueliteDeckEditor
                  cards={run.obtained_cards}
                  cardIds={draftCardIds}
                  onCardIdsChange={setDraftCardIds}
                  onSave={saveDeck}
                  onCancel={() => requestUnsavedDeckAction(discardDeckDraft)}
                  onRenameDeck={() => beginRenameDeck(editingDeckId, 'editor-bottom')}
                  renameDeckForm={deckNameEditor?.kind === 'rename' && deckNameEditor.deckId === editingDeckId && deckNameEditor.placement === 'editor-bottom' ? <RogueDeckNameForm
                    id={`rogue-deck-name-${editingDeckId}-bottom`}
                    value={deckNameEditor.value}
                    onChange={(value) => setDeckNameEditor((current) => current?.kind === 'rename' && current.deckId === editingDeckId ? { ...current, value } : current)}
                    onSubmit={() => void saveDeckName()}
                    onCancel={() => { setDeckNameEditor(null); setSavedDeckCreateFeedback(null); }}
                    busy={busy}
                    submitLabel="Save name"
                  /> : null}
                  busy={busy}
                  battlesWon={run.battles_won}
                />
              </div> : <>
                <div className="complex-deck-section-heading">
                  <div><div className="eyebrow">Your roster</div><h2>Cards in this run</h2></div>
                  <span className="complex-deck-count" data-testid="value-rogue-deck-count">{displayedDeckIds.length}/16</span>
                </div>
                <div className="complex-deck-art-preview" role="group" aria-label="Visual preview of the 16-card Roguelite deck" data-testid="grid-rogue-deck-art">
                  {Array.from({ length: maxDeckSize }, (_, index) => {
                    const card = cardsById.get(displayedDeckIds[index] ?? '');
                    return <div
                      key={`rogue-art-${index}-${card?.id ?? 'empty'}`}
                      className={`complex-deck-art-item ${card ? 'filled' : 'empty'}`}
                      title={card ? `Slot ${index + 1}: ${card.name}` : `Empty slot ${index + 1}`}
                      data-rarity={card ? normalizeRarity(card.rarity) : undefined}
                      data-testid={`rogue-deck-art-slot-${index + 1}`}
                    >
                      {card ? <RogueCardArtPreview card={card} /> : <span aria-hidden="true">{index + 1}</span>}
                      {card && <span className="complex-deck-art-rarity"><RaritySymbol rarity={card.rarity} size={12} /></span>}
                      {card && <span className="complex-deck-art-number" aria-hidden="true">{index + 1}</span>}
                    </div>;
                  })}
                </div>
                <div className="complex-deck-rarity-counts" aria-label="Rarity counts in this run deck" data-testid="list-rogue-deck-rarity-counts">
                  {CARD_RARITIES.map((rarity) => <div className="complex-deck-rarity-count" key={rarity} data-rarity={rarity}>
                    <RaritySymbol rarity={rarity} size={17} />
                    <span>{RARITY_LABEL[rarity]}</span>
                    <b data-testid={`value-rogue-rarity-count-${rarity}`}>{deckRarityCounts[rarity] ?? 0}</b>
                  </div>)}
                </div>
                <p className="row-sub rogue-current-deck-restrictions" data-testid="text-rogue-current-deck-restrictions">
                  Current deck restrictions: {currentRarityLimit} cards per rarity, with one chosen rarity allowed one extra; at most 3 Mythical, or 4 if Mythical uses that bonus, with a different ability on each Mythical, plus 1 Golden and 1 Monochrome. One-of-one Fakimals do not count toward rarity caps.
                </p>
                {!editingDeck && !hasResumableBattle && currentRunDeckIssues.length > 0 && <p className="rogue-warning" role="alert" data-testid="text-rogue-current-deck-issue">
                  {currentRunDeckIssues[0]} Edit the main deck before starting the next battle.
                </p>}
                <div className="complex-deck-grid" data-testid="grid-rogue-deck">
                  {Array.from({ length: maxDeckSize }, (_, index) => {
                    const card = cardsById.get(displayedDeckIds[index] ?? '');
                    const abilityId = card?.run_modifier?.ability_id ?? card?.complex_ability_id;
                    const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === abilityId);
                    const cardRarity = normalizeRarity(card?.run_modifier?.rarity ?? card?.rarity);
                    const runUpgradeLabels = card ? rogueliteRunUpgradeLabels(card) : [];
                    return <article key={`rogue-slot-${index}-${card?.id ?? 'empty'}`} className={`complex-deck-slot ${card ? 'filled' : ''}`} data-rarity={card ? cardRarity : undefined} data-testid={`rogue-deck-slot-${index + 1}`}>
                      {card ? <>
                        <div className="complex-deck-slot-top">
                          <span className="complex-deck-slot-labels">
                            <span className="complex-deck-slot-number">{index + 1}</span>
                            <RaritySymbol rarity={cardRarity} size={15} />
                            <span>{RARITY_LABEL[cardRarity]}</span>
                          </span>
                        </div>
                        <strong>{card.name}</strong>
                        <div className="complex-deck-meta">{card.is_golden ? 'Golden finish · ' : card.is_monochrome ? 'Monochrome finish · ' : ''}{[...new Set([...(card.elements ?? []), ...(card.run_modifier?.elements ?? [])])].join(' · ') || 'No element'} · {card.run_modifier?.fixed_power != null ? `Modified · Fixed Power ${card.run_modifier.fixed_power}` : complexPowerPotentialLabel(cardRarity)}</div>
                        {runUpgradeLabels.length > 0 && <ul
                          className="complex-deck-run-upgrades"
                          aria-label={`Run upgrades for ${card.name}`}
                          data-testid={`list-rogue-card-run-upgrades-${card.id}`}
                        >
                          {runUpgradeLabels.map((label) => <li key={label}>{label}</li>)}
                        </ul>}
                        <div className="complex-deck-ability"><b>{ability?.name ?? 'No ability'}</b><span>{ability?.description ?? abilityId?.replaceAll('_', ' ') ?? 'This card has no ability.'}</span></div>
                      </> : <><span className="complex-empty-number">{index + 1}</span><span>Choose a card</span></>}
                    </article>;
                  })}
                </div>
              </>}
              {(displayedDeckIds.length !== maxDeckSize || currentRunDeckIssues.length > 0) && !terminal && <p className="rogue-warning">A legal 16-card deck with distinct cards is required before you can enter the next battle.</p>}
            </section>

            <section id="rogue-upgrade-section" className="rogue-panel" data-rogue-section="upgrade" data-testid="panel-rogue-upgrades">
              <div className="rogue-panel-heading"><div><div className="rogue-kicker">Run upgrades</div><h2>Shape your roster</h2><p>Upgrades apply to this run’s deck only.</p></div></div>
              {cardsToUpgrade.length
                ? <div className="rogue-section-list">{cardsToUpgrade.map((card) => {
                    const cardRarity = normalizeRarity(card.run_modifier?.rarity ?? card.rarity);
                    const abilityId = card.run_modifier?.ability_id ?? card.complex_ability_id;
                    const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === abilityId);
                    const abilityName = ability?.name ?? (abilityId ? abilityId.replaceAll('_', ' ') : 'No ability');
                    return <div className="rogue-card-mini rogue-upgrade-card" key={card.id} data-rarity={cardRarity} data-testid={`row-rogue-upgrade-card-${card.id}`}>
                      <CardArtwork card={card} compact upgradeArt />
                      <div className="rogue-card-mini-copy">
                        <div className="rogue-upgrade-card-title">
                          <strong>{card.name}</strong>
                          <span className="rogue-upgrade-card-ability">{abilityName}</span>
                        </div>
                      </div>
                      <div className="rogue-upgrade-options">
                        {(['power', 'ability', 'rarity', 'element'] as const).map((upgrade) => {
                          const details = ROGUE_UPGRADE_DETAILS[upgrade];
                          const cost = rogueliteUpgradeCost(upgrade, completedPowerUpgradePurchases);
                          const maxed = rogueUpgradeMaxed(card, upgrade);
                          return <button
                            type="button"
                            key={upgrade}
                            onClick={() => setPendingUpgrade({ cardId: card.id, upgrade })}
                            disabled={busy || terminal || maxed}
                            title={maxed ? `${details.title} is not available for this card.` : `${details.buttonLabel} · ${cost} Rogue Points`}
                            data-testid={`button-rogue-upgrade-${upgrade}-${card.id}`}
                          >
                            <RogueliteItemVisual id={upgrade} name={`${upgrade} upgrade`} kind="upgrade" compact />
                            <span className="rogue-upgrade-action-copy"><strong>{maxed ? 'Max reached' : details.buttonLabel}</strong><small>{cost} RP</small></span>
                          </button>;
                        })}
                      </div>
                    </div>;
                  })}</div>
                : <div className="rogue-empty-inline">Add cards to your run deck to see upgrade options.</div>}
            </section>
          </div>

          <aside className="rogue-side">
            {displayedRunEvent && <section className="rogue-panel rogue-event" data-testid="panel-rogue-event">
              <div className="rogue-panel-heading"><div><div className="rogue-kicker">{statusLabel(displayedRunEvent.type)} · Run event</div><h2>{displayedRunEvent.title}</h2><p>{displayedRunEvent.description}</p></div><Sparkles size={17} color="var(--rogue-copper)" /></div>
              {displayedRunEvent.cosmetic_reward && <RogueliteCosmeticReward reward={displayedRunEvent.cosmetic_reward} />}
              {displayedRunEvent.relic_reward && <RogueliteRelicReward relic={displayedRunEvent.relic_reward} />}
              {displayedRunEvent.trophy_reward && <RogueliteTrophyReward trophy={displayedRunEvent.trophy_reward} />}
              {displayedRunEventCard && <RogueliteEventCardReward
                card={displayedRunEventCard}
                ownerId={userId}
                testId="panel-rogue-event-card-reward"
              />}
              {displayedRunEventUpgradeCard && <RogueliteEventPowerUpgrade
                card={displayedRunEventUpgradeCard}
                ownerId={userId}
                testId="panel-rogue-event-power-upgrade"
              />}
              <div className="rogue-event-choices">{displayedRunEvent.choices.map((choice, index) => {
                const option = normalizedChoice(choice, index);
                return <button type="button" className="rogue-event-choice" key={`${option.key}-${index}`} onClick={() => void chooseRunEvent(option.key)} disabled={busy || terminal} aria-busy={busy} data-testid={`button-rogue-event-choice-${index}`}>
                  <span><strong>{busy && option.key === 'fight_boss' ? 'Preparing the Boss…' : option.title}</strong>{option.description && <><br />{option.description}</>}</span><ChevronRight />
                </button>;
              })}</div>
            </section>}

            <section ref={shopPanelRef} id="rogue-shop-section" className="rogue-panel rogue-shop-panel" data-rogue-section="shop" data-testid="panel-rogue-shop">
              <div className="rogue-panel-heading">
                <div><div className="rogue-kicker">The waystation</div><h2>Run shop</h2><p>Three rotating standard packs plus ability packs. The separate 16-card Draft Pack is available through Floor 5 and costs 1,000 more coins each floor. Save up to two pack offers to keep them through shop refreshes.</p></div>
                <span className="rogue-run-identity"><Coins />{run.rogue_points} RP</span>
              </div>
              {bossPreviewNeeded && <section className="rogue-boss-preview" data-testid="panel-rogue-boss-preview">
                <div className="rogue-boss-preview-heading">
                  <span className="roguelite-boss-avatar-frame" data-testid="roguelite-boss-avatar-frame">
                    <PlayerAvatar
                      name={bossPreview?.name ?? run.pending_battle?.opponent_name ?? 'Boss'}
                      imageUrl={bossAvatarUrl || null}
                      size={44}
                      decorative
                      previewable={false}
                    />
                  </span>
                  <div>
                    <div className="rogue-kicker">{bossPreviewOptional ? 'Optional Boss' : `Floor ${run.level} · Boss`}</div>
                    <h3>{bossPreviewMatches ? bossPreview?.name : run.pending_battle?.opponent_name ?? 'Upcoming Boss'}</h3>
                    {bossPreviewMatches && bossPreview && <p>{bossPreview.archetype} · {bossPreview.personality}</p>}
                  </div>
                </div>
                <div className="rogue-boss-preview-relics">
                  <strong>Boss relics</strong>
                  <p>Review these before entering. Your main deck and upgrades remain editable here.</p>
                  {bossPreviewLoading && <span className="rogue-boss-preview-status">Loading the Boss relic list…</span>}
                  {bossPreviewError && <div className="rogue-boss-preview-error" role="alert">
                    <span>Boss relics could not be loaded. Battle entry is paused until the list is available.</span>
                    <button type="button" className="rogue-btn secondary small" onClick={() => void loadBossPreview()} disabled={bossPreviewLoading} data-testid="button-retry-rogue-boss-preview"><RotateCw size={12} />Retry</button>
                  </div>}
                  {bossPreviewMatches && bossPreview && <div className="rogue-boss-preview-list">
                    {bossPreview.cursed_relics.map((relic) => <div className="rogue-boss-preview-relic" key={relic.id}>
                      <RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" cursed compact />
                      <span><b>{relic.name}</b><small>{relic.description}</small></span>
                    </div>)}
                    {!bossPreview.cursed_relics.length && <span className="rogue-boss-preview-status">This Boss has no relic effects.</span>}
                  </div>}
                </div>
              </section>}
              {shop.length
                ? <div className="rogue-section-list rogue-shop-grid">{shop.map((item) => {
                     const currency = item.currency ?? 'RP';
                     const balance = currency === 'coins' ? run.wallet_coins : run.rogue_points;
                     const affordable = balance >= item.cost;
                      const isBonusLife = item.id === 'bonus_life';
                      const unavailable = item.purchased || terminal || (isBonusLife ? run.bonus_lives >= 3 : !affordable);
                      const whyUnavailable = item.purchased
                        ? 'Already acquired'
                        : terminal
                          ? 'Run has ended'
                          : isBonusLife && run.bonus_lives >= 3
                            ? 'Life limit reached'
                            : !isBonusLife && !affordable
                              ? `Need ${item.cost - balance} more ${currency}`
                              : '';
                    return <div className="rogue-list-item rogue-shop-item" key={item.id} data-testid={`row-rogue-shop-${item.id}`}>
                      <RogueliteItemVisual id={item.id} visualId={item.visual_id} name={item.name} kind={item.kind === 'relic' ? 'relic' : 'shop'} />
                      <div className="rogue-list-item-copy"><strong>{item.name}</strong><p>{item.description}</p>
                        {item.id === 'draft_pack_16' && !terminal && <DraftRarityOdds pool={draftRarityPool} loading={draftRarityPoolLoading} error={draftRarityPoolError} source="shop" />}
                        <small>{item.kind === 'ability_pack' ? 'Ability pack' : item.kind === 'ability_mythic_pack' ? 'Mythic ability pack' : item.kind}{whyUnavailable ? ` · ${whyUnavailable}` : ''}</small></div>
                      <div className="rogue-shop-controls">
                          <div className="rogue-shop-price-wrap">
                            {isBonusLife
                              ? <><span className="rogue-price" data-testid={`value-rogue-shop-cost-${item.id}`}>100 RP</span><span className="rogue-price">10,000 coins</span></>
                              : <>
                                {item.event_discount && item.original_cost != null && !item.purchased && <del className="rogue-original-price">{item.original_cost} {currency}</del>}
                                {item.mystery_discount && item.original_cost != null && !item.purchased && <del className="rogue-original-price">{item.original_cost} {currency}</del>}
                                <span className="rogue-price" data-testid={`value-rogue-shop-cost-${item.id}`}>{item.cost} {currency}</span>
                              </>}
                            {item.event_discount && !item.purchased && <small className="rogue-discount-badge">50% off</small>}
                            {item.mystery_discount && !item.purchased && <small className="rogue-discount-badge">25% off · Mystery Merchant</small>}
                          </div>
                         <div className="rogue-shop-actions">
                           {['pack', 'ability_pack', 'ability_mythic_pack'].includes(item.kind) && <button type="button" className="rogue-btn secondary small" onClick={() => void performRpc('save_pack', { item_id: item.id })} disabled={busy || terminal || item.purchased || (!item.saved && savedPackCount >= 2)} data-testid={`button-rogue-save-pack-${item.id}`} aria-label={item.saved ? `Unsave ${item.name}` : `Save ${item.name}`}>
                             {item.saved ? <Check size={12} /> : <Bookmark size={12} />}{item.saved ? 'Saved' : 'Save'}
                           </button>}
                          {item.kind === 'relic' && <button type="button" className="rogue-btn secondary small" onClick={() => void performRpc('save_relic', { item_id: item.id })} disabled={busy || terminal} data-testid={`button-rogue-save-relic-${item.id}`}>{item.saved ? <Check size={12} /> : <Bookmark size={12} />}{item.saved ? 'Saved' : 'Save'}</button>}
                           {isBonusLife
                             ? item.purchased
                               ? <button type="button" className="rogue-btn secondary small" disabled data-testid={`button-rogue-buy-${item.id}`}><Check size={12} />Owned</button>
                               : <>
                                 <button type="button" className="rogue-btn small" onClick={() => void performRpc('buy_bonus_life', { source: 'shop', currency: 'RP' })} disabled={busy || unavailable || run.rogue_points < BONUS_LIFE_RP_COST} data-testid={`button-rogue-buy-${item.id}`}><Sparkles size={12} />100 RP</button>
                                 <button type="button" className="rogue-btn small" onClick={() => void performRpc('buy_bonus_life', { source: 'shop', currency: 'coins' })} disabled={busy || unavailable || run.wallet_coins < BONUS_LIFE_COIN_COST} data-testid={`button-rogue-buy-${item.id}-coins`}><Coins size={12} />10,000 coins</button>
                               </>
                              : <button type="button" className={`rogue-btn small${item.purchased ? ' secondary' : ''}`} onClick={() => void performRpc('buy_shop_item', {
                                item_id: item.id,
                                ...((item.id === 'mythic_pack' || item.kind === 'ability_mythic_pack' || item.kind === 'relic') ? { expected_cost: item.cost } : {}),
                              })} disabled={busy || unavailable} data-testid={`button-rogue-buy-${item.id}`}>{item.purchased ? <Check size={12} /> : !affordable ? <LockKeyhole size={12} /> : <Plus size={12} />}{item.purchased ? 'Owned' : 'Buy'}</button>}
                         </div>
                      </div>
                    </div>;
                  })}</div>
                : <div className="rogue-empty-inline">The waystation has no items right now.</div>}
              {!terminal && <div className="rogue-shop-reroll" data-testid="panel-rogue-shop-reroll">
                <div><strong>Refresh the shop</strong><span>Reroll all offers. Saved packs stay; choose one currency.</span></div>
                <div className="rogue-shop-reroll-actions">
                  <button type="button" className="rogue-btn secondary small" onClick={() => void performRpc('reroll_shop', { currency: 'coins' })} disabled={busy || run.wallet_coins < 1000} data-testid="button-rogue-reroll-coins">
                    <RotateCw size={13} />Reroll · 1,000 coins
                  </button>
                  <button type="button" className="rogue-btn secondary small" onClick={() => void performRpc('reroll_shop', { currency: 'RP' })} disabled={busy || run.rogue_points < 10} data-testid="button-rogue-reroll-rp">
                    <RotateCw size={13} />Reroll · 10 RP
                  </button>
                </div>
              </div>}
              <FakimalPackShop userId={userId} mode="roguelite" onPurchased={async () => { await loadState(true); refresh(); }} />
            </section>

            <section id="rogue-relics-section" className="rogue-panel" data-rogue-section="relics" data-testid="panel-rogue-relics">
              <div className="rogue-panel-heading"><div><div className="rogue-kicker">Persistent run loadout</div><h2>Relics</h2><p>Relics remain tied to this run.</p></div><RogueliteTreasureChestIcon size={20} style={{ color: 'var(--rogue-mint)' }} /></div>
              {run.relics.length
                ? <div className="rogue-section-list">{run.relics.map((relic) => <div className="rogue-list-item rogue-relic-item" key={relic.id} data-testid={`row-rogue-relic-${relic.id}`}>
                    <RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" cursed={relic.cursed} />
                    <div className="rogue-list-item-copy"><strong>{relic.name}{relic.cursed ? ' · Cursed' : ''}</strong><p>{relic.description}</p><small>{relic.locked ? 'Locked' : 'Active for this run'}</small></div>
                  </div>)}</div>
                : <div className="rogue-empty-inline">No relics have joined this run yet.</div>}
              <p className="rogue-lock-note">Locked relics are unavailable until the run unlocks them.</p>
            </section>

            <section className="rogue-panel rogue-leaderboard-panel" data-testid="panel-rogue-leaderboard">
              <div className="rogue-panel-heading"><div><div className="rogue-kicker">Persistent standings</div><h2>Top 100 climbs</h2><p>Highest floor reached, then highest streak, Bosses defeated and total wins.</p></div><Trophy size={18} color="var(--rogue-lime)" /></div>
              {leaderboard.length
                ? <div className="rogue-leaderboard">{leaderboard.slice(0, 100).map((entry) => <div className="rogue-leader-row" key={`${entry.position}-${entry.username}`} data-testid={`row-rogue-leaderboard-${entry.position}`}>
                    <span className="rogue-rank" data-testid={`value-rogue-leader-rank-${entry.position}`}>{String(entry.position).padStart(2, '0')}</span>
                    <span className="rogue-player" data-testid={`value-rogue-leader-name-${entry.position}`}>
                      <span className="rogue-player-name">{entry.username}</span>
                      <small className="rogue-player-streak" data-testid={`value-rogue-leader-streak-${entry.position}`}>{entry.highest_streak} Win Streak</small>
                    </span>
                    <span className="rogue-level" data-testid={`value-rogue-leader-level-${entry.position}`}>Floor {entry.highest_floor}</span>
                  </div>)}</div>
                : <div className="rogue-empty-inline" data-testid="state-rogue-empty-leaderboard">No Rogue Run climbs are ranked yet.</div>}
              <p className="rogue-leader-footer">Leaderboard values are loaded from persistent run standings.</p>
            </section>

          </aside>
        </div>
      </>}

      {feedback && <div className={`rogue-feedback${feedback.error ? ' is-error' : ''}`} role={feedback.error ? 'alert' : 'status'} data-testid="feedback-rogue-action">{feedback.text}</div>}

      {!loading && !loadError && <div className="rogue-subsections">
        {uniqueObtainedCards.length ? <section id="rogue-collection-section" className="rogue-panel" data-rogue-section="collection" data-testid="panel-rogue-obtained-cards">
          <div className="rogue-panel-heading"><div><div className="rogue-kicker">Run collection</div><h2>Cards obtained</h2><p>Cards from this mode also enter your collection. Only these can be used in the run deck.</p></div><span className="rogue-run-identity" data-testid="value-rogue-obtained-count">{obtainedCardsTotal} cards</span></div>
          <div className="rogue-obtained-grid" data-testid="grid-rogue-obtained-cards">{obtainedCardsOnPage.map((card) => {
            const abilityId = card.run_modifier?.ability_id ?? card.complex_ability_id;
            const ability = ALL_COMPLEX_ABILITIES.find((item) => item.id === abilityId);
            const cardRarity = normalizeRarity(card.run_modifier?.rarity ?? card.rarity);
            return <article className="rogue-card-mini rogue-obtained-card" key={card.id} data-testid={`row-rogue-obtained-card-${card.id}`}>
              <CardArtwork card={card} compact showRarity />
              <div className="rogue-card-mini-copy">
                <strong>{card.name}</strong>
                <span>{card.is_golden ? 'Golden finish · ' : card.is_monochrome ? 'Monochrome finish · ' : ''}{[...new Set([...(card.elements ?? []), ...(card.run_modifier?.elements ?? [])])].join(' · ') || 'No element'} · {card.run_modifier?.fixed_power != null ? `Modified · Fixed Power ${card.run_modifier.fixed_power}` : complexPowerPotentialLabel(cardRarity)}</span>
                <div className="rogue-card-mini-ability" data-testid={`text-rogue-obtained-ability-${card.id}`}>
                  <b>{ability?.name ?? (abilityId ? abilityId.replaceAll('_', ' ') : 'No ability')}</b>
                  <span>{ability?.description ?? (abilityId ? 'Ability details are unavailable.' : 'This card has no ability.')}</span>
                </div>
              </div>
              {displayedDeckIds.includes(card.id) && <span className="rogue-price">In deck</span>}
            </article>;
          })}</div>
          <div className="rogue-card-pager" aria-label="Cards obtained pages" data-testid="pager-rogue-obtained-cards">
            <button type="button" className="rogue-btn secondary small" onClick={() => setObtainedCardsPage(safeObtainedCardsPage - 1)} disabled={safeObtainedCardsPage===0} aria-label="Previous collection page">Previous</button>
            <span aria-live="polite">Page {safeObtainedCardsPage + 1} of {obtainedCardsPageCount} · Cards {obtainedCardsPageStart + 1}–{Math.min(obtainedCardsPageStart + ROGUE_COLLECTION_PAGE_SIZE, obtainedCardsTotal)} of {obtainedCardsTotal}</span>
            <button type="button" className="rogue-btn secondary small" onClick={() => setObtainedCardsPage(safeObtainedCardsPage + 1)} disabled={safeObtainedCardsPage >= obtainedCardsPageCount - 1} aria-label="Next collection page">Next</button>
          </div>
        </section> : null}
        {run && !terminal && <section className="rogue-panel rogue-run-actions-after-collection" data-testid="panel-rogue-run-actions">
          <div className="rogue-panel-heading"><div><div className="rogue-kicker">Last resort</div><h2>End this run</h2><p>Forfeiting cannot be undone.</p></div><Skull size={17} color="var(--rogue-red)" /></div>
          <button
            ref={forfeitTriggerRef}
            type="button"
            className="rogue-btn danger"
            onClick={() => setForfeitConfirmOpen(true)}
            disabled={busy}
            data-testid="button-rogue-forfeit"
          ><X size={14} />Forfeit run</button>
        </section>}
      </div>}
    </div>
    {draftOpeningData && draftOpeningVisible && <CrateOpeningDialog
      key={draftOpeningData.id}
      openings={draftOpenings}
      initialMode={draftOpeningMode}
      allowPackMode
      forcePackReveal={draftOpeningMode === 'tap'}
      forceSummaryReveal={draftOpeningMode === 'summary'}
      fastRevealOnOpen
      overlayClassName="cod-overlay-rogue-run"
      backLabel="Back to Roguelite"
      onClose={() => {
        const requestId = draftOpeningData?.request_id ?? '';
        if (requestId.startsWith(ROGUE_VICTORY_PACK_REQUEST_PREFIX)) {
          markRogueliteVictoryPackSeen(requestId);
        }
        if (requestId.startsWith(ROGUE_EVENT_PACK_REQUEST_PREFIX)) {
          markRogueliteEventPackSeen(requestId);
        }
        const queuedOpening = queuedDraftOpeningRef.current;
        if (queuedOpening) {
          queuedDraftOpeningRef.current = null;
          setDraftOpeningMode('tap');
          setDraftOpeningData(queuedOpening);
          setDraftOpeningVisible(true);
          return;
        }
        setDraftOpeningVisible(false);
        if (returnToShopAfterPackQueueRef.current) {
          returnToShopAfterPackQueueRef.current = false;
          continueToRogueliteShop(
            () => setPostBattleEventVisible(false),
            shopPanelRef.current,
            (callback) => window.requestAnimationFrame(callback),
          );
        }
      }}
    />}
    {pendingUpgrade && selectedUpgradeCard && selectedUpgradeDetails && createPortal(<div
      className="rogue-upgrade-confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setPendingUpgrade(null); }}
      data-testid="dialog-rogue-upgrade-backdrop"
    >
      <section className="rogue-upgrade-confirm" role="dialog" aria-modal="true" aria-labelledby="title-rogue-upgrade-confirm" aria-describedby="description-rogue-upgrade-confirm" data-testid="dialog-rogue-upgrade-confirm">
        <div className="rogue-upgrade-confirm-heading">
          <div><div className="rogue-kicker">Confirm run upgrade</div><h2 id="title-rogue-upgrade-confirm">{selectedUpgradeDetails.title}</h2></div>
          <button type="button" className="rogue-upgrade-confirm-close" onClick={() => setPendingUpgrade(null)} disabled={busy} aria-label="Cancel upgrade" data-testid="button-rogue-upgrade-close"><X size={18} /></button>
        </div>
        <div className="rogue-upgrade-confirm-scroll">
          <div className="rogue-upgrade-confirm-card">
            <div className="rogue-upgrade-confirm-art"><RogueCardArtPreview card={selectedUpgradeCard} /></div>
            <div className="rogue-upgrade-confirm-copy">
              <strong>{selectedUpgradeCard.name}</strong>
              <p id="description-rogue-upgrade-confirm">{selectedUpgradeDetails.description}</p>
              <div className="rogue-upgrade-confirm-cost"><span>Cost</span><b>{selectedUpgradeCost} RP</b></div>
              <div className="rogue-upgrade-confirm-balance"><span>Your balance</span><b>{run?.rogue_points ?? 0} RP</b></div>
            </div>
          </div>
          {missingUpgradePoints > 0 && <p className="rogue-upgrade-confirm-warning" role="status" data-testid="text-rogue-upgrade-insufficient-rp">You need {missingUpgradePoints} more RP to buy this upgrade.</p>}
          {feedback?.error && <p className="rogue-upgrade-confirm-error" role="alert" data-testid="error-rogue-upgrade-confirm">{feedback.text}</p>}
        </div>
        <div className="rogue-upgrade-confirm-actions">
          <button type="button" className="rogue-btn secondary" onClick={() => setPendingUpgrade(null)} disabled={busy} data-testid="button-rogue-upgrade-cancel">Cancel</button>
          <button
            type="button"
            className="rogue-btn"
            onClick={async () => {
              if (!pendingUpgrade) return;
              const completed = await performRpc('upgrade_card', {
                copy_id: pendingUpgrade.cardId,
                upgrade: pendingUpgrade.upgrade,
                expected_cost: selectedUpgradeCost,
              });
              if (completed) setPendingUpgrade(null);
            }}
            disabled={busy || missingUpgradePoints > 0}
            data-testid="button-rogue-upgrade-confirm"
          >
            {busy ? <RotateCw size={15} /> : <Check size={15} />}
            {busy ? 'Applying…' : `Confirm · ${selectedUpgradeCost} RP`}
          </button>
        </div>
      </section>
    </div>, document.body)}
    {forfeitConfirmOpen && run && createPortal(
      <div
        className="rogue-forfeit-confirm-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) {
            setForfeitConfirmOpen(false);
            window.requestAnimationFrame(() => forfeitTriggerRef.current?.focus());
          }
        }}
        data-testid="dialog-rogue-forfeit-backdrop"
      >
        <section
          ref={forfeitDialogRef}
          className="rogue-forfeit-confirm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="title-rogue-forfeit-confirm"
          aria-describedby="description-rogue-forfeit-confirm"
          data-testid="dialog-rogue-forfeit-confirm"
        >
          <div className="rogue-forfeit-confirm-heading">
            <span className="rogue-forfeit-confirm-icon" aria-hidden="true"><AlertTriangle size={21} /></span>
            <div>
              <div className="rogue-kicker">Confirm irreversible action</div>
              <h2 id="title-rogue-forfeit-confirm">Forfeit this run?</h2>
            </div>
          </div>
          <p id="description-rogue-forfeit-confirm">
            This ends your current climb and abandons any unfinished battle. Its run-only decks, upgrades, and relics will not carry into another run. Cards already added to your permanent collection and your leaderboard history remain. This cannot be undone.
          </p>
          <div className="rogue-forfeit-confirm-actions">
            <button
              ref={forfeitCancelRef}
              type="button"
              className="rogue-btn secondary"
              onClick={() => {
                setForfeitConfirmOpen(false);
                window.requestAnimationFrame(() => forfeitTriggerRef.current?.focus());
              }}
              disabled={busy}
              data-testid="button-cancel-rogue-forfeit"
            >Keep my run</button>
            <button
              type="button"
              className="rogue-btn danger"
              onClick={() => void confirmForfeitRun()}
              disabled={busy || terminal}
              data-testid="button-confirm-rogue-forfeit"
            >{busy ? <RotateCw size={15} /> : <X size={15} />}{busy ? 'Forfeiting…' : 'Yes, forfeit run'}</button>
          </div>
        </section>
      </div>,
      document.body,
    )}
    {postBattleEventVisible && run && createPortal(<div className="rogue-post-battle-event-portal">
      <div
        className="rogue-post-battle-event-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !postBattleEventNeedsChoice && !busy) closePostBattleEvent();
        }}
        data-testid="dialog-rogue-post-battle-event-backdrop"
      >
      <section
        ref={postBattleEventDialogRef}
        className="rogue-post-battle-event-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="title-rogue-post-battle-event"
        aria-describedby="description-rogue-post-battle-event"
        data-testid="dialog-rogue-post-battle-event"
      >
        <div className="rogue-post-battle-event-heading">
          <span className="rogue-post-battle-event-icon" aria-hidden="true"><Sparkles size={21} /></span>
          <div>
          <div className="rogue-kicker">{postBattleEvent ? `${statusLabel(postBattleEvent.type)} · Run event` : 'Back at the shop'}</div>
            <h2 id="title-rogue-post-battle-event">{postBattleEvent?.title ?? 'A quiet return'}</h2>
          </div>
          {!postBattleEventNeedsChoice && <button
            type="button"
            className="rogue-upgrade-confirm-close"
            onClick={continueToShop}
            disabled={busy}
            aria-label="Close event message"
            data-testid="button-close-rogue-post-battle-event"
          ><X size={18} /></button>}
        </div>
        <p id="description-rogue-post-battle-event" className="rogue-post-battle-event-description">
          {postBattleEvent?.description ?? 'Nothing eventful occurred as you returned to the Shop.'}
        </p>
        {victoryPackRevealQueuedRef.current && <p className="rogue-post-battle-event-description" role="status" data-testid="text-rogue-victory-pack-next">
          Your victory pack will open when you close this event.
        </p>}
        {postBattleEvent?.cosmetic_reward && <RogueliteCosmeticReward reward={postBattleEvent.cosmetic_reward} />}
        {postBattleEvent?.relic_reward && <RogueliteRelicReward relic={postBattleEvent.relic_reward} />}
        {postBattleEvent?.trophy_reward && <RogueliteTrophyReward trophy={postBattleEvent.trophy_reward} />}
        {postBattleEventCard && <RogueliteEventCardReward
          card={postBattleEventCard}
          ownerId={userId}
          testId="panel-rogue-post-battle-card-reward"
        />}
        {postBattleEventUpgradeCard && <RogueliteEventPowerUpgrade
          card={postBattleEventUpgradeCard}
          ownerId={userId}
          testId="panel-rogue-post-battle-power-upgrade"
        />}
        {postBattleEventNeedsChoice && postBattleEvent && <div className="rogue-event-choices" data-testid="list-rogue-post-battle-event-choices">
          {postBattleEvent.choices.map((choice, index) => {
            const option = normalizedChoice(choice, index);
            return <button
              type="button"
              className="rogue-event-choice"
              key={`${option.key}-${index}`}
              onClick={async () => {
                await chooseRunEvent(option.key);
              }}
              disabled={busy}
              aria-busy={busy}
              data-testid={`button-rogue-post-battle-event-choice-${index}`}
            >
              <span><strong>{busy && option.key === 'fight_boss' ? 'Preparing the Boss…' : option.title}</strong>{option.description && <><br />{option.description}</>}</span>
              <ChevronRight />
            </button>;
          })}
        </div>}
        {feedback?.error && <p className="rogue-upgrade-confirm-error rogue-post-battle-event-error" role="alert">{feedback.text}</p>}
        {!postBattleEventNeedsChoice && <div className="rogue-post-battle-event-actions">
          <button
            type="button"
            className="rogue-btn"
            onClick={continueToShop}
            disabled={busy}
            data-testid="button-continue-after-rogue-event"
          >Continue to shop</button>
        </div>}
      </section>
      </div>
    </div>, document.body)}
    <UnsavedDeckPrompt
      open={unsavedDeckWarningOpen}
      busy={busy}
      canSave={draftCardIds.length === maxDeckSize && draftDeckIssues.length === 0}
      error={unsavedDeckWarningError}
      onSave={() => void saveDeckAndContinue()}
      onDismiss={dismissUnsavedDeckWarning}
    />
  </main>;
}

export default ComplexRoguelitePage;
