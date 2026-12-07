import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useSearch } from 'wouter';
import { ArrowLeft, ArrowRight, Check, Clock3, Crown, Eye, FastForward, Flame, Flag, GripVertical, Info, Layers, LoaderCircle, LockKeyhole, ScrollText, Skull, Sparkles, Swords, Undo2, X } from 'lucide-react';
import { cardImageUrl, requireDb } from '@/lib/beast-db';
import { complexFirstOpenSlot, complexLaneHasPageContent, complexLanePageCount, complexLanePageSlots, complexSlotPageFor } from '@/lib/complex-mode/battlefield-layout';
import { plannedOccupiedSlots } from '@/lib/complex-mode/planned-slot-availability';
import {
  activePreviewMoveCardId,
  shouldHideMovementDestinationPreview,
  shouldHideRandomOutcomePreview,
} from '@/lib/complex-mode/preview-plan';
import { complexLaneAccent } from '@/lib/complex-mode/lane-themes';
import { compareComplexLanePower } from '@/lib/complex-mode/engine';
import { complexMatchRouteIntent, isRequestedRogueliteMatch, usesOfflineComplexBotSession } from '@/lib/complex-mode/match-route';
import { ALL_COMPLEX_ABILITIES, COMPLEX_LANE_FACTORS, COMPLEX_LANE_FACTORS_ALPHABETICAL, type ComplexLaneFactorId } from '@/lib/complex-mode/rules';
import { filterComplexModeDecks } from '@/lib/complex-mode/decks';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { PublicRoomList } from '@/components/public-rooms';
import { requestPublicLobbyJoin } from '@/lib/public-lobby-requests-db';
import type { PublicLobby } from '@/lib/public-lobbies-db';
import { SpecimenCard, type SpecimenLike } from '@/components/specimen-card';
import { ElementPills, RarityBadge, RaritySymbol } from '@/components/card-traits';
import { PlayerAvatar, usePlayerAvatars } from '@/components/player-avatar';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { RogueliteItemVisual, RogueliteTreasureChestIcon } from '@/components/roguelite-item-visual';
import { markRoguelitePostBattleEvent } from '@/lib/roguelite-post-battle-event';
import { rogueliteRewardCardImagePath } from '@/lib/roguelite-card-art';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { ComplexRevealParticles } from '@/components/complex-reveal-particles';
import { CompletionBonus } from '@/components/completion-bonus';
import { HumanMatchBonusNote } from '@/components/human-match-reward';
import { complexRevealEffectFor, newlyRevealedComplexCards, type ComplexRevealEffectKind } from '@/lib/complex-mode/reveal-effects';
import { complexBattleEffectCues } from '@/lib/complex-mode/battle-effect-cues';
import {
  complexBotDialogueForStep,
  complexBotOpeningDialogue,
  complexBotOutcomeDialogue,
  type ComplexBotDialogue,
} from '@/lib/complex-mode/bot-dialogue';
import { complexResolutionStepDelayMs, summarizeFinalTurnPowerChanges } from '@/lib/complex-mode/resolution-playback';
import { complexOutcomeCelebrationDurationMs } from '@/lib/complex-mode/outcome-celebration';
import { openingPowerStatsLabel as getOpeningPowerStatsLabel, runPowerUpgradeAmount as getRunPowerUpgradeAmount, summarizePowerChanges as getPowerChangeSummaries } from '@/lib/complex-mode/power-stat-display';
import { skipComplexMatchAnimations } from '@/lib/complex-mode/skip-complex-match-animations';
import { submittedTurnIsVisible } from '@/lib/complex-mode/submit-recovery';
import { ComplexTurnAnnouncement } from '@/components/complex-turn-announcement';
import { artworkForCardFx } from '@/lib/complex-mode/fakimal-art-preference';
import { cardEffectVariation, cardEffects } from '@/lib/card-effects';
import eggNestFallback from '@/assets/egg-nest-fallback.webp';
import {
  actionsAvailable,
  activateMythicalCatalyst,
  buildComplexBotPlan,
  commanderGrantsCurrentTurnAction,
  COMPLEX_BOT_USER_ID,
  complexCardPlayActionCost,
  getCatalystChoiceLanes,
  getComplexEcholocationSecondPlayerId,
  previewComplexTurn,
  projectComplexState,
  resolveComplexTurn,
  resolveCatalystChoice,
  validateComplexPlan,
  type ComplexGameState,
  type ComplexPowerChange,
} from '@workspace/game-engines';
import {
  completeComplexOfflineSession,
  completeComplexOfflineReveal,
  getComplexOfflineSession,
  getLatestComplexOfflineSession,
  persistComplexOfflineSession,
  prepareComplexOfflineSession,
  syncCompletedComplexMatches,
  type ComplexOfflineSession,
} from '@/lib/offline-complex-mode';
import { ComplexMatchLogDialog, type ComplexMatchLogTurn } from '@/components/complex-match-log-dialog';
import { CardArtReportButton } from '@/components/card-art-report-button';
import { RogueliteTreasureReward, type RogueliteTreasureRewardData } from '@/components/roguelite-treasure-reward';
import './complex-match.css';

type MatchCardAppearance = SpecimenLike & {
  image_url: string | null;
  variant_label?: string | null;
  fakimal_still_art_path?: string | null;
  fakimal_still_art_url?: string | null;
  fakimal_animated_art_path?: string | null;
  fakimal_animated_art_url?: string | null;
};
type MatchCard = {
  instanceId: string;
  cardId: string;
  name: string;
  rarity: string;
  category?: 'Animal' | 'Fusion' | 'Fakimal';
  elements: string[];
  abilityId: string;
  basePower: number;
  currentPower: number;
  powerRolls?: number[];
  fixedPower?: number;
  fusionBonus?: number | null;
  powerChanges?: ComplexPowerChange[];
  ownerId: string;
  lane: 'left' | 'middle' | 'right' | null;
  slot: number | null;
  revealed: boolean;
  destroyed?: boolean;
  status?: string;
  movedTurn?: number;
  moveLockedUntilTurn?: number;
  abilityActive?: boolean;
  catalystUsed?: boolean;
  isGolden?: boolean;
  isMonochrome?: boolean;
  staged?: boolean;
  submergedUntilTurn?: number | null;
  pursuitTargetLane?: 'left' | 'middle' | 'right';
  pursuitAvailableTurn?: number;
  soarAvailableTurn?: number;
  puffAwayAvailableTurn?: number;
  bigStepAvailableTurn?: number;
  windSlicerMoveCount?: number;
  autotomySourceInstanceId?: string;
  appearance?: MatchCardAppearance;
};
type PlannedPlay = { action?: 'play' | 'move'; instance_id: string; lane: 'left' | 'middle' | 'right'; slot: number; choices?: Record<string, unknown> };
type ComplexMoveMode = 'pronking' | 'pursuit' | 'soar' | 'puff_away' | 'big_step' | 'wind_slicer' | 'migration_charm' | 'wild_passage' | 'lane_breaker';
type MatchPreview = {
  board: MatchCard[];
  lane_totals: Record<string, Record<string, number>>;
  baseline_lane_totals?: Record<string, Record<string, number>>;
  effects: string[];
};
type MatchLane = { id: 'left' | 'middle' | 'right'; factor: string; unstableGroundTurn?: number; slotsByPlayer: Record<string, number> };
type ComplexResolutionStepView = {
  kind: 'stage' | 'play' | 'move' | 'turn_end';
  turn: number;
  actor_is_self: boolean | null;
  lane: PlannedPlay['lane'] | null;
  focus_card: MatchCard | null;
  board: MatchCard[];
  destroyed_cards?: { lane: PlannedPlay['lane']; slot: number; side: 'mine' | 'opponent'; animate: boolean }[];
  lanes: MatchLane[];
  self_hand: MatchCard[];
  draw_count: number;
  opponent_hand_count: number;
  opponent_draw_count: number;
  lane_totals: Record<string, Record<string, number>>;
  power_changes: { instanceId: string; lane: PlannedPlay['lane'] | null; slot: number | null; amount: number; sources: ComplexPowerChange[] }[];
  destroyed_self_card?: boolean;
  events: string[];
};
type ComplexMatchReward = {
  outcome: 'win' | 'loss' | 'draw';
  current_streak: number;
  base_streak_bonus: number;
  streak_bonus: number;
  weekend_multiplier: number;
  lane_sweep_bonus: number;
  human_match_multiplier?: number;
  human_match_coin_bonus?: number | null;
};
function complexRewardMultiplierLabel(reward: ComplexMatchReward) {
  const humanMultiplier = reward.human_match_multiplier ?? 1;
  const weekendMultiplier = reward.weekend_multiplier ?? 1;
  if (reward.human_match_coin_bonus != null) {
    return `${weekendMultiplier > 1 ? ` · normal coin rewards ${weekendMultiplier}× Double Weekend / Supporter bonus` : ''}${humanMultiplier > 1 ? ` · Account XP ${humanMultiplier * weekendMultiplier}×` : ''}`;
  }
  const factors = [
    humanMultiplier > 1 ? `${humanMultiplier}× real-player match` : null,
    weekendMultiplier > 1 ? `${weekendMultiplier}× Double Weekend` : null,
  ].filter((factor): factor is string => factor !== null);
  return factors.length
    ? ` · ${factors.join(' · ')} (${humanMultiplier * weekendMultiplier}× total)`
    : '';
}
type RogueliteRpSummary = {
  turns: {
    turn: number;
    cards_played: number;
    cards_destroyed?: number;
    lanes_won: number;
    rp: number;
    bonus_rp: number;
  }[];
  turn_rp: number;
  margin_rp: number;
  relic_rp: number;
  event_rp: number;
  total_rp: number;
  coins?: number;
  account_xp?: number;
  reward_bonus_multiplier?: number;
  card_reward?: SpecimenLike | null;
  card_reward_roll?: number | null;
  treasure_reward?: RogueliteTreasureRewardData | null;
};
type MatchView = {
  match: { id: string; code: string; status: string; host_user_id: string; guest_user_id: string | null; guest_is_bot: boolean; is_public: boolean; opponent_name?: string | null; winner_user_id: string | null; version: number; turn_deadline_at: string | null; reward?: ComplexMatchReward | null } | null;
  roguelite?: (NonNullable<ComplexGameState['roguelite']> & {
    battleId?: string | null;
    rpSummary?: RogueliteRpSummary | null;
    rpSummaryError?: boolean;
    rpSummaryCanContinue?: boolean;
    spyglassEnemyPlays?: { lane: PlannedPlay['lane']; slot: number }[];
  }) | null;
  reveal?: {
    active: boolean;
    deadline_at: string | null;
    self_ready: boolean;
    opponent_ready: boolean;
    chooser_user_id: string;
    first_reveal_user_id: string;
    power_rerolls_remaining?: number;
  };
  appearance_warning?: string;
  offline_appearances?: { instanceId: string; cardId: string; appearance: MatchCardAppearance }[];
  offline_seed?: ComplexGameState;
  preview?: MatchPreview;
  preview_effects?: string[];
  state: null | {
     phase: 'planning' | 'complete';
    turn: number;
     firstRevealPlayerId?: string;
     revealOrderChooserId?: string;
    turn_limit: number | null;
    turn_limit_conflict: boolean;
      self: {
        user_id: string;
        hand: MatchCard[];
        match_deck?: MatchCard[];
        draw_count: number;
        locked: boolean;
        can_plan: boolean;
        waiting_for_opponent: boolean;
        echolocation_opponent_plays: { lane: PlannedPlay['lane']; slot: number }[];
         pending_catalyst_choice: { source_name: string; turn: number; lanes: PlannedPlay['lane'][] } | null;
         waiting_for_catalyst: boolean;
        draft: PlannedPlay[];
        consecutive_timeouts: number;
      };
    opponent: { user_id: string; hand_count: number; draw_count: number; locked: boolean; consecutive_timeouts: number };
     lanes: MatchLane[];
    lane_totals: Record<string, Record<string, number>>;
    board: MatchCard[];
    destroyed?: MatchCard[];
    destroyed_count: number;
    events: string[];
    match_log?: ComplexMatchLogTurn[];
     unavailable_card_ids?: string[];
      unavailable_instance_ids?: string[];
      action_penalty?: number;
      action_bonus?: number;
      free_card_plays?: number;
      heavy_burden?: boolean;
     resolution_steps?: ComplexResolutionStepView[];
    winner_user_id: string | null;
    result: { winner: string | null; laneTotals: Record<string, Record<string, number>> } | null;
  };
};
type ComplexMatchAction =
  | 'create' | 'create_bot' | 'create_public' | 'join' | 'join_public' | 'current' | 'state'
  | 'appearances' | 'draft' | 'submit' | 'catalyst_choice' | 'catalyst_activate' | 'preview' | 'sync_offline'
  | 'finish_reveal' | 'reroll_power' | 'forfeit';
type ComplexMatchState = NonNullable<MatchView['state']>;
function complexNullifierTargets(
  state: ComplexMatchState,
  ownerId: string,
  laneId: PlannedPlay['lane'],
) {
  const lane = state.lanes.find((item) => item.id === laneId);
  if (!lane || lane.factor === 'vault' || lane.factor === 'no_abilities') return [];
  const visible = state.board.filter((card) =>
    card.ownerId === ownerId
    && card.lane === laneId
    && card.revealed
    && !card.destroyed
    && !card.staged
    && card.abilityActive !== false
    && card.abilityId !== 'none'
    && card.abilityId !== 'hidden'
    && !(card.abilityId === 'decoy' && card.rarity === 'mythical')
    && !card.isGolden
    && !card.isMonochrome
    && card.submergedUntilTurn !== state.turn,
  ).sort((first, second) => (first.slot ?? 99) - (second.slot ?? 99));
  const activeDecoys = visible.filter((card) => card.abilityId === 'decoy');
  return activeDecoys.length ? activeDecoys : visible;
}
type ComplexResolutionPlayback = {
  id: string;
  matchId: string;
  turn: number;
  startState: ComplexMatchState;
  finalState: ComplexMatchState;
  steps: ComplexResolutionStepView[];
  index: number;
};

function viewForOfflineSession(base: MatchView | null, session: ComplexOfflineSession, userId: string): MatchView {
  if (!session.state) return base ?? { match: null, state: null };
  const source: MatchView = base ?? {
    match: session.payload.meta.match,
    reveal: session.payload.meta.match.reveal,
    state: null,
  };
  if (!source.match) return source;
  const revealActive = Boolean(source.reveal?.active && !session.payload.meta.reveal_completed);
  const projection = projectComplexState(session.state, userId, revealActive) as unknown as NonNullable<MatchView['state']>;
  const echolocationSecondPlayerId = getComplexEcholocationSecondPlayerId(session.state);
  const hasEcholocationScout = echolocationSecondPlayerId === userId;
  const echolocationFirstRevealPlayerId = echolocationSecondPlayerId
    ? session.state.players.find((player) => player.userId !== echolocationSecondPlayerId)?.userId
    : null;
  const echolocationOpponentPlays = hasEcholocationScout
    ? buildComplexBotPlan(session.state)
      .filter((play) => (play.action ?? 'play') === 'play')
      .map(({ lane, slot }) => ({ lane, slot }))
    : [];
  const appearancesByInstance = new Map<string, MatchCardAppearance>();
  const appearancesByCard = new Map<string, MatchCardAppearance>();
  for (const saved of session.payload.meta.appearances) {
    appearancesByInstance.set(saved.instanceId, saved.appearance as MatchCardAppearance);
    if (!appearancesByCard.has(saved.cardId)) appearancesByCard.set(saved.cardId, saved.appearance as MatchCardAppearance);
  }
  for (const fresh of source.offline_appearances ?? []) {
    appearancesByInstance.set(fresh.instanceId, fresh.appearance);
    appearancesByCard.set(fresh.cardId, fresh.appearance);
  }
  for (const card of [...(source.state?.board ?? []), ...(source.state?.destroyed ?? []), ...(source.state?.self.hand ?? []), ...(source.state?.self.match_deck ?? [])]) {
    if (!card.appearance) continue;
    appearancesByInstance.set(card.instanceId, card.appearance);
    appearancesByCard.set(card.cardId, card.appearance);
  }
  const withAppearances = (card: MatchCard): MatchCard => {
    const sourceAppearance = card.cardId === 'autotomy-token' && card.autotomySourceInstanceId
      ? appearancesByInstance.get(card.autotomySourceInstanceId)
      : undefined;
    const appearance = appearancesByInstance.get(card.instanceId)
      ?? sourceAppearance
      ?? appearancesByCard.get(card.cardId);
    return {
      ...card,
      ...(card.category === 'Animal' && typeof appearance?.name === 'string' && appearance.name.trim()
        ? { name: appearance.name }
        : {}),
      appearance,
    };
  };
  const hasPendingCatalyst = Boolean(session.state.pendingCatalystChoices?.length);
  const done = !hasPendingCatalyst
    && (session.state.phase === 'complete' || session.status === 'completed' || session.status === 'synced');
  return {
    ...source,
    match: {
      ...source.match,
       status: done ? 'complete' : 'planning',
      winner_user_id: session.state.winnerUserId,
      turn_deadline_at: null,
      reward: session.status === 'synced' ? source.match.reward : null,
    },
    state: {
      ...projection,
      ...(echolocationFirstRevealPlayerId ? { firstRevealPlayerId: echolocationFirstRevealPlayerId } : {}),
      board: projection.board.map(withAppearances),
      destroyed: (projection.destroyed ?? []).map(withAppearances),
      resolution_steps: projection.resolution_steps?.map((step) => ({
        ...step,
        board: step.board.map(withAppearances),
        self_hand: step.self_hand.map(withAppearances),
        focus_card: step.focus_card ? withAppearances(step.focus_card) : null,
      })),
      self: {
        ...projection.self,
        hand: projection.self.hand.map(withAppearances),
        ...(projection.self.match_deck ? { match_deck: projection.self.match_deck.map(withAppearances) } : {}),
        locked: false,
         can_plan: !hasPendingCatalyst,
        waiting_for_opponent: false,
         waiting_for_catalyst: Boolean(session.state.pendingCatalystChoices?.length
           && session.state.pendingCatalystChoices[0]?.ownerId !== userId),
        echolocation_opponent_plays: echolocationOpponentPlays,
        draft: session.payload.draft,
        consecutive_timeouts: 0,
      },
      opponent: { ...projection.opponent, locked: hasEcholocationScout, consecutive_timeouts: 0 },
    },
    reveal: source.reveal ? { ...source.reveal, active: revealActive } : undefined,
  };
}

function offlineAppearanceRows(view: MatchView) {
  const byInstance = new Map<string, { instanceId: string; cardId: string; appearance: MatchCardAppearance }>();
  for (const row of view.offline_appearances ?? []) byInstance.set(row.instanceId, row);
  for (const card of [...(view.state?.board ?? []), ...(view.state?.destroyed ?? []), ...(view.state?.self.hand ?? []), ...(view.state?.self.match_deck ?? [])]) {
    if (card.appearance) byInstance.set(card.instanceId, { instanceId: card.instanceId, cardId: card.cardId, appearance: card.appearance });
  }
  return [...byInstance.values()];
}
function mergeOfflineAppearanceMetadata(session: ComplexOfflineSession, source: MatchView) {
  const appearanceView = viewForOfflineSession(source, session, session.userId);
  const appearances = new Map(session.payload.meta.appearances.map((row) => [row.instanceId, row]));
  for (const row of offlineAppearanceRows(appearanceView)) appearances.set(row.instanceId, row);
  return {
    ...session,
    payload: {
      ...session.payload,
      meta: { ...session.payload.meta, appearances: [...appearances.values()] },
    },
  };
}

type RevealAnimation = { instanceId: string; abilityId: string; kind: ComplexRevealEffectKind; key: string };
type SavedDeck = { id: string; name: string; card_ids: string[] };
type ComplexModeStats = {
  current_streak: number;
  best_streak: number;
  next_bonus: number;
  week_start: string;
  own_position: number | null;
  leaderboard: { position: number; user_id: string; username: string; wins: number }[];
};
const LANES: PlannedPlay['lane'][] = ['left', 'middle', 'right'];
const COMPLEX_TURN_DURATION_SECONDS = 60;
const CARD_INSPECTION_HOLD_MS = 400;
const COMPLEX_DRAFT_AUTOSAVE_DEBOUNCE_MS = 250;
const COMPLEX_CARD_EFFECTS_STORAGE_KEY = 'beast-fusion-complex-card-effects';
const COMPLEX_SKIP_FX_STORAGE_KEY = 'beast-fusion-complex-skip-fx';
function readComplexFxPreference(key: string) {
  try {
    const saved = window.localStorage.getItem(key);
    if (saved !== null) return saved !== 'off';
    return true;
  } catch {
    return true;
  }
}
type HandPointerDrag = {
  pointerId: number;
  cardId: string;
  planned: boolean;
  board?: boolean;
  startX: number;
  startY: number;
  dragging: boolean;
  scrollingHand: boolean;
  longPressed: boolean;
  holdTimer: number;
};
type LanePointerTarget = { lane: PlannedPlay['lane']; slot?: number };
const abilityFor = (id: string) => ALL_COMPLEX_ABILITIES.find((item) => item.id === id);
const abilityNameFor = (id: string) => id === 'hidden' ? 'Unrevealed' : abilityFor(id)?.name ?? 'No ability';
const isGeneratedEggCard = (card: MatchCard) => card.abilityId !== 'hidden'
  && (card.cardId === 'egg' || (card.name.trim().toLowerCase() === 'egg' && !card.appearance?.image_url && !card.appearance?.image_path));
const defaultSideForAbility = (abilityId: string): 'self' | 'opponent' =>
  abilityId === 'brooder' ? 'opponent' : 'self';
const generatedEggSpecimen = (card: MatchCard): SpecimenLike => ({
  id: card.cardId,
  name: card.name,
  element: card.elements[0] ?? 'Earth',
  secondary_element: card.elements[1] ?? null,
  tertiary_element: card.elements[2] ?? null,
  rarity: card.rarity,
  power: card.currentPower,
});
const powerChangeSourceName = (id: string) =>
  abilityFor(id)?.name
  ?? COMPLEX_LANE_FACTORS.find((factor) => factor.id === id)?.name
  ?? (id === 'play' ? 'Card reveal' : id.replaceAll('_', ' '));
const powerDiceCount = (card: MatchCard) => Math.max(1, card.powerRolls?.length ?? 1);
const powerDiceLabel = (card: MatchCard) => card.fixedPower != null ? 'Fixed Power' : `${powerDiceCount(card)}D4`;
const fusionBonusAmount = (card: MatchCard) => card.category === 'Fusion' && Number.isInteger(card.fusionBonus)
  ? card.fusionBonus!
  : 0;
const runPowerUpgradeAmount = (card: MatchCard) => getRunPowerUpgradeAmount({
  changes: card.powerChanges,
  basePower: card.basePower,
  powerRolls: card.powerRolls,
  fusionBonus: fusionBonusAmount(card),
  fixedPower: card.fixedPower,
});
const runPowerUpgradeLabel = (card: MatchCard) => {
  const amount = runPowerUpgradeAmount(card);
  return amount ? `Run Power ${amount > 0 ? '+' : ''}${amount}` : '';
};
const maximumRolledPower = (card: MatchCard) => card.fixedPower != null
  ? card.fixedPower
  : powerDiceCount(card) * 4;
const maximumPowerModifierLabel = (card: MatchCard) => [
  fusionBonusAmount(card) ? `+${fusionBonusAmount(card)} Fusion` : '',
  runPowerUpgradeAmount(card) ? `+${runPowerUpgradeAmount(card)}` : '',
].filter(Boolean).join(' ');
const openingPowerStatsLabel = (card: MatchCard) => getOpeningPowerStatsLabel({
  changes: card.powerChanges,
  basePower: card.basePower,
  powerRolls: card.powerRolls,
  fusionBonus: fusionBonusAmount(card),
  fixedPower: card.fixedPower,
  currentPower: card.currentPower,
  maximumRolledPower: maximumRolledPower(card),
});
const powerRollText = (card: MatchCard) => card.fixedPower != null
  ? String(card.fixedPower)
  : card.powerRolls?.length
    ? card.powerRolls.join('+')
    : String(card.basePower - fusionBonusAmount(card) - runPowerUpgradeAmount(card));
const powerRollTotal = (card: MatchCard) => card.fixedPower != null
  ? card.fixedPower + fusionBonusAmount(card) + runPowerUpgradeAmount(card)
  : (card.powerRolls?.reduce((total, roll) => total + roll, 0)
    ?? (card.basePower - fusionBonusAmount(card) - runPowerUpgradeAmount(card)))
    + fusionBonusAmount(card) + runPowerUpgradeAmount(card);
const powerRollDescription = (card: MatchCard) => card.fixedPower != null
  ? `Modified card · fixed at ${card.fixedPower} Power${runPowerUpgradeLabel(card) ? `, ${runPowerUpgradeLabel(card)}` : ''}`
  : `${powerDiceLabel(card)} rolled ${powerRollText(card)}${fusionBonusAmount(card) ? `, Fusion Bonus +${fusionBonusAmount(card)}` : ''}${runPowerUpgradeLabel(card) ? `, ${runPowerUpgradeLabel(card)}` : ''}`;

function MatchCardVisual({ card, onInspect, testId, revealEffect, onCardActivate, activateLabel, statusLabel, eagerArtwork = false, effectsEnabled = true, effectQuality = 'full', inspectOnHold = false, showCardNameInArt = true, showHandAbilityName = false, collectionStyle = false, reduceParticles = false }: {
  card: MatchCard;
  onInspect: (card: MatchCard) => void;
  testId: string;
  revealEffect?: RevealAnimation;
  onCardActivate?: () => void;
  activateLabel?: string;
  statusLabel?: string;
  eagerArtwork?: boolean;
  effectsEnabled?: boolean;
  effectQuality?: 'full' | 'grid';
  inspectOnHold?: boolean;
  showCardNameInArt?: boolean;
  showHandAbilityName?: boolean;
  collectionStyle?: boolean;
  reduceParticles?: boolean;
}) {
  const oneOfOneFakimal = card.category === 'Fakimal' && card.rarity === 'one_of_one';
  const appearance = artworkForCardFx(card.appearance, card.category === 'Fakimal' && effectsEnabled, oneOfOneFakimal);
  const generatedEgg = isGeneratedEggCard(card);
  const inspectionHold = useRef<{ pointerId: number; startX: number; startY: number; timer: number } | null>(null);
  const clearInspectionHold = useCallback(() => {
    if (inspectionHold.current) window.clearTimeout(inspectionHold.current.timer);
    inspectionHold.current = null;
  }, []);
  useEffect(() => clearInspectionHold, [clearInspectionHold]);
  const beginInspectionHold = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!inspectOnHold || (event.pointerType === 'mouse' && event.button !== 0)) return;
    clearInspectionHold();
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const timer = window.setTimeout(() => {
      if (inspectionHold.current?.pointerId === pointerId) onInspect(card);
    }, CARD_INSPECTION_HOLD_MS);
    inspectionHold.current = { pointerId, startX, startY, timer };
    try { event.currentTarget.setPointerCapture(pointerId); } catch {}
  };
  const moveInspectionHold = (event: ReactPointerEvent<HTMLDivElement>) => {
    const hold = inspectionHold.current;
    if (hold?.pointerId === event.pointerId && Math.hypot(event.clientX - hold.startX, event.clientY - hold.startY) >= 3) {
      clearInspectionHold();
    }
  };
  const endInspectionHold = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (inspectionHold.current?.pointerId === event.pointerId) clearInspectionHold();
  };
  const isHidden = card.abilityId === 'hidden';
  const [artUnavailable, setArtUnavailable] = useState(false);
  const [retryImageUrl, setRetryImageUrl] = useState<string | null>(null);
  const retryingPath = useRef('');
  const onArtError = useCallback(() => {
    const path = appearance?.image_path;
    const retryKey = `${card.instanceId}:${path ?? ''}`;
    if (path && retryingPath.current !== retryKey) {
      retryingPath.current = retryKey;
      void cardImageUrl(path, { refresh: true }).then((url) => {
        if (url) {
          setRetryImageUrl(url);
          setArtUnavailable(false);
        } else setArtUnavailable(true);
      }).catch(() => setArtUnavailable(true));
      return;
    }
    setArtUnavailable(true);
  }, [appearance?.image_path, card.instanceId]);
  useEffect(() => {
    retryingPath.current = '';
    setRetryImageUrl(null);
    setArtUnavailable(false);
  }, [card.instanceId, appearance?.image_url, appearance?.image_path]);
  const item: SpecimenLike | null = isHidden
    ? null
    : generatedEgg
      ? generatedEggSpecimen(card)
      : (appearance?.image_url || appearance?.image_path)
        ? { ...appearance, name: card.name, power: card.currentPower }
        : null;
  const powerDelta = card.currentPower - card.basePower;
  const powerTone = powerDelta > 0 ? 'is-power-up' : powerDelta < 0 ? 'is-power-down' : '';
  const cardTraits = item
    ? {
      ...item,
      ...(card.elements.length ? {
        element: card.elements[0],
        secondary_element: card.elements[1] ?? null,
        tertiary_element: card.elements[2] ?? null,
      } : {}),
    }
    : (!isHidden && card.elements.length ? {
      element: card.elements[0],
      secondary_element: card.elements[1] ?? null,
      tertiary_element: card.elements[2] ?? null,
    } : null);
  const isAutotomyToken = card.cardId === 'autotomy-token';
  if (collectionStyle) {
    const specimen: SpecimenLike = {
      ...(item ?? {}),
      id: item?.id ?? card.instanceId,
      owner_id: card.ownerId,
      name: card.name,
      element: card.elements[0] ?? item?.element ?? 'Earth',
      secondary_element: card.elements[1] ?? null,
      tertiary_element: card.elements[2] ?? null,
      rarity: card.rarity,
      power: card.currentPower,
      category: card.category ?? item?.category ?? 'Animal',
      complex_ability_id: card.abilityId,
    };
    return <SpecimenCard
      item={specimen}
      imageUrl={generatedEgg ? eggNestFallback : retryImageUrl ?? appearance?.image_url}
      artFit="cover"
      eagerArtwork={eagerArtwork}
      details={<div className="specimen-detail">{specimen.category} · {abilityNameFor(card.abilityId)}</div>}
      onImageError={generatedEgg ? undefined : onArtError}
      showArtworkLoadingPlaceholder
      effectsEnabled={effectsEnabled}
      forceEffectsEnabled={effectsEnabled}
      effectQuality={effectQuality}
      reduceParticles={reduceParticles}
      className={isAutotomyToken ? 'specimen-autotomy-token' : undefined}
      effectVariationSeed={card.instanceId}
      testId={testId}
    />;
  }
  const cardFxVariation = cardEffectVariation(card.instanceId);
  const abilityLabel = abilityNameFor(card.abilityId);
  const elementLabel = !isHidden && card.elements.length ? `, ${card.elements.join(', ')} elements` : '';
  const cardLabel = isHidden ? 'Hidden' : card.name;
  const compactOverlay = <div className="complex-card-art-overlay" aria-hidden="true">
    {!isHidden && showHandAbilityName && <span className="complex-card-art-ability-name" title={abilityLabel} data-testid={`text-complex-hand-ability-${card.instanceId}`}>{abilityLabel}</span>}
    {!isHidden && showCardNameInArt && <span className="complex-card-art-name" title={card.name}>{card.name}</span>}
    {cardTraits && <div className="complex-card-art-elements"><ElementPills card={cardTraits} small /></div>}
    {artUnavailable && <span className="complex-art-missing-label">Artwork unavailable</span>}
  </div>;
  return <div
    className={`complex-reveal-stage complex-card-art-only ${powerTone}${card.status === 'frozen' ? ' is-frozen' : ''}`}
    style={{
      '--complex-card-fx-hue': `${cardFxVariation.hueDegrees}deg`,
      '--complex-card-fx-saturation': `${cardFxVariation.saturationPercent}%`,
    } as CSSProperties}
    onContextMenu={(event) => event.preventDefault()}
    onDragStart={(event) => event.preventDefault()}
    onPointerDown={inspectOnHold ? beginInspectionHold : undefined}
    onPointerMove={inspectOnHold ? moveInspectionHold : undefined}
    onPointerUp={inspectOnHold ? endInspectionHold : undefined}
    onPointerCancel={inspectOnHold ? endInspectionHold : undefined}
    onLostPointerCapture={inspectOnHold ? endInspectionHold : undefined}
  >
    {item
      ? <SpecimenCard
        item={item}
        imageUrl={generatedEgg ? eggNestFallback : retryImageUrl ?? appearance?.image_url}
        metaLabel={showHandAbilityName
          ? <span className="complex-hand-ability-placeholder" aria-hidden="true" />
          : <span className={`complex-card-meta-label${isHidden ? ' is-hidden' : ''}`}>{abilityLabel}</span>}
        status={card.status === 'frozen' ? 'Frozen until match ends' : appearance?.variant_label ? `Variant · ${appearance.variant_label}` : statusLabel ?? 'Tap to inspect card'}
        artOverlay={compactOverlay}
        cornerLabel={<RarityBadge rarity={card.rarity} compact />}
        eagerArtwork={eagerArtwork}
        onImageError={generatedEgg ? undefined : onArtError}
        onClick={onCardActivate ?? (() => onInspect(card))}
        ariaLabel={activateLabel ?? `Inspect ${cardLabel}, ${powerRollDescription(card)}, ${card.currentPower} Power, ${abilityLabel}${elementLabel}`}
        showProceduralArt={false}
        showArtworkLoadingPlaceholder
        effectsEnabled={effectsEnabled}
        forceEffectsEnabled={effectsEnabled}
        effectQuality={effectQuality}
        reduceParticles={reduceParticles}
        className={isAutotomyToken ? 'specimen-autotomy-token' : undefined}
        effectVariationSeed={card.instanceId}
        testId={testId}
      />
      : <button
        type="button"
        className={`complex-card-art-fallback ${card.abilityId === 'hidden' ? 'is-hidden' : ''}`}
        onClick={onCardActivate ?? (() => onInspect(card))}
        aria-label={activateLabel ?? (isHidden ? 'Inspect hidden card' : `Inspect ${card.name}, ${powerRollDescription(card)}, ${card.currentPower} Power, ${abilityLabel}${elementLabel}`)}
        data-testid={testId}
      >
        {!isHidden && <span className="complex-fallback-rarity"><RarityBadge rarity={card.rarity} compact /></span>}
        {!isHidden && <span className="complex-fallback-power">{card.currentPower}</span>}
        <span className="complex-card-art-overlay" aria-hidden="true">
          {!isHidden && showHandAbilityName && <span className="complex-card-art-ability-name" title={abilityLabel} data-testid={`text-complex-hand-ability-${card.instanceId}`}>{abilityLabel}</span>}
          {isHidden
            ? <span className="complex-card-hidden-label">Hidden</span>
            : showCardNameInArt && <span className="complex-card-art-name" title={card.name}>{card.name}</span>}
          {cardTraits && <span className="complex-card-art-elements"><ElementPills card={cardTraits} small /></span>}
          {!isHidden && !appearance?.image_url && !appearance?.image_path && <span className="complex-art-missing-label">Artwork unavailable</span>}
        </span>
      </button>}
    {card.status === 'frozen' && <span className="complex-frozen-badge" role="status">Frozen · match end</span>}
    {revealEffect && <ComplexRevealParticles key={revealEffect.key} kind={revealEffect.kind} abilityId={revealEffect.abilityId} animationId={revealEffect.key} />}
  </div>;
}

function ComplexDestructionBurst({ testId }: { testId: string }) {
  return <span className="complex-destruction-burst" aria-hidden="true" data-testid={testId}>
    <span className="complex-destruction-skull"><Skull size={19} strokeWidth={2.6} /></span>
    {Array.from({ length: 10 }, (_, index) => <i
      key={index}
      className="complex-destruction-particle"
      style={{
        '--destruction-angle': `${index * 36 + (index % 3) * 5}deg`,
        '--destruction-distance': `${18 + (index % 3) * 6}px`,
        '--destruction-delay': `${index % 2 ? 18 : 0}ms`,
      } as CSSProperties}
    />)}
  </span>;
}

function ComplexCardDialog({ card, onClose, effectsEnabled = true }: { card: MatchCard; onClose: () => void; effectsEnabled?: boolean }) {
  const ability = card.abilityId === 'hidden' ? null : abilityFor(card.abilityId);
  const generatedEgg = isGeneratedEggCard(card);
  const appearance = card.abilityId === 'hidden' || generatedEgg
    ? null
    : artworkForCardFx(
      card.appearance,
      card.category === 'Fakimal' && effectsEnabled,
      card.category === 'Fakimal' && card.rarity === 'one_of_one',
    );
  const previewItem: SpecimenLike | null = generatedEgg
    ? generatedEggSpecimen(card)
    : appearance
      ? { ...appearance, name: card.name, power: card.currentPower }
      : null;
  const displayName = card.abilityId === 'hidden' ? 'Hidden' : card.name;
  const powerDelta = card.currentPower - card.basePower;
  const runPowerUpgrade = runPowerUpgradeAmount(card);
  const powerChangeDetails = getPowerChangeSummaries(card.powerChanges);
  const powerTone = powerDelta > 0 ? 'is-power-up' : powerDelta < 0 ? 'is-power-down' : '';
  useEffect(() => {
    const releaseScrollLock = lockPageScroll();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return <div className="complex-card-dialog-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="complex-card-dialog" role="dialog" aria-modal="true" aria-labelledby="complex-card-dialog-title" data-testid="dialog-complex-card">
      <button type="button" className="btn secondary complex-card-dialog-close" onClick={onClose} aria-label="Back to match" autoFocus data-testid="button-close-complex-card-dialog"><ArrowLeft size={15} />Back</button>
      <div className={`complex-card-dialog-preview ${powerTone}`}>
        {previewItem
          ? <SpecimenCard
            item={previewItem}
            imageUrl={generatedEgg ? eggNestFallback : appearance?.image_url}
            metaLabel={<span className={`complex-card-meta-label${card.abilityId === 'hidden' ? ' is-hidden' : ''}`}>{abilityNameFor(card.abilityId)}</span>}
            artOverlay={!generatedEgg && !appearance?.image_url ? <span className="complex-art-unavailable">Artwork unavailable</span> : undefined}
            showProceduralArt={false}
            showArtworkLoadingPlaceholder={generatedEgg || Boolean(appearance?.image_url || appearance?.image_path)}
            effectsEnabled={effectsEnabled}
            className={card.cardId === 'autotomy-token' ? 'specimen-autotomy-token' : undefined}
            effectVariationSeed={card.instanceId}
            testId="card-complex-card-dialog-preview"
          />
          : <div className={`complex-card-dialog-hidden ${card.abilityId === 'hidden' ? 'is-hidden' : ''}`}>
            <strong>{card.abilityId === 'hidden' ? 'Hidden' : card.name}</strong>
            <span>{card.abilityId === 'hidden' ? 'Its details are hidden until revealed.' : `${card.rarity} · Power ${card.currentPower}`}</span>
          </div>}
        {previewItem && !generatedEgg && card.abilityId !== 'hidden' && <CardArtReportButton
          card={previewItem}
          testId={`button-report-complex-card-art-${card.cardId}`}
        />}
        {ability
          ? <div className="complex-card-dialog-ability" data-testid="panel-complex-card-ability">
            <strong>{ability.name}</strong>
            <p>{ability.description}</p>
          </div>
          : <p className="complex-card-dialog-hidden-note" role="status">This card’s ability and identity are hidden until it is revealed.</p>}
        {card.status === 'frozen' && <p className="complex-card-dialog-frozen" role="status">Frozen until the match ends. This card cannot move, be destroyed, or gain or lose Power.</p>}
        {card.abilityId !== 'hidden' && <div className={`complex-card-power-change ${powerTone}`} data-testid="text-complex-card-power-change">
          <span>Original <b>{card.basePower}</b></span>
          <span aria-hidden="true">→</span>
          <span>Current <b>{card.currentPower}</b></span>
          <strong>{powerDelta > 0 ? `+${powerDelta} Power gained` : powerDelta < 0 ? `${powerDelta} Power lost` : 'Power unchanged'}</strong>
          {(powerChangeDetails.length > 0 || powerDelta !== 0) && <div className="complex-card-power-breakdown" data-testid="list-complex-card-power-sources">
            <span>Power changes</span>
            {powerChangeDetails.length > 0
              ? <ul>{powerChangeDetails.map((detail) => <li key={`${detail.sourceId}-${detail.direction}-${detail.hoardMultiplier ?? 1}`}>
                <b className={detail.direction === 'up' ? 'is-up' : 'is-down'}>{detail.amount > 0 ? `+${detail.amount}` : detail.amount}</b>
                {' '}from {powerChangeSourceName(detail.sourceId)}
                {detail.hoardMultiplier && detail.hoardMultiplier > 1 && <em className="complex-hoard-multiplier">Hoard {detail.hoardMultiplier}×</em>}
              </li>)}</ul>
              : <small>Source details are unavailable for this saved match.</small>}
          </div>}
        </div>}
      </div>
      <div className="complex-card-dialog-copy">
        <div className="eyebrow">Complex Mode card</div>
         <h2 id="complex-card-dialog-title">{displayName}</h2>
         {card.abilityId !== 'hidden' && <>
              <p className="complex-card-dialog-stats">{appearance?.category ?? 'Card'} · {card.rarity} · {card.fixedPower != null
                ? `Modified · fixed Power ${card.fixedPower}${runPowerUpgradeLabel(card) ? ` · ${runPowerUpgradeLabel(card)}` : ''} · Current ${card.currentPower}`
                : `${powerDiceLabel(card)} roll (${powerRollText(card)})${fusionBonusAmount(card) ? ` · Fusion Bonus +${fusionBonusAmount(card)}` : ''} · Power ${powerRollTotal(card)} (Max ${maximumRolledPower(card)}${maximumPowerModifierLabel(card) ? ` ${maximumPowerModifierLabel(card)}` : ''}) · Current ${card.currentPower}`}{card.elements.length ? ` · ${card.elements.join(' · ')}` : ''}</p>
             {runPowerUpgrade > 0 && <div className="complex-card-run-upgrade" data-testid="text-complex-card-run-power-upgrade">
               <span>Rogue Run power upgrades</span>
               <strong>+{runPowerUpgrade} Power upgrades</strong>
             </div>}
          <p className="complex-card-dialog-cost">{card.abilityId === 'agile' ? 'Play action cost: Free.' : 'Turn action cost: 1 action, or 2 on Heavyweight Lane unless this card has Phase.'}</p>
         </>}
      </div>
    </section>
  </div>;
}

function ComplexRevealAbilityDialog({ ability, onClose }: {
  ability: { name: string; description: string };
  onClose: () => void;
}) {
  useEffect(() => {
    const releaseScrollLock = lockPageScroll();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return createPortal(<div className="complex-roll-ability-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="complex-roll-ability-dialog" role="dialog" aria-modal="true" aria-labelledby="complex-roll-ability-title" data-testid="dialog-complex-roll-ability">
      <button type="button" className="complex-card-dialog-close" onClick={onClose} aria-label="Close ability details" autoFocus data-testid="button-close-complex-roll-ability"><X size={18} /></button>
      <div className="eyebrow">Card ability</div>
      <h2 id="complex-roll-ability-title">{ability.name}</h2>
      <p>{ability.description}</p>
    </section>
  </div>, document.body);
}

function DestroyedCardsDialog({ ownCards, opponentCards, onClose, onInspect, effectsEnabled }: {
  ownCards: MatchCard[];
  opponentCards: MatchCard[];
  onClose: () => void;
  onInspect: (card: MatchCard) => void;
  effectsEnabled: boolean;
}) {
  useEffect(() => {
    const releaseScrollLock = lockPageScroll();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const renderGroup = (title: string, cards: MatchCard[], owner: 'mine' | 'opponent') => <section className={`complex-destroyed-group is-${owner}`} aria-label={title}>
    <header><h3>{title}</h3><span>{cards.length}</span></header>
    {cards.length
      ? <div className="complex-destroyed-grid">
          {cards.map((card) => <article className="complex-destroyed-card" key={card.instanceId} data-testid={`destroyed-card-${owner}-${card.instanceId}`}>
            <MatchCardVisual card={card} onInspect={onInspect} eagerArtwork showCardNameInArt effectsEnabled={effectsEnabled} testId={`button-inspect-destroyed-${owner}-${card.instanceId}`} />
          </article>)}
        </div>
      : <p className="complex-destroyed-empty">No cards destroyed.</p>}
  </section>;

  return createPortal(<div className="complex-destroyed-backdrop" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="complex-destroyed-dialog" role="dialog" aria-modal="true" aria-labelledby="complex-destroyed-title" data-testid="dialog-complex-destroyed-cards">
      <button type="button" className="btn secondary complex-destroyed-close" onClick={onClose} aria-label="Back to match" autoFocus data-testid="button-close-destroyed-cards"><ArrowLeft size={15} />Back</button>
      <div className="complex-destroyed-heading">
        <span className="complex-destroyed-heading-icon" aria-hidden="true"><Layers size={28} /><Skull size={15} /></span>
        <div><span className="eyebrow">This match</span><h2 id="complex-destroyed-title">Destroyed cards</h2></div>
      </div>
      <div className="complex-destroyed-groups">
        {renderGroup('Your destroyed cards', ownCards, 'mine')}
        {renderGroup('Opponent’s destroyed cards', opponentCards, 'opponent')}
      </div>
    </section>
  </div>, document.body);
}

function RogueliteRpSummaryDialog({
  summary,
  loadError,
  canContinueWithoutSummary,
  won,
  battleId,
  onRetry,
  onCardReward,
}: {
  summary: RogueliteRpSummary | null;
  loadError: boolean;
  canContinueWithoutSummary: boolean;
  won: boolean;
  battleId: string | null;
  onRetry: () => Promise<boolean>;
  onCardReward: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const refreshedRewardId = useRef<string | null>(null);
  const [retryingSummary, setRetryingSummary] = useState(false);
  const [retrySummaryMessage, setRetrySummaryMessage] = useState('');
  const cardRewardId = summary?.card_reward?.id ?? null;
  const cardReward = summary?.card_reward
    ? {
        ...summary.card_reward,
        image_path: rogueliteRewardCardImagePath(
          summary.card_reward.image_path,
          summary.card_reward.shared_image_path,
        ),
      }
    : null;
  useEffect(() => {
    const releaseScrollLock = lockPageScroll();
    const focusables = () => dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ) ?? [];
    const first = focusables()[0];
    if (dialogRef.current) dialogRef.current.scrollTop = 0;
    first?.focus({ preventScroll: true });
    if (dialogRef.current) dialogRef.current.scrollTop = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === firstItem || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && (document.activeElement === lastItem || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [summary, loadError]);
  useEffect(() => {
    if (!cardRewardId || refreshedRewardId.current === cardRewardId) return;
    refreshedRewardId.current = cardRewardId;
    onCardReward();
  }, [cardRewardId, onCardReward]);
  const retrySummary = async () => {
    if (retryingSummary) return;
    setRetryingSummary(true);
    setRetrySummaryMessage('');
    try {
      const loaded = await onRetry();
      if (!loaded) setRetrySummaryMessage('The breakdown is still unavailable. Your run is safe; try again.');
    } catch {
      setRetrySummaryMessage('We could not retry the summary. Your run is safe; try again.');
    } finally {
      setRetryingSummary(false);
    }
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="complex-roguelite-rp-backdrop" data-testid="dialog-roguelite-rp-summary-backdrop">
      <section
        ref={dialogRef}
        className="complex-roguelite-rp-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="complex-roguelite-rp-title"
        data-testid="dialog-roguelite-rp-summary"
      >
        <div className="complex-roguelite-rp-heading">
          <span className="complex-roguelite-rp-icon" aria-hidden="true"><Sparkles size={24} /></span>
          <div>
            <span className="eyebrow">{won ? 'Victory' : 'Battle complete'}</span>
            <h2 id="complex-roguelite-rp-title">Rogue Points earned</h2>
          </div>
        </div>
        <p className="complex-roguelite-rp-intro">
          {summary
            ? 'These points have been added to your run. Review the battle and event rewards before continuing.'
            : canContinueWithoutSummary
              ? 'Your battle rewards are saved. You can continue to your run even though the breakdown is unavailable.'
              : 'Your run is safe. We’re trying to load the reward breakdown.'}
        </p>
        {summary ? <>
          <div className="complex-roguelite-rp-total" data-testid="text-roguelite-rp-total">
            <span>Total RP earned this battle</span>
            <strong aria-label={`${summary.total_rp} total Rogue Points earned`}>+{summary.total_rp} RP</strong>
          </div>
          {summary.turns.length > 0 && <section className="complex-roguelite-rp-section" aria-label="Turn reward details">
            <h3>Battle turns <span>+{summary.turn_rp} RP</span></h3>
            <ul className="complex-roguelite-rp-turns">
              {summary.turns.map((turn) => <li key={turn.turn}>
                <div>
                  <strong>Turn {turn.turn}</strong>
                  <span>{turn.cards_played} card{turn.cards_played === 1 ? '' : 's'} played · {turn.lanes_won} lane{turn.lanes_won === 1 ? '' : 's'} won{turn.cards_destroyed ? ` · ${turn.cards_destroyed} card${turn.cards_destroyed === 1 ? '' : 's'} destroyed` : ''}</span>
                  {turn.bonus_rp > 0 && <small>Turn bonus: +{turn.bonus_rp} RP</small>}
                </div>
                <b>+{turn.rp} RP</b>
              </li>)}
            </ul>
          </section>}
          <section className="complex-roguelite-rp-section" aria-label="Other Rogue Point rewards">
            <h3>Other rewards</h3>
            <ul className="complex-roguelite-rp-categories">
              <li><span>Match-lead bonus</span><b>+{summary.margin_rp} RP</b></li>
              <li><span>Victory relic bonus</span><b>+{summary.relic_rp} RP</b></li>
              <li><span>Post-battle event</span><b>+{summary.event_rp} RP</b></li>
            </ul>
            {summary.total_rp === 0 && <p className="complex-roguelite-rp-zero">No Rogue Points were earned in this battle.</p>}
          </section>
          <section className="complex-roguelite-rp-section" aria-label="Coin and account XP rewards" data-testid="panel-roguelite-battle-rewards">
            <h3>Battle rewards</h3>
            <ul className="complex-roguelite-rp-categories">
              <li><span>Coins</span><b data-testid="value-roguelite-battle-coins">+{(summary.coins ?? 0).toLocaleString()} coins</b></li>
              <li><span>Account XP</span><b data-testid="value-roguelite-battle-account-xp">+{(summary.account_xp ?? 0).toLocaleString()} XP</b></li>
            </ul>
            {(summary.reward_bonus_multiplier ?? 1) > 1 && <p data-testid="text-roguelite-battle-reward-bonus">
              {summary.reward_bonus_multiplier}× Double Weekend / Supporter bonus applied.
            </p>}
          </section>
          {summary.treasure_reward && <section className="complex-roguelite-rp-section" aria-label="Treasure reward" data-testid="panel-roguelite-treasure-reward">
            <h3>Bonus treasure</h3>
            <RogueliteTreasureReward reward={summary.treasure_reward} testId="card-roguelite-treasure-reward" />
          </section>}
          {cardReward && <section className="complex-roguelite-rp-section" aria-label="Random victory card reward" data-testid="panel-roguelite-win-card-reward">
            <h3>Random card reward <span>Added to your run and collection</span></h3>
            <RewardCardPreview
              item={cardReward}
              className="reward-card-preview-trigger--stacked complex-roguelite-win-card-preview"
              testId="button-roguelite-win-card-preview"
              showComplexAbilityFooter
            >
              <SpecimenCard item={cardReward} status="Won in Roguelite" testId="roguelite-win-card-art" />
              <span className="complex-roguelite-win-card-copy">
                <strong>{cardReward.name}</strong>
                <small>Won in this battle · added to your Roguelite roster and Collection</small>
              </span>
            </RewardCardPreview>
          </section>}
          <Link
            href="/complex-roguelite"
            className="btn complex-roguelite-rp-continue"
            onClick={() => markRoguelitePostBattleEvent(battleId)}
            data-testid="button-continue-after-roguelite-rp-summary"
          >Continue</Link>
        </> : loadError
          ? <div className="complex-roguelite-rp-error" role="alert">
            <p>{canContinueWithoutSummary
              ? 'Your battle rewards are saved, but we could not load the breakdown. You can continue or retry.'
              : 'We couldn’t load the Rogue Point breakdown. Your run is safe; retry to load the summary.'}</p>
            {retrySummaryMessage && <p className="complex-roguelite-rp-retry-message" role="status" data-testid="text-roguelite-rp-retry-status">{retrySummaryMessage}</p>}
            {canContinueWithoutSummary && <Link
              href="/complex-roguelite"
              className="btn complex-roguelite-rp-continue"
              onClick={() => markRoguelitePostBattleEvent(battleId)}
              data-testid="button-continue-without-roguelite-rp-summary"
            >Continue to run</Link>}
            <button type="button" className="btn complex-roguelite-rp-continue" onClick={() => void retrySummary()} disabled={retryingSummary} aria-busy={retryingSummary} data-testid="button-retry-roguelite-rp-summary">
              {retryingSummary ? <><LoaderCircle size={17} className="complex-roll-spinner" /> Retrying summary…</> : 'Retry summary'}
            </button>
          </div>
          : <p className="complex-roguelite-rp-loading" role="status"><LoaderCircle size={18} className="complex-roll-spinner" /> Loading your reward details…</p>}
      </section>
    </div>,
    document.body,
  );
}

function TransientMatchNotice({
  className,
  message,
  testId,
  role = 'status',
  durationMs = 6000,
  onDismiss,
  children,
}: {
  className: string;
  message: string;
  testId: string;
  role?: 'status' | 'alert';
  durationMs?: number;
  onDismiss?: () => void;
  children?: ReactNode;
}) {
  const [visible, setVisible] = useState(true);
  const dismiss = useCallback(() => {
    setVisible(false);
    onDismiss?.();
  }, [onDismiss]);

  useEffect(() => {
    setVisible(true);
    if (durationMs <= 0) return;
    const timer = window.setTimeout(dismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [dismiss, durationMs, message]);

  if (!visible) return null;
  return <div
    className={`${className} complex-dismissible-notice`}
    role={role}
    aria-live={role === 'alert' ? 'assertive' : 'polite'}
    data-testid={testId}
  >
    <span className="complex-dismissible-notice-copy">{message}</span>
    {children && <div className="complex-dismissible-notice-actions">{children}</div>}
    <button type="button" className="complex-dismissible-notice-dismiss" onClick={dismiss} aria-label="Dismiss message">
      <X size={14} aria-hidden="true" />
    </button>
  </div>;
}

function ComplexBattleHandMeter({ handRef, measureKey, setControlActive }: {
  handRef: { current: HTMLDivElement | null };
  measureKey: string;
  setControlActive: (active: boolean) => void;
}) {
  const [handScroll, setHandScroll] = useState({ position: 0, visible: 1, overflow: false });
  const measureFrame = useRef<number | null>(null);
  const measure = useCallback(() => {
    if (measureFrame.current !== null) return;
    measureFrame.current = window.requestAnimationFrame(() => {
      measureFrame.current = null;
      const node = handRef.current;
      if (!node) return;
      const max = Math.max(0, node.scrollWidth - node.clientWidth);
      const overflow = max > 1;
      const position = overflow ? Math.round(Math.max(0, Math.min(1, node.scrollLeft / max)) * 1000) : 0;
      const visible = overflow ? Math.round((node.clientWidth / node.scrollWidth) * 1000) / 1000 : 1;
      setHandScroll((current) => current.position === position
        && current.visible === visible
        && current.overflow === overflow
        ? current
        : { position, visible, overflow });
    });
  }, [handRef]);

  useLayoutEffect(() => {
    const node = handRef.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    Array.from(node.children).forEach((card) => observer.observe(card));
    node.addEventListener('scroll', measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', measure);
      if (measureFrame.current !== null) {
        window.cancelAnimationFrame(measureFrame.current);
        measureFrame.current = null;
      }
    };
  }, [handRef, measure, measureKey]);

  return <div className="complex-battle-hand-meter" data-testid="complex-battle-hand-meter">
    <input
      type="range"
      min={0}
      max={1000}
      step={1}
      value={handScroll.position}
      disabled={!handScroll.overflow}
      aria-label="Scroll through your hand"
      aria-valuetext={handScroll.overflow ? `${Math.round(handScroll.position / 10)}% through your hand` : 'All cards visible'}
      data-testid="slider-complex-battle-hand"
      style={{ '--complex-hand-thumb': `${Math.max(7, handScroll.visible * 100)}%` } as CSSProperties}
      onFocus={() => setControlActive(true)}
      onBlur={() => setControlActive(false)}
      onPointerDown={() => setControlActive(true)}
      onPointerUp={() => setControlActive(false)}
      onPointerCancel={() => setControlActive(false)}
      onChange={(event) => {
        const hand = handRef.current;
        if (!hand) return;
        hand.scrollLeft = (hand.scrollWidth - hand.clientWidth) * Number(event.currentTarget.value) / 1000;
        measure();
      }}
    />
  </div>;
}

export function ComplexMatchPage({ userId, notify, refresh }: { userId: string; notify: (text: string, tone?: 'error' | 'success') => void; refresh: () => void }) {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const routeIntent = useMemo(() => complexMatchRouteIntent(search), [search]);
  const requestedMatchId = routeIntent.matchId;
  const expectsRoguelite = routeIntent.expectsRoguelite;
  const [decks, setDecks] = useState<SavedDeck[]>([]);
  const [deckId, setDeckId] = useState('');
  const [match, setMatch] = useState<MatchView | null>(null);
  const [rogueliteOpponentAvatarUrl, setRogueliteOpponentAvatarUrl] = useState<string | null>(null);
  const [resolutionPlayback, setResolutionPlayback] = useState<ComplexResolutionPlayback | null>(null);
  const [botDialogue, setBotDialogue] = useState<ComplexBotDialogue | null>(null);
  const [complexStats, setComplexStats] = useState<ComplexModeStats | null>(null);
  const [statsError, setStatsError] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [plan, setPlan] = useState<PlannedPlay[]>([]);
  const [chosenCard, setChosenCard] = useState('');
  const [chosenLane, setChosenLane] = useState<PlannedPlay['lane']>('left');
  const [chosenSlot, setChosenSlot] = useState(0);
  const [chosenSide, setChosenSide] = useState<'self' | 'opponent'>('self');
  const [pendingEcoBuilderPlay, setPendingEcoBuilderPlay] = useState<{ cardId: string; lane: PlannedPlay['lane']; slot: number } | null>(null);
  const [ecoBuilderSearch, setEcoBuilderSearch] = useState('');
  const [chosenNullifierTargetId, setChosenNullifierTargetId] = useState('');
  const [nullifierTargetPending, setNullifierTargetPending] = useState(false);
  const [chosenMover, setChosenMover] = useState('');
  const [chosenSoarSource, setChosenSoarSource] = useState('');
  const [moveMode, setMoveMode] = useState<ComplexMoveMode>('pronking');
  const [moveLane, setMoveLane] = useState<PlannedPlay['lane']>('middle');
  const [moveSlot, setMoveSlot] = useState(0);
  const [draggingCard, setDraggingCard] = useState('');
  const [draggingPlannedCardId, setDraggingPlannedCardId] = useState('');
  const [draggingBoardCardId, setDraggingBoardCardId] = useState('');
  const [movingPlannedCardId, setMovingPlannedCardId] = useState('');
  const [hoveredLane, setHoveredLane] = useState<PlannedPlay['lane'] | null>(null);
  const [handDropTarget, setHandDropTarget] = useState(false);
  const [handScrollControlActive, setHandScrollControlActive] = useState(false);
  const [rollRevealPage, setRollRevealPage] = useState(0);
  const [selectedRollAbility, setSelectedRollAbility] = useState<{ name: string; description: string } | null>(null);
  const [revealOrderChoice, setRevealOrderChoice] = useState<'first' | 'second'>('first');
  const [showRogueliteRelics, setShowRogueliteRelics] = useState(false);
  const [showBlockedRelicNotice, setShowBlockedRelicNotice] = useState(false);
  const [dismissedLaneLockNoticeKey, setDismissedLaneLockNoticeKey] = useState('');
  const [settledRevealCoinKey, setSettledRevealCoinKey] = useState('');
  const [expandedLaneFactors, setExpandedLaneFactors] = useState<Set<PlannedPlay['lane']>>(() => new Set());
  const [preview, setPreview] = useState<MatchPreview | null>(null);
  const [offlineSession, setOfflineSession] = useState<ComplexOfflineSession | null>(null);
  const [offlineSyncError, setOfflineSyncError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState('');
  const [inspectedCard, setInspectedCard] = useState<MatchCard | null>(null);
  const [selectedBoardCardId, setSelectedBoardCardId] = useState('');
  const [selectedCatalystCardId, setSelectedCatalystCardId] = useState('');
  const [showDestroyedCards, setShowDestroyedCards] = useState(false);
  const [showMatchLog, setShowMatchLog] = useState(false);
  const closeMatchLog = useCallback(() => setShowMatchLog(false), []);
  const dismissPageError = useCallback(() => setPageError(''), []);
  const [revealEffects, setRevealEffects] = useState<RevealAnimation[]>([]);
  const [cardEffectsEnabled, setCardEffectsEnabled] = useState(() => readComplexFxPreference(COMPLEX_CARD_EFFECTS_STORAGE_KEY));
  const [skipAllFxEnabled, setSkipAllFxEnabled] = useState(() => readComplexFxPreference(COMPLEX_SKIP_FX_STORAGE_KEY));
  const skipAllFxRef = useRef(skipAllFxEnabled);
  const visualFieldEffectsEnabled = !skipAllFxEnabled;
  const visualCardEffectsEnabled = cardEffectsEnabled;
  const [confirmEndTurn, setConfirmEndTurn] = useState(false);
  const [outcomeCelebration, setOutcomeCelebration] = useState<'victory' | 'defeat' | null>(null);
  const [outcomeAnimationFinishedMatchId, setOutcomeAnimationFinishedMatchId] = useState<string | null>(null);
  const [rogueliteSummaryOpenedMatchId, setRogueliteSummaryOpenedMatchId] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const blockerNoticePointer = useRef<{ x: number; y: number } | null>(null);
  const [laneSlotPages, setLaneSlotPages] = useState<Record<PlannedPlay['lane'], number>>({ left: 0, middle: 0, right: 0 });
  const finalBoardRef = useRef<HTMLDivElement>(null);
  const closeInspectedCard = useCallback(() => setInspectedCard(null), []);
  const inspectOwnCard = (card: MatchCard) => {
    setSelectedBoardCardId('');
    setInspectedCard(card);
  };
  const currentMatch = useRef<MatchView | null>(null);
  const offlineSessionRef = useRef<ComplexOfflineSession | null>(null);
  const handPointerDrag = useRef<HandPointerDrag | null>(null);
  const lastHandDropTarget = useRef<{ pointerId: number; target: LanePointerTarget } | null>(null);
  const battleHandRef = useRef<HTMLDivElement>(null);
  const handScrollFxResumeTimer = useRef<number | null>(null);
  const closeRollAbilityDetails = useCallback(() => setSelectedRollAbility(null), []);
  const finalizeHandPointerDragRef = useRef<(pointerId: number, clientX: number, clientY: number, cancelled: boolean) => void>(() => {});
  const dragPreviewElement = useRef<HTMLDivElement | null>(null);
  const dragPreviewPosition = useRef({ x: 0, y: 0 });
  const pendingDragPreviewPosition = useRef({ x: 0, y: 0 });
  const dragPreviewFrame = useRef<number | null>(null);
  const suppressHandCardClick = useRef('');
  const suppressPlannedCardClick = useRef('');
  const suppressBoardCardClick = useRef('');
  const capturedBoardCardClick = useRef('');
  useEffect(() => () => {
    if (handScrollFxResumeTimer.current !== null) window.clearTimeout(handScrollFxResumeTimer.current);
    if (botDialogueTimer.current !== null) window.clearTimeout(botDialogueTimer.current);
  }, []);
  const updateDragPreviewPosition = useCallback((clientX: number, clientY: number) => {
    const width = Math.max(86, Math.min(112, window.innerWidth * 0.23));
    const height = 31 + 4 + Math.max(118, Math.min(154, window.innerHeight * 0.18));
    const x = Math.max(6, Math.min(clientX - width / 2, window.innerWidth - width - 6));
    const y = Math.max(8, Math.min(clientY - height - 16, window.innerHeight - height - 8));
    dragPreviewPosition.current = { x, y };
    pendingDragPreviewPosition.current = { x, y };
    if (dragPreviewFrame.current !== null) return;
    dragPreviewFrame.current = window.requestAnimationFrame(() => {
      dragPreviewFrame.current = null;
      const element = dragPreviewElement.current;
      const position = pendingDragPreviewPosition.current;
      if (element) element.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
    });
  }, []);
  const offlineSyncPromise = useRef<Promise<boolean> | null>(null);
  const previewRequest = useRef(0);
  const revealTimers = useRef(new Set<number>());
  const resolutionPlaybackTimer = useRef<number | null>(null);
  const resolutionPlaybackSequence = useRef(0);
  const revealFinishInFlight = useRef(false);
  const processedRevealDeadline = useRef('');
  const draftSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const draftSaveTimer = useRef<number | null>(null);
  const loadedDraftKey = useRef('');
  const processedDeadline = useRef('');
  const refreshedMatchId = useRef<string | null>(null);
  const botDialogueTimer = useRef<number | null>(null);
  const botDialogueMatchId = useRef<string | null>(null);
  const botDialogueOutcomeMatchId = useRef<string | null>(null);
  const processedBotDialogueSteps = useRef(new Set<string>());
  const showBotDialogue = useCallback((dialogue: ComplexBotDialogue) => {
    if (botDialogueTimer.current !== null) window.clearTimeout(botDialogueTimer.current);
    setBotDialogue(dialogue);
    botDialogueTimer.current = window.setTimeout(() => {
      setBotDialogue(null);
      botDialogueTimer.current = null;
    }, 3200);
  }, []);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const applyMatch = useCallback((next: MatchView) => {
    const previous = currentMatch.current;
    if (botDialogueMatchId.current && botDialogueMatchId.current !== next.match?.id) {
      botDialogueMatchId.current = null;
      botDialogueOutcomeMatchId.current = null;
      processedBotDialogueSteps.current.clear();
      if (botDialogueTimer.current !== null) window.clearTimeout(botDialogueTimer.current);
      botDialogueTimer.current = null;
      setBotDialogue(null);
    }
    if (previous?.match?.id && previous.match.id !== next.match?.id) {
      for (const timer of revealTimers.current) window.clearTimeout(timer);
      revealTimers.current.clear();
      setRevealEffects([]);
      if (resolutionPlaybackTimer.current !== null) window.clearTimeout(resolutionPlaybackTimer.current);
      resolutionPlaybackTimer.current = null;
      setResolutionPlayback(null);
    }
    if (previous?.match && next.match
      && previous.match.id === next.match.id
      && previous.match.version > next.match.version) {
      return;
    }

    const newlyRevealed = previous && previous.match && next.match
      && previous.match.id === next.match.id && previous.state && next.state
      ? newlyRevealedComplexCards(previous.state.board, next.state.board)
      : [];
    if (newlyRevealed.length) {
      setSelectedBoardCardId(newlyRevealed[newlyRevealed.length - 1]!.instanceId);
    }
    const startsResolutionPlayback = Boolean(
      previous?.match?.id
      && previous.match.id === next.match?.id
      && previous.state
      && next.state
      && previous.state.phase === 'planning'
      && (next.state.turn > previous.state.turn || next.state.phase === 'complete')
      && next.state.resolution_steps?.length,
    );
    const animations: RevealAnimation[] = newlyRevealed.filter(card => card.abilityActive !== false
      && !next.state?.lanes.some(lane => lane.id === card.lane && ['no_abilities', 'dead_zone'].includes(lane.factor))).flatMap((card) => {
      const kind = complexRevealEffectFor(card.abilityId);
      return kind ? [{
        instanceId: card.instanceId,
        abilityId: card.abilityId,
        kind,
        key: `${next.match?.id ?? 'match'}-${card.instanceId}-${next.match?.version ?? 0}`,
      }] : [];
    });
    if (animations.length && !startsResolutionPlayback && !skipAllFxRef.current) {
      const keys = new Set(animations.map((animation) => animation.key));
      setRevealEffects((current) => [...current.filter((animation) => !keys.has(animation.key)), ...animations]);
      const timer = window.setTimeout(() => {
        setRevealEffects((current) => current.filter((animation) => !keys.has(animation.key)));
        revealTimers.current.delete(timer);
      }, 1250);
      revealTimers.current.add(timer);
    }

    const nextWithRevealDeck = previous
      && previous.match?.id === next.match?.id
      && next.reveal?.active && !next.reveal.self_ready
      && !next.state?.self.match_deck && previous.state?.self.match_deck
      ? { ...next, state: { ...next.state!, self: { ...next.state!.self, match_deck: previous.state.self.match_deck } } }
      : next;
    if (startsResolutionPlayback && previous?.state && nextWithRevealDeck.state && nextWithRevealDeck.match?.id) {
      setPlan([]);
      setChosenCard('');
      setChosenNullifierTargetId('');
      setNullifierTargetPending(false);
      setChosenMover('');
      setChosenSoarSource('');
      setPreview(null);
      setDraggingCard('');
      setDraggingPlannedCardId('');
      setMovingPlannedCardId('');
      setHoveredLane(null);
      setHandDropTarget(false);
      setResolutionPlayback({
        id: `${nextWithRevealDeck.match.id}:${++resolutionPlaybackSequence.current}`,
        matchId: nextWithRevealDeck.match.id,
        turn: previous.state.turn,
        startState: previous.state,
        finalState: nextWithRevealDeck.state,
        steps: nextWithRevealDeck.state.resolution_steps ?? [],
        index: -1,
      });
    }
    currentMatch.current = nextWithRevealDeck;
    setMatch(nextWithRevealDeck);
  }, []);
  const setLocalOfflineSession = useCallback((session: ComplexOfflineSession | null) => {
    offlineSessionRef.current = session;
    setOfflineSession(session);
  }, []);

  const clearCurrentMatch = useCallback(() => {
    currentMatch.current = null;
    for (const timer of revealTimers.current) window.clearTimeout(timer);
    revealTimers.current.clear();
    if (resolutionPlaybackTimer.current !== null) window.clearTimeout(resolutionPlaybackTimer.current);
    resolutionPlaybackTimer.current = null;
    setRevealEffects([]);
    setResolutionPlayback(null);
    setLocalOfflineSession(null);
    setPreview(null);
    setMatch(null);
  }, [setLocalOfflineSession]);

  useEffect(() => () => {
    for (const timer of revealTimers.current) window.clearTimeout(timer);
    revealTimers.current.clear();
    if (resolutionPlaybackTimer.current !== null) window.clearTimeout(resolutionPlaybackTimer.current);
    if (dragPreviewFrame.current !== null) window.cancelAnimationFrame(dragPreviewFrame.current);
  }, []);
  useEffect(() => {
    const cancelLongPressOnMove = (event: PointerEvent) => {
      const drag = handPointerDrag.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.dragging || !drag.holdTimer) return;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 3) return;
      window.clearTimeout(drag.holdTimer);
      drag.holdTimer = 0;
    };
    const cancelLongPressOnRelease = (event: PointerEvent) => {
      const drag = handPointerDrag.current;
      if (!drag || drag.pointerId !== event.pointerId || !drag.holdTimer) return;
      window.clearTimeout(drag.holdTimer);
      drag.holdTimer = 0;
    };
    const finalizeDragOnWindow = (event: PointerEvent) => {
      finalizeHandPointerDragRef.current(
        event.pointerId,
        event.clientX,
        event.clientY,
        event.type === 'pointercancel',
      );
    };
    window.addEventListener('pointermove', cancelLongPressOnMove, true);
    window.addEventListener('pointerup', cancelLongPressOnRelease, true);
    window.addEventListener('pointercancel', cancelLongPressOnRelease, true);
    // React's card-level handlers normally finish the gesture first. This
    // window-level fallback prevents a lost pointer capture from leaving the
    // drag preview and card state stuck on screen.
    window.addEventListener('pointerup', finalizeDragOnWindow);
    window.addEventListener('pointercancel', finalizeDragOnWindow);
    return () => {
      window.removeEventListener('pointermove', cancelLongPressOnMove, true);
      window.removeEventListener('pointerup', cancelLongPressOnRelease, true);
      window.removeEventListener('pointercancel', cancelLongPressOnRelease, true);
      window.removeEventListener('pointerup', finalizeDragOnWindow);
      window.removeEventListener('pointercancel', finalizeDragOnWindow);
    };
  }, []);

  const loadComplexStats = useCallback(async () => {
    const { data, error } = await requireDb().rpc('bf_complex_mode_state');
    if (error) throw error;
    setComplexStats(data as ComplexModeStats);
    setStatsError('');
  }, []);
  const request = useCallback(async <T,>(action: ComplexMatchAction, data: Record<string, unknown> = {}): Promise<T> => {
    const { data: sessionData, error: sessionError } = await requireDb().auth.getSession();
    if (sessionError) throw sessionError;
    const token = sessionData.session?.access_token;
    if (!token) throw new Error('Sign in again to play Complex Mode.');

    const response = await fetch(`/api/beast/complex-mode/${action}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });
    const result = await response.json().catch(() => null) as (MatchView & { error?: string }) | null;
    if (!response.ok) throw new Error(result?.error || `Complex Mode request failed (${response.status}).`);
    if (!result) throw new Error('Complex Mode returned an empty response.');
    return result as T;
  }, []);
  const call = useCallback((action: Exclude<ComplexMatchAction, 'draft'>, data: Record<string, unknown> = {}) =>
    request<MatchView>(action, data), [request]);
  const saveDraft = useCallback((data: Record<string, unknown>) =>
    request<{ saved: boolean }>('draft', data), [request]);
  const syncOfflineResults = useCallback(async (): Promise<boolean> => {
    if (!navigator.onLine) return false;
    if (offlineSyncPromise.current) return offlineSyncPromise.current;
    const syncPromise = (async () => {
      try {
        const report = await syncCompletedComplexMatches(userId, (matchId, startTurn, turns, firstRevealUserId) =>
          call('sync_offline', {
            match_id: matchId,
            start_turn: startTurn,
            turns,
            first_reveal_user_id: firstRevealUserId,
          }));
        const latestFailure = report.failures.at(-1);
        setOfflineSyncError(latestFailure
          ? `A completed bot-match result is still saved on this device but could not upload: ${latestFailure.message}`
          : '');
        if (report.settled.length) {
          const settledMatches = report.settled as MatchView[];
          const current = offlineSessionRef.current;
          const visibleResult = settledMatches.find((result) =>
            result.match?.id === currentMatch.current?.match?.id);
          if (visibleResult) applyMatch(visibleResult);
          if (current && settledMatches.some((result) => result.match?.id === current.id)) {
            setLocalOfflineSession({ ...current, status: 'synced' });
          }
          void loadComplexStats().catch((error: unknown) => {
            setStatsError(error instanceof Error ? error.message : 'Could not refresh Complex Mode standings.');
          });
          void (async () => {
            try {
              const { data, error } = await requireDb().from('bf_complex_decks').select('id,name,card_ids')
                .eq('owner_id', userId).order('updated_at', { ascending: false });
              if (!error) {
                const list = filterComplexModeDecks((data ?? []) as SavedDeck[]);
                setDecks(list);
                setDeckId((previous) => list.some((deck) => deck.id === previous) ? previous : list[0]?.id || '');
              }
            } catch { /* The uploaded match result remains valid if deck refresh fails. */ }
          })();
        }
        return report.failures.length === 0;
      } catch (error) {
        setOfflineSyncError(error instanceof Error ? error.message : 'The saved bot-match result could not upload yet.');
        return false;
      }
    })();
    offlineSyncPromise.current = syncPromise;
    try {
      return await syncPromise;
    } finally {
      if (offlineSyncPromise.current === syncPromise) offlineSyncPromise.current = null;
    }
  }, [applyMatch, call, loadComplexStats, setLocalOfflineSession, userId]);
  const refreshMatch = useCallback(async () => {
    const local = offlineSessionRef.current;
    if (local && local.status !== 'synced' && currentMatch.current?.match?.id === local.id) return false;
    try {
      const next = match?.match?.id
        ? await call('state', { match_id: match.match.id })
        : await call('current');
      applyMatch(next);
      setPageError('');
      return Boolean(next.roguelite?.rpSummary && !next.roguelite.rpSummaryError);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not refresh the match.');
      return false;
    }
  }, [applyMatch, call, match?.match?.id]);

  useEffect(() => {
    let live = true;
    void (async () => {
      if (expectsRoguelite) setPageError('');
      if (!expectsRoguelite) {
        try {
          const { data, error } = await requireDb().from('bf_complex_decks').select('id,name,card_ids').eq('owner_id', userId).order('updated_at', { ascending: false });
          if (error) throw error;
          if (live) {
            const list = filterComplexModeDecks((data ?? []) as SavedDeck[]);
            setDecks(list);
            setDeckId((current) => list.some((deck) => deck.id === current) ? current : list[0]?.id || '');
          }
        } catch (error) {
          if (live) setPageError(error instanceof Error ? error.message : 'Could not load saved decks.');
        }
      }
      try {
        if (expectsRoguelite && !requestedMatchId) {
          if (live) setPageError('This Roguelite battle link is missing its match ID. Return to your run and enter the battle again.');
          return;
        }
        if (requestedMatchId) {
          const requested = await call('state', { match_id: requestedMatchId });
          if (!live) return;
          if (expectsRoguelite && !isRequestedRogueliteMatch(requestedMatchId, requested)) {
            setPageError('This link did not load the requested Roguelite battle. Your run is unchanged; return to the run and enter again.');
            return;
          }
          if (usesOfflineComplexBotSession(requested.match, requested.roguelite) && requested.match?.id) {
            const saved = await getComplexOfflineSession(userId, requested.match.id);
            if (!live) return;
            if (saved && saved.status !== 'synced') {
              setLocalOfflineSession(saved);
              applyMatch(viewForOfflineSession(requested, saved, userId));
              setPageError('');
              return;
            }
            if (requested.offline_seed && requested.state) {
              const prepared = await prepareComplexOfflineSession(userId, requested.match.id, requested.offline_seed, {
                match: { ...requested.match, reveal: requested.reveal },
                appearances: offlineAppearanceRows(requested),
              });
              if (!live) return;
              setLocalOfflineSession(prepared);
              applyMatch(viewForOfflineSession(requested, prepared, userId));
              setPageError('');
              return;
            }
          }
          applyMatch(requested);
          setPageError('');
          return;
        }
        const saved = await getLatestComplexOfflineSession(userId);
        if (live && saved) {
          setLocalOfflineSession(saved);
          applyMatch(viewForOfflineSession(null, saved, userId));
          void call('appearances', { match_id: saved.id }).then((source) => {
            if (!live) return;
            const enriched = mergeOfflineAppearanceMetadata(saved, source);
            setLocalOfflineSession(enriched);
            applyMatch(viewForOfflineSession(source, enriched, userId));
            void persistComplexOfflineSession(enriched).catch(() => undefined);
          }).catch(() => undefined);
          return;
        }
        const current = await call('current');
        if (live && usesOfflineComplexBotSession(current.match, current.roguelite) && current.match?.id) {
          const saved = await getComplexOfflineSession(userId, current.match.id);
          if (saved && saved.status !== 'synced') {
            setLocalOfflineSession(saved);
            applyMatch(viewForOfflineSession(current, saved, userId));
            setPageError('');
          } else if (current.offline_seed && current.state) {
            const prepared = await prepareComplexOfflineSession(userId, current.match.id, current.offline_seed, {
              match: { ...current.match, reveal: current.reveal },
              appearances: offlineAppearanceRows(current),
            });
            setLocalOfflineSession(prepared);
            applyMatch(viewForOfflineSession(current, prepared, userId));
            setPageError('');
          } else applyMatch(current);
        } else if (live) applyMatch(current);
      } catch (error) {
        if (live) setPageError(error instanceof Error ? error.message : 'Could not load your current match.');
      }
    })();
    return () => { live = false; };
  }, [applyMatch, userId, call, requestedMatchId, expectsRoguelite, setLocalOfflineSession, syncOfflineResults]);

  useEffect(() => {
    const retry = () => void syncOfflineResults();
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    retry();
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, [syncOfflineResults]);

  useEffect(() => {
    let live = true;
    const refreshStats = () => {
      if (!navigator.onLine || document.hidden) return;
      void loadComplexStats().catch((error: unknown) => {
        if (live) setStatsError(error instanceof Error ? error.message : 'Could not load Complex Mode standings.');
      });
    };
    refreshStats();
    const timer = window.setInterval(refreshStats, 30_000);
    window.addEventListener('focus', refreshStats);
    document.addEventListener('visibilitychange', refreshStats);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshStats);
      document.removeEventListener('visibilitychange', refreshStats);
    };
  }, [loadComplexStats]);

  useEffect(() => {
    const matchId = match?.match?.id;
    if (!matchId || match?.match?.status === 'complete' || match?.match?.status === 'forfeited') return;
    if (offlineSession?.id === matchId && offlineSession.status !== 'synced') return;
    let active = true;
    let inFlight = false;
    const refreshMatch = () => {
      if (!active || document.hidden || !navigator.onLine || inFlight) return;
      inFlight = true;
      void call('state', { match_id: matchId })
        .then(next => { if (active) applyMatch(next); })
        .catch(() => undefined)
        .finally(() => { inFlight = false; });
    };
    const timer = window.setInterval(refreshMatch, 2500);
    window.addEventListener('focus', refreshMatch);
    document.addEventListener('visibilitychange', refreshMatch);
    refreshMatch();
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshMatch);
      document.removeEventListener('visibilitychange', refreshMatch);
    };
  }, [applyMatch, call, match?.match?.id, match?.match?.status, offlineSession]);

  useEffect(() => {
    const hasRevealClock = match?.match?.status === 'planning' && match.reveal?.active && match.reveal.deadline_at;
    const hasTurnClock = !match?.match?.guest_is_bot && match?.match?.status === 'planning' && match.match.turn_deadline_at;
    if (!hasRevealClock && !hasTurnClock) return;
    setClockNow(Date.now());
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [match?.match?.guest_is_bot, match?.match?.status, match?.match?.turn_deadline_at, match?.reveal?.active, match?.reveal?.deadline_at]);

  useEffect(() => {
    const matchId = match?.match?.id;
    const status = match?.match?.status;
    if (!matchId || (status !== 'complete' && status !== 'forfeited')) return;
    void loadComplexStats();
    if (status === 'complete' && refreshedMatchId.current !== matchId) {
      refreshedMatchId.current = matchId;
      refreshRef.current();
    }
  }, [loadComplexStats, match?.match?.id, match?.match?.status]);

  const opponentAvatarPath = match?.roguelite?.opponentAvatarPath ?? null;
  useEffect(() => {
    let live = true;
    setRogueliteOpponentAvatarUrl(null);
    if (!opponentAvatarPath) return () => { live = false; };
    const imagePath = opponentAvatarPath.startsWith('shared:')
      ? opponentAvatarPath
      : `shared:${opponentAvatarPath}`;
    void cardImageUrl(imagePath)
      .then((url) => { if (live) setRogueliteOpponentAvatarUrl(url); })
      .catch(() => { if (live) setRogueliteOpponentAvatarUrl(null); });
    return () => { live = false; };
  }, [opponentAvatarPath]);

  const actualState = match?.state ?? null;
  const activeResolutionStep = resolutionPlayback && resolutionPlayback.index >= 0
    ? resolutionPlayback.steps[resolutionPlayback.index] ?? null
    : null;
  const state: ComplexMatchState | null = resolutionPlayback
    ? activeResolutionStep
      ? {
        ...resolutionPlayback.finalState,
        phase: 'planning',
        turn: resolutionPlayback.turn,
        lanes: activeResolutionStep.lanes,
        self: {
          ...resolutionPlayback.finalState.self,
          hand: activeResolutionStep.self_hand,
          draw_count: activeResolutionStep.draw_count,
          locked: true,
          draft: [],
        },
        opponent: {
          ...resolutionPlayback.finalState.opponent,
          hand_count: activeResolutionStep.opponent_hand_count,
          draw_count: activeResolutionStep.opponent_draw_count,
          locked: true,
        },
        board: activeResolutionStep.board,
        lane_totals: activeResolutionStep.lane_totals,
        destroyed: resolutionPlayback.startState.destroyed,
        destroyed_count: resolutionPlayback.startState.destroyed_count,
        events: activeResolutionStep.events,
        winner_user_id: null,
        result: null,
      }
      : {
        ...resolutionPlayback.startState,
        self: { ...resolutionPlayback.startState.self, locked: true, draft: [] },
        opponent: { ...resolutionPlayback.startState.opponent, locked: true },
      }
    : actualState;
  useEffect(() => {
    const currentMatchValue = match?.match;
    if (!currentMatchValue?.id || !currentMatchValue.guest_is_bot) return;
    if (currentMatchValue.status !== 'planning' && currentMatchValue.status !== 'resolving') return;
    if (botDialogueMatchId.current === currentMatchValue.id) return;
    botDialogueMatchId.current = currentMatchValue.id;
    botDialogueOutcomeMatchId.current = null;
    processedBotDialogueSteps.current.clear();
    showBotDialogue(complexBotOpeningDialogue(Math.random, match?.roguelite?.boss === true));
  }, [match?.match?.guest_is_bot, match?.match?.id, match?.match?.status, match?.roguelite?.boss, showBotDialogue]);

  useEffect(() => {
    if (!match?.match?.guest_is_bot || !resolutionPlayback || !activeResolutionStep || resolutionPlayback.index < 0) return;
    const stepKey = `${resolutionPlayback.id}:${resolutionPlayback.index}`;
    if (processedBotDialogueSteps.current.has(stepKey)) return;
    processedBotDialogueSteps.current.add(stepKey);
    const dialogue = complexBotDialogueForStep(activeResolutionStep, {
      selfId: resolutionPlayback.startState.self.user_id,
      botId: resolutionPlayback.startState.opponent.user_id,
      previousLaneTotals: resolutionPlayback.startState.lane_totals,
      boss: match.roguelite?.boss === true,
    });
    if (dialogue) showBotDialogue(dialogue);
  }, [
    activeResolutionStep,
    match?.match?.guest_is_bot,
    match?.roguelite?.boss,
    resolutionPlayback,
    showBotDialogue,
  ]);

  useEffect(() => {
    const matchId = match?.match?.id;
    if (!matchId || !match?.match?.guest_is_bot || match.match.status !== 'complete'
      || resolutionPlayback || actualState?.phase !== 'complete'
      || botDialogueOutcomeMatchId.current === matchId) return;
    botDialogueOutcomeMatchId.current = matchId;
    const outcome = actualState.winner_user_id === actualState.self.user_id
      ? 'bot_lost'
      : actualState.winner_user_id === actualState.opponent.user_id
        ? 'bot_won'
        : 'draw';
    showBotDialogue(complexBotOutcomeDialogue(outcome, Math.random, match.roguelite?.boss === true));
  }, [
    actualState?.opponent.user_id,
    actualState?.phase,
    actualState?.self.user_id,
    actualState?.winner_user_id,
    match?.match?.guest_is_bot,
    match?.match?.id,
    match?.match?.status,
    match?.roguelite?.boss,
    resolutionPlayback,
    showBotDialogue,
  ]);
  const handCardMeasureKey = state?.self.hand.map((card) => card.instanceId).join('|') ?? '';
  useEffect(() => {
    if (!resolutionPlayback) return;
    const { index, steps } = resolutionPlayback;
    const step = steps[index];
    const previousBoard = index > 0 ? steps[index - 1].board : resolutionPlayback.startState.board;
    const newlyRevealed = step ? newlyRevealedComplexCards(previousBoard, step.board) : [];
    if (newlyRevealed.length) {
      setSelectedBoardCardId(newlyRevealed[newlyRevealed.length - 1]!.instanceId);
    }
    const hasCardFxReveal = Boolean(visualCardEffectsEnabled && step && newlyRevealed
      .some(card => card.appearance && (cardEffects(card.appearance).length > 0 || Boolean(card.appearance.cosmetics?.particle))));
    const delay = complexResolutionStepDelayMs({
      index,
      stepCount: steps.length,
      step,
      hasCardFxReveal,
      skipAllFx: skipAllFxEnabled,
    });
    const timer = window.setTimeout(() => {
      setResolutionPlayback((current) => {
        if (!current || current.matchId !== resolutionPlayback.matchId) return current;
        if (current.index + 1 >= current.steps.length) return null;
        return { ...current, index: current.index + 1 };
      });
    }, delay);
    resolutionPlaybackTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (resolutionPlaybackTimer.current === timer) resolutionPlaybackTimer.current = null;
    };
  }, [resolutionPlayback?.index, resolutionPlayback?.matchId, resolutionPlayback?.steps.length, skipAllFxEnabled, visualCardEffectsEnabled]);
  // Rogue Run refreshes its metadata object during completion; depend on a
  // stable primitive so those refreshes do not cancel and restart the animation.
  const isRogueliteMatch = Boolean(match?.roguelite);
  useEffect(() => {
    if (!match?.match?.id || state?.phase !== 'complete' || (!state.winner_user_id && !isRogueliteMatch)) {
      setOutcomeCelebration(null);
      setOutcomeAnimationFinishedMatchId(null);
      return;
    }
    const completedMatchId = match.match.id;
    const outcome = state.winner_user_id === userId ? 'victory' : 'defeat';
    setOutcomeAnimationFinishedMatchId(null);
    setOutcomeCelebration(outcome);
    // Match-result celebrations are separate from the Skip FX setting, which
    // only skips turn-resolution and card-effect playback.
    const timer = window.setTimeout(() => {
      setOutcomeCelebration(null);
      setOutcomeAnimationFinishedMatchId(completedMatchId);
    }, complexOutcomeCelebrationDurationMs(outcome));
    return () => window.clearTimeout(timer);
  }, [isRogueliteMatch, match?.match?.id, state?.phase, state?.winner_user_id, userId]);
  useEffect(() => {
    if (state?.phase !== 'complete') return;
    const frame = window.requestAnimationFrame(() => {
      const room = finalBoardRef.current?.closest('.complex-match-room');
      if (room instanceof HTMLElement) room.scrollTop = 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [match?.match?.id, state?.phase]);
  const matchId = match?.match?.id;
  useEffect(() => { setShowMatchLog(false); }, [matchId, userId]);
  const currentFirstRevealPlayerId = state?.firstRevealPlayerId ?? match?.reveal?.first_reveal_user_id;
  const revealCoinChooserId = match?.reveal?.chooser_user_id ?? match?.reveal?.first_reveal_user_id;
  const revealCoinKey = matchId && match?.reveal?.active && revealCoinChooserId
    ? `${matchId}:${revealCoinChooserId}`
    : '';
  const revealCoinSettled = Boolean(revealCoinKey && settledRevealCoinKey === revealCoinKey);
  const coinTossWinnerIsSelf = revealCoinChooserId === state?.self.user_id;
  useEffect(() => {
    setRollRevealPage(0);
    setSelectedRollAbility(null);
    setRevealOrderChoice('first');
  }, [matchId]);
  useEffect(() => {
    if (!revealCoinKey) {
      setSettledRevealCoinKey('');
      return;
    }
    setSettledRevealCoinKey('');
    const reducedMotion = shouldReduceMotion();
    const timer = window.setTimeout(() => setSettledRevealCoinKey(revealCoinKey), skipAllFxEnabled || reducedMotion ? 0 : 2700);
    return () => window.clearTimeout(timer);
  }, [revealCoinKey, skipAllFxEnabled]);
  useEffect(() => {
    setConfirmEndTurn(false);
  }, [matchId, plan]);
  useEffect(() => {
    if (!confirmEndTurn) return;
    const timer = window.setTimeout(() => setConfirmEndTurn(false), 4500);
    return () => window.clearTimeout(timer);
  }, [confirmEndTurn]);
  useEffect(() => {
    if (state?.self.locked || !state?.self.can_plan) setConfirmEndTurn(false);
  }, [state?.self.can_plan, state?.self.locked]);
  const toggleCardEffects = () => {
    setCardEffectsEnabled((current) => !current);
  };
  const toggleSkipAllFx = () => {
    const next = !skipAllFxRef.current;
    skipAllFxRef.current = next;
    setSkipAllFxEnabled(next);
    if (next) {
      skipComplexMatchAnimations({
        revealTimers: revealTimers.current,
        resolutionTimer: resolutionPlaybackTimer,
        clearTimeout: (timer) => window.clearTimeout(timer),
        clearRevealEffects: () => setRevealEffects([]),
        clearResolutionPlayback: () => setResolutionPlayback(null),
      });
    }
  };
  useEffect(() => {
    try { window.localStorage.setItem(COMPLEX_CARD_EFFECTS_STORAGE_KEY, cardEffectsEnabled ? 'on' : 'off'); } catch {}
  }, [cardEffectsEnabled]);
  useEffect(() => {
    skipAllFxRef.current = skipAllFxEnabled;
    try { window.localStorage.setItem(COMPLEX_SKIP_FX_STORAGE_KEY, skipAllFxEnabled ? 'on' : 'off'); } catch {}
    if (skipAllFxEnabled) {
      for (const timer of revealTimers.current) window.clearTimeout(timer);
      revealTimers.current.clear();
      setRevealEffects([]);
    }
  }, [skipAllFxEnabled]);
  const avatarUserIds = useMemo(() => {
    if (!state || !matchId) return [];
    return match?.match?.guest_is_bot
      ? [state.self.user_id]
      : [...new Set([state.self.user_id, state.opponent.user_id].filter(Boolean))];
  }, [match?.match?.guest_is_bot, matchId, state?.opponent.user_id, state?.self.user_id]);
  const matchAvatars = usePlayerAvatars(avatarUserIds, undefined, matchId);
  const ownAvatarFallbacks = usePlayerAvatars(
    match?.match?.guest_is_bot && state ? [state.self.user_id] : [],
    undefined,
    undefined,
    undefined,
    'self',
  );
  const ownAvatar = state
    ? matchAvatars.get(state.self.user_id) ?? ownAvatarFallbacks.get(state.self.user_id)
    : undefined;
  const opponentAvatar = state ? matchAvatars.get(state.opponent.user_id) : undefined;
  const isOfflineBotMatch = Boolean(match?.match?.guest_is_bot && offlineSession && offlineSession.id === matchId && offlineSession.status !== 'synced');
  const finishedMatch = state?.phase === 'complete';
  const showRogueliteRpSummary = Boolean(
    match?.roguelite
      && match.match?.status === 'complete'
      && finishedMatch
      && match.match.id === rogueliteSummaryOpenedMatchId,
  );
  const immersiveMatch = match?.match?.status === 'planning' || match?.match?.status === 'resolving' || finishedMatch || Boolean(resolutionPlayback);
  const canPlanThisTurn = Boolean(
    state && state.phase === 'planning' && !state.self.locked && state.self.can_plan,
  );
  const visibleOwnPlan = state?.self.locked ? state.self.draft : plan;
  useEffect(() => {
    setLaneSlotPages({ left: 0, middle: 0, right: 0 });
    setRollRevealPage(0);
    setRevealOrderChoice('first');
    setRogueliteSummaryOpenedMatchId(null);
    setChosenNullifierTargetId('');
    setNullifierTargetPending(false);
  }, [matchId]);
  useEffect(() => {
    if (!immersiveMatch) return;
    const releaseScrollLock = lockPageScroll();
    const backgroundElements = Array.from(document.querySelectorAll<HTMLElement>('.sidebar, .mobile-nav, .main > :not(.complex-match)'));
    const previousInertValues = backgroundElements.map((element) => element.inert);
    backgroundElements.forEach((element) => { element.inert = true; });
    document.body.classList.add('complex-match-immersive');
    return () => {
      document.body.classList.remove('complex-match-immersive');
      releaseScrollLock();
      backgroundElements.forEach((element, index) => { element.inert = previousInertValues[index]; });
      if (document.fullscreenElement === document.documentElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [immersiveMatch]);
  useEffect(() => {
    if (!matchId || !state) return;
    const key = `${matchId}:${state.turn}`;
    if (loadedDraftKey.current === key) return;
    loadedDraftKey.current = key;
    setPlan(state.self.draft ?? []);
    setChosenCard('');
    setChosenNullifierTargetId('');
    setNullifierTargetPending(false);
    setMovingPlannedCardId('');
  }, [matchId, state?.turn, state?.self.draft]);

  useEffect(() => {
    if (!matchId || match?.match?.status !== 'planning' || match.reveal?.active || !state || !canPlanThisTurn) return;
    if (offlineSession?.id === matchId && offlineSession.status !== 'synced') return;
    const savedPlan = plan;
    const timer = window.setTimeout(() => {
      if (draftSaveTimer.current === timer) draftSaveTimer.current = null;
      draftSaveQueue.current = draftSaveQueue.current
        .catch(() => undefined)
        .then(async () => {
          await saveDraft({ match_id: matchId, plan: savedPlan });
        })
        .catch((error: unknown) => {
          if (currentMatch.current?.match?.id !== matchId
            || currentMatch.current.state?.self.locked
            || !currentMatch.current.state?.self.can_plan) return;
          setPageError(error instanceof Error ? error.message : 'Could not save your card placements.');
        });
    }, COMPLEX_DRAFT_AUTOSAVE_DEBOUNCE_MS);
    draftSaveTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (draftSaveTimer.current === timer) draftSaveTimer.current = null;
    };
  }, [saveDraft, canPlanThisTurn, match?.match?.status, match?.reveal?.active, matchId, offlineSession, plan, state?.self.can_plan, state?.self.locked]);

  useEffect(() => {
    const current = offlineSessionRef.current;
    if (!current || current.id !== matchId || current.status !== 'active') return;
    const updated = { ...current, payload: { ...current.payload, draft: plan } };
    offlineSessionRef.current = updated;
    void persistComplexOfflineSession(updated).catch((error: unknown) => {
      setPageError(error instanceof Error ? error.message : 'Your offline turn could not be saved on this device.');
    });
  }, [matchId, plan]);

  const ownBoard = useMemo(() => state?.board.filter((card) => card.ownerId === userId) ?? [], [state?.board, userId]);
  const movementAbilityIsActive = (card: MatchCard) => {
    const factor = state?.lanes.find((lane) => lane.id === card.lane)?.factor;
    return card.abilityActive !== false && factor !== 'no_abilities' && factor !== 'dead_zone';
  };
  const availablePronking = ownBoard.filter((card) =>
    card.abilityId === 'pronking' && !card.destroyed && card.lane && card.revealed && movementAbilityIsActive(card)
    && card.movedTurn !== state?.turn && !plan.some((item) => item.instance_id === card.instanceId));
  const availablePursuit = ownBoard.filter((card) =>
    card.abilityId === 'pursuit' && !card.destroyed && card.lane && card.revealed && movementAbilityIsActive(card)
    && card.pursuitAvailableTurn === state?.turn && card.pursuitTargetLane
    && card.movedTurn !== state?.turn && !plan.some((item) => item.instance_id === card.instanceId));
  const availableSoar = ownBoard.filter((card) =>
    card.abilityId === 'soar' && !card.destroyed && card.lane && card.revealed && movementAbilityIsActive(card)
    && card.soarAvailableTurn === state?.turn
    && !plan.some((play) => play.choices?.soar_source_instance_id === card.instanceId));
  const availablePuffAway = ownBoard.filter((card) =>
    card.abilityId === 'puff_away' && !card.destroyed && card.lane && card.revealed && movementAbilityIsActive(card)
    && state && state.turn >= (card.puffAwayAvailableTurn ?? Number.MAX_SAFE_INTEGER)
    && card.movedTurn !== state.turn && !plan.some((item) => item.instance_id === card.instanceId));
  const availableBigStep = ownBoard.filter((card) =>
    card.abilityId === 'big_step' && !card.destroyed && card.lane && card.revealed && movementAbilityIsActive(card)
    && state && state.turn >= (card.bigStepAvailableTurn ?? Number.MAX_SAFE_INTEGER)
    && card.movedTurn !== state.turn && !plan.some((item) => item.instance_id === card.instanceId));
  const availableWindSlicer = ownBoard.filter((card) =>
    card.abilityId === 'wind_slicer' && !card.destroyed && card.lane && card.revealed && movementAbilityIsActive(card)
    && (card.windSlicerMoveCount ?? 0) < 2
    && card.movedTurn !== state?.turn && !plan.some((item) => item.instance_id === card.instanceId));
   const blockedPlayerRelicId = match?.roguelite?.blockedPlayerRelic?.id;
   const playerRelicIds=new Set(match?.roguelite?.playerRelics
     ?.filter((relic)=>relic.id!==blockedPlayerRelicId)
     .map((relic)=>relic.id)??[]);
  const usedRelicIds=new Set(match?.roguelite?.usedRelics??[]);
  const availableMigrationCards=ownBoard.filter((card)=>card.lane&&card.abilityId!=="heavy"&&card.revealed&&card.status!=="frozen"
    &&!plan.some((item)=>item.instance_id===card.instanceId));
  const availableWildPassageCards=ownBoard.filter((card)=>card.lane&&card.revealed&&card.status!=="frozen"
    &&!plan.some((item)=>item.instance_id===card.instanceId));
   const availableLaneBreakerCards=ownBoard.filter((card)=>card.lane&&card.revealed&&card.status!=="frozen"
     &&card.movedTurn!==state?.turn&&!plan.some((item)=>item.instance_id===card.instanceId));
  const movementModes: ComplexMoveMode[] = [
    ...(availablePuffAway.length ? ['puff_away' as const] : []),
    ...(availableBigStep.length ? ['big_step' as const] : []),
    ...(availableWindSlicer.length ? ['wind_slicer' as const] : []),
    ...(playerRelicIds.has('migration_charm')&&!usedRelicIds.has('migration_charm')&&availableMigrationCards.length ? ['migration_charm' as const] : []),
    ...(playerRelicIds.has('wild_passage')&&!usedRelicIds.has('wild_passage')&&availableWildPassageCards.length ? ['wild_passage' as const] : []),
     ...(playerRelicIds.has('lane_breaker')&&!usedRelicIds.has(`lane_breaker:${userId}`)&&availableLaneBreakerCards.length ? ['lane_breaker' as const] : []),
  ];
  const activeMoveMode = movementModes.includes(moveMode) ? moveMode : movementModes[0] ?? 'pronking';
  const selectedSoarSource = availableSoar.find((card) => card.instanceId === chosenSoarSource);
  const availableSoarTargets = selectedSoarSource ? ownBoard.filter((card) =>
    card.lane === selectedSoarSource.lane
    && card.revealed && card.abilityId !== 'heavy' && card.movedTurn !== state?.turn
    && !plan.some((item) => item.instance_id === card.instanceId)) : [];
  const moveCards = activeMoveMode === 'pronking' ? availablePronking
    : activeMoveMode === 'pursuit' ? availablePursuit
    : activeMoveMode === 'soar' ? availableSoarTargets
     : activeMoveMode === 'puff_away' ? availablePuffAway
     : activeMoveMode === 'big_step' ? availableBigStep
     : activeMoveMode === 'wind_slicer' ? availableWindSlicer
     : activeMoveMode === 'migration_charm' ? availableMigrationCards
     : activeMoveMode === 'wild_passage' ? availableWildPassageCards : availableLaneBreakerCards;
  const movingCard = moveCards.find((card) => card.instanceId === chosenMover);
  const moveDestination = activeMoveMode === 'pursuit'
    ? movingCard?.pursuitTargetLane ?? moveLane
    : moveLane;
  const selectedHandCard = state?.self.hand.find((card) => card.instanceId === chosenCard);
  const selectedAbility = selectedHandCard ? abilityFor(selectedHandCard.abilityId) : undefined;
  const nullifierTargetsInChosenLane = state && selectedHandCard?.abilityId === 'nullified'
    ? complexNullifierTargets(state, state.opponent.user_id, chosenLane)
    : [];
  const selectedNullifierTarget = nullifierTargetsInChosenLane.find((card) =>
    card.instanceId === chosenNullifierTargetId,
  );
  const selectedBoardCard = state?.board.find((card) =>
    card.instanceId === selectedBoardCardId
      && card.lane !== null
      && !card.destroyed,
  );
  const selectedBoardAbility = selectedBoardCard && selectedBoardCard.abilityId !== 'hidden'
    ? abilityFor(selectedBoardCard.abilityId)
    : undefined;
  const availableCatalystLanes = actualState
    ? actualState.lanes.filter((lane) => lane.factor !== 'hidden_lane' && lane.factor !== 'no_abilities'
      && actualState.board.some((card) => card.ownerId === userId && card.lane === lane.id
        && card.abilityId !== 'catalyst' && card.abilityId !== 'none' && card.abilityId !== 'hidden'
        && card.abilityActive !== false && card.revealed && !card.destroyed && !card.staged))
      .map((lane) => lane.id)
    : [];
  const pendingEcoBuilderLaneFactor = pendingEcoBuilderPlay
    ? state?.lanes.find((lane) => lane.id === pendingEcoBuilderPlay.lane)?.factor
    : undefined;
  const anotherRarityRestrictedLane = Boolean(state?.lanes.some((lane) =>
    lane.id !== pendingEcoBuilderPlay?.lane
    && COMPLEX_LANE_FACTORS.find((factor) => factor.id === lane.factor)
    && 'rarityRestriction' in COMPLEX_LANE_FACTORS.find((factor) => factor.id === lane.factor)!,
  ));
  const ecoBuilderFactorChoices = COMPLEX_LANE_FACTORS_ALPHABETICAL;
  const ecoBuilderFactorUnavailableReason = (factor: typeof COMPLEX_LANE_FACTORS[number]) => {
    if (factor.id === pendingEcoBuilderLaneFactor) return 'This lane already uses this factor.';
    if (anotherRarityRestrictedLane && 'rarityRestriction' in factor) {
      return 'Another lane already has a rarity restriction.';
    }
    return undefined;
  };
  const filteredEcoBuilderFactors = ecoBuilderFactorChoices.filter((factor) =>
    `${factor.name} ${factor.description}`.toLocaleLowerCase().includes(ecoBuilderSearch.trim().toLocaleLowerCase()),
  );
  const movingPlannedCard = state?.self.hand.find((card) => card.instanceId === movingPlannedCardId);
  const plannedCards = [...(state?.self.hand ?? []), ...ownBoard];
  const commanderPlayedThisTurn = visibleOwnPlan.some((play) =>
    commanderGrantsCurrentTurnAction(plannedCards.find((card) => card.instanceId === play.instance_id)),
  );
  const actionLimit = state ? actionsAvailable(state.turn, commanderPlayedThisTurn, state.action_bonus ?? 0, state.action_penalty ?? 0) : 0;
  const quickDeploymentAvailable = state?.turn === 2
    && Boolean(match?.roguelite?.playerRelics.some((relic) => relic.id === 'quick_deployment'));
  let plannedQuickDeploymentUsed = false;
  let plannedFreeCardPlaysUsed = 0;
  const plannedActionCost = visibleOwnPlan.reduce((total, play) => {
    const card = plannedCards.find((item) => item.instanceId === play.instance_id);
    const factor = state?.lanes.find((lane) => lane.id === play.lane)?.factor;
    if (play.action === 'move' || !card || !factor) return total;
    let cost = complexCardPlayActionCost(factor, card.abilityId);
    if (quickDeploymentAvailable && !plannedQuickDeploymentUsed) {
      cost = 0;
      plannedQuickDeploymentUsed = true;
    }
    if (cost > 0 && plannedFreeCardPlaysUsed < (state?.free_card_plays ?? 0)) {
      plannedFreeCardPlaysUsed += 1;
      return total;
    }
    return total + cost;
  }, 0) + (state?.heavy_burden && actionLimit > 1
    && visibleOwnPlan.some((play) => (play.action ?? 'play') === 'play') ? 1 : 0);
  const remainingFreeCardPlays = Math.max(0, (state?.free_card_plays ?? 0) - plannedFreeCardPlaysUsed);
  const remainingActions = Math.max(0, actionLimit - plannedActionCost);
  const choiceSideId = chosenSide === 'self' ? userId : (state?.opponent.user_id ?? (match?.match?.host_user_id === userId ? match.match.guest_user_id : match?.match?.host_user_id));
  const firstOpenSlot = useCallback((
    laneId: PlannedPlay['lane'],
    excludedPlanCardId?: string,
    preferredPage?: number,
    preferredSlot?: number,
  ) => {
    const excludedIndex = excludedPlanCardId
      ? plan.findIndex((play) => play.instance_id === excludedPlanCardId)
      : plan.length;
    const laneFactor = state?.lanes.find((item) => item.id === laneId)?.factor;
    const plannedCapacity = laneFactor && !['no_abilities', 'dead_zone', 'hidden_lane'].includes(laneFactor)
      ? plan.slice(0, excludedIndex < 0 ? plan.length : excludedIndex).filter((play) => {
        if (play.lane !== laneId || play.action === 'move' || play.choices?.side_user_id !== userId) return false;
        const source = state?.self.hand.find((item) => item.instanceId === play.instance_id)
          ?? state?.board.find((item) => item.instanceId === play.instance_id);
        return source?.abilityId === 'allogenic';
      }).length
      : 0;
    const used = plannedOccupiedSlots(
      state?.board ?? [],
      plan,
      laneId,
      userId,
      excludedIndex < 0 ? plan.length : excludedIndex,
      excludedPlanCardId,
    );
    const limit = (state?.lanes.find((lane) => lane.id === laneId)?.slotsByPlayer[userId] ?? 4) + plannedCapacity;
    return complexFirstOpenSlot(limit, used, preferredPage, preferredSlot);
  }, [plan, state, userId]);
  const canStartAbilityMove = (card: MatchCard) => {
    if (!state || state.phase !== 'planning' || !canPlanThisTurn || !card.lane || card.destroyed || !card.revealed || card.status === 'frozen'
      || card.abilityId === 'heavy' || card.movedTurn === state.turn || state.turn < (card.moveLockedUntilTurn ?? 0)
       || (state.turn <= 2 && playerRelicIds.has('sealed_passage'))
      || plan.some((play) => play.instance_id === card.instanceId)) return false;
    const directMove = availablePronking.some((item) => item.instanceId === card.instanceId)
      || availablePursuit.some((item) => item.instanceId === card.instanceId)
      || availablePuffAway.some((item) => item.instanceId === card.instanceId)
      || availableBigStep.some((item) => item.instanceId === card.instanceId)
      || availableWindSlicer.some((item) => item.instanceId === card.instanceId);
    const soarMove = availableSoar.some((source) => source.lane === card.lane);
    return directMove || soarMove;
  };
  const moveRestrictionError = (card: MatchCard, laneId: PlannedPlay['lane']) => {
    if (!state || !card.lane || card.lane === laneId || card.destroyed || !card.revealed
      || card.status === 'frozen' || card.abilityId === 'heavy' || card.movedTurn === state.turn
      || state.turn < (card.moveLockedUntilTurn ?? 0)) return 'This card cannot move right now.';
     if (state.turn <= 2 && playerRelicIds.has('sealed_passage')) {
      return 'Sealed Passage prevents moves during the first two turns.';
    }
    if (firstOpenSlot(laneId, card.instanceId, laneSlotPages[laneId]) < 0) return 'That lane has no open slots for this move.';
    if (state.turn > 3 && [card.lane, laneId].some((id) => state.lanes.find((lane) => lane.id === id)?.factor === 'frozen_wasteland')) {
      return 'Frozen Wasteland prevents moves after Turn 3.';
    }
    if ([card.lane, laneId].some((id) => state.board.some((enemyCard) =>
      enemyCard.ownerId !== userId && enemyCard.lane === id && movementAbilityIsActive(enemyCard) && enemyCard.abilityId === 'sentry'))) {
      return 'An enemy Sentry prevents this card from moving into or out of that lane.';
    }
    return '';
  };
  const buildAbilityMovePlan = (
    cardId: string,
    laneId: PlannedPlay['lane'],
    preferredSlot?: number,
  ): { play: PlannedPlay | null; error: string } => {
    if (!state) return { play: null, error: 'The match state is not ready.' };
    const card = ownBoard.find((item) => item.instanceId === cardId);
    if (!card?.lane || card.lane === laneId || !canStartAbilityMove(card)) return { play: null, error: '' };
    const slot = firstOpenSlot(laneId, cardId, laneSlotPages[laneId], preferredSlot);
    if (slot < 0) return { play: null, error: 'That lane has no open slots for this move.' };

    let choices: PlannedPlay['choices'];
    const pursuit = availablePursuit.find((item) => item.instanceId === cardId && item.pursuitTargetLane === laneId);
    const pronking = availablePronking.some((item) => item.instanceId === cardId);
    const specialMove = availablePuffAway.some((item) => item.instanceId === cardId)
      || availableBigStep.some((item) => item.instanceId === cardId)
      || availableWindSlicer.some((item) => item.instanceId === cardId);
    const soarSource = availableSoar.find((source) => source.lane === card.lane);
    if (pursuit || pronking || specialMove) {
      choices = undefined;
    } else if (soarSource && card.abilityId !== 'heavy') {
      choices = { soar_source_instance_id: soarSource.instanceId };
    } else {
      return { play: null, error: 'This card has no movement ability that can reach that lane.' };
    }
    const restrictionError = moveRestrictionError(card, laneId);
    if (restrictionError) return { play: null, error: restrictionError };

    const play: PlannedPlay = {
      action: 'move',
      instance_id: card.instanceId,
      lane: laneId,
      slot,
      ...(choices ? { choices } : {}),
    };
    return { play, error: '' };
  };
  const canPlanCardInLane = useCallback((card: MatchCard, laneId: PlannedPlay['lane'], excludedPlanCardId?: string) => {
    if (!state || firstOpenSlot(laneId, excludedPlanCardId) < 0) return false;
    if (card.abilityId === 'nullified') {
      const existingTargetId = plan.find((play) => play.instance_id === card.instanceId)
        ?.choices?.nullifier_target_instance_id;
      const selectedTargetId = card.instanceId === chosenCard ? chosenNullifierTargetId : '';
      const targetId = typeof existingTargetId === 'string' ? existingTargetId : selectedTargetId;
      const target = typeof targetId === 'string' && targetId
        ? state.board.find((item) => item.instanceId === targetId)
        : undefined;
      if (target && target.lane !== laneId) return false;
    }
    if(match?.roguelite?.lockedLane===laneId && card.abilityId !== 'phase') return false;
    const lane = state.lanes.find((item) => item.id === laneId);
    if (!lane) return false;
    if (lane.factor === 'fenced_off') return false;
    if (state.turn > 3 && lane.factor === 'frozen_wasteland') return false;
    const remainingPlan = plan.filter((play) => play.instance_id !== excludedPlanCardId);
    const laneRules = COMPLEX_LANE_FACTORS.find((item) => item.id === lane.factor);
    const rarityRestriction = laneRules && 'rarityRestriction' in laneRules ? laneRules.rarityRestriction : undefined;
    if (lane.factor === 'no_play' && card.abilityId !== 'phase') return false;
    const oneOfOneFakimal = card.category === 'Fakimal' && card.rarity === 'one_of_one';
    if (rarityRestriction && card.rarity !== rarityRestriction && !oneOfOneFakimal && card.abilityId !== 'phase') return false;

    const cardForPlan = (play: PlannedPlay) => state.self.hand.find((item) => item.instanceId === play.instance_id)
      ?? state.board.find((item) => item.instanceId === play.instance_id);
    const movedOutIds = new Set(remainingPlan.filter((play) => play.action === 'move' && play.lane !== laneId).map((play) => play.instance_id));
    const boardCardsInLane = state.board.filter((item) => item.ownerId === userId && item.lane === laneId && !item.destroyed && !movedOutIds.has(item.instanceId));
    const plannedCardsInLane = remainingPlan.filter((play) => play.lane === laneId).map(cardForPlan).filter((item): item is MatchCard => !!item);
    const cardsAlreadyInLane = [...boardCardsInLane, ...plannedCardsInLane];
    if (lane.factor === 'one_card_only' && cardsAlreadyInLane.length >= 1) return false;
    const cardAbility = abilityFor(card.abilityId);
    const laneLimit = cardAbility && 'laneLimit' in cardAbility ? cardAbility.laneLimit : undefined;
    if (laneLimit && cardsAlreadyInLane.filter((item) => item.abilityId === card.abilityId).length >= laneLimit) return false;

    const commanderPlayed = remainingPlan.some((play) => commanderGrantsCurrentTurnAction(cardForPlan(play)));
    const available = actionsAvailable(state.turn, commanderPlayed, state.action_bonus ?? 0, state.action_penalty ?? 0);
    let quickDeploymentUsed = false;
    let freePlaysUsed = 0;
    let spent = remainingPlan.reduce((total, play) => {
      const plannedCard = cardForPlan(play);
      const plannedLane = state!.lanes.find((item) => item.id === play.lane);
      if (!plannedCard || !plannedLane || play.action === 'move') return total;
      let cost = complexCardPlayActionCost(plannedLane.factor, plannedCard.abilityId);
      if (quickDeploymentAvailable && !quickDeploymentUsed) {
        cost = 0;
        quickDeploymentUsed = true;
      }
      if (cost > 0 && freePlaysUsed < (state.free_card_plays ?? 0)) {
        freePlaysUsed += 1;
        return total;
      }
      return total + cost;
    }, 0);
    let candidateCost = complexCardPlayActionCost(lane.factor, card.abilityId);
    if (quickDeploymentAvailable && !quickDeploymentUsed) candidateCost = 0;
    else if (candidateCost > 0 && freePlaysUsed < (state.free_card_plays ?? 0)) candidateCost = 0;
    const commanderBonus = commanderGrantsCurrentTurnAction(card) && !commanderPlayed ? 1 : 0;
    const allowance = available + commanderBonus;
    const plannedPlayExists = remainingPlan.some((play) => (play.action ?? 'play') === 'play');
    if (state.heavy_burden && allowance > 1) {
      if (plannedPlayExists) spent += 1;
      else if (state.self.hand.some((item) => item.instanceId === card.instanceId)) candidateCost += 1;
    }
    return spent + candidateCost <= allowance;
  }, [chosenCard, chosenNullifierTargetId, firstOpenSlot, match?.roguelite?.lockedLane, plan, state, userId]);
  const previewPlan = useMemo(() => {
    if (!state || !canPlanThisTurn) return [];
    if (draggingBoardCardId && hoveredLane) {
      const boardMove = buildAbilityMovePlan(draggingBoardCardId, hoveredLane);
      if (boardMove.play) return [...plan, boardMove.play];
    }
    const movingCardId = activePreviewMoveCardId(
      draggingPlannedCardId,
      movingPlannedCardId,
      chosenCard,
      draggingCard,
    );
    const movingPlay = movingCardId
      ? plan.find((item) => item.instance_id === movingCardId && item.action !== 'move')
      : undefined;
    if (movingPlay && hoveredLane) {
      const card = state.self.hand.find((item) => item.instanceId === movingPlay.instance_id);
      const slot = firstOpenSlot(hoveredLane, movingPlay.instance_id);
      if (card && hoveredLane !== movingPlay.lane && slot >= 0 && canPlanCardInLane(card, hoveredLane, movingPlay.instance_id)) {
        return plan.map((item) => item.instance_id === movingPlay.instance_id ? { ...item, lane: hoveredLane, slot } : item);
      }
    }
    const candidateId = draggingCard || chosenCard;
    if (!candidateId || !hoveredLane || plan.some((item) => item.instance_id === candidateId)) return plan;
    const card = state.self.hand.find((item) => item.instanceId === candidateId);
    const slot = firstOpenSlot(hoveredLane);
    if (!card || slot < 0 || !canPlanCardInLane(card, hoveredLane)) return plan;
    const needsSide = card.abilityId === 'brooder' || card.abilityId === 'allogenic';
    const nullifierTargetId = card.abilityId === 'nullified'
      && complexNullifierTargets(state, state.opponent.user_id, hoveredLane)
        .some((target) => target.instanceId === chosenNullifierTargetId)
      ? chosenNullifierTargetId
      : '';
    const choices: PlannedPlay['choices'] = {
      ...(needsSide ? { side_user_id: chosenSide === 'self' ? userId : state.opponent.user_id } : {}),
      ...(nullifierTargetId ? { nullifier_target_instance_id: nullifierTargetId } : {}),
    };
    const candidatePlay: PlannedPlay = {
      action: 'play',
      instance_id: candidateId,
      lane: hoveredLane,
      slot,
      ...(Object.keys(choices).length ? { choices } : {}),
    };
    return [...plan, candidatePlay];
  }, [buildAbilityMovePlan, canPlanCardInLane, chosenCard, chosenNullifierTargetId, chosenSide, draggingBoardCardId, draggingCard, draggingPlannedCardId, firstOpenSlot, hoveredLane, movingPlannedCardId, plan, state, userId]);
  const previewCandidateId = draggingBoardCardId || activePreviewMoveCardId(
    draggingPlannedCardId,
    movingPlannedCardId,
    chosenCard,
    draggingCard,
  ) || draggingCard || chosenCard;
  const previewBaselinePlan = useMemo(() => previewCandidateId
    ? previewPlan.filter((play) => play.instance_id !== previewCandidateId)
    : previewPlan, [previewCandidateId, previewPlan]);
  const hasZombificatePlay = previewPlan.some((play) =>
    state?.self.hand.find((card) => card.instanceId === play.instance_id)?.abilityId === 'zombificate',
  );
  const hasActiveTraveler = state?.board.some((card) =>
    card.abilityId === 'traveler' && card.lane && card.revealed && movementAbilityIsActive(card),
  ) ?? false;
  const hasHiddenMovementPreview = shouldHideMovementDestinationPreview(
    previewPlan,
    [...(state?.self.hand ?? []), ...ownBoard],
    hasActiveTraveler,
  );
  const hasHiddenRandomOutcome = shouldHideRandomOutcomePreview(
    previewPlan,
    state?.lanes ?? [],
    state?.turn,
    [...(state?.self.hand ?? []), ...ownBoard],
  );
  const previewPhase = state?.phase;
  const previewSelfLocked = !canPlanThisTurn;
  const visiblePreview = hasZombificatePlay || hasHiddenMovementPreview || hasHiddenRandomOutcome ? null : preview;
  const previewBoard = useMemo(() => visiblePreview?.board.map((card) => {
    if (card.appearance || card.abilityId === 'hidden') return card;
    const source = state?.board.find((item) => item.instanceId === card.instanceId)
      ?? state?.self.hand.find((item) => item.instanceId === card.instanceId)
      ?? [...(state?.board ?? []), ...(state?.self.hand ?? [])].find((item) => item.cardId === card.cardId);
    return source?.appearance ? { ...card, appearance: source.appearance } : card;
  }) ?? null, [visiblePreview, state]);
  useEffect(() => {
    if (!matchId || previewPhase !== 'planning' || previewSelfLocked || !previewPlan.length
      || hasZombificatePlay || hasHiddenMovementPreview || hasHiddenRandomOutcome) {
      setPreview(null);
      return;
    }
    const requestId = ++previewRequest.current;
    const timer = window.setTimeout(() => {
      const local = offlineSessionRef.current;
      if (local?.id === matchId && local.status === 'active' && local.state) {
        try {
          const predicted = previewComplexTurn(local.state, userId, previewPlan);
          const baseline = previewComplexTurn(local.state, userId, previewBaselinePlan, { skipValidation: true });
          if (requestId === previewRequest.current) {
            setPreview({
              board: predicted.state.board,
              lane_totals: predicted.state.lane_totals,
              baseline_lane_totals: baseline.state.lane_totals,
              effects: predicted.effects,
            });
          }
        } catch {
          if (requestId === previewRequest.current) {
            setPreview(null);
          }
        }
        return;
      }
      void call('preview', {
        match_id: matchId,
        plan: previewPlan,
        preview_instance_id: previewCandidateId || null,
      }).then((result) => {
        if (requestId !== previewRequest.current) return;
        if (!result.preview) {
          setPreview(null);
          return;
        }
        setPreview({ ...result.preview, effects: result.preview_effects ?? [] });
      }).catch(() => {
        if (requestId === previewRequest.current) {
          setPreview(null);
        }
      });
    }, draggingCard ? 50 : 30);
    return () => {
      window.clearTimeout(timer);
      previewRequest.current += 1;
    };
  }, [call, draggingCard, hasHiddenMovementPreview, hasHiddenRandomOutcome, hasZombificatePlay, matchId, previewBaselinePlan, previewCandidateId, previewPhase, previewPlan, previewSelfLocked, userId]);
  const occupiedMoveSlots = plannedOccupiedSlots(state?.board ?? [], plan, moveDestination, userId, plan.length);
  const moveSlotOccupied = occupiedMoveSlots.has(moveSlot);

  const clearSubmittedPlan = () => {
    setPlan([]);
    setChosenCard('');
    setChosenNullifierTargetId('');
    setNullifierTargetPending(false);
    setMovingPlannedCardId('');
    setChosenMover('');
    setChosenSoarSource('');
  };
  const perform = async (
    operation: () => Promise<MatchView>,
    successMessage?: string,
    reconcileSubmit = false,
  ) => {
    setBusy(true); setPageError('');
    const before = currentMatch.current ?? match;
    try {
      const result = await operation();
      const local = offlineSessionRef.current;
      if (result.match?.status === 'forfeited' && local?.id === result.match.id) {
        if (local.status === 'completed' || local.state?.phase === 'complete') {
          throw new Error('The server returned a forfeit for your completed bot match. The finished board is still saved locally and has not been marked as synced.');
        }
        const discarded = { ...local, status: 'synced' as const };
        await persistComplexOfflineSession(discarded);
        setLocalOfflineSession(discarded);
      }
      applyMatch(result);
      clearSubmittedPlan();
      if (successMessage) notify(successMessage, 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Complex Mode could not complete that action.';
      if (reconcileSubmit && before?.match?.id) {
        try {
          const latest = await call('state', { match_id: before.match.id });
          if (submittedTurnIsVisible(before, latest)) {
            applyMatch(latest);
            clearSubmittedPlan();
            setPageError('');
            return;
          }
        } catch {
          // Keep the original submit error when the authoritative state cannot be read.
        }
      }
      setPageError(message); notify(message, 'error');
    } finally { setBusy(false); }
  };
  const requestPublicJoin = async (room: PublicLobby) => {
    setBusy(true); setPageError('');
    try {
      await requestPublicLobbyJoin('complex', room.id, deckId);
      setLocation('/minigames?waitingLobby=1');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not request this room.';
      setPageError(message); notify(message, 'error');
    } finally { setBusy(false); }
  };

  const addPlay = (cardId = chosenCard, laneId = chosenLane, slot = chosenSlot, ecoBuilderFactorId?: string) => {
    if (!state || !cardId || !canPlanThisTurn || busy) return;
    if (plan.some((item) => item.instance_id === cardId)) return;
    const card = state.self.hand.find((item) => item.instanceId === cardId);
    if (!card) return;
    if (!canPlanCardInLane(card, laneId)) {
      setPageError('That card cannot be played into this lane or the lane has no available slot.');
      return;
    }
    const needsSide = card.abilityId === 'brooder' || card.abilityId === 'allogenic';
    const availableNullifierTargets = card.abilityId === 'nullified'
      ? complexNullifierTargets(state, state.opponent.user_id, laneId)
      : [];
    const nullifierTarget = availableNullifierTargets.find((target) =>
      target.instanceId === chosenNullifierTargetId,
    );
    const resolvedSlot = slot >= 0 ? slot : firstOpenSlot(laneId);
    const usedSlots = plannedOccupiedSlots(state.board, plan, laneId, userId, plan.length);
    if (resolvedSlot < 0 || usedSlots.has(resolvedSlot)) return;
    if (card.abilityId === 'eco_builder' && card.rarity === 'mythical' && !ecoBuilderFactorId) {
      setPendingEcoBuilderPlay({ cardId, lane: laneId, slot: resolvedSlot });
      setEcoBuilderSearch('');
      return;
    }
    setLaneSlotPages((current) => ({ ...current, [laneId]: complexSlotPageFor(resolvedSlot) }));
    if (needsSide && (!choiceSideId || cardId !== chosenCard)) {
      setChosenCard(cardId);
      setChosenSide(defaultSideForAbility(card.abilityId));
      setChosenLane(laneId);
      setChosenSlot(resolvedSlot);
      return;
    }
    if (availableNullifierTargets.length
      && (!nullifierTarget || cardId !== chosenCard || laneId !== chosenLane)) {
      setChosenCard(cardId);
      setChosenLane(laneId);
      setChosenSlot(resolvedSlot);
      setChosenNullifierTargetId('');
      setNullifierTargetPending(true);
      setPageError('');
      return;
    }
    const choices = {
      ...(needsSide && choiceSideId ? { side_user_id: choiceSideId } : {}),
      ...(nullifierTarget ? { nullifier_target_instance_id: nullifierTarget.instanceId } : {}),
      ...(ecoBuilderFactorId ? { eco_builder_factor_id: ecoBuilderFactorId } : {}),
    };
    setPlan((current) => current.some((play) => play.instance_id === cardId) ? current : [...current, {
      instance_id: cardId,
      lane: laneId,
      slot: resolvedSlot,
      ...(Object.keys(choices).length ? { choices } : {}),
    }]);
    if (cardId === chosenCard) {
      setChosenCard('');
      setChosenNullifierTargetId('');
      setNullifierTargetPending(false);
    }
    if (ecoBuilderFactorId) {
      setPendingEcoBuilderPlay(null);
      setEcoBuilderSearch('');
    }
  };
  const undoCardAction = () => {
    if (movingPlannedCardId) {
      setMovingPlannedCardId('');
      setPreview(null);
      setPageError('');
      return;
    }
    if (chosenCard) {
      setChosenCard('');
      setChosenNullifierTargetId('');
      setNullifierTargetPending(false);
      setPreview(null);
      setPageError('');
      return;
    }
    setPlan((current) => current.slice(0, -1));
    setChosenMover('');
    setChosenSoarSource('');
    setPageError('');
  };
  const selectHandCard = (card: MatchCard) => {
    if (!canPlanThisTurn || busy || plan.some((play) => play.instance_id === card.instanceId)) return;
    setSelectedBoardCardId('');
    setMovingPlannedCardId('');
    setChosenSide(defaultSideForAbility(card.abilityId));
    setChosenNullifierTargetId('');
    setNullifierTargetPending(false);
    setChosenCard((current) => current === card.instanceId ? '' : card.instanceId);
  };
  const activateHandCard = (card: MatchCard, unavailable = false) => {
    if (unavailable || chosenCard === card.instanceId) {
      inspectOwnCard(card);
      return;
    }
    selectHandCard(card);
  };
  const selectBoardCardAbility = (card: MatchCard) => {
    setChosenCard('');
    setChosenNullifierTargetId('');
    setNullifierTargetPending(false);
    setMovingPlannedCardId('');
    setPreview(null);
    setSelectedBoardCardId((current) => current === card.instanceId ? '' : card.instanceId);
  };
  const finishMatchReveal = useCallback(async (choice?: 'first' | 'second') => {
    const activeMatch = match?.match;
    const reveal = match?.reveal;
    if (!activeMatch || !state || !reveal?.active || revealFinishInFlight.current) return;
    revealFinishInFlight.current = true;
    setBusy(true);
    const isChooser = reveal.chooser_user_id === state.self.user_id;
    const firstRevealUserId = isChooser
      ? (choice === 'second' ? state.opponent.user_id : state.self.user_id)
      : null;
    const currentOffline = offlineSession?.id === activeMatch.id && offlineSession.status !== 'synced'
      ? offlineSession
      : null;
    let completedOffline = currentOffline;
    try {
      if (currentOffline) {
        completedOffline = await completeComplexOfflineReveal(currentOffline, firstRevealUserId);
        setLocalOfflineSession(completedOffline);
      }
      const result = await call('finish_reveal', {
        match_id: activeMatch.id,
        first_reveal_user_id: firstRevealUserId,
      });
      applyMatch(completedOffline
        ? viewForOfflineSession(result, completedOffline, userId)
        : result);
      setPageError('');
    } catch (error) {
      if (completedOffline) {
        applyMatch(viewForOfflineSession({
          ...match,
          reveal: { ...reveal, active: false, self_ready: true },
        }, completedOffline, userId));
        setPageError('');
      } else {
        setPageError(error instanceof Error ? error.message : 'Could not finish the card reveal.');
      }
    } finally {
      revealFinishInFlight.current = false;
      setBusy(false);
    }
  }, [applyMatch, call, match, offlineSession, setLocalOfflineSession, state, userId]);
  const rerollMatchCardPower = useCallback(async (card: MatchCard) => {
    const activeMatch = match?.match;
    if (!activeMatch || !match?.reveal?.active || !state || match.reveal.self_ready || busy) return;
    setBusy(true);
    try {
      const result = await call('reroll_power', {
        match_id: activeMatch.id,
        instance_id: card.instanceId,
      });
      const currentOffline = offlineSession?.id === activeMatch.id && offlineSession.status !== 'synced'
        ? offlineSession
        : null;
      if (currentOffline && result.offline_seed) {
        const updatedOffline = { ...currentOffline, state: result.offline_seed };
        await persistComplexOfflineSession(updatedOffline);
        setLocalOfflineSession(updatedOffline);
        applyMatch(viewForOfflineSession(result, updatedOffline, userId));
      } else {
        applyMatch(result);
      }
      setPageError('');
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not reroll that card’s Power.');
    } finally {
      setBusy(false);
    }
  }, [applyMatch, busy, call, match, offlineSession, setLocalOfflineSession, state, userId]);
  const placeHandCardInLane = (cardId: string, laneId: PlannedPlay['lane'], preferredSlot?: number) => {
    const slot = firstOpenSlot(laneId, undefined, laneSlotPages[laneId], preferredSlot);
    if (slot < 0) {
      setPageError('That lane has no open slots for your cards.');
      return;
    }
    setChosenSlot(slot);
    setChosenLane(laneId);
    addPlay(cardId, laneId, slot);
  };
  const relocatePlannedCard = (cardId: string, laneId: PlannedPlay['lane'], preferredSlot?: number) => {
    const existing = plan.find((play) => play.instance_id === cardId && play.action !== 'move');
    const card = state?.self.hand.find((item) => item.instanceId === cardId);
    if (!existing || !card) return;
    if (!canPlanCardInLane(card, laneId, cardId)) {
      setPageError('That card cannot be moved into this lane. Try another highlighted lane.');
      return;
    }
    const slot = firstOpenSlot(laneId, cardId, laneSlotPages[laneId], preferredSlot);
    if (slot < 0) return;
    setPlan((current) => current.map((play) => play.instance_id === cardId
      ? { ...play, lane: laneId, slot }
      : play));
    const page = complexSlotPageFor(slot);
    setLaneSlotPages((current) => current[laneId] === page ? current : { ...current, [laneId]: page });
    setChosenCard('');
    setPageError('');
    setMovingPlannedCardId('');
  };
  const planAbilityMove = (cardId: string, laneId: PlannedPlay['lane'], preferredSlot?: number) => {
    const result = buildAbilityMovePlan(cardId, laneId, preferredSlot);
    if (result.play) {
      setPlan((current) => current.some((play) => play.instance_id === cardId)
        ? current
        : [...current, result.play!]);
      setLaneSlotPages((current) => ({ ...current, [laneId]: complexSlotPageFor(result.play!.slot) }));
      setPageError('');
    } else if (result.error) setPageError(result.error);
  };
  const selectPlannedCardToMove = (cardId: string) => {
    setSelectedBoardCardId('');
    setChosenCard('');
    setMovingPlannedCardId((current) => current === cardId ? '' : cardId);
    setHoveredLane(null);
    setPageError('');
  };
  const laneTargetAtPointer = (clientX: number, clientY: number): LanePointerTarget | null => {
    const target = document.elementFromPoint(clientX, clientY);
    const laneElement = target?.closest<HTMLElement>('[data-complex-lane]');
    const lane = laneElement?.dataset.complexLane;
    if (!LANES.includes(lane as PlannedPlay['lane'])) return null;
    const slotElement = target?.closest<HTMLElement>('[data-complex-slot-index]');
    const slotLane = slotElement?.closest<HTMLElement>('[data-complex-lane]');
    const slotIndex = Number(slotElement?.dataset.complexSlotIndex);
    const slotIsOpen = slotLane === laneElement && slotElement?.dataset.slotAvailable === 'true'
      && Number.isInteger(slotIndex) && slotIndex >= 0;
    return { lane: lane as PlannedPlay['lane'], ...(slotIsOpen ? { slot: slotIndex } : {}) };
  };
  const nearbyLastHandDropTarget = (pointerId: number, clientX: number, clientY: number): LanePointerTarget | null => {
    const lastTarget = lastHandDropTarget.current;
    if (!lastTarget || lastTarget.pointerId !== pointerId) return null;
    const laneElement = Array.from(document.querySelectorAll<HTMLElement>('[data-complex-lane]'))
      .find((element) => element.dataset.complexLane === lastTarget.target.lane);
    if (!laneElement) return null;
    const rect = laneElement.getBoundingClientRect();
    const edgeTolerance = 24;
    return clientX >= rect.left - edgeTolerance && clientX <= rect.right + edgeTolerance
      && clientY >= rect.top - edgeTolerance && clientY <= rect.bottom + edgeTolerance
      ? lastTarget.target
      : null;
  };
  const isHandAtPointer = (clientX: number, clientY: number) =>
    Boolean(document.elementFromPoint(clientX, clientY)?.closest('.complex-battle-hand'));
  const beginHandPointerDrag = (event: ReactPointerEvent<HTMLDivElement>, cardId: string) => {
    const plannedPlay = plan.find((play) => play.instance_id === cardId && play.action !== 'move');
    if (!state || !canPlanThisTurn || busy
      || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (event.target instanceof HTMLElement && event.target.closest('.complex-hand-unplan')) return;
    lastHandDropTarget.current = null;
    setSelectedBoardCardId('');
    suppressHandCardClick.current = '';
    const drag: HandPointerDrag = {
      pointerId: event.pointerId,
      cardId,
      planned: Boolean(plannedPlay),
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      scrollingHand: false,
      longPressed: false,
      holdTimer: 0,
    };
    drag.holdTimer = window.setTimeout(() => {
      const active = handPointerDrag.current;
      const card = state.self.hand.find((item) => item.instanceId === cardId);
      if (!active || active.pointerId !== event.pointerId || active.dragging || !card) return;
      active.longPressed = true;
      suppressHandCardClick.current = cardId;
      inspectOwnCard(card);
    }, CARD_INSPECTION_HOLD_MS);
    handPointerDrag.current = drag;
    // Capture immediately so pointer-move events keep reaching the hand card as
    // the pointer crosses into a lane; short taps are handled by the wrapper fallback below.
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
  };
  const beginPlannedCardPointerDrag = (event: ReactPointerEvent<HTMLDivElement>, cardId: string) => {
    if (event.target instanceof HTMLElement && event.target.closest('.complex-pending-move')) return;
    if (!state || !canPlanThisTurn || busy || !plan.some((play) => play.instance_id === cardId && play.action !== 'move')
      || (event.pointerType === 'mouse' && event.button !== 0)) return;
    lastHandDropTarget.current = null;
    setSelectedBoardCardId('');
    suppressPlannedCardClick.current = '';
    const drag: HandPointerDrag = {
      pointerId: event.pointerId,
      cardId,
      planned: true,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      scrollingHand: false,
      longPressed: false,
      holdTimer: 0,
    };
    drag.holdTimer = window.setTimeout(() => {
      const active = handPointerDrag.current;
      const card = state.self.hand.find((item) => item.instanceId === cardId);
      if (!active || active.pointerId !== event.pointerId || active.dragging || !card) return;
      active.longPressed = true;
      suppressPlannedCardClick.current = cardId;
      inspectOwnCard(card);
    }, CARD_INSPECTION_HOLD_MS);
    handPointerDrag.current = drag;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
  };
  const beginBoardAbilityPointerDrag = (event: ReactPointerEvent<HTMLDivElement>, card: MatchCard) => {
    if (!state || !canPlanThisTurn || busy || !canStartAbilityMove(card)
      || (event.pointerType === 'mouse' && event.button !== 0)) return;
    lastHandDropTarget.current = null;
    setSelectedBoardCardId('');
    setChosenCard('');
    setMovingPlannedCardId('');
    suppressBoardCardClick.current = '';
    capturedBoardCardClick.current = card.instanceId;
    const drag: HandPointerDrag = {
      pointerId: event.pointerId,
      cardId: card.instanceId,
      planned: false,
      board: true,
      startX: event.clientX,
      startY: event.clientY,
      dragging: false,
      scrollingHand: false,
      longPressed: false,
      holdTimer: 0,
    };
    drag.holdTimer = window.setTimeout(() => {
      const active = handPointerDrag.current;
      if (!active || active.pointerId !== event.pointerId || active.dragging) return;
      active.longPressed = true;
      inspectOwnCard(card);
    }, CARD_INSPECTION_HOLD_MS);
    handPointerDrag.current = drag;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
  };
  const moveHandPointerDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = handPointerDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.dragging && drag.holdTimer && Math.hypot(dx, dy) >= 3) {
      window.clearTimeout(drag.holdTimer);
      drag.holdTimer = 0;
    }
    if (!drag.planned && !drag.board && !drag.dragging && event.pointerType === 'touch' && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      drag.scrollingHand = true;
      suppressHandCardClick.current = drag.cardId;
      return;
    }
    if (drag.scrollingHand) return;
    if (drag.longPressed) return;
    if (!drag.dragging && Math.hypot(dx, dy) < 9) return;
    if (!drag.dragging) {
      window.clearTimeout(drag.holdTimer);
      drag.dragging = true;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
      if (drag.planned) {
        setChosenCard('');
        setDraggingPlannedCardId(drag.cardId);
      } else if (drag.board) {
        setChosenCard('');
        setDraggingPlannedCardId('');
        setDraggingBoardCardId(drag.cardId);
      } else {
        suppressHandCardClick.current = drag.cardId;
        setMovingPlannedCardId('');
        const draggedHandCard = state?.self.hand.find((card) => card.instanceId === drag.cardId);
        if (draggedHandCard) setChosenSide(defaultSideForAbility(draggedHandCard.abilityId));
        setChosenCard(drag.cardId);
      }
      setDraggingCard(drag.cardId);
      setHoveredLane(null);
    }
    if (event.cancelable) event.preventDefault();
    updateDragPreviewPosition(event.clientX, event.clientY);
    const pointerTarget = document.elementFromPoint(event.clientX, event.clientY);
    const laneTarget = laneTargetAtPointer(event.clientX, event.clientY);
    const lane = laneTarget?.lane ?? null;
    const overHand = drag.planned && Boolean(pointerTarget?.closest('.complex-battle-hand'));
    if (lane) {
      const slot = laneTarget?.slot ?? firstOpenSlot(
        lane,
        drag.planned ? drag.cardId : undefined,
        laneSlotPages[lane],
      );
      const card = drag.board
        ? ownBoard.find((item) => item.instanceId === drag.cardId)
        : state?.self.hand.find((item) => item.instanceId === drag.cardId);
      const canDrop = drag.board
        ? Boolean(buildAbilityMovePlan(drag.cardId, lane, slot).play)
        : card !== undefined && slot >= 0 && canPlanCardInLane(card, lane, drag.cardId);
      if (card && slot >= 0 && canDrop) {
        lastHandDropTarget.current = { pointerId: drag.pointerId, target: { lane, slot } };
        const page = complexSlotPageFor(slot);
        setLaneSlotPages((current) => current[lane] === page ? current : { ...current, [lane]: page });
      } else {
        lastHandDropTarget.current = null;
      }
    }
    setHandDropTarget((current) => current === overHand ? current : overHand);
    const targetLane = overHand ? null : lane;
    setHoveredLane((current) => current === targetLane ? current : targetLane);
  };
  const finalizeHandPointerDrag = (pointerId: number, clientX: number, clientY: number, cancelled = false) => {
    const drag = handPointerDrag.current;
    if (!drag || drag.pointerId !== pointerId) return;
    window.clearTimeout(drag.holdTimer);
    const currentTarget = cancelled ? null : laneTargetAtPointer(clientX, clientY);
    const target = currentTarget ?? (!cancelled ? nearbyLastHandDropTarget(pointerId, clientX, clientY) : null);
    const returnToHand = !cancelled && drag.planned && drag.dragging && isHandAtPointer(clientX, clientY);
    handPointerDrag.current = null;
    lastHandDropTarget.current = null;
    if (returnToHand) {
      setPlan((current) => current.filter((play) => play.instance_id !== drag.cardId));
      setPreview(null);
      setChosenCard('');
      setMovingPlannedCardId('');
      setChosenMover('');
      setChosenSoarSource('');
      setPageError('');
    } else if (drag.dragging && target) {
      if (drag.board) {
        planAbilityMove(drag.cardId, target.lane, target.slot);
      } else if (drag.planned) relocatePlannedCard(drag.cardId, target.lane, target.slot);
      else placeHandCardInLane(drag.cardId, target.lane, target.slot);
    }
    else if (drag.longPressed) {
      if (drag.board) suppressBoardCardClick.current = drag.cardId;
      else if (drag.planned) suppressPlannedCardClick.current = drag.cardId;
      else suppressHandCardClick.current = drag.cardId;
    } else if (!cancelled && !drag.dragging && !drag.planned && !drag.scrollingHand) {
      const card = state?.self.hand.find((item) => item.instanceId === drag.cardId);
      if (card) {
        activateHandCard(
          card,
          Boolean(state?.unavailable_card_ids?.includes(card.cardId) || state?.unavailable_instance_ids?.includes(card.instanceId)),
        );
        suppressHandCardClick.current = drag.cardId;
      }
    }
    if (drag.dragging) {
      if (drag.board) suppressBoardCardClick.current = drag.cardId;
      else if (drag.planned) suppressPlannedCardClick.current = drag.cardId;
      else suppressHandCardClick.current = drag.cardId;
    }
    if (drag.scrollingHand) suppressHandCardClick.current = drag.cardId;
    setDraggingCard('');
    setDraggingPlannedCardId('');
    setDraggingBoardCardId('');
    setHandDropTarget(false);
    setHoveredLane(null);
  };
  finalizeHandPointerDragRef.current = finalizeHandPointerDrag;
  const endHandPointerDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    finalizeHandPointerDrag(event.pointerId, event.clientX, event.clientY, cancelled);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {}
  };
  const handleHandDrop = (event: DragEvent<HTMLElement>, laneId: PlannedPlay['lane']) => {
    event.preventDefault();
    const cardId = event.dataTransfer.getData('text/plain');
    if (!cardId) return;
    placeHandCardInLane(cardId, laneId);
  };
  const addSpecialMove = () => {
    if (!movingCard || !state || movingCard.lane === moveDestination || moveSlotOccupied) return;
    setPlan((current) => [...current, {
      action: 'move',
      instance_id: movingCard.instanceId,
      lane: moveDestination,
      slot: moveSlot,
      ...(activeMoveMode === 'soar' && selectedSoarSource
        ? { choices: { soar_source_instance_id: selectedSoarSource.instanceId } }
        : {}),
      ...(['migration_charm','wild_passage','lane_breaker'].includes(activeMoveMode)
        ? { choices: { roguelite_move_relic: activeMoveMode } }
        : {}),
    }]);
    setLaneSlotPages((current) => ({ ...current, [moveDestination]: complexSlotPageFor(moveSlot) }));
    setChosenMover('');
    setChosenSoarSource('');
  };
  const laneFactorDefinition = (factor: string) => COMPLEX_LANE_FACTORS.find((item) => item.id === factor);
  const laneLabel = (factor: string) => laneFactorDefinition(factor)?.name ?? factor.replaceAll('_', ' ');
  const laneLockNoticeKey = matchId && state ? `${matchId}:${state.turn}` : '';
  const laneLockTargetName = match?.roguelite?.laneLockTarget
    ? state?.lanes.find((lane) => lane.id === match.roguelite?.laneLockTarget)?.factor
    : undefined;
  const shouldShowLaneLockNotice = Boolean(
    match?.roguelite?.cursedRelics?.some((relic) => relic.id === 'lane_lock')
      && match.roguelite.laneLockTarget
      && state?.phase === 'planning'
      && state.turn <= 2
      && !resolutionPlayback
      && laneLockNoticeKey !== dismissedLaneLockNoticeKey,
  );
  const laneDescription = (factor: string) => laneFactorDefinition(factor)?.description ?? 'No additional lane rule is defined.';
  const laneTotals = (lane: string) => state?.lane_totals?.[userId]?.[lane] ?? 0;
  const opponentLaneTotals = (lane: string) => state?.lane_totals?.[state.opponent.user_id]?.[lane] ?? 0;
  const projectedTotal = (ownerId: string, lane: string) => visiblePreview?.lane_totals?.[ownerId]?.[lane] ?? 0;
  const previewPowerChange = (card: MatchCard) => {
    if (resolutionPlayback || hasHiddenRandomOutcome) return null;
    const current = state?.board.find((item) => item.instanceId === card.instanceId);
    if (!current) return previewPlan.some((play) => play.instance_id === card.instanceId) ? card.currentPower : null;
    const delta = card.currentPower - current.currentPower;
    return delta ? delta : null;
  };
  const draggingSourceCard = draggingCard
    ? state?.self.hand.find((card) => card.instanceId === draggingCard)
      ?? ownBoard.find((card) => card.instanceId === draggingCard)
      ?? null
    : null;
  // Keep the floating card tied to its source data so async lane previews never
  // swap the artwork node under the pointer while a player is dragging.
  const draggingVisualCard = draggingSourceCard;
  const dragCanDropInHoveredLane = Boolean(hoveredLane && draggingSourceCard && (
    draggingBoardCardId
      ? buildAbilityMovePlan(draggingBoardCardId, hoveredLane).play
      : draggingPlannedCardId
        ? plan.some((play) => play.instance_id === draggingPlannedCardId && play.lane !== hoveredLane)
          && canPlanCardInLane(draggingSourceCard, hoveredLane!, draggingPlannedCardId)
        : canPlanCardInLane(draggingSourceCard, hoveredLane!)
  ));
  const dragLanePowerDelta = visiblePreview && hoveredLane
    ? projectedTotal(userId, hoveredLane) - laneTotals(hoveredLane)
    : null;
  const dragCardPowerDelta = visiblePreview && hoveredLane
    ? projectedTotal(userId, hoveredLane) - (visiblePreview.baseline_lane_totals?.[userId]?.[hoveredLane] ?? laneTotals(hoveredLane))
    : null;
  const dragPowerPill = !hoveredLane
    ? { tone: 'pending', title: 'Drag over a lane', detail: 'Power preview' }
    : !dragCanDropInHoveredLane
      ? { tone: 'invalid', title: 'Can’t play here', detail: 'Choose another lane' }
      : dragCardPowerDelta === null || dragLanePowerDelta === null
        ? { tone: 'pending', title: 'Checking power…', detail: 'Lane preview' }
        : {
          tone: dragCardPowerDelta > 0 ? 'positive' : dragCardPowerDelta < 0 ? 'negative' : 'neutral',
          title: dragCardPowerDelta > 0
            ? `Card +${dragCardPowerDelta} Power`
            : dragCardPowerDelta < 0
              ? `Card ${dragCardPowerDelta} Power`
              : 'Card: no change',
          detail: `Lane total ${dragLanePowerDelta > 0 ? '+' : ''}${dragLanePowerDelta}`,
        };
  const playbackEffects = activeResolutionStep && resolutionPlayback
    ? complexBattleEffectCues(
      resolutionPlayback.index > 0
        ? resolutionPlayback.steps[resolutionPlayback.index - 1].board
        : resolutionPlayback.startState.board,
      activeResolutionStep,
    ).map(cue => ({
      ...cue,
      key: `${resolutionPlayback.matchId}:${resolutionPlayback.turn}:${resolutionPlayback.index}:${cue.instanceId}:${cue.abilityId}`,
    }))
    : [];
  const revealEffectByInstance = new Map((resolutionPlayback ? playbackEffects : revealEffects)
    .map((effect) => [effect.instanceId, effect]));
  const resolutionPowerChangeByInstance = new Map((activeResolutionStep?.power_changes ?? [])
    .map((change) => [change.instanceId, change]));
  const finalTurnPowerChangeByInstance = actualState?.phase === 'complete' && !resolutionPlayback
    ? summarizeFinalTurnPowerChanges(actualState.resolution_steps ?? [])
    : new Map<string, number>();
  const remainingSeconds = match?.match?.status === 'planning' && match.match.turn_deadline_at
    && !match.match.guest_is_bot
    ? Math.max(0, Math.ceil((Date.parse(match.match.turn_deadline_at) - clockNow) / 1000))
    : null;
  const revealRemainingSeconds = !match?.roguelite && match?.match?.status === 'planning' && match.reveal?.active && match.reveal.deadline_at
    ? Math.max(0, Math.ceil((Date.parse(match.reveal.deadline_at) - clockNow) / 1000))
    : null;
  useEffect(() => {
    const deadline = match?.match?.turn_deadline_at;
    if (remainingSeconds !== 0 || !matchId || !deadline) return;
    const key = `${matchId}:${deadline}`;
    if (processedDeadline.current === key) return;
    processedDeadline.current = key;
    void refreshMatch();
  }, [match?.match?.turn_deadline_at, matchId, refreshMatch, remainingSeconds]);
  useEffect(() => {
    if (revealRemainingSeconds !== 0 || !matchId || !match?.reveal?.active || !match.reveal.deadline_at) return;
    const key = `${matchId}:${match.reveal.deadline_at}`;
    if (processedRevealDeadline.current === key) return;
    processedRevealDeadline.current = key;
    void finishMatchReveal(revealOrderChoice);
  }, [finishMatchReveal, match?.reveal?.active, match?.reveal?.deadline_at, matchId, revealOrderChoice, revealRemainingSeconds]);
  useEffect(() => {
    const blockedRelicId = match?.roguelite?.blockedPlayerRelic?.id;
    if (!blockedRelicId) {
      setShowBlockedRelicNotice(false);
      return;
    }
    setShowBlockedRelicNotice(true);
    const timer = window.setTimeout(() => setShowBlockedRelicNotice(false), 6000);
    return () => window.clearTimeout(timer);
  }, [match?.match?.id, match?.roguelite?.blockedPlayerRelic?.id]);

  const lockTurn = async () => {
    if (!matchId) throw new Error('This match is no longer available.');
    if (draftSaveTimer.current !== null) {
      window.clearTimeout(draftSaveTimer.current);
      draftSaveTimer.current = null;
    }
    await draftSaveQueue.current.catch(() => undefined);
    if (!match?.match?.guest_is_bot) {
      await saveDraft({ match_id: matchId, plan });
    }
    return call('submit', { match_id: matchId, version: match?.match?.version, plan });
  };
  const submitOfflineTurn = async () => {
    const current = offlineSessionRef.current;
    if (!current || current.id !== matchId || !state || !current.state || current.status !== 'active') {
      const message = 'This bot match is out of sync. Refresh the match before ending your turn.';
      setPageError(message);
      notify(message, 'error');
      return;
    }
    const issues = validateComplexPlan(current.state, userId, plan);
    if (issues.length) {
      setPageError(issues[0]);
      notify(issues[0], 'error');
      return;
    }
    setBusy(true);
    setPageError('');
    try {
      const botPlan = buildComplexBotPlan(current.state);
      let nextState = resolveComplexTurn(current.state, {
        [userId]: plan,
        [COMPLEX_BOT_USER_ID]: botPlan,
      });
      while (nextState.pendingCatalystChoices?.[0]?.ownerId === COMPLEX_BOT_USER_ID) {
        const lane = getCatalystChoiceLanes(nextState, COMPLEX_BOT_USER_ID)[0] ?? null;
        nextState = resolveCatalystChoice(nextState, COMPLEX_BOT_USER_ID, lane);
      }
      if (nextState.pendingCatalystTurn?.completed) delete nextState.pendingCatalystTurn;
      const next: ComplexOfflineSession = {
        ...current,
        state: nextState,
        payload: { ...current.payload, turns: [...current.payload.turns, plan], draft: [] },
      };
      const saved = nextState.phase === 'complete' && !nextState.pendingCatalystChoices?.length
        ? await completeComplexOfflineSession(next)
        : (await persistComplexOfflineSession(next), next);
      setLocalOfflineSession(saved);
      const base = currentMatch.current ?? match;
      if (base) applyMatch(viewForOfflineSession(base, saved, userId));
      setPlan([]);
      setChosenCard('');
      setMovingPlannedCardId('');
      setHoveredLane(null);
      if (nextState.phase === 'complete' && navigator.onLine) await syncOfflineResults();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The offline turn could not be saved.';
      setPageError(message);
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const activateCatalystLane = async (lane: PlannedPlay['lane']) => {
    const sourceInstanceId = selectedCatalystCardId;
    if (!matchId || !sourceInstanceId || !canPlanThisTurn || busy) return;
    setBusy(true);
    setPageError('');
    try {
      if (isOfflineBotMatch) {
        const current = offlineSessionRef.current;
        if (!current || current.id !== matchId || !current.state) {
          throw new Error('This bot match is out of sync. Refresh the match before activating Catalyst.');
        }
        const nextState = activateMythicalCatalyst(current.state, userId, sourceInstanceId, lane);
        const next: ComplexOfflineSession = { ...current, state: nextState };
        await persistComplexOfflineSession(next);
        setLocalOfflineSession(next);
        const base = currentMatch.current ?? match;
        if (base) applyMatch(viewForOfflineSession(base, next, userId));
      } else {
        if (!match?.match) throw new Error('This match is out of sync. Refresh before activating Catalyst.');
        const next = await call('catalyst_activate', {
          match_id: matchId,
          version: match.match.version,
          source_instance_id: sourceInstanceId,
          lane,
        });
        applyMatch(next);
      }
      setSelectedCatalystCardId('');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Catalyst could not trigger the selected lane.';
      setPageError(message);
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const chooseCatalystLane = async (lane: PlannedPlay['lane'] | null) => {
    if (!matchId || !actualState?.self.pending_catalyst_choice) return;
    if (!isOfflineBotMatch) {
      if (!match?.match) return;
      await perform(() => call('catalyst_choice', {
        match_id: matchId,
        version: match.match!.version,
        lane,
      }));
      return;
    }
    const current = offlineSessionRef.current;
    if (!current || current.id !== matchId || !current.state) {
      setPageError('This bot match is out of sync. Refresh the match before choosing a Catalyst lane.');
      return;
    }
    setBusy(true);
    setPageError('');
    try {
      let nextState = resolveCatalystChoice(current.state, userId, lane);
      while (nextState.pendingCatalystChoices?.[0]?.ownerId === COMPLEX_BOT_USER_ID) {
        const botLane = getCatalystChoiceLanes(nextState, COMPLEX_BOT_USER_ID)[0] ?? null;
        nextState = resolveCatalystChoice(nextState, COMPLEX_BOT_USER_ID, botLane);
      }
      if (nextState.pendingCatalystTurn?.completed) delete nextState.pendingCatalystTurn;
      const next: ComplexOfflineSession = { ...current, state: nextState };
      const saved = nextState.phase === 'complete' && !nextState.pendingCatalystChoices?.length
        ? await completeComplexOfflineSession(next)
        : (await persistComplexOfflineSession(next), next);
      setLocalOfflineSession(saved);
      const base = currentMatch.current ?? match;
      if (base) applyMatch(viewForOfflineSession(base, saved, userId));
      if (saved.state?.phase === 'complete' && !saved.state.pendingCatalystChoices?.length && navigator.onLine) {
        await syncOfflineResults();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Catalyst could not trigger the selected lane.';
      setPageError(message);
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const handleEndTurnPress = () => {
    if (busy || !canPlanThisTurn) return;
    if (!confirmEndTurn) {
      setConfirmEndTurn(true);
      return;
    }
    setConfirmEndTurn(false);
    setExpandedLaneFactors(new Set());
    if (isOfflineBotMatch) void submitOfflineTurn();
    else void perform(lockTurn, undefined, true);
  };

  const prepareBotMatch = async () => {
    if (!navigator.onLine) throw new Error('Connect to the internet to start a bot match.');
    // Upload older completed games in the background. A stuck receipt stays on
    // this device, but must not keep the player out of a new local bot match.
    void syncOfflineResults();
    const created = await call('create_bot', { deck_id: deckId });
    if (!created.match?.id || !created.offline_seed || !created.state) {
      throw new Error('The bot match could not be prepared. Check your connection and try again.');
    }
    const prepared = await prepareComplexOfflineSession(userId, created.match.id, created.offline_seed, {
      match: created.match,
      appearances: offlineAppearanceRows(created),
    });
    setLocalOfflineSession(prepared);
    return viewForOfflineSession(created, prepared, userId);
  };
  const playAgain = () => {
    const completed = match?.match;
    if (!completed) return;
    if (completed.guest_is_bot) {
      void perform(prepareBotMatch);
      return;
    }
    const action = completed.is_public ? 'create_public' : 'create';
    const successMessage = completed.is_public
      ? 'New public room created.'
      : 'New private match room created. Share its code with your opponent.';
    void perform(() => call(action, { deck_id: deckId }), successMessage);
  };

  if (expectsRoguelite && (!requestedMatchId || match?.match?.id !== requestedMatchId)) {
    return <main className="page-wrap complex-match complex-roguelite-route-state" data-testid="page-roguelite-match-loading">
      {pageError
        ? <section className="panel complex-roguelite-route-message" role="alert" data-testid="state-roguelite-match-error">
            <h1>Could not open your Roguelite match</h1>
            <p>{pageError}</p>
            <Link className="btn secondary" href="/complex-roguelite">Return to your run</Link>
          </section>
        : <section className="panel complex-roguelite-route-message" role="status" aria-live="polite" data-testid="state-roguelite-match-loading-message">
            <LoaderCircle size={28} className="complex-roll-spinner" aria-hidden="true" />
            <div><h1>Opening your Roguelite match</h1><p>Loading your battle and run state…</p></div>
          </section>}
    </main>;
  }

  return <main
    className={`page-wrap complex-match ${match?.roguelite ? 'is-roguelite' : ''} ${immersiveMatch ? 'is-immersive' : ''} ${finishedMatch ? 'is-finished' : ''} ${showRogueliteRelics ? 'is-showing-roguelite-relics' : ''} ${skipAllFxEnabled ? 'is-skip-fx' : ''}`}
    data-complex-card-fx={cardEffectsEnabled ? 'on' : 'off'}
    onContextMenu={(event) => { if (immersiveMatch) event.preventDefault(); }}
  >
    <header className="page-heading">
      <div><div className="eyebrow">Battle Arena · Complex Mode</div><h1>Play a match</h1><p className="subhead">Play a bot, host a public room, or create a private match. Place cards from your hand, then lock your turn.</p></div>
      <Link className="btn ghost" href="/complex-decks"><ArrowLeft size={16} />Decks</Link>
    </header>
    {pageError && <TransientMatchNotice
      className="notice error complex-match-error"
      role="alert"
      message={pageError}
      onDismiss={dismissPageError}
      testId="error-complex-match"
    />}
    {match?.appearance_warning && <TransientMatchNotice
      key={match.appearance_warning}
      className="notice complex-match-warning"
      message={match.appearance_warning}
      testId="warning-complex-card-appearance"
    />}
    {!match?.match && <section className="panel complex-match-lobby">
      {offlineSyncError && <TransientMatchNotice
        key={offlineSyncError}
        className="notice complex-match-warning"
        message={`${offlineSyncError} You can still start another bot match; the saved result will be retried in the background.`}
        testId="notice-pending-complex-result"
      >
        <button type="button" className="btn secondary" onClick={() => void syncOfflineResults()} disabled={!navigator.onLine} data-testid="button-retry-pending-complex-result">
          {navigator.onLine ? 'Retry saved result upload' : 'Waiting for connection'}
        </button>
      </TransientMatchNotice>}
      <label className="field"><span>Choose a saved deck</span><select className="select" value={deckId} onChange={(event) => setDeckId(event.target.value)} data-testid="select-complex-match-deck">
        {decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name} · {deck.card_ids.length}/16</option>)}
      </select></label>
      <div className="complex-lobby-actions">
        <button type="button" className="btn" onClick={() => void perform(prepareBotMatch)} disabled={busy || !deckId} data-testid="button-create-complex-bot-match"><Swords size={17} />Play a bot</button>
        <button type="button" className="btn secondary" onClick={() => void perform(() => call('create_public', { deck_id: deckId }), 'Public Complex Mode room created.')} disabled={busy || !deckId} data-testid="button-create-complex-public-match"><Swords size={17} />Create public room</button>
        <button type="button" className="btn ghost" onClick={() => void perform(() => call('create', { deck_id: deckId }), 'Private match room created. Share its code with your opponent.')} disabled={busy || !deckId} data-testid="button-create-complex-match"><LockKeyhole size={17} />Private match</button>
        <div className="complex-join-row"><label className="field"><span>Opponent’s match code</span><input className="input" value={roomCode} maxLength={6} onChange={(event) => setRoomCode(event.target.value.toUpperCase())} placeholder="6 characters" data-testid="input-complex-match-code" /></label>
          <button type="button" className="btn secondary" onClick={() => void perform(() => call('join', { deck_id: deckId, code: roomCode }), 'Joined match.')} disabled={busy || !deckId || roomCode.length !== 6} data-testid="button-join-complex-match">Join</button></div>
      </div>
      <HumanMatchBonusNote testId="notice-complex-human-match-bonus" />
      <div className="notice complex-public-waiting-note" data-testid="notice-complex-public-waiting">
        Public-room hosts can play offline minigames against bots while they wait. A join request shows the player’s name and avatar; accept within 30 seconds to return to battle. Declining or not responding closes the room. YouKnow is excluded because its timer may continue if you leave.
      </div>
      <PublicRoomList game="complex" title="Open Complex Mode rooms" testPrefix="complex" disabled={busy || !deckId} busyId={busy ? 'request' : ''} onJoin={(room) => void requestPublicJoin(room)} />
      {!decks.length && <p className="row-sub">Save a legal 16-card deck before starting a match.</p>}
    </section>}
    <section className="panel complex-stats" data-testid="panel-complex-mode-stats">
      <div>
        <div className="eyebrow">Complex Mode progress</div>
        <h2>Win streak and weekly standings</h2>
        {complexStats ? <div className="complex-stats-summary">
          <span><Flame size={15} aria-hidden="true" /> Current streak: <strong>{complexStats.current_streak}</strong></span>
          <span>Best streak: <strong>{complexStats.best_streak}</strong></span>
          <span>Next win bonus: <strong>+{complexStats.next_bonus} coins</strong> before any Double Weekend bonus</span>
          {complexStats.own_position != null && <span>Your weekly rank: <strong>#{complexStats.own_position}</strong></span>}
        </div> : <p className="row-sub">Loading your Complex Mode streak and standings…</p>}
        <p className="row-sub">Complex Mode keeps its own streak. Each win adds 5 coins per current streak win; losses and draws reset it. Weekly wins are separate from Simple Mode and reset Monday at midnight Eastern.</p>
      </div>
      <div>
        <h3>Weekly Complex Mode leaderboard</h3>
        {statsError && <p className="row-sub" role="status">{statsError}</p>}
        {complexStats?.leaderboard.length ? <ol className="complex-leaderboard" aria-label="Weekly Complex Mode leaderboard">
          {complexStats.leaderboard.map((entry) => <li className={entry.user_id === userId ? 'you' : ''} key={entry.user_id}>
            <span>#{entry.position}</span><span>{entry.user_id === userId ? 'You' : entry.username}</span><strong>{entry.wins} wins</strong>
          </li>)}
        </ol> : complexStats && <p className="row-sub">No Complex Mode wins have been recorded this week yet.</p>}
      </div>
    </section>
    {match?.match && <section className={`complex-match-room${!selectedBoardCard && !selectedHandCard && !movingPlannedCard && plan.length === 0 ? ' is-idle-hand' : ''}${state?.self.hand.length === 0 ? ' is-empty-hand' : ''}`}>
      {state?.self.waiting_for_catalyst && !resolutionPlayback && <TransientMatchNotice
        key={`catalyst-waiting-${match.match.id}`}
        className="notice complex-catalyst-waiting"
        message="Waiting for your opponent to choose a lane for Catalyst."
        testId="notice-waiting-for-catalyst"
      />}
      {state ? <div className="complex-battle-topbar">
        <div className="complex-battle-opponent">
          <span className={`complex-opponent-avatar-frame${match.roguelite?.boss ? ' roguelite-boss-avatar-frame' : ''}`} data-testid={match.roguelite?.boss ? 'roguelite-boss-avatar-frame' : undefined}>
            <PlayerAvatar
              name={match.match.guest_is_bot ? (match.match.opponent_name || 'Beast Bot') : opponentAvatar?.username?.trim() || 'Opponent'}
              imageUrl={match.match.guest_is_bot ? rogueliteOpponentAvatarUrl : opponentAvatar?.avatar_url}
              borderKey={match.roguelite?.opponentAvatarBorder ?? opponentAvatar?.avatar_border}
              hatKey={match.roguelite?.opponentAvatarHat ?? opponentAvatar?.avatar_hat}
              bot={match.match.guest_is_bot}
              showBotHat={Boolean(match.roguelite?.opponentAvatarHat)}
              botKey="complex-mode"
              previewNameDark={Boolean(match.roguelite && match.match.guest_is_bot)}
              size={34}
              decorative
              previewable
              previewAsButton
            />
          </span>
          <div className="complex-battle-opponent-summary">
            {currentFirstRevealPlayerId && <small className="complex-opponent-reveal-order" data-testid="text-complex-opponent-reveal-order">
              Reveals {currentFirstRevealPlayerId === state.opponent.user_id ? '1st' : '2nd'}
            </small>}
          <strong title={match.match.guest_is_bot ? (match.match.opponent_name || 'Beast Bot') : opponentAvatar?.username?.trim() || 'Opponent'}>{match.match.guest_is_bot ? (match.match.opponent_name || 'Beast Bot') : opponentAvatar?.username?.trim() || 'Opponent'}</strong>
            {state.opponent.locked && <small className="complex-opponent-turn-status">Turn locked</small>}
          </div>
          {match.match.guest_is_bot && botDialogue && <div
            className={`complex-bot-speech-bubble is-${botDialogue.kind}${botDialogue.boss ? ' is-boss' : ''}`}
            role="status"
            aria-live="polite"
            data-testid="complex-bot-speech"
          >
            {botDialogue.boss && <span className="complex-bot-speech-badge">Boss</span>}
            <span>{botDialogue.text}</span>
          </div>}
        </div>
        {match.roguelite && <span
          className="complex-battle-floor-indicator"
          data-testid="text-roguelite-current-floor"
          aria-label={`Roguelite floor ${match.roguelite.level}`}
        >Floor {match.roguelite.level}</span>}
        <div className="complex-battle-turn">
          <div className="complex-battle-turn-row">
            <strong key={state.turn}>Turn {state.turn}<small> / {state.turn_limit ?? '—'}</small></strong>
            {currentFirstRevealPlayerId && <span
              className="complex-reveal-order-indicator"
              title={`Your cards reveal ${currentFirstRevealPlayerId === userId ? 'first' : 'second'} at the end of each turn.`}
              aria-label={`Your cards reveal ${currentFirstRevealPlayerId === userId ? 'first' : 'second'} at the end of each turn.`}
              data-testid="text-complex-reveal-order"
            >You {currentFirstRevealPlayerId === userId ? '1st' : '2nd'}</span>}
          </div>
          <div className="complex-fx-toggle-group" role="group" aria-label="Complex Mode visual effects">
            <button
              type="button"
              className={`complex-battle-effects-toggle complex-battle-skip-fx-toggle ${skipAllFxEnabled ? 'is-on' : 'is-off'}`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                toggleSkipAllFx();
              }}
              aria-pressed={skipAllFxEnabled}
              aria-label={`${skipAllFxEnabled ? 'Turn off' : 'Turn on'} animation skipping for Complex Mode matches`}
              title={`Skip all match animations is ${skipAllFxEnabled ? 'on' : 'off'}. This preference is saved for future matches.`}
              data-testid="button-toggle-complex-skip-fx"
            ><FastForward size={12} aria-hidden="true" /><span>Skip FX</span><small>{skipAllFxEnabled ? 'On' : 'Off'}</small></button>
            <button
              type="button"
              className={`complex-battle-effects-toggle ${cardEffectsEnabled ? 'is-on' : 'is-off'}`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                toggleCardEffects();
              }}
              aria-pressed={cardEffectsEnabled}
              aria-label={`${cardEffectsEnabled ? 'Turn off' : 'Turn on'} card visual effects`}
              title={`Card effects are ${cardEffectsEnabled ? 'on' : 'off'}. Tap to turn them ${cardEffectsEnabled ? 'off' : 'on'}.`}
              data-testid="button-toggle-complex-card-effects"
            ><Layers size={12} aria-hidden="true" /><span>Card FX</span><small>{cardEffectsEnabled ? 'On' : 'Off'}</small></button>
          </div>
          {remainingSeconds !== null && <div className={`complex-battle-clock ${remainingSeconds <= 5 ? 'is-urgent' : ''}`} role="timer" aria-label={`${remainingSeconds} seconds remaining this turn`} data-testid="text-complex-turn-timer">
            <Clock3 size={13} aria-hidden="true" /><b>{remainingSeconds}s</b>
          </div>}
        </div>
        <div className="complex-battle-top-actions">
          {!match.match.guest_is_bot && <span className="complex-battle-room-code" data-testid="text-complex-room-code">{match.match.code}</span>}
          <button
            type="button"
            className="complex-battle-icon-button complex-destroyed-toggle"
            onClick={() => setShowDestroyedCards(true)}
            aria-label={`Show destroyed cards this match, ${state.destroyed_count} total`}
            aria-haspopup="dialog"
            title="Destroyed cards this match"
            data-testid="button-show-destroyed-cards"
          >
            <span className="complex-destroyed-toggle-icon" aria-hidden="true"><Layers size={20} strokeWidth={2.4} /><Skull size={14} strokeWidth={2.8} /></span>
            {state.destroyed_count > 0 && <span className="complex-destroyed-count">{state.destroyed_count}</span>}
          </button>
          <button
            type="button"
            className="complex-battle-icon-button complex-match-log-toggle"
            onClick={() => setShowMatchLog(true)}
            aria-label="Open match log"
            aria-haspopup="dialog"
            title="Match log"
            data-testid="button-open-match-log"
          ><ScrollText size={16} aria-hidden="true" /><span>Log</span></button>
          {match.roguelite && <div className="complex-battle-relic-action">
            <span aria-hidden="true">Relics</span>
            <button
              type="button"
              className="complex-battle-icon-button"
              onClick={() => setShowRogueliteRelics((value) => !value)}
              aria-expanded={showRogueliteRelics}
              aria-label="View Roguelite relics"
              title="View player and Boss relics"
              data-testid="button-view-roguelite-relics"
            ><RogueliteTreasureChestIcon size={18} /></button>
          </div>}
          {!finishedMatch && <button type="button" className="complex-battle-icon-button forfeit" onClick={() => { if (window.confirm('Forfeit this match? The other player will win.')) void perform(() => call('forfeit', { match_id: match.match!.id })); }} disabled={busy || match.match.status === 'complete' || match.match.status === 'forfeited'} aria-label="Forfeit match" title="Forfeit match" data-testid="button-forfeit-complex-match"><Flag size={16} /></button>}
        </div>
      </div> : <div className="panel complex-room-header">
        <div><div className="eyebrow">{match.match.status === 'waiting' ? (match.match.is_public ? 'Public room · waiting for opponent' : 'Waiting for opponent') : match.match.status.replaceAll('_', ' ')}</div>
          <h2>{match.match.guest_is_bot ? 'Bot match' : 'Room code'} <span className="complex-room-code" data-testid="text-complex-room-code">{match.match.code}</span></h2>
          <p className="row-sub">{match.match.is_public ? 'This public room is listed without requiring a code. Keep the battle lobby open or use the app navigation to play offline minigames while waiting.' : 'Share this code with another signed-in player.'} Match state and card draws are controlled by the server.</p>
        </div>
        <div className="complex-room-actions">
          <button type="button" className="btn ghost" onClick={() => { if (window.confirm('Forfeit this match? The other player will win.')) void perform(() => call('forfeit', { match_id: match.match!.id })); }} disabled={busy || match.match.status === 'complete' || match.match.status === 'forfeited'} data-testid="button-forfeit-complex-match"><Flag size={16} />Forfeit</button>
        </div>
      </div>}
      {shouldShowLaneLockNotice && laneLockTargetName && <TransientMatchNotice
        key={laneLockNoticeKey}
        className="notice complex-lane-lock-warning"
        message={`Lane Lock warning: ${laneLabel(laneLockTargetName)} will be locked at the beginning of Turn 3.`}
        testId="notice-roguelite-lane-lock"
        durationMs={0}
        onDismiss={() => setDismissedLaneLockNoticeKey(laneLockNoticeKey)}
      />}
      {match.roguelite?.blockedPlayerRelic && showBlockedRelicNotice && <button
        type="button"
        className="complex-roguelite-relic-blocker-notice"
        aria-label={`Dismiss notice: Relic Blocker disabled ${match.roguelite.blockedPlayerRelic.name} for this battle`}
        onClick={() => setShowBlockedRelicNotice(false)}
        onPointerDown={(event) => { blockerNoticePointer.current = { x: event.clientX, y: event.clientY }; }}
        onPointerUp={(event) => {
          const start = blockerNoticePointer.current;
          blockerNoticePointer.current = null;
          if (start && (Math.abs(event.clientX - start.x) > 28 || Math.abs(event.clientY - start.y) > 28)) {
            setShowBlockedRelicNotice(false);
          }
        }}
        data-testid="text-relic-blocker-notice"
      >
        <RogueliteItemVisual id="relic_blocker" name="Relic Blocker" kind="relic" cursed compact />
        <span>Relic Blocker disabled <b>{match.roguelite.blockedPlayerRelic.name}</b> for this battle.</span>
      </button>}
      {match.roguelite && showRogueliteRelics && <section className="complex-roguelite-relics" aria-label="Run and opponent relics" tabIndex={0} data-testid="panel-roguelite-match-relics">
        <div><strong>Run relics · Floor {match.roguelite.level}</strong>
          {match.roguelite.playerRelics.length
             ? <ul>{match.roguelite.playerRelics.map((relic, index) => {
              const blocked = relic.id === blockedPlayerRelicId;
               return <li className={`roguelite-relic-row${blocked ? ' is-blocked-by-curse' : ''}`} key={`${relic.id}-${index}`}>
                <RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" compact />
                <span><b>{relic.name}</b>{blocked && <em>Blocked this battle</em>} — {relic.description}</span>
              </li>;
            })}</ul>
            : <p>No player relics equipped.</p>}
          {match.roguelite.scoutedCard && <p data-testid="text-roguelite-scouted-card">
            Scout’s Eye revealed: <b>{match.roguelite.scoutedCard.name}</b> · {match.roguelite.scoutedCard.rarity} · {match.roguelite.scoutedCard.power} Power
            {match.roguelite.scoutedCard.elements.length ? ` · ${match.roguelite.scoutedCard.elements.join(' / ')}` : ''}
          </p>}
        </div>
        <div className="complex-roguelite-enemy-relics"><strong>{match.roguelite.boss ? `${match.roguelite.opponentName} · Cursed Relics` : `${match.roguelite.opponentName} · Battle Relics`}</strong>
          {match.roguelite.bossArchetype && <p>{match.roguelite.bossArchetype} strategy</p>}
          {match.roguelite.boss
            ? match.roguelite.cursedRelics?.length
              ? <ul>{match.roguelite.cursedRelics.map((relic, index) => <li className="roguelite-relic-row" key={`${relic.id}-${index}`}><RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" cursed compact /><span><b>{relic.name}</b> — {relic.description}</span></li>)}</ul>
              : <p>No cursed relic is active.</p>
            : match.roguelite.botRelics?.length
              ? <ul>{match.roguelite.botRelics.map((relic, index) => <li className="roguelite-relic-row" key={`${relic.id}-${index}`}><RogueliteItemVisual id={relic.id} name={relic.name} kind="relic" compact /><span><b>{relic.name}</b> — {relic.description}</span></li>)}</ul>
              : <p>No battle relics are equipped.</p>}
        </div>
      </section>}
      <ComplexTurnAnnouncement matchId={matchId} turn={state?.turn} phase={state?.phase}
        resolving={Boolean(resolutionPlayback) || match?.match?.status === 'resolving' || revealEffects.length > 0}
        skipFx={skipAllFxEnabled} />
      {match.match.status === 'waiting' && <div className="panel complex-waiting"><LockKeyhole size={24} /><strong>Waiting for another player to join</strong><span>This room checks for a join automatically. You can play offline minigames while you wait; YouKnow is unavailable because its timer may continue when left mid-match.</span><Link className="btn secondary" href="/minigames?waitingLobby=1">Play offline minigames</Link></div>}
      {state && <>
        {state.phase === 'complete' && !match.roguelite && <div className="complex-final-board-heading" data-testid="complex-final-board-heading">
          <strong>Final board</strong><span>Final-turn Power changes stay marked on cards. Hold any card to inspect its full breakdown.</span>
          <button type="button" className="btn secondary complex-final-log-button" onClick={() => setShowMatchLog(true)} aria-haspopup="dialog" data-testid="button-open-match-log-final"><ScrollText size={15} aria-hidden="true" />View match log</button>
        </div>}
        <div ref={state.phase === 'complete' ? finalBoardRef : undefined} className={`complex-lanes complex-battle-lanes ${state.phase === 'complete' ? 'is-final-board' : ''}`} data-testid={state.phase === 'complete' ? 'complex-final-board' : undefined}>
          {state.lanes.map((lane) => {
            const laneFactor = laneFactorDefinition(lane.factor);
            const laneRarityRestriction = laneFactor && 'rarityRestriction' in laneFactor ? laneFactor.rarityRestriction : undefined;
            const visibleBoard = state.phase === 'complete' || resolutionPlayback ? state.board : previewBoard ?? state.board;
            const cards = visibleBoard.filter((card) => card.lane === lane.id && !card.destroyed);
            const allOwnCards = cards.filter((card) => card.ownerId === userId);
            const opponentCards = cards.filter((card) => card.ownerId !== userId);
            const plannedForDisplay = state.phase === 'complete' || resolutionPlayback ? [] : state.self.locked ? visibleOwnPlan : previewPlan;
            const movedOutOwnIds = new Set(plannedForDisplay
              .filter((play) => play.action === 'move' && play.lane !== lane.id)
              .map((play) => play.instance_id));
            const ownCards = allOwnCards.filter((card) => !movedOutOwnIds.has(card.instanceId));
            const pendingCards = plannedForDisplay
              .filter((play) => play.lane === lane.id)
              .map((play) => ({
                play,
                card: cards.find((item) => item.instanceId === play.instance_id) ?? (play.action === 'move'
                  ? ownBoard.find((item) => item.instanceId === play.instance_id)
                  : state.self.hand.find((item) => item.instanceId === play.instance_id)),
              }))
              .filter((entry): entry is { play: PlannedPlay; card: MatchCard } => !!entry.card);
            const ownAllogenicSlots = ['no_abilities', 'dead_zone', 'hidden_lane'].includes(lane.factor) ? 0 : plan.filter((play) => {
              if (play.lane !== lane.id || play.action === 'move' || play.choices?.side_user_id !== userId) return false;
              const source = state.self.hand.find((item) => item.instanceId === play.instance_id)
                ?? state.board.find((item) => item.instanceId === play.instance_id);
              return source?.abilityId === 'allogenic';
            }).length;
            const ownSlotLimit = (lane.slotsByPlayer[userId] ?? 4) + ownAllogenicSlots;
            const opponentSlotLimit = lane.slotsByPlayer[state.opponent.user_id] ?? 4;
            const slotPageCount = complexLanePageCount(ownSlotLimit, opponentSlotLimit);
            const slotPage = Math.max(0, Math.min(laneSlotPages[lane.id] ?? 0, slotPageCount - 1));
            const opponentSlotPage = complexLaneHasPageContent(
              slotPage,
              opponentSlotLimit,
              [
                ...opponentCards.map((card) => card.slot ?? -1),
                ...state.self.echolocation_opponent_plays
                  .filter((play) => play.lane === lane.id)
                  .map((play) => play.slot),
              ],
            ) ? slotPage : 0;
            const currentOwnPower = laneTotals(lane.id);
            const currentOpponentPower = opponentLaneTotals(lane.id);
            const shownOwnPower = visiblePreview && !resolutionPlayback ? projectedTotal(userId, lane.id) : currentOwnPower;
            const shownOpponentPower = visiblePreview && !resolutionPlayback ? projectedTotal(state.opponent.user_id, lane.id) : currentOpponentPower;
            const isStampedeLane = lane.factor === 'stampede';
            const currentOwnScore = isStampedeLane
              ? state.board.filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === userId).length
              : currentOwnPower;
            const currentOpponentScore = isStampedeLane
              ? state.board.filter((card) => !card.destroyed && card.lane === lane.id && card.ownerId === state.opponent.user_id).length
              : currentOpponentPower;
            const shownOwnScore = isStampedeLane ? allOwnCards.length : shownOwnPower;
            const shownOpponentScore = isStampedeLane ? opponentCards.length : shownOpponentPower;
            const isLowPowerLane = lane.factor === 'lowest_wins';
            const laneComparison = compareComplexLanePower(
              shownOwnScore,
              shownOpponentScore,
              lane.factor as ComplexLaneFactorId,
              allOwnCards.length,
              opponentCards.length,
            );
            const laneScoreIsHidden = lane.factor === 'hidden_lane' && state.phase !== 'complete';
            const ownLeads = !laneScoreIsHidden && laneComparison.winner === 'first';
            const opponentLeads = !laneScoreIsHidden && laneComparison.winner === 'second';
            const ownScoreIsIgnored = isLowPowerLane && allOwnCards.length === 0 && opponentCards.length > 0;
            const opponentScoreIsIgnored = isLowPowerLane && opponentCards.length === 0 && allOwnCards.length > 0;
            const activeMoveCardId = draggingPlannedCardId || draggingBoardCardId || movingPlannedCardId;
            const draggedPlay = activeMoveCardId
              ? plan.find((play) => play.instance_id === activeMoveCardId && play.action !== 'move')
              : undefined;
            const draggedHandCard = draggedPlay
              ? state.self.hand.find((item) => item.instanceId === draggedPlay.instance_id)
              : undefined;
            const laneCanAccept = draggingBoardCardId
              ? Boolean(buildAbilityMovePlan(draggingBoardCardId, lane.id).play)
              : draggedPlay && draggedHandCard
                ? canPlanCardInLane(draggedHandCard, lane.id, draggedPlay.instance_id)
                : selectedHandCard
                  ? canPlanCardInLane(selectedHandCard, lane.id)
                  : firstOpenSlot(lane.id) >= 0 && !chosenCard;
            const hasLaneTarget = Boolean(chosenCard || draggingPlannedCardId || draggingBoardCardId || movingPlannedCardId);
            const renderSideSlots = (side: 'opponent' | 'mine', sidePage: number) => {
              const isOwnSide = side === 'mine';
              const sideCards = isOwnSide ? ownCards : opponentCards;
              const sideLimit = isOwnSide ? ownSlotLimit : opponentSlotLimit;
              const sidePlays = isOwnSide ? pendingCards : [];
              const pageSlots = complexLanePageSlots(sidePage);
              return <section className={`complex-battle-side ${isOwnSide ? 'mine' : 'opponent'}`} aria-label={isOwnSide ? 'Your cards' : 'Opponent cards'}>
                <div className="complex-battle-slot-grid">
                  {pageSlots.map((slot) => {
                    const planned = sidePlays.find((entry) => entry.play.slot === slot);
                    const boardCard = sideCards.find((item) => item.slot === slot)
                      ?? (slot === 0 ? sideCards.find((item) => item.slot == null) : undefined);
                    const card = planned ? undefined : boardCard;
                    const pending = planned;
                    const powerDelta = card
                      ? resolutionPowerChangeByInstance.get(card.instanceId)?.amount
                        ?? finalTurnPowerChangeByInstance.get(card.instanceId)
                      : undefined;
                    const persistentFinalDelta = Boolean(card && !resolutionPlayback && state.phase === 'complete'
                      && finalTurnPowerChangeByInstance.has(card.instanceId));
                    const echolocationPlay = !isOwnSide && !card && !pending
                      && state.self.echolocation_opponent_plays.some((play) => play.lane === lane.id && play.slot === slot);
                    const available = slot < sideLimit && !card && !pending && !echolocationPlay;
                    const placeHere = isOwnSide && available;
                    const canMoveHere = Boolean(activeMoveCardId && pending === undefined && (
                      draggingBoardCardId ? laneCanAccept : draggedHandCard && laneCanAccept
                    ));
                    const canPlaceHere = Boolean(chosenCard && laneCanAccept);
                    const spyglassPlay = !isOwnSide && !card && !pending && slot < sideLimit
                      && match?.roguelite?.spyglassEnemyPlays?.some((play) => play.lane === lane.id && play.slot === slot);
                    const destructionBursts = visualFieldEffectsEnabled
                      ? (activeResolutionStep?.destroyed_cards ?? []).filter((effect) =>
                        effect.animate
                        && effect.lane === lane.id
                        && effect.slot === slot
                        && effect.side === (isOwnSide ? 'mine' : 'opponent'),
                      )
                      : [];
                    return <div className={`complex-battle-slot ${card || pending || echolocationPlay ? 'is-occupied' : ''} ${available ? 'is-open' : ''} ${slot >= sideLimit ? 'is-closed' : ''}`} key={`${side}-${slot}`} data-complex-slot-index={slot} data-slot-available={isOwnSide && available ? 'true' : 'false'} data-testid={`complex-slot-${side}-${lane.id}-${slot + 1}`}>
                      {card && <div
                        className={`complex-slot-card ${visiblePreview ? 'is-predicted' : ''} ${isOwnSide && canStartAbilityMove(card) ? 'is-move-draggable' : ''} ${draggingBoardCardId === card.instanceId ? 'is-dragging' : ''}`}
                        onPointerDown={isOwnSide ? (event) => beginBoardAbilityPointerDrag(event, card) : undefined}
                        onPointerMove={isOwnSide ? moveHandPointerDrag : undefined}
                        onPointerUp={isOwnSide ? (event) => endHandPointerDrag(event) : undefined}
                        onPointerCancel={isOwnSide ? (event) => endHandPointerDrag(event, true) : undefined}
                        onLostPointerCapture={isOwnSide ? (event) => endHandPointerDrag(event, true) : undefined}
                        onClick={(event) => {
                          if (capturedBoardCardClick.current !== card.instanceId) return;
                          capturedBoardCardClick.current = '';
                          if (suppressBoardCardClick.current === card.instanceId) {
                            suppressBoardCardClick.current = '';
                            return;
                          }
                          if (event.target === event.currentTarget) selectBoardCardAbility(card);
                        }}
                        data-testid={`${isOwnSide ? 'complex-own' : 'complex-opponent'}-card-${card.instanceId}`}
                      >
                        <MatchCardVisual
                          card={card}
                          onInspect={(inspected) => {
                            setSelectedBoardCardId('');
                            setInspectedCard(inspected);
                          }}
                          onCardActivate={() => {
                            if (capturedBoardCardClick.current === card.instanceId) {
                              capturedBoardCardClick.current = '';
                              if (suppressBoardCardClick.current === card.instanceId) {
                                suppressBoardCardClick.current = '';
                                return;
                              }
                            }
                            if (state.phase === 'complete') {
                              inspectOwnCard(card);
                              return;
                            }
                            selectBoardCardAbility(card);
                          }}
                          activateLabel={card.abilityId === 'hidden'
                            ? 'Inspect Hidden card'
                            : state.phase === 'complete'
                              ? `Inspect ${card.name}, ${card.currentPower} Power`
                              : isOwnSide ? `Show ${card.name} ability details`
                                : `Read ${card.name}’s ability`}
                          statusLabel={state.phase === 'complete' ? 'Tap to inspect card' : canStartAbilityMove(card) ? 'Drag to move · tap for ability' : 'Tap for ability · hold to inspect'}
                          inspectOnHold={!isOwnSide || !canStartAbilityMove(card)}
                          showCardNameInArt={false}
                          testId={`button-complex-board-card-${card.instanceId}`}
                          revealEffect={visualFieldEffectsEnabled ? revealEffectByInstance.get(card.instanceId) : undefined}
                          eagerArtwork
                          effectsEnabled={visualCardEffectsEnabled}
                          effectQuality="grid"
                        />
                        {powerDelta !== undefined && powerDelta !== 0 && <span
                          className={`complex-resolution-card-delta ${powerDelta > 0 ? 'is-gain' : 'is-loss'}${persistentFinalDelta ? ' is-final' : ''}`}
                          title={`${persistentFinalDelta ? 'Final-turn change · ' : ''}${powerDelta > 0 ? '+' : ''}${powerDelta} total Power`}
                          aria-label={`${card.abilityId === 'hidden' ? 'Hidden' : card.name}: ${persistentFinalDelta ? 'final-turn ' : ''}${powerDelta > 0 ? '+' : ''}${powerDelta} total Power`}
                          data-testid={`complex-resolution-power-${card.instanceId}`}
                        ><strong>{powerDelta > 0 ? '+' : ''}{powerDelta}</strong></span>}
                        {previewPowerChange(card) !== null && <span className="complex-preview-card-power">{previewPlan.some((play) => play.instance_id === card.instanceId) && !state.board.some((item) => item.instanceId === card.instanceId) ? 'Projected' : `${previewPowerChange(card)! > 0 ? '+' : ''}${previewPowerChange(card)}`}</span>}
                      </div>}
                      {!card && pending && <div
                        className={`complex-slot-card complex-board-card-pending ${draggingPlannedCardId === pending.card.instanceId ? 'is-dragging' : ''} ${movingPlannedCardId === pending.card.instanceId ? 'is-move-selected' : ''}`}
                        onPointerDown={(event) => beginPlannedCardPointerDrag(event, pending.card.instanceId)}
                        onPointerMove={moveHandPointerDrag}
                        onPointerUp={(event) => endHandPointerDrag(event)}
                        onPointerCancel={(event) => endHandPointerDrag(event, true)}
                        onLostPointerCapture={(event) => endHandPointerDrag(event, true)}
                        data-testid={`complex-pending-play-${pending.play.instance_id}`}
                      >
                        <MatchCardVisual
                          card={pending.card}
                          onInspect={inspectOwnCard}
                          onCardActivate={() => {
                            if (suppressPlannedCardClick.current === pending.card.instanceId) {
                              suppressPlannedCardClick.current = '';
                              return;
                            }
                            if (movingPlannedCardId === pending.card.instanceId) inspectOwnCard(pending.card);
                            else selectPlannedCardToMove(pending.card.instanceId);
                          }}
                          testId={`button-complex-pending-card-${pending.play.instance_id}`}
                          eagerArtwork
                          effectsEnabled={visualCardEffectsEnabled}
                          effectQuality="grid"
                          showCardNameInArt={false}
                        />
                        <span className="complex-pending-badge">{pending.play.action === 'move' ? 'Moving' : 'Planned'}</span>
                      </div>}
                      {echolocationPlay && <div className="complex-echolocation-hidden-card" aria-label={`Hidden opponent card planned in slot ${slot + 1}`}>
                        <Eye size={14} aria-hidden="true" />
                        <span>Hidden card</span>
                      </div>}
                      {!echolocationPlay && spyglassPlay && <div className="complex-spyglass-marker" aria-label={`Hidden enemy play planned in slot ${slot + 1}`}>
                        <Eye size={12} aria-hidden="true" />
                        <span>Hidden</span>
                      </div>}
                      {!card && !pending && placeHere && <button
                        type="button"
                        className={`complex-slot-empty ${chosenCard || activeMoveCardId ? 'can-place' : ''}`}
                        disabled={!(activeMoveCardId ? canMoveHere : canPlaceHere) || !canPlanThisTurn || busy}
                        aria-label={draggedHandCard && activeMoveCardId ? `Move ${draggedHandCard.name} to slot ${slot + 1}, ${laneLabel(lane.factor)} lane` : chosenCard ? `Place selected card in slot ${slot + 1}, ${laneLabel(lane.factor)} lane` : `Empty slot ${slot + 1}`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (activeMoveCardId) {
                            if (draggingBoardCardId) {
                              planAbilityMove(draggingBoardCardId, lane.id, slot);
                              return;
                            }
                            relocatePlannedCard(activeMoveCardId, lane.id, slot);
                            return;
                          }
                          if (!chosenCard) return;
                          setChosenLane(lane.id);
                          setChosenSlot(slot);
                          addPlay(chosenCard, lane.id, slot);
                        }}
                        data-testid={`button-complex-slot-${lane.id}-${slot + 1}`}
                      ><span>{slot + 1}</span><b aria-hidden="true">+</b></button>}
                      {!card && !pending && !placeHere && <div className="complex-slot-empty is-locked" aria-hidden="true"><span>{slot + 1}</span></div>}
                      {destructionBursts.map((_, index) => <ComplexDestructionBurst
                        key={`${side}-${slot}-${index}`}
                        testId={`complex-destruction-${lane.id}-${side}-${slot + 1}`}
                      />)}
                    </div>;
                  })}
                </div>
              </section>;
            };
              const isLockedLane = match.roguelite?.lockedLane === lane.id;
              return <section className={`complex-lane complex-battle-lane lane-${lane.id} ${isLockedLane ? 'is-roguelite-locked' : ''} ${draggingCard ? 'is-drop-zone' : ''} ${hasLaneTarget && !laneCanAccept ? 'is-invalid-target' : ''} ${hoveredLane === lane.id ? 'is-preview-target' : ''} ${hasLaneTarget && laneCanAccept ? 'is-valid-target' : ''}`} style={{ '--lane-accent': complexLaneAccent(lane.factor) } as CSSProperties} key={lane.id} data-lane={lane.id} data-slot-page={slotPage + 1} data-testid={`complex-lane-${lane.id}`} data-complex-lane={lane.id} onClick={(event) => {
                if (!canPlanThisTurn) return;
                const target = event.target;
                if (!(target instanceof HTMLElement) || target.closest('button, .complex-slot-card, .complex-slot-empty, .complex-lane-factor-details')) return;
                if (movingPlannedCardId) relocatePlannedCard(movingPlannedCardId, lane.id);
                else if (chosenCard) placeHandCardInLane(chosenCard, lane.id);
              }} onPointerEnter={() => { if (chosenCard || draggingPlannedCardId || movingPlannedCardId) setHoveredLane(lane.id); }} onDragEnter={() => { if (draggingCard && canPlanThisTurn) setHoveredLane(lane.id); }} onDragOver={(event) => { if (draggingCard && canPlanThisTurn) event.preventDefault(); }} onDrop={(event) => { if (canPlanThisTurn) handleHandDrop(event, lane.id); setHoveredLane(null); }}>
              <div className="complex-battle-lane-heading">
                <div className="complex-battle-lane-title">
                  <h2>{laneLabel(lane.factor)}</h2>
                  {laneRarityRestriction && <RaritySymbol rarity={laneRarityRestriction} size={14} />}
                  {lane.factor === 'unstable_ground' && lane.unstableGroundTurn != null && <span className="complex-unstable-trigger" aria-label={`Moves cards at the end of Turn ${lane.unstableGroundTurn}`} title={`Moves cards at the end of Turn ${lane.unstableGroundTurn}`}>T{lane.unstableGroundTurn}</span>}
                  <button
                    type="button"
                    className="complex-lane-factor complex-battle-info"
                    aria-expanded={expandedLaneFactors.has(lane.id)}
                    aria-controls={`complex-lane-details-${lane.id}`}
                    aria-label={`How ${laneLabel(lane.factor)} works`}
                    onClick={() => setExpandedLaneFactors((current) => {
                      const next = new Set(current);
                      if (next.has(lane.id)) next.delete(lane.id);
                      else next.add(lane.id);
                      return next;
                    })}
                    data-testid={`button-complex-factor-details-${lane.id}`}
                  ><Info size={15} aria-hidden="true" /></button>
                </div>
              </div>
              <div className="complex-lane-factor-details" id={`complex-lane-details-${lane.id}`} role="region" aria-label={`${laneLabel(lane.factor)} lane details`} data-testid={`panel-complex-factor-details-${lane.id}`} hidden={!expandedLaneFactors.has(lane.id)}>
                <strong>{laneLabel(lane.factor)}</strong>
                <p>{laneDescription(lane.factor)}</p>
                {lane.factor === 'unstable_ground' && lane.unstableGroundTurn != null && <p>Selected at match start: cards move at the end of Turn {lane.unstableGroundTurn} only.</p>}
                {state.turn_limit_conflict && (lane.factor === 'only_five_turns' || lane.factor === 'turn_seven')
                  && <p className="complex-lane-factor-note">If both turn-limit factors are active, the match ends after Turn 5.</p>}
              </div>
              {renderSideSlots('opponent', opponentSlotPage)}
              <div className={`complex-battle-score-strip${isStampedeLane ? ' is-stampede' : ''}${slotPageCount > 1 ? ' has-slot-pages' : ''}`} data-testid={`text-complex-preview-total-${lane.id}`}>
                {lane.factor === 'hidden_lane' && state.phase !== 'complete'
                  ? <>
                    <strong className="complex-hidden-lane-score" data-testid={`text-complex-hidden-lane-score-${lane.id}`}>Scores hidden until final reveal</strong>
                    {slotPageCount > 1 && <div className="complex-slot-paging complex-slot-paging-inline" aria-label={`Lane ${lane.id} slot page`}>
                      <button type="button" onClick={() => setLaneSlotPages((current) => ({ ...current, [lane.id]: Math.max(0, slotPage - 1) }))} disabled={slotPage === 0} aria-label={`Previous ${lane.id} lane slots`} data-testid={`button-complex-slot-page-${lane.id}-previous`}><ArrowLeft size={12} /></button>
                      <span aria-label={`Page ${slotPage + 1} of ${slotPageCount}`}>{slotPage + 1}/{slotPageCount}</span>
                      <button type="button" onClick={() => setLaneSlotPages((current) => ({ ...current, [lane.id]: Math.min(slotPageCount - 1, slotPage + 1) }))} disabled={slotPage >= slotPageCount - 1} aria-label={`Next ${lane.id} lane slots`} data-testid={`button-complex-slot-page-${lane.id}-next`}><ArrowRight size={12} /></button>
                    </div>}
                  </>
                  : <>
                    <span className={`score-opponent ${opponentLeads ? 'is-leading' : ''} ${visiblePreview && shownOpponentScore !== currentOpponentScore ? 'has-preview-delta' : ''}`}>
                      <span className="complex-score-side-label">{opponentLeads && <Crown className="complex-score-crown" aria-hidden="true" />}<i>OPP</i></span>
                      <b title={opponentScoreIsIgnored ? 'Power is ignored while this side has no cards.' : undefined}>{opponentScoreIsIgnored ? '—' : shownOpponentScore}</b>
                      {visiblePreview && shownOpponentScore !== currentOpponentScore && <em className={`complex-score-delta ${shownOpponentScore > currentOpponentScore ? 'is-gain' : 'is-loss'}`} aria-label={`Opponent ${isStampedeLane ? 'card count' : 'power'} change ${shownOpponentScore - currentOpponentScore}`} data-testid={`text-complex-opponent-score-delta-${lane.id}`}>{shownOpponentScore > currentOpponentScore ? '+' : ''}{shownOpponentScore - currentOpponentScore}</em>}
                    </span>
                    {slotPageCount > 1 && <div className="complex-slot-paging complex-slot-paging-inline" aria-label={`Lane ${lane.id} slot page`}>
                      <button type="button" onClick={() => setLaneSlotPages((current) => ({ ...current, [lane.id]: Math.max(0, slotPage - 1) }))} disabled={slotPage === 0} aria-label={`Previous ${lane.id} lane slots`} data-testid={`button-complex-slot-page-${lane.id}-previous`}><ArrowLeft size={12} /></button>
                      <span aria-label={`Page ${slotPage + 1} of ${slotPageCount}`}>{slotPage + 1}/{slotPageCount}</span>
                      <button type="button" onClick={() => setLaneSlotPages((current) => ({ ...current, [lane.id]: Math.min(slotPageCount - 1, slotPage + 1) }))} disabled={slotPage >= slotPageCount - 1} aria-label={`Next ${lane.id} lane slots`} data-testid={`button-complex-slot-page-${lane.id}-next`}><ArrowRight size={12} /></button>
                    </div>}
                    {isStampedeLane && <strong>CARDS</strong>}
                    <span className={`score-player ${ownLeads ? 'is-leading' : ''} ${visiblePreview && shownOwnScore !== currentOwnScore ? 'has-preview-delta' : ''}`}>
                      <span className="complex-score-side-label">{ownLeads && <Crown className="complex-score-crown" aria-hidden="true" />}<i>YOU</i></span>
                      <b title={ownScoreIsIgnored ? 'Power is ignored while this side has no cards.' : undefined}>{ownScoreIsIgnored ? '—' : shownOwnScore}</b>
                      {visiblePreview && shownOwnScore !== currentOwnScore && <em className={`complex-score-delta ${shownOwnScore > currentOwnScore ? 'is-gain' : 'is-loss'}`} aria-label={`Your ${isStampedeLane ? 'card count' : 'power'} change ${shownOwnScore - currentOwnScore}`}>{shownOwnScore > currentOwnScore ? '+' : ''}{shownOwnScore - currentOwnScore}</em>}
                    </span>
                  </>}
              </div>
              {renderSideSlots('mine', slotPage)}
              {isLockedLane && <div
                className="complex-roguelite-lane-lock"
                role="img"
                aria-label={`${laneLabel(lane.factor)} is locked. Phase cards can still be played here.`}
                data-testid={`overlay-roguelite-lane-lock-${lane.id}`}
              ><LockKeyhole size={70} strokeWidth={2.4} aria-hidden="true" /></div>}
            </section>;
          })}
        </div>
        {state.phase === 'complete' ? <section className="panel complex-result" data-testid="panel-complex-result">
          <div className="eyebrow">{match.match.status === 'forfeited' ? 'Match forfeited' : 'Match complete'}</div><h2>{state.winner_user_id === userId ? 'You won the match' : state.winner_user_id ? 'Your opponent won' : 'The match was a tie'}</h2>
          <p>{match.roguelite
            ? outcomeAnimationFinishedMatchId === match.match.id
              ? 'Review the final board, then continue to your Rogue Point summary.'
              : 'Review the final board and result animation. Continue will appear when the animation finishes.'
            : 'Final lane powers are recorded above. Play again with this deck or return to the lobby to choose another.'}</p>
          <div className="complex-final-actions">
            {match.roguelite
              ? outcomeAnimationFinishedMatchId === match.match.id && <button
                type="button"
                className="btn complex-final-play-again"
                onClick={() => {
                  if (match.match?.id) setRogueliteSummaryOpenedMatchId(match.match.id);
                }}
                data-testid="button-continue-roguelite"
              >Continue</button>
              : <>
                <button type="button" className="btn complex-final-play-again" onClick={playAgain} disabled={busy || !deckId || !navigator.onLine} data-testid="button-play-again-complex-match">Play again</button>
                <button type="button" className="btn secondary complex-final-return" onClick={clearCurrentMatch} data-testid="button-return-complex-lobby">Return to battle lobby</button>
              </>}
          </div>
          {match.match.reward && <p className="complex-reward" data-testid="text-complex-streak-reward">
            {match.match.reward.outcome === 'win'
              ? `Complex win streak: ${match.match.reward.current_streak} · +${match.match.reward.streak_bonus + match.match.reward.lane_sweep_bonus + (match.match.reward.human_match_coin_bonus ?? 0)} Coins total (${match.match.reward.streak_bonus} streak${match.match.reward.lane_sweep_bonus > 0 ? ` + ${match.match.reward.lane_sweep_bonus} for winning all three lanes` : ''}${match.match.reward.human_match_coin_bonus ? ` + ${match.match.reward.human_match_coin_bonus} real-player finish bonus` : ''})${complexRewardMultiplierLabel(match.match.reward)}.`
              : match.match.reward.outcome === 'draw'
                ? `The draw reset both Complex win streaks. No streak bonus was awarded.${match.match.reward.human_match_coin_bonus ? ` +${match.match.reward.human_match_coin_bonus} coins for finishing a real-player match.` : ''}`
                : `The loss reset your Complex win streak. No streak bonus was awarded.${match.match.reward.human_match_coin_bonus ? ` +${match.match.reward.human_match_coin_bonus} coins for finishing a real-player match.` : ''}`}
          </p>}
          {match.match.status === 'complete'
            && outcomeAnimationFinishedMatchId === match.match.id
            && state.winner_user_id === userId
            && match.match.reward?.outcome === 'win'
            && <CompletionBonus
              source="complex"
              id={match.match.id}
              refresh={refresh}
              autoOpenOnAward
              rewardLabel="Complex Mode win · 5% card reward"
              missMessage="No bonus card this win · each Complex Mode win has a 5% chance."
            />}
          {isOfflineBotMatch && <div className="complex-offline-result-sync" data-testid="panel-complex-offline-sync">
            {offlineSyncError && <p role="status">{offlineSyncError} The result remains saved on this device.</p>}
            <button type="button" className="btn secondary" onClick={() => void syncOfflineResults()} disabled={busy || !navigator.onLine} data-testid="button-sync-complex-result">
              {navigator.onLine ? 'Upload verified result' : 'Waiting for connection'}
            </button>
          </div>}
          {match.match.status === 'forfeited' && <p className="complex-reward" data-testid="text-complex-forfeit-streak">Forfeits do not add weekly wins or award streak Coins. The forfeiting player’s Complex streak was reset.</p>}
        </section> : <>
          <section className={`panel complex-turn-status complex-battle-dock${selectedBoardCard?.ownerId !== userId && selectedBoardCard ? ' has-opponent-ability' : ''}${state.self.hand.length === 0 ? ' is-empty-hand' : ''}`}>
            {!!state.self.hand.length && <div
              ref={battleHandRef}
              className={`complex-hand-cards complex-battle-hand ${handDropTarget ? 'is-drop-target' : ''}`}
              aria-label="Your hand cards. Drop a planned card here to return it to your hand."
              style={handScrollControlActive ? { scrollSnapType: 'none' } : undefined}
              onScroll={(event) => {
                const hand = event.currentTarget;
                hand.classList.add('is-scrolling');
                if (handScrollFxResumeTimer.current !== null) window.clearTimeout(handScrollFxResumeTimer.current);
                handScrollFxResumeTimer.current = window.setTimeout(() => {
                  hand.classList.remove('is-scrolling');
                  handScrollFxResumeTimer.current = null;
                }, 180);
              }}
            >
              {state.self.hand.map((card) => {
                const plannedPlay = plan.find((play) => play.instance_id === card.instanceId);
                const isPlanned = Boolean(plannedPlay);
                const hasLegalPlay = LANES.some((lane) => canPlanCardInLane(card, lane));
                const outOfActions = remainingActions === 0 && !isPlanned && !hasLegalPlay;
                const isRunRestricted = Boolean(state.unavailable_card_ids?.includes(card.cardId));
                const isUnavailable = isRunRestricted || Boolean(state.unavailable_instance_ids?.includes(card.instanceId));
                const isCorruptedSelectionBlocked = isUnavailable && !isRunRestricted
                  && Boolean(match?.roguelite?.cursedRelics?.some((relic) => relic.id === 'corrupted_selection'));
                const unavailableReason = isRunRestricted
                  ? 'This card is unavailable for the next three non-Boss battles.'
                  : isCorruptedSelectionBlocked
                    ? 'Corrupted Selection randomly disables one card in your hand each turn. This restriction is reassigned next turn.'
                    : 'A Boss curse has disabled this card for the current turn.';
                return <div
                  key={card.instanceId}
                  className={`complex-hand-card complex-battle-hand-card ${chosenCard === card.instanceId ? 'is-selected' : ''} ${isPlanned ? 'is-planned' : ''} ${outOfActions ? 'is-action-exhausted' : ''} ${isUnavailable ? 'is-temporarily-unavailable' : ''} ${draggingCard === card.instanceId ? 'is-dragging' : ''}`}
                  draggable={false}
                  onPointerDown={(event) => beginHandPointerDrag(event, card.instanceId)}
                  onPointerMove={moveHandPointerDrag}
                  onPointerUp={(event) => endHandPointerDrag(event)}
                  onPointerCancel={(event) => endHandPointerDrag(event, true)}
                  onLostPointerCapture={(event) => endHandPointerDrag(event, true)}
                  onClick={(event) => {
                    if (isUnavailable) return;
                    if (event.target !== event.currentTarget) return;
                    if (suppressHandCardClick.current === card.instanceId) {
                      suppressHandCardClick.current = '';
                      return;
                    }
                    activateHandCard(card, isUnavailable);
                  }}
                  onContextMenu={(event) => event.preventDefault()}
                  title={isUnavailable ? unavailableReason : outOfActions ? 'No turn actions remain for this card.' : undefined}
                  data-testid={`complex-hand-card-${card.instanceId}`}
                >
                  {isUnavailable && <span
                    className={`complex-hand-unavailable-label${isCorruptedSelectionBlocked ? ' is-curse' : ''}`}
                    title={unavailableReason}
                    aria-label={unavailableReason}
                    data-testid={`complex-hand-card-unavailable-${card.instanceId}`}
                  >{isCorruptedSelectionBlocked ? 'Corrupted Selection · blocked this turn' : 'Unavailable this battle'}</span>}
                  <MatchCardVisual
                    card={card}
                    onInspect={inspectOwnCard}
                    onCardActivate={() => {
                      if (suppressHandCardClick.current === card.instanceId) {
                        suppressHandCardClick.current = '';
                        return;
                      }
                      activateHandCard(card, isUnavailable);
                    }}
                    activateLabel={`Select ${card.name} to play`}
                    statusLabel={chosenCard === card.instanceId ? 'Tap again to inspect · hold to inspect' : 'Tap to select · tap again to inspect'}
                    testId={`button-complex-hand-card-${card.instanceId}`}
                    effectsEnabled={visualCardEffectsEnabled}
                    reduceParticles
                    showHandAbilityName
                  />
                  <button
                    type="button"
                    className="complex-hand-drag-handle"
                    aria-label={`Drag ${card.name} to play or reposition it`}
                    title={isPlanned ? `Drag to move ${card.name} or drop it back in your hand` : `Drag ${card.name} into a lane`}
                    onClick={(event) => event.stopPropagation()}
                    disabled={busy || !canPlanThisTurn || isUnavailable}
                    data-testid={`button-drag-complex-card-${card.instanceId}`}
                  ><GripVertical size={17} aria-hidden="true" /></button>
                  {isPlanned && <>
                    <span className="complex-hand-planned-label">Planned · {plannedPlay?.lane}</span>
                    <button type="button" className="complex-hand-unplan" aria-label={`Remove ${card.name} from your planned turn`} onClick={() => { setPlan((current) => current.filter((play) => play.instance_id !== card.instanceId)); setMovingPlannedCardId((current) => current === card.instanceId ? '' : current); setPreview(null); }} disabled={busy || !canPlanThisTurn} data-testid={`button-unplan-complex-card-${card.instanceId}`}><X size={14} /></button>
                  </>}
                </div>;
              })}
            </div>}
            {!!state.self.hand.length && <ComplexBattleHandMeter
              handRef={battleHandRef}
              measureKey={handCardMeasureKey}
              setControlActive={setHandScrollControlActive}
            />}
            <div className={`complex-battle-dock-footer${canPlanThisTurn && selectedHandCard && ((selectedHandCard.abilityId === 'brooder' || selectedHandCard.abilityId === 'allogenic') || (selectedHandCard.abilityId === 'nullified' && nullifierTargetPending)) ? ' has-side-choice' : ''}`}>
              <div className="complex-battle-ability-info">
                <div className={`complex-battle-selected${selectedBoardCard?.ownerId !== userId && selectedBoardCard ? ' is-opponent-ability' : selectedBoardCard ? ' is-own-ability' : ''}`} aria-live="polite">
                  <div className="complex-battle-selected-heading">
                    <strong>{selectedBoardCard
                      ? selectedBoardCard.abilityId === 'hidden' ? 'Hidden' : selectedBoardCard.name
                      : canPlanThisTurn && movingPlannedCard
                      ? `Move · ${movingPlannedCard.name}`
                      : canPlanThisTurn && selectedHandCard
                        ? selectedAbility?.name ?? 'No ability'
                        : state.self.waiting_for_opponent ? 'Echolocation · waiting for opponent' : state.self.locked ? 'Turn locked' : 'Choose your cards'}</strong>
                  </div>
                  {selectedBoardCard
                    ? <>
                      <span
                        className={selectedBoardCard.ownerId === userId ? 'complex-player-ability-name' : 'complex-opponent-ability-name'}
                        data-testid={selectedBoardCard.ownerId === userId ? 'text-complex-own-card-ability-name' : 'text-complex-opponent-card-ability-name'}
                      >
                        {!selectedBoardCard.revealed || selectedBoardCard.abilityId === 'hidden'
                          ? 'Hidden ability'
                          : `Ability · ${selectedBoardAbility?.name ?? abilityNameFor(selectedBoardCard.abilityId)}`}
                      </span>
                      <span className="complex-battle-description" tabIndex={0} aria-label="Scroll to read the full ability details" data-testid={selectedBoardCard.ownerId === userId ? 'text-complex-own-card-ability' : 'text-complex-opponent-card-ability'}>
                        {!selectedBoardCard.revealed || selectedBoardCard.abilityId === 'hidden'
                          ? 'This card’s ability is hidden until it is revealed.'
                          : selectedBoardAbility?.description ?? 'No ability details are available for this card.'}
                      </span>
                      {canPlanThisTurn && selectedBoardCard.ownerId === userId
                        && selectedBoardCard.abilityId === 'catalyst' && selectedBoardCard.rarity === 'mythical'
                        && !selectedBoardCard.catalystUsed && availableCatalystLanes.length > 0
                        && <button
                          type="button"
                          className="btn secondary"
                          onClick={() => setSelectedCatalystCardId(selectedBoardCard.instanceId)}
                          disabled={busy}
                          data-testid="button-activate-mythical-catalyst"
                        >Activate Catalyst</button>}
                    </>
                    : state.self.waiting_for_opponent
                    ? 'Wait for your opponent to lock this turn. Their cards will stay hidden; only their positions will appear.'
                    : state.self.echolocation_opponent_plays.length
                    ? 'The markers show your opponent’s hidden card positions. Their cards stay unrevealed.'
                    : canPlanThisTurn && movingPlannedCard
                    ? <span className="complex-battle-instruction">Tap an open slot in a highlighted lane, or drag the card there.</span>
                    : canPlanThisTurn && selectedHandCard
                      ? <span className="complex-battle-description" tabIndex={0} aria-label="Scroll to read the full ability details" title={selectedAbility?.description}>{selectedAbility?.description ?? `${selectedHandCard.name} · tap a slot or drag to a lane`}</span>
                      : <span className="complex-battle-instruction">{state.opponent.locked ? 'Opponent has locked their turn' : 'Tap a card, then choose a lane'}</span>}
                  {state.turn_limit_conflict && <small>Turn 5 takes priority over Turn 7.</small>}
                  {state.self.consecutive_timeouts > 0 && !isOfflineBotMatch && <small>One more timeout in a row forfeits the match.</small>}
                </div>
                <div className="complex-battle-hand-actions">
                  {Boolean(chosenCard || movingPlannedCardId || plan.length) && canPlanThisTurn && <button type="button" className="complex-battle-undo" onClick={undoCardAction} disabled={busy} aria-label={movingPlannedCardId ? 'Cancel moving card' : chosenCard ? 'Undo card selection' : 'Undo last card placement'} title={movingPlannedCardId ? 'Cancel moving this card' : chosenCard ? 'Clear selected card' : 'Undo last placement'} data-testid="button-undo-complex-play">
                    <Undo2 size={13} aria-hidden="true" /><span>Undo</span>
                  </button>}
                  {!selectedBoardCard && <div
                    className="complex-battle-actions-left"
                    aria-label={`${remainingActions} of ${actionLimit} turn actions remaining${remainingFreeCardPlays ? `; ${remainingFreeCardPlays} free card plays remaining` : ''}`}
                  ><span>{remainingActions}</span><small>actions left</small></div>}
                  {!selectedBoardCard && remainingFreeCardPlays > 0 && <div
                    className="complex-battle-actions-left"
                    aria-label={`${remainingFreeCardPlays} free card plays remaining`}
                  ><span>{remainingFreeCardPlays}</span><small>free plays</small></div>}
                </div>
              {!!plan.filter((play) => play.action === 'move').length && <details className="complex-planned-moves-menu">
                <summary>Moves {plan.filter((play) => play.action === 'move').length}</summary>
                <div>{plan.filter((play) => play.action === 'move').map((play) => {
                  const card = ownBoard.find((item) => item.instanceId === play.instance_id);
                  return <div className="complex-planned-move" key={`move-${play.instance_id}`}>
                    <span>Move {card?.name ?? 'Pronking card'} → {play.lane}</span>
                    <button type="button" className="complex-hand-unplan" aria-label={`Remove planned move for ${card?.name ?? 'card'}`} onClick={() => setPlan((current) => current.filter((item) => item.instance_id !== play.instance_id))} disabled={busy || !canPlanThisTurn}><X size={14} /></button>
                  </div>;
                })}</div>
              </details>}
              </div>
              {canPlanThisTurn && selectedHandCard && (selectedHandCard.abilityId === 'brooder' || selectedHandCard.abilityId === 'allogenic') && <label className="complex-side-choice">
                <span>{selectedHandCard.abilityId === 'brooder'
                  ? 'Egg'
                  : selectedHandCard.rarity === 'mythical' ? 'Extra slots' : 'Extra slot'}</span>
                <select className="select" value={chosenSide} onChange={(event) => setChosenSide(event.target.value as 'self' | 'opponent')}>
                  <option value="self">Your side</option><option value="opponent">Opponent’s side</option>
                </select>
              </label>}
              {canPlanThisTurn && selectedHandCard?.abilityId === 'nullified' && nullifierTargetPending && <div className="complex-side-choice complex-nullifier-choice" data-testid="complex-nullifier-target-choice">
                <label htmlFor="complex-nullifier-target">Target</label>
                {nullifierTargetsInChosenLane.length ? <select
                  id="complex-nullifier-target"
                  className="select"
                  value={selectedNullifierTarget?.instanceId ?? ''}
                  onChange={(event) => {
                    setChosenNullifierTargetId(event.target.value);
                    setPageError('');
                  }}
                  aria-label="Choose an enemy card for Nullifier"
                >
                  <option value="">Choose an enemy</option>
                  {nullifierTargetsInChosenLane.map((target) => <option key={target.instanceId} value={target.instanceId}>
                    {target.name} · {target.currentPower} Power
                  </option>)}
                </select> : <span className="complex-nullifier-no-target">No eligible revealed enemy in this lane.</span>}
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => addPlay(chosenCard, chosenLane, chosenSlot)}
                  disabled={busy || Boolean(nullifierTargetsInChosenLane.length && !selectedNullifierTarget)}
                  data-testid="button-place-nullifier"
                >{nullifierTargetsInChosenLane.length ? 'Place' : 'Place anyway'}</button>
              </div>}
              <div className="complex-battle-actionbar">
                {canPlanThisTurn && !!movementModes.length && <details
                  className="complex-special-moves"
                  data-testid="complex-special-moves"
                  onToggle={(event) => { if (event.currentTarget.open) setSelectedBoardCardId(''); }}
                >
                  <summary title="Drag Pronking, Pursuit, or Soar cards to a lane; use this menu for movement relics">Move</summary>
                  <div className="complex-pronking-controls">
                    {movementModes.length > 1 && <label className="field"><span>Movement relic</span><select className="select" value={activeMoveMode} onChange={(event) => {
                      setMoveMode(event.target.value as ComplexMoveMode);
                      setChosenMover('');
                      setChosenSoarSource('');
                    }}>
                      {movementModes.map((mode) => <option key={mode} value={mode}>
                       {mode === 'pronking' ? `Pronking · ${availablePronking.length}`
                          : mode === 'pursuit' ? `Pursuit · ${availablePursuit.length}`
                          : mode === 'soar' ? `Soar · ${availableSoar.length}`
                           : mode === 'puff_away' ? `Puff Away · ${availablePuffAway.length}`
                           : mode === 'big_step' ? `Big Step · ${availableBigStep.length}`
                           : mode === 'wind_slicer' ? `Wind Slicer · ${availableWindSlicer.length}`
                          : mode === 'migration_charm' ? `Migratory Charm · ${availableMigrationCards.length}`
                          : mode === 'wild_passage' ? `Wild Passage · ${availableWildPassageCards.length}`
                          : `Lane Breaker · ${availableLaneBreakerCards.length}`}
                      </option>)}
                    </select></label>}
                    <label className="field"><span>Card to move</span><select className="select" value={chosenMover} onChange={(event) => setChosenMover(event.target.value)}>
                      <option value="">Choose an allied card</option>
                      {moveCards.map((card) => <option key={card.instanceId} value={card.instanceId}>{card.name} · {card.lane}{activeMoveMode === 'pursuit' && card.pursuitTargetLane ? ` → ${card.pursuitTargetLane}` : ''}</option>)}
                    </select></label>
                    <label className="field"><span>Destination</span><select className="select" value={moveDestination} onChange={(event) => setMoveLane(event.target.value as PlannedPlay['lane'])}>
                       {LANES.map((lane) => <option key={lane} value={lane} disabled={movingCard?.lane === lane
                         || (activeMoveMode === 'pursuit' && movingCard?.pursuitTargetLane !== lane)
                         || (activeMoveMode === 'lane_breaker' && !state.board.some((card) => card.ownerId !== userId && card.lane === lane && !card.destroyed))}>{lane}</option>)}
                    </select></label>
                    <label className="field"><span>Open slot</span><select className="select" value={moveSlot} onChange={(event) => setMoveSlot(Number(event.target.value))}>
                      {Array.from({ length: state.lanes.find((lane) => lane.id === moveDestination)?.slotsByPlayer[userId] ?? 4 }, (_, index) => <option key={index} value={index} disabled={occupiedMoveSlots.has(index)}>{index + 1}{occupiedMoveSlots.has(index) ? ' · occupied' : ''}</option>)}
                    </select></label>
                    <button type="button" className="btn secondary" onClick={addSpecialMove} disabled={!movingCard || movingCard.lane === moveDestination || moveSlotOccupied || (activeMoveMode === 'soar' && !selectedSoarSource) || busy}>Plan move <ArrowRight size={16} /></button>
                  </div>
                </details>}
                <div className="complex-battle-action-summary"><b>{plannedActionCost}/{actionLimit}</b><span>actions used</span></div>
                <button type="button" className={`btn complex-end-turn ${confirmEndTurn ? 'is-confirming' : ''}`} onClick={handleEndTurnPress} disabled={busy || !canPlanThisTurn} aria-pressed={confirmEndTurn} aria-label={confirmEndTurn ? `Confirm end turn ${state.turn}` : `End turn ${state.turn}`} data-testid="button-lock-complex-plan">
                  {busy ? <LoaderCircle size={18} className="complex-roll-spinner" /> : confirmEndTurn ? <Check size={18} /> : <ArrowRight size={18} />}
                  {busy ? 'Ending…' : state.self.waiting_for_opponent ? 'Waiting…' : state.self.locked ? 'Locked' : confirmEndTurn ? 'End Turn?' : 'End Turn'}
                </button>
              </div>
            </div>
          </section>
        </>}
        <section className="panel complex-event-log"><div className="eyebrow">Recent match events</div>{state.events.slice(-8).map((event, index) => <p key={`${event}-${index}`}>{event}</p>)}</section>
      </>}
      {(match.match.status === 'complete' || match.match.status === 'forfeited')
        && (!isOfflineBotMatch || match.match.status === 'forfeited')
        && !match.roguelite
        && <button type="button" className="btn secondary" onClick={clearCurrentMatch} data-testid="button-new-complex-match">Return to match lobby</button>}
    </section>}
    {state && match?.match?.status === 'planning' && match.reveal?.active && <section className="complex-roll-reveal" role="dialog" aria-modal="true" aria-labelledby="complex-roll-reveal-title" data-testid="complex-roll-reveal">
      <div className="complex-roll-reveal-panel">
        <div className="complex-roll-reveal-topline"><span>BEAST FUSION · COMPLEX MODE</span><span>{match.roguelite ? 'ROGUELITE SETUP' : revealRemainingSeconds === null ? 'MATCH SETUP' : `AUTO-START ${Math.floor(revealRemainingSeconds / 60)}:${String(revealRemainingSeconds % 60).padStart(2, '0')}`}</span></div>
        <h2 id="complex-roll-reveal-title">Your match rolls</h2>
        <p className="complex-roll-reveal-intro">The coin flip winner chooses reveal order. Before Turn 1, reroll any of your cards up to 7 times; each reroll keeps the same number of dice.</p>
        <div className="complex-roll-reveal-meta">
          <div className="complex-roll-coin" data-testid="complex-roll-coin">
            <div
              className={`complex-roll-avatar-coin ${revealCoinSettled ? 'is-settled' : 'is-flipping'} ${coinTossWinnerIsSelf ? 'winner-self' : 'winner-opponent'}`}
              role="group"
              aria-label={revealCoinSettled
                ? `Coin flip landed on ${coinTossWinnerIsSelf ? 'your avatar' : 'your opponent’s avatar'}. Tap an avatar to view it larger.`
                : 'Coin flip in progress. Tap an avatar to view it larger.'}
              data-testid="complex-roll-coin-animation"
            >
              <div className="complex-roll-avatar-coin-inner">
                <div className="complex-roll-avatar-coin-side is-self">
                  <PlayerAvatar
                    name={ownAvatar?.username?.trim() || 'You'}
                    imageUrl={ownAvatar?.avatar_url}
                    borderKey={ownAvatar?.avatar_border}
                    hatKey={ownAvatar?.avatar_hat}
                    size={50}
                    decorative
                    previewable
                    previewAsButton
                    eagerImage
                  />
                  <span>YOU</span>
                </div>
                <div className="complex-roll-avatar-coin-side is-opponent">
                  <PlayerAvatar
                    name={match.match.guest_is_bot ? (match.match.opponent_name || 'Beast Bot') : opponentAvatar?.username?.trim() || 'Opponent'}
                    imageUrl={match.match.guest_is_bot ? rogueliteOpponentAvatarUrl : opponentAvatar?.avatar_url}
                    borderKey={match.roguelite?.opponentAvatarBorder ?? opponentAvatar?.avatar_border}
                    hatKey={match.roguelite?.opponentAvatarHat ?? opponentAvatar?.avatar_hat}
                    bot={match.match.guest_is_bot}
                    showBotHat={Boolean(match.roguelite?.opponentAvatarHat)}
                    botKey="complex-mode"
                    previewNameDark={Boolean(match.roguelite && match.match.guest_is_bot)}
                    size={50}
                    decorative
                    previewable
                    previewAsButton
                    eagerImage
                  />
                  <span>{match.match.guest_is_bot ? 'BEAST BOT' : 'OPPONENT'}</span>
                </div>
              </div>
            </div>
            <div>
              <small>COIN FLIP</small>
              <strong>{revealCoinSettled ? (coinTossWinnerIsSelf ? 'You won' : 'Your opponent won') : 'Flipping…'}</strong>
              <span>{!revealCoinSettled
                ? 'The coin is deciding who chooses.'
                : coinTossWinnerIsSelf ? 'Choose whether your cards reveal first or second.' : 'They choose whether to reveal first or second.'}</span>
            </div>
          </div>
          {!match.roguelite && <div className="complex-roll-timer" role="timer"><Clock3 size={16} aria-hidden="true" /><span>First turn begins in</span><strong>{revealRemainingSeconds ?? 40}s</strong></div>}
        </div>
        <div className="complex-roll-reroll-status" role="status" data-testid="complex-roll-rerolls">
          Power rerolls remaining: <strong>{match.reveal.power_rerolls_remaining ?? 7}</strong>
          <span>Rerolls are random and may raise or lower a card’s Power.</span>
        </div>
        {match.reveal.self_ready
          ? <div className="complex-roll-waiting" role="status" data-testid="complex-roll-waiting">
              <LoaderCircle size={22} className="complex-roll-spinner" aria-hidden="true" />
              <div><strong>{match.reveal.opponent_ready ? 'Starting the first turn…' : 'Your reveal is complete'}</strong><span>{match.reveal.opponent_ready ? 'Both reveals are in. The first-turn timer begins next.' : 'Waiting for your opponent to finish or for the 40-second setup timer.'}</span></div>
            </div>
          : <>
              <div className="complex-roll-page-heading">
                <div><span>PAGE {rollRevealPage + 1} OF 2</span><strong>{rollRevealPage === 0 ? 'First 8 cards' : 'Final 8 cards'}</strong></div>
                <div className="complex-roll-page-controls">
                  {rollRevealPage > 0 && <button type="button" className="complex-roll-page-back" onClick={() => setRollRevealPage(0)} aria-label="Go back to the first 8 cards" data-testid="button-complex-roll-previous-page"><ArrowLeft size={13} />Previous 8</button>}
                  <div className="complex-roll-page-dots" aria-hidden="true"><i className={rollRevealPage === 0 ? 'is-active' : ''} /><i className={rollRevealPage === 1 ? 'is-active' : ''} /></div>
                </div>
              </div>
              <div className="complex-roll-card-grid" data-testid="complex-roll-card-grid">
                {(state.self.match_deck ?? []).slice(rollRevealPage * 8, rollRevealPage * 8 + 8).map((card) => {
                  const ability = abilityFor(card.abilityId);
                  return <article className="complex-roll-card" key={card.instanceId} data-testid={`complex-roll-card-${card.instanceId}`}>
                    <MatchCardVisual card={card} onInspect={() => undefined} eagerArtwork effectsEnabled={visualCardEffectsEnabled} collectionStyle testId={`roll-card-${card.instanceId}`} />
                    {ability
                      ? <button type="button" className="complex-roll-card-ability" onClick={() => setSelectedRollAbility({ name: ability.name, description: ability.description })} aria-label={`Read ${ability.name} ability details`} data-testid={`button-complex-roll-ability-${card.instanceId}`}>
                          <span>{ability.name}</span><Info size={12} aria-hidden="true" />
                        </button>
                      : <span className="complex-roll-card-ability is-unavailable">{abilityNameFor(card.abilityId)}</span>}
                    <div className="complex-roll-card-stats"><span>{card.fixedPower != null
                      ? `Modified · fixed at ${card.fixedPower} Power`
                      : `${powerDiceLabel(card)} · ${powerRollText(card)}`}</span><strong>{openingPowerStatsLabel(card)}</strong></div>
                    {card.fixedPower != null
                      ? <span className="complex-roll-card-reroll is-fixed" role="note">Fixed Power · no reroll</span>
                      : <button
                      type="button"
                      className="complex-roll-card-reroll"
                      disabled={busy || !revealCoinSettled || !navigator.onLine || (match.reveal?.power_rerolls_remaining ?? 0) <= 0 || match.reveal?.self_ready}
                      onClick={() => void rerollMatchCardPower(card)}
                      aria-label={`Reroll ${card.name} Power, ${match.reveal?.power_rerolls_remaining ?? 0} remaining`}
                      data-testid={`button-reroll-power-${card.instanceId}`}
                    >
                      {!navigator.onLine ? 'Reconnect to reroll' : (match.reveal?.power_rerolls_remaining ?? 0) > 0 ? `Reroll · ${match.reveal?.power_rerolls_remaining} left` : 'No rerolls left'}
                    </button>}
                  </article>;
                })}
                {!state.self.match_deck?.length && <div className="complex-roll-loading"><LoaderCircle size={22} className="complex-roll-spinner" />Loading your cards…</div>}
              </div>
              <div className="complex-roll-reveal-actions">
                {match.reveal.chooser_user_id === state.self.user_id && revealCoinSettled && <div className="complex-roll-order" role="radiogroup" aria-label="Choose reveal order">
                  <span>Choose reveal order</span>
                  <div>
                    <button type="button" className={revealOrderChoice === 'first' ? 'is-selected' : ''} role="radio" aria-checked={revealOrderChoice === 'first'} onClick={() => setRevealOrderChoice('first')}>My cards first</button>
                    <button type="button" className={revealOrderChoice === 'second' ? 'is-selected' : ''} role="radio" aria-checked={revealOrderChoice === 'second'} onClick={() => setRevealOrderChoice('second')}>My cards second</button>
                  </div>
                </div>}
                <button type="button" className="complex-roll-next" disabled={busy || !revealCoinSettled || !(state.self.match_deck?.length)} onClick={() => {
                  if (rollRevealPage === 0) setRollRevealPage(1);
                  else void finishMatchReveal(revealOrderChoice);
                }} data-testid="button-complex-roll-next">
                  {busy ? <LoaderCircle size={17} className="complex-roll-spinner" /> : null}
                  {rollRevealPage === 0 ? 'Next · final 8' : 'Finish reveal'}
                  {rollRevealPage === 0 ? <ArrowRight size={17} /> : <Check size={17} />}
                </button>
              </div>
            </>}
      </div>
    </section>}
    {draggingCard && draggingVisualCard && <div
      ref={dragPreviewElement}
      className="complex-card-drag-ghost"
      style={{ transform: `translate3d(${dragPreviewPosition.current.x}px, ${dragPreviewPosition.current.y}px, 0)` }}
      data-testid="complex-card-drag-preview"
    >
      <div className={`complex-drag-power-pill is-${dragPowerPill.tone}`} role="status" aria-live="polite" data-testid="complex-drag-power-pill">
        <strong>{dragPowerPill.title}</strong><small>{dragPowerPill.detail}</small>
      </div>
      <div className="complex-drag-ghost-card" aria-hidden="true">
        <MatchCardVisual card={draggingVisualCard} onInspect={() => undefined} eagerArtwork effectsEnabled={false} testId={`drag-preview-${draggingVisualCard.instanceId}`} />
      </div>
    </div>}
    {selectedRollAbility && match?.reveal?.active && <ComplexRevealAbilityDialog ability={selectedRollAbility} onClose={closeRollAbilityDetails} />}
    {inspectedCard && <ComplexCardDialog card={inspectedCard} onClose={closeInspectedCard} effectsEnabled={visualCardEffectsEnabled} />}
    {showDestroyedCards && state && <DestroyedCardsDialog
      ownCards={(state.destroyed ?? []).filter((card) => card.ownerId === userId)}
      opponentCards={(state.destroyed ?? []).filter((card) => card.ownerId !== userId)}
      onClose={() => setShowDestroyedCards(false)}
      onInspect={setInspectedCard}
      effectsEnabled={visualCardEffectsEnabled}
    />}
    {showMatchLog && state && <ComplexMatchLogDialog
      log={state.match_log}
      fallbackEvents={state.events ?? []}
      currentTurn={state.turn}
      onClose={closeMatchLog}
    />}
    {!resolutionPlayback && actualState?.self.pending_catalyst_choice && <div className="complex-catalyst-backdrop" data-testid="dialog-catalyst-choice-backdrop">
      <section className="complex-catalyst-dialog" role="dialog" aria-modal="true" aria-labelledby="complex-catalyst-title" data-testid="dialog-catalyst-choice">
        <div className="eyebrow">CATALYST · TURN {actualState.self.pending_catalyst_choice.turn}</div>
        <h2 id="complex-catalyst-title">Choose a lane</h2>
        <p><strong>{actualState.self.pending_catalyst_choice.source_name}</strong> was destroyed. Trigger the abilities of your active cards in one lane again.</p>
        <div className="complex-catalyst-lane-choices">
          {actualState.self.pending_catalyst_choice.lanes.map((lane) => <button
            key={lane}
            type="button"
            className="btn secondary"
            onClick={() => void chooseCatalystLane(lane)}
            disabled={busy}
            data-testid={`button-catalyst-lane-${lane}`}
          >{lane[0]!.toUpperCase() + lane.slice(1)} lane</button>)}
          {!actualState.self.pending_catalyst_choice.lanes.length && <button
            type="button"
            className="btn"
            onClick={() => void chooseCatalystLane(null)}
            disabled={busy}
            data-testid="button-catalyst-continue"
          >{busy ? 'Resolving…' : 'Continue'}</button>}
        </div>
      </section>
    </div>}
    {!resolutionPlayback && selectedCatalystCardId && actualState && <div className="complex-catalyst-backdrop" data-testid="dialog-mythical-catalyst-choice-backdrop">
      <section className="complex-catalyst-dialog" role="dialog" aria-modal="true" aria-labelledby="complex-mythical-catalyst-title" data-testid="dialog-mythical-catalyst-choice">
        <div className="eyebrow">MYTHICAL CATALYST · TURN {actualState.turn}</div>
        <h2 id="complex-mythical-catalyst-title">Choose a lane</h2>
        <p><strong>{actualState.board.find((card) => card.instanceId === selectedCatalystCardId)?.name ?? 'Mythical Catalyst'}</strong> will trigger your active allied abilities in the selected lane.</p>
        <div className="complex-catalyst-lane-choices">
          {availableCatalystLanes.map((lane) => <button
            key={lane}
            type="button"
            className="btn secondary"
            onClick={() => void activateCatalystLane(lane)}
            disabled={busy}
            data-testid={`button-activate-mythical-catalyst-${lane}`}
          >{lane[0]!.toUpperCase() + lane.slice(1)} lane</button>)}
          <button
            type="button"
            className="btn"
            onClick={() => setSelectedCatalystCardId('')}
            disabled={busy}
          >Cancel</button>
        </div>
      </section>
    </div>}
    {!resolutionPlayback && pendingEcoBuilderPlay && <div className="complex-catalyst-backdrop" data-testid="dialog-eco-builder-factor-backdrop">
      <section className="complex-eco-builder-dialog" role="dialog" aria-modal="true" aria-labelledby="complex-eco-builder-title" data-testid="dialog-eco-builder-factor-choice">
        <div className="eyebrow">MYTHICAL ECO BUILDER</div>
        <h2 id="complex-eco-builder-title">Choose a lane factor</h2>
        <p>The selected factor replaces the lane’s current effect. Search or browse the alphabetical list.</p>
        <input
          type="search"
          className="input"
          value={ecoBuilderSearch}
          onChange={(event) => setEcoBuilderSearch(event.target.value)}
          placeholder="Search lane factors"
          aria-label="Search lane factors"
          data-testid="input-eco-builder-factor-search"
        />
        <div className="complex-eco-builder-factor-list" role="listbox" aria-label="Lane factors, alphabetical">
          {filteredEcoBuilderFactors.map((factor) => <button
            key={factor.id}
            type="button"
            className="complex-eco-builder-factor-option"
            disabled={busy || Boolean(ecoBuilderFactorUnavailableReason(factor))}
            onClick={() => addPlay(
              pendingEcoBuilderPlay.cardId,
              pendingEcoBuilderPlay.lane,
              pendingEcoBuilderPlay.slot,
              factor.id,
            )}
            data-testid={`button-eco-builder-factor-${factor.id}`}
          >
            <strong>{factor.name}</strong>
            <span>{factor.description}</span>
            {ecoBuilderFactorUnavailableReason(factor) && <small>{ecoBuilderFactorUnavailableReason(factor)}</small>}
          </button>)}
          {!filteredEcoBuilderFactors.length && <p className="complex-eco-builder-empty">No lane factors match that search.</p>}
        </div>
        <button type="button" className="btn" onClick={() => setPendingEcoBuilderPlay(null)} disabled={busy}>Cancel</button>
      </section>
    </div>}
    {showRogueliteRpSummary && <RogueliteRpSummaryDialog
      summary={match?.roguelite?.rpSummary ?? null}
      loadError={Boolean(match?.roguelite?.rpSummaryError)}
      canContinueWithoutSummary={Boolean(match?.roguelite?.rpSummaryCanContinue)}
      won={state?.winner_user_id === userId}
      battleId={match?.roguelite?.battleId ?? null}
      onRetry={refreshMatch}
      onCardReward={refresh}
    />}
    {outcomeCelebration && typeof document !== 'undefined' && createPortal(
      <div className={`complex-outcome-overlay is-${outcomeCelebration}`} role="status" aria-live="assertive" data-testid={`complex-${outcomeCelebration}-celebration`}>
        {outcomeCelebration === 'victory' && <div className="complex-outcome-confetti" aria-hidden="true">
          {Array.from({ length: 280 }, (_, index) => <i
            key={index}
            style={{
              '--complex-confetti-x': `${(index * 47) % 100}vw`,
              '--complex-confetti-y': `${-10 + ((index * 47) % 111)}vh`,
              '--complex-confetti-rest-y': `${(index * 29) % 101}vh`,
              '--complex-confetti-drift': `${((index * 31) % 161) - 80}px`,
              '--complex-confetti-delay': `${(index % 22) * 27}ms`,
              '--complex-confetti-hue': `${(index * 41) % 360}`,
            } as CSSProperties}
          />)}
        </div>}
        <div className={`complex-outcome-message is-${outcomeCelebration}`}>
          <strong>{outcomeCelebration === 'victory' ? 'VICTORY!' : 'DEFEAT'}</strong>
        </div>
      </div>,
      document.body,
    )}
  </main>;
}
