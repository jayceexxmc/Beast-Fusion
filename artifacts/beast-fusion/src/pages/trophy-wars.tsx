import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'wouter';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowUp, Check, Clock3, Crown, Heart, Info, Maximize2, Minimize2, RefreshCw, Save, Shield, Sparkles, Swords, Trophy, UserPlus, Users, X } from 'lucide-react';
import { GameSoundToggle, useGameDefeat, useGameVictory, useSoundEvents } from '@/components/game-audio';
import { MinigameMonthlyLeagueProgress, MinigameMonthlyLeagueProvider } from '@/components/minigame-monthly-leagues';
import { trophyWarsSoundEvents } from '@/lib/game-sound-events';
import { playerErrorMessage } from '@/lib/player-message';
import { loadFriendsState, type FriendProfile } from '@/lib/friends-db';
import { combineTrophyWarsActionNotices, forestBearAttackAnnouncementParts, trophyWarsEventActorSide, updateTrophyWarsActionNotices, type TrophyWarsActionNotice, type TrophyWarsActionNotices } from '@/lib/trophy-wars-announcements';
import { TROPHY_WARS_CLASS_RULES, TROPHY_WARS_FOREST_BEAR_ODDS, trophyWarsAttacksUsed, trophyWarsAttackTargets, trophyWarsLegalMoves, trophyWarsNodeDistance, trophyWarsSpinnerChances, type TrophyWarsClass, type TrophyWarsForestBear, type TrophyWarsForestBearEvent, type TrophyWarsForm, type TrophyWarsOutcome, type TrophyWarsPiece, type TrophyWarsSide } from '@/lib/trophy-wars-engine';
import { shouldShowMissEffect, trophyFightHealthSlots } from '@/lib/trophy-wars-fight-presentation';
import { shouldApplyTrophyWarsMatchRefresh } from '@/lib/trophy-wars-match-refresh';
import { sortTrophyWarsInventoryChoices, type TrophyWarsInventorySort } from '@/lib/trophy-wars-sort';
import { trophyWarsBotMovedPieces, trophyWarsBotReplayAttacks, trophyWarsVisibleSpinnerAttacks, type TrophyWarsBotReplayAttack } from '@/lib/trophy-wars-bot-replay';
import { trophyWarsSpinnerAttackPresentation, trophyWarsSpinnerLandingRotation, trophyWarsSpinnerPairedOutcomes } from '@/lib/trophy-wars-spinner';
import { TROPHY_WARS_UPGRADE_COIN_COST, TROPHY_WARS_XP_PER_LEVEL, trophyWarsLevel, trophyWarsNewLevelTrophyIds, trophyWarsUpgradeReady, trophyWarsXpWithinLevel } from '@/lib/trophy-wars-progression';
import { cancelTrophyWarsCoopLobby, cancelTrophyWarsUpgrade, createTrophyWarsCoopLobby, createTrophyWarsMatch, getCurrentTrophyWarsCoopLobby, getTrophyWarsCoopLobby, inviteTrophyWarsCoopFriend, inviteTrophyWarsFriend, joinTrophyWarsCoopLobby, joinTrophyWarsMatch, loadTrophyWarsState, performTrophyWarsAction, requestTrophyWarsUpgrade, saveTrophyWarsTeam, updateTrophyWarsCoopSelection, type TrophyWarsCoopLobby as TrophyWarsCoopLobbyData, type TrophyWarsCoopMode, type TrophyWarsMatch, type TrophyWarsRosterItem, type TrophyWarsSnapshot, type TrophyWarsUpgradeInput } from '@/lib/trophy-wars-db';
import { TrophyWarsLobby, type TrophyWarsLobbyMode } from '@/components/trophy-wars-lobby';
import { HumanRewardMultiplierDisclosure } from '@/components/human-match-reward';
import { TrophyWarsBoard } from '@/components/trophy-wars-board';
import { TrophyWarsMusic } from '@/components/trophy-wars-music';
import trophyWarsGemArt from '@/assets/trophy-wars-gems.webp';
import hitEffectArt from '@assets/file_0000000082bc81f5bef305f828b62733_1793124215018.png';
import counterArrowArt from '@assets/file_00000000cf6481f58758f2f2ccc1112b_1793120788270.png';
import protectShieldArt from '@assets/9480-removebg-preview_1793120878850.png';
import missEffectArt from '@assets/file_0000000050d881f5b1322c477ad85263_1793120948840.png';
import { TROPHY_WARS_MAP_ART } from '@/lib/trophy-wars-maps';
import { TROPHY_WARS_PLAYER_OUTLINES, trophyWarsPlayerOutlinesByPieceId } from '@/lib/trophy-wars-colors';
import { trophyWarsRewardBreakdown } from '@/lib/trophy-wars-rewards';
import { rosterFromMatch } from '@/lib/trophy-wars-roster';
import { TrophyWarsEvolutionAftercare } from '@/components/trophy-wars-evolution-aftercare';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import './trophy-wars-monthly-league.css';
import './trophy-wars.css';

type Props = { refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void; playerName: string };
type AttackSpinner = {
  pieceId: string;
  spinnerSide: TrophyWarsSide;
  attackerIds: string[];
  targetId?: string;
  targetBase?: TrophyWarsSide;
  targetName: string;
  odds: Record<TrophyWarsOutcome, number>;
  phase: 'spinning' | 'resolving' | 'result' | 'fight';
  outcome?: TrophyWarsOutcome;
  targetOutcome?: TrophyWarsOutcome;
  rotation?: number;
  resolvedAttacker?: TrophyWarsPiece;
  resolvedDefender?: TrophyWarsPiece;
  attackerDamage?: number;
  targetDamage?: number;
  special?: 'forest-bear-attacking' | 'forest-bear-target' | 'explosion';
  botReplay?: boolean;
  replayDefense?: {
    odds: Record<TrophyWarsOutcome, number>;
    outcome: TrophyWarsOutcome;
    rotation?: number;
  };
};
type InventoryChoice = { trophy_id: string; form: TrophyWarsForm; stockKey: string; label: string };
type MatchActionConfirmation = 'end_turn' | 'forfeit';
type TrophyArtPreviewData = { imageUrl: string; name: string };
type UpgradeCopyChoice = {
  key: string;
  trophy_id: string;
  form: 'normal' | 'monochrome' | 'invaluable';
  name: string;
  image_url: string;
  xp_total: number;
  level: number;
  upgrades_used: number;
  copies: number;
};
type PendingMatchNotice = { message: string; tone?: 'success' };

function renderFightOutcomeEffect(outcome: TrophyWarsOutcome | undefined, side: 'attacker' | 'defender') {
  if (!outcome || outcome === 'hit') return null;
  return (
    <span
      className={`tw-fight-effect tw-fight-effect-${outcome}`}
      data-side={side}
      data-testid={`trophy-wars-fight-effect-${side}-${outcome}`}
      aria-hidden="true"
    >
      {outcome === 'counter' && (
        <img className="tw-counter-art" src={counterArrowArt} alt="" draggable="false" />
      )}
      {outcome === 'protect' && (
        <img className="tw-protect-art" src={protectShieldArt} alt="" draggable="false" />
      )}
      {outcome === 'miss' && (
        <img className="tw-miss-art" src={missEffectArt} alt="" draggable="false" />
      )}
    </span>
  );
}

function trophyWarsFightDamageSummary(
  spinner: AttackSpinner,
  attacker: TrophyWarsPiece | undefined,
  defender: TrophyWarsPiece | undefined,
): string {
  const attackerDamage = Number(spinner.attackerDamage ?? 0);
  const targetDamage = Number(spinner.targetDamage ?? 0);
  const attackerName = attacker?.trophy_name ?? 'Attacker';
  const defenderName = defender?.trophy_name ?? spinner.targetName;
  const damageParts = [
    targetDamage > 0
      ? `${defenderName} took ${targetDamage} damage${defender?.hp === 0 ? ' and was knocked out' : ''}`
      : '',
    attackerDamage > 0
      ? `${attackerName} took ${attackerDamage} damage${attacker?.hp === 0 ? ' and was knocked out' : ''}`
      : '',
  ].filter(Boolean);
  if (damageParts.length) return `${damageParts.join('. ')}.`;
  if (spinner.special === 'explosion') return 'Explosion resolved, but neither trophy took damage.';
  if (spinner.outcome === 'miss') return 'No damage — the attack missed.';
  if (spinner.targetOutcome === 'protect') return 'No damage — the defending trophy protected itself.';
  if (spinner.targetOutcome === 'counter') return 'The attack was countered; the defender took no damage.';
  if (spinner.outcome === 'hit') return 'The attack landed, but no damage was dealt.';
  return 'No damage was dealt.';
}

function renderFightHitEffect(side: 'attacker' | 'defender') {
  return (
    <span
      className="tw-fight-effect tw-fight-effect-hit"
      data-side={side}
      data-testid={`trophy-wars-fight-effect-hit-${side}`}
      aria-hidden="true"
    >
      <img className="tw-hit-art" src={hitEffectArt} alt="" draggable="false" />
    </span>
  );
}

function FighterHealth({
  piece,
  side,
  damageTaken,
}: {
  piece: TrophyWarsPiece;
  side: 'attacker' | 'defender';
  damageTaken: number | undefined;
}) {
  const healthSlots = trophyFightHealthSlots(piece.hp, piece.max_hp, damageTaken);
  const health = healthSlots.filter((slot) => slot.isFull).length;
  const maxHp = healthSlots.length;

  return (
    <div className="tw-fighter-health">
      <span
        className="tw-fighter-heart-slots"
        role="img"
        aria-label={`${health} of ${maxHp} hits remaining`}
        data-testid={`trophy-wars-hp-hearts-${side}`}
      >
        {healthSlots.map((slot, index) => {
          const isEmpty = !slot.isFull;
          return (
            <Heart
              key={`${piece.id}-hp-${index + 1}`}
              className={`tw-fighter-heart-slot ${isEmpty ? 'is-empty' : 'is-full'} ${slot.wasLostThisFight ? 'is-newly-depleted' : ''}`}
              size={11}
              strokeWidth={2.4}
              aria-hidden="true"
              data-testid={`trophy-wars-hp-heart-${side}-${index + 1}`}
              data-health-state={isEmpty ? 'empty' : 'full'}
            />
          );
        })}
      </span>
      <span className="tw-fighter-health-count">{health}/{maxHp} hits remaining</span>
    </div>
  );
}

const CLASS_OPTIONS = Object.keys(TROPHY_WARS_CLASS_RULES) as TrophyWarsClass[];
const SPINNER_OUTCOMES: TrophyWarsOutcome[] = ['hit', 'miss', 'protect', 'counter'];
const SPINNER_AUTO_STOP_MS = 10_000;
const SPINNER_RESULT_HOLD_MS = 3_000;
const SKIP_BATTLE_ANIMATIONS_KEY = 'beast-fusion:trophy-wars:skip-battle-animations';
const SPINNER_COLORS: Record<TrophyWarsOutcome, string> = {
  hit: '#3d9a69',
  miss: '#a84f45',
  protect: '#557eb3',
  counter: '#c39943',
};
const SPINNER_LABELS: Record<TrophyWarsOutcome, string> = {
  hit: 'Hit',
  miss: 'Miss',
  protect: 'Protect',
  counter: 'Counter',
};
const SPINNER_DESCRIPTIONS: Record<TrophyWarsOutcome, string> = {
  hit: 'Damage the opposing trophy.',
  miss: 'The attack deals no damage.',
  protect: 'Ignore an incoming hit.',
  counter: 'Reflect an incoming hit back.',
};
const DEFAULT_CLASSES: TrophyWarsClass[] = ['defender', 'leaper', 'leaper', 'all_rounder', 'all_rounder', 'offenser'];
const FORM_LABELS: Record<TrophyWarsForm, string> = {
  standard: 'Standard',
  invaluable: 'Invaluable',
  monochrome: 'Monochrome',
  gold: 'Gold',
};
const POWERUP_COPY: Record<string, string> = {
  extra_hit: '+1 damage on successful attacks',
  extra_movement: '+1 movement space',
  hit_chance: '+10% hit chance, up to +20%',
  counter_chance: '+10% counter chance',
  base_health: '+1 base health',
  trophy_health: '+1 trophy health',
};

function spinnerSlices(odds: Record<TrophyWarsOutcome, number>) {
  let cursor = 0;
  return SPINNER_OUTCOMES.map((outcome) => {
    const start = cursor;
    cursor += odds[outcome];
    return { outcome, start, end: cursor, middle: start + odds[outcome] / 2 };
  });
}

function spinnerWheelOutcome(spinner: AttackSpinner): TrophyWarsOutcome | undefined {
  return spinner.outcome;
}

function readWheelRotation(wheel: HTMLDivElement | null) {
  if (!wheel) return 0;
  const transform = window.getComputedStyle(wheel).transform;
  if (transform === 'none') return 0;
  const matrix = new DOMMatrixReadOnly(transform);
  return Math.atan2(matrix.b, matrix.a) * 180 / Math.PI;
}

function stockKey(trophyId: string, form: TrophyWarsForm) {
  return `${trophyId}:${form === 'gold' ? 'standard' : form}`;
}

function ownedFormCounts(quantity: number, invaluable: number, monochrome: number) {
  return {
    standard: Math.max(0, quantity - invaluable - monochrome),
    invaluable: Math.max(0, invaluable),
    monochrome: Math.max(0, monochrome),
  };
}

function getRosterStatus(roster: TrophyWarsRosterItem[], snapshot: TrophyWarsSnapshot | null, requiredCount = 6) {
  if (roster.length !== requiredCount || roster.some((item) => !item.trophy_id)) {
    return `Choose a trophy in all ${requiredCount} slots.`;
  }
  if (requiredCount === 6 && !roster.some((item) => item.class === 'defender')) return 'Every team needs one Tank.';
  for (const className of CLASS_OPTIONS) {
    if (roster.filter((item) => item.class === className).length > TROPHY_WARS_CLASS_RULES[className].maxPerTeam) {
      return `Your team can have at most ${TROPHY_WARS_CLASS_RULES[className].maxPerTeam} ${TROPHY_WARS_CLASS_RULES[className].label}${TROPHY_WARS_CLASS_RULES[className].maxPerTeam === 1 ? '' : 's'}.`;
    }
  }
  if (!snapshot) return 'Loading your trophy inventory.';
  for (const trophy of snapshot.owned_trophies) {
    const counts = ownedFormCounts(trophy.quantity, trophy.invaluable_quantity ?? 0, trophy.monochrome_quantity ?? 0);
    const progress = snapshot.trophy_progress.find((entry) => entry.trophy_id === trophy.id);
    const unlockedGold = Boolean(progress?.gold_unlocked_at) || (progress?.wins ?? 0) >= 20;
    const standardNeed = roster.filter((item) => item.trophy_id === trophy.id && (item.form === 'standard' || item.form === 'gold')).length;
    const invaluableNeed = roster.filter((item) => item.trophy_id === trophy.id && item.form === 'invaluable').length;
    const monochromeNeed = roster.filter((item) => item.trophy_id === trophy.id && item.form === 'monochrome').length;
    if (standardNeed > counts.standard) {
      return `You do not have enough Standard or Gold copies of ${trophy.name}.`;
    }
    if (invaluableNeed > counts.invaluable) return `You do not have enough Invaluable copies of ${trophy.name}.`;
    if (monochromeNeed > counts.monochrome) return `You do not have enough Monochrome copies of ${trophy.name}.`;
    if (!unlockedGold && roster.some((item) => item.trophy_id === trophy.id && item.form === 'gold')) {
      return `Win with ${trophy.name} 20 times to unlock its Gold style.`;
    }
  }
  if (roster.some((item) => !snapshot.owned_trophies.some((trophy) => trophy.id === item.trophy_id))) {
    return 'One of the selected trophies is no longer in your collection.';
  }
  return '';
}

function describeLastEvent(state: TrophyWarsMatch['state']) {
  const event = state.last_event;
  if (!event) return '';
  if (event.message) return event.message;
  if (event.kind === 'powerup') {
    const text = POWERUP_COPY[String(event.powerup_type)] ?? 'Power-up collected.';
    const piece = state.pieces.find((entry) => entry.id === event.piece_id);
    return piece ? `${piece.trophy_name} collected a power-up: ${text}.` : text;
  }
  if (event.kind === 'move' || event.kind === 'bot_move' || event.kind === 'coop_bot_move') {
    const piece = state.pieces.find((entry) => entry.id === event.piece_id);
    const deployed = event.from === null || event.from === undefined;
    const subject = event.kind === 'coop_bot_move'
      ? 'Your teammate’s'
      : piece?.side === 'south' ? 'Your' : 'Opponent';
    return piece
      ? `${subject} ${piece.trophy_name} ${deployed ? 'deployed' : 'moved'}.`
      : `A trophy ${deployed ? 'deployed' : 'moved'}.`;
  }
  if (event.kind === 'base_attack') {
    const attacker = state.pieces.find((entry) => entry.id === event.attacker_id);
    return event.attacker_outcome === 'hit'
      ? `${attacker?.trophy_name ?? 'A trophy'} hit the ${event.base_side === 'north' ? 'opposing' : 'your'} base.`
      : `${attacker?.trophy_name ?? 'A trophy'} missed the base.`;
  }
  if (event.kind === 'trophy_attack') {
    const attacker = state.pieces.find((entry) => entry.id === event.attacker_id);
    const target = state.pieces.find((entry) => entry.id === event.target_id);
    if (event.attacker_outcome === 'explosion') return 'Exploder detonation hit both adjacent trophies.';
    const outcome = String(event.attacker_outcome ?? 'miss');
    const targetOutcome = event.target_outcome ? String(event.target_outcome) : '';
    const parts = [`${attacker?.trophy_name ?? 'Attacker'}: ${outcome}`];
    if (Number(event.target_damage) > 0) parts.push(`${target?.trophy_name ?? 'opponent'} took ${event.target_damage} damage`);
    if (targetOutcome) parts.push(`${target?.trophy_name ?? 'opponent'}: ${targetOutcome}`);
    if (Number(event.attacker_damage) > 0) parts.push(`${attacker?.trophy_name ?? 'attacker'} took ${event.attacker_damage} damage`);
    if (event.target_knocked_out) parts.push(`${target?.trophy_name ?? 'Opponent'} knocked out`);
    if (event.attacker_knocked_out) parts.push(`${attacker?.trophy_name ?? 'Attacker'} knocked out`);
    return `${parts.join(' · ')}.`;
  }
  if (event.kind === 'forest_bear_spawn') return 'A Grizzly Bear entered the Forest Realm.';
  if (event.kind === 'forest_bear_move') return 'The Grizzly Bear moved toward the closest trophy.';
  if (event.kind === 'forest_bear_attack') {
    const target = state.pieces.find((entry) => entry.id === event.target_id);
    const outcome = event.attacker_outcome === 'hit' ? 'hit' : 'missed';
    const damage = Number(event.target_damage ?? 0);
    return `Grizzly Bear ${outcome}${target ? ` ${target.trophy_name}` : ' a trophy'}${damage ? ` for ${damage} damage` : ''}${event.target_knocked_out ? ' and knocked it out' : ''}.`;
  }
  if (event.kind === 'trophy_attacks_forest_bear') {
    const attacker = state.pieces.find((entry) => entry.id === event.attacker_id);
    if (event.attacker_outcome === 'explosion') return `${attacker?.trophy_name ?? 'A trophy'} detonated beside the Grizzly Bear.`;
    if (event.grizzly_killed) return `${attacker?.trophy_name ?? 'A trophy'} defeated the Grizzly Bear and gained +10% hit chance.`;
    return `${attacker?.trophy_name ?? 'A trophy'} ${event.attacker_outcome ?? 'missed'} the Grizzly Bear.`;
  }
  return '';
}

type TrophyWarsAnnouncementPart = { text: string; pieceId?: string };

function describeLastEventAnnouncementParts(
  state: TrophyWarsMatch['state'],
  displayText: string,
): TrophyWarsAnnouncementPart[] | undefined {
  const event = state.last_event;
  if (!event || event.message) return undefined;
  const plain = (text: string): TrophyWarsAnnouncementPart => ({ text });
  const namedPiece = (id: unknown, fallback: string): TrophyWarsAnnouncementPart => {
    const piece = state.pieces.find((entry) => entry.id === String(id ?? ''));
    return piece ? { text: piece.trophy_name, pieceId: piece.id } : plain(fallback);
  };

  if (event.kind === 'powerup') {
    const piece = state.pieces.find((entry) => entry.id === event.piece_id);
    if (!piece) return undefined;
    const powerup = POWERUP_COPY[String(event.powerup_type)] ?? 'Power-up collected.';
    return [namedPiece(piece.id, piece.trophy_name), plain(` collected a power-up: ${powerup}.`)];
  }
  if (event.kind === 'move' || event.kind === 'bot_move' || event.kind === 'coop_bot_move') {
    const piece = state.pieces.find((entry) => entry.id === event.piece_id);
    if (!piece) return undefined;
    const deployed = event.from === null || event.from === undefined;
    const subject = event.kind === 'coop_bot_move' ? 'Your teammate’s' : piece.side === 'south' ? 'Your' : 'Opponent';
    return [plain(`${subject} `), namedPiece(piece.id, piece.trophy_name), plain(` ${deployed ? 'deployed' : 'moved'}.`)];
  }
  if (event.kind === 'base_attack') {
    const outcomeText = event.attacker_outcome === 'hit'
      ? ` hit the ${event.base_side === 'north' ? 'opposing' : 'your'} base.`
      : ' missed the base.';
    return [namedPiece(event.attacker_id, 'A trophy'), plain(outcomeText)];
  }
  if (event.kind === 'trophy_attack') {
    if (event.attacker_outcome === 'explosion') return [plain(displayText)];
    const parts: TrophyWarsAnnouncementPart[] = [
      namedPiece(event.attacker_id, 'Attacker'),
      plain(`: ${String(event.attacker_outcome ?? 'miss')}`),
    ];
    if (Number(event.target_damage) > 0) {
      parts.push(plain(' · '), namedPiece(event.target_id, 'opponent'), plain(` took ${event.target_damage} damage`));
    }
    if (event.target_outcome) {
      parts.push(plain(' · '), namedPiece(event.target_id, 'opponent'), plain(`: ${String(event.target_outcome)}`));
    }
    if (Number(event.attacker_damage) > 0) {
      parts.push(plain(' · '), namedPiece(event.attacker_id, 'attacker'), plain(` took ${event.attacker_damage} damage`));
    }
    if (event.target_knocked_out) parts.push(plain(' · '), namedPiece(event.target_id, 'Opponent'), plain(' knocked out'));
    if (event.attacker_knocked_out) parts.push(plain(' · '), namedPiece(event.attacker_id, 'Attacker'), plain(' knocked out'));
    parts.push(plain('.'));
    return parts;
  }
  if (event.kind === 'forest_bear_attack') {
    const target = state.pieces.find((entry) => entry.id === String(event.target_id ?? ''));
    return forestBearAttackAnnouncementParts({
      ...(target ? { targetId: target.id } : {}),
      targetName: target?.trophy_name ?? String(event.target_name ?? 'a trophy'),
      outcome: event.attacker_outcome === 'hit' ? 'hit' : 'miss',
      damage: Number(event.target_damage ?? 0),
      knockedOut: Boolean(event.target_knocked_out),
    });
  }
  if (event.kind === 'trophy_attacks_forest_bear') {
    if (event.attacker_outcome === 'explosion') {
      return [namedPiece(event.attacker_id, 'A trophy'), plain(' detonated beside the Grizzly Bear.')];
    }
    if (event.grizzly_killed) {
      return [namedPiece(event.attacker_id, 'A trophy'), plain(' defeated the Grizzly Bear and gained +10% hit chance.')];
    }
    return [namedPiece(event.attacker_id, 'A trophy'), plain(` ${String(event.attacker_outcome ?? 'missed')} the Grizzly Bear.`)];
  }
  return undefined;
}

function forestBearAsPiece(bear: TrophyWarsForestBear): TrophyWarsPiece {
  return {
    id: 'forest_bear',
    side: 'north',
    trophy_id: bear.trophy_id ?? 'forest-bear',
    trophy_name: bear.trophy_name || 'Grizzly Bear',
    image_path: bear.image_path ?? null,
    image_url: bear.image_url ?? '',
    form: 'standard',
    class: 'defender',
    node_id: bear.node_id,
    hp: bear.hp,
    max_hp: bear.max_hp,
    damage_bonus: 0,
    movement_bonus: 0,
    hit_bonus: 0,
    counter_bonus: 0,
    knockouts: 0,
  };
}

function makeInitialRoster(): TrophyWarsRosterItem[] {
  return DEFAULT_CLASSES.map((className) => ({ trophy_id: '', form: 'standard', class: className }));
}

function resizeRoster(roster: Array<TrophyWarsRosterItem | null>, size: 3 | 6): TrophyWarsRosterItem[] {
  const defaults = makeInitialRoster();
  return Array.from({ length: size }, (_, index) => roster[index] ?? defaults[index]!);
}

function getInventoryChoices(snapshot: TrophyWarsSnapshot): InventoryChoice[] {
  const choices: InventoryChoice[] = [];
  for (const trophy of snapshot.owned_trophies) {
    const counts = ownedFormCounts(trophy.quantity, trophy.invaluable_quantity ?? 0, trophy.monochrome_quantity ?? 0);
    const progress = snapshot.trophy_progress.find((entry) => entry.trophy_id === trophy.id);
    if (counts.standard > 0) {
      choices.push({ trophy_id: trophy.id, form: 'standard', stockKey: stockKey(trophy.id, 'standard'), label: `${trophy.name} · Standard` });
      if (progress?.gold_unlocked_at || (progress?.wins ?? 0) >= 20) {
        choices.push({ trophy_id: trophy.id, form: 'gold', stockKey: stockKey(trophy.id, 'gold'), label: `${trophy.name} · Gold` });
      }
    }
    if (counts.invaluable > 0) choices.push({ trophy_id: trophy.id, form: 'invaluable', stockKey: stockKey(trophy.id, 'invaluable'), label: `${trophy.name} · Invaluable` });
    if (counts.monochrome > 0) choices.push({ trophy_id: trophy.id, form: 'monochrome', stockKey: stockKey(trophy.id, 'monochrome'), label: `${trophy.name} · Monochrome` });
  }
  return choices.sort((a, b) => a.label.localeCompare(b.label));
}

function remainingFormCount(choice: InventoryChoice, snapshot: TrophyWarsSnapshot, roster: TrophyWarsRosterItem[], slotIndex: number) {
  const trophy = snapshot.owned_trophies.find((item) => item.id === choice.trophy_id);
  if (!trophy) return 0;
  const counts = ownedFormCounts(trophy.quantity, trophy.invaluable_quantity ?? 0, trophy.monochrome_quantity ?? 0);
  const available = choice.form === 'standard' || choice.form === 'gold'
    ? counts.standard
    : counts[choice.form];
  const usedElsewhere = roster.filter((item, index) => index !== slotIndex && stockKey(item.trophy_id, item.form) === choice.stockKey).length;
  return available - usedElsewhere;
}

function TrophyXpProgressBar({ trophyName, xpTotal }: { trophyName: string; xpTotal: number }) {
  const level = trophyWarsLevel(xpTotal);
  const levelXp = trophyWarsXpWithinLevel(xpTotal);
  return <div className="tw-xp-progress" data-testid="trophy-wars-xp-progress">
    <div className="tw-xp-progress-label">
      <strong>Level {level}</strong>
      <span>{levelXp}/{TROPHY_WARS_XP_PER_LEVEL} XP to next level</span>
    </div>
    <div
      className="tw-xp-progress-track"
      role="progressbar"
      aria-label={`${trophyName}: ${levelXp} of ${TROPHY_WARS_XP_PER_LEVEL} XP toward the next level`}
      aria-valuemin={0}
      aria-valuemax={TROPHY_WARS_XP_PER_LEVEL}
      aria-valuenow={levelXp}
    >
      <span className="tw-xp-progress-fill" style={{ width: `${levelXp / TROPHY_WARS_XP_PER_LEVEL * 100}%` }} />
    </div>
  </div>;
}

type TrophyWarsMatchXpBaseline = {
  matchId: string;
  userId: string;
  xpBeforeByTrophy: Record<string, number>;
};

function readTrophyWarsMatchXpBaseline(userId: string, matchId: string): TrophyWarsMatchXpBaseline | null {
  try {
    const stored = JSON.parse(window.localStorage.getItem(`beast-fusion:trophy-wars:match-xp:${userId}`) ?? 'null') as
      Partial<TrophyWarsMatchXpBaseline> | null;
    if (!stored || stored.userId !== userId || stored.matchId !== matchId
      || !stored.xpBeforeByTrophy || typeof stored.xpBeforeByTrophy !== 'object'
      || Array.isArray(stored.xpBeforeByTrophy)) return null;
    const xpBeforeByTrophy = Object.fromEntries(
      Object.entries(stored.xpBeforeByTrophy).filter((entry): entry is [string, number] =>
        typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0),
    );
    return { userId, matchId, xpBeforeByTrophy };
  } catch {
    return null;
  }
}

function writeTrophyWarsMatchXpBaseline(baseline: TrophyWarsMatchXpBaseline) {
  try {
    window.localStorage.setItem(
      `beast-fusion:trophy-wars:match-xp:${baseline.userId}`,
      JSON.stringify(baseline),
    );
  } catch {
    // The in-memory baseline still supports the current session when storage is unavailable.
  }
}

function TrophyArtPreviewDialog({ preview, onClose }: { preview: TrophyArtPreviewData; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  return createPortal(
    <dialog
      ref={dialogRef}
      className="tw-trophy-preview-dialog"
      aria-label={`${preview.name} trophy artwork preview`}
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="tw-trophy-preview-card">
        <button type="button" className="btn secondary tw-close" onClick={onClose} aria-label="Back to Trophy Wars">
          <ArrowLeft size={15} />Back
        </button>
        <h2>{preview.name}</h2>
        <img src={preview.imageUrl} alt={`${preview.name} trophy`} />
      </section>
    </dialog>,
    document.body,
  );
}

export function TrophyWarsPage({ refresh, notify, playerName }: Props) {
  const [snapshot, setSnapshot] = useState<TrophyWarsSnapshot | null>(null);
  const [matchLeveledTrophyIds, setMatchLeveledTrophyIds] = useState<string[]>([]);
  const matchXpBaselineRef = useRef<TrophyWarsMatchXpBaseline | null>(null);
  const [roster, setRoster] = useState<TrophyWarsRosterItem[]>(makeInitialRoster);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [botAnimationActive, setBotAnimationActive] = useState(false);
  const [pendingMatchConfirmation, setPendingMatchConfirmation] = useState<MatchActionConfirmation | null>(null);
  const [error, setError] = useState('');
  const [teamName, setTeamName] = useState('Ridgeback team');
  const [teamSlot, setTeamSlot] = useState(1);
  const [trophySort, setTrophySort] = useState<TrophyWarsInventorySort>('newest');
  const [showBuilder, setShowBuilder] = useState(false);
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null);
  const [supportPieceId, setSupportPieceId] = useState<string | null>(null);
  const [inspectedPieceId, setInspectedPieceId] = useState<string | null>(null);
  const [spinner, setSpinner] = useState<AttackSpinner | null>(null);
  const [pendingMatchNotice, setPendingMatchNotice] = useState<PendingMatchNotice | null>(null);
  const [skipBattleAnimations, setSkipBattleAnimations] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(SKIP_BATTLE_ANIMATIONS_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [botAttackQueue, setBotAttackQueue] = useState<TrophyWarsBotReplayAttack[]>([]);
  const [fullscreenBoardSurface, setFullscreenBoardSurface] = useState<HTMLElement | null>(null);
  const automaticBearSpinner = useRef(false);
  const bearEventMatchId = useRef<string | null>(null);
  const seenBearEventIds = useRef(new Set<string>());
  const bearEventQueue = useRef<TrophyWarsForestBearEvent[]>([]);
  const [coOpMode, setCoOpMode] = useState<TrophyWarsLobbyMode>('solo');
  const [coOpLobby, setCoOpLobby] = useState<TrophyWarsCoopLobbyData | null>(null);
  const [incomingLobbyId, setIncomingLobbyId] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [trophyArtPreview, setTrophyArtPreview] = useState<TrophyArtPreviewData | null>(null);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [selectedFriendId, setSelectedFriendId] = useState('');
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [lobbyBusy, setLobbyBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const lastDraftLobbyId = useRef('');
  const lastDraftSignature = useRef('');
  const spinnerWheelRef = useRef<HTMLDivElement | null>(null);
  const spinnerDefenseWheelRef = useRef<HTMLDivElement | null>(null);
  const spinnerCardRef = useRef<HTMLDivElement | null>(null);
  const matchConfirmationTimer = useRef<number | null>(null);
  const [spinnerFullscreen, setSpinnerFullscreen] = useState(false);
  const [upgradeSelection, setUpgradeSelection] = useState('');
  const [upgradeName, setUpgradeName] = useState('');
  const [upgradePrompt, setUpgradePrompt] = useState('');
  const [upgradeRequestId, setUpgradeRequestId] = useState<string | null>(null);
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeMessage, setUpgradeMessage] = useState('');
  const closeTrophyArtPreview = useCallback(() => setTrophyArtPreview(null), []);
  const closePieceInspection = useCallback(() => setInspectedPieceId(null), []);
  const actionBusy = useRef(false);
  const matchSnapshotRevision = useRef(0);
  const createRequestId = useRef<string | null>(null);
  const timeoutKey = useRef('');
  const timeoutRetryAt = useRef(0);
  const initializedRoster = useRef(false);
  const coOpRequestId = useRef<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SKIP_BATTLE_ANIMATIONS_KEY, String(skipBattleAnimations));
    } catch {
      // Keep the setting usable for this session if storage is unavailable.
    }
  }, [skipBattleAnimations]);

  const clearLobbyQuery = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    url.searchParams.delete('lobby');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams(window.location.search);
      const invitationId = params.get('invite');
      const lobbyId = invitationId ?? params.get('lobby');
      let next = await loadTrophyWarsState();
      let restoredLobby: TrophyWarsCoopLobbyData | null = null;
      if (invitationId) {
        try {
          const invitedLobby = await getTrophyWarsCoopLobby(invitationId);
          restoredLobby = invitedLobby;
          setCoOpLobby(invitedLobby);
          setIncomingLobbyId(invitationId);
          setCoOpMode('friend');
          setRoster((current) => invitedLobby.my_roster.length
            ? resizeRoster(invitedLobby.my_roster, 3)
            : resizeRoster(current, 3));
          setShowBuilder(true);
        } catch {
          // Allow invitations created before the pregame lobby to finish through the legacy join path.
          await joinTrophyWarsMatch(invitationId);
          next = await loadTrophyWarsState();
          setCoOpLobby(null);
          setIncomingLobbyId(null);
          clearLobbyQuery();
        }
      } else if (lobbyId) {
        const currentLobby = await getTrophyWarsCoopLobby(lobbyId);
        restoredLobby = currentLobby;
        setCoOpLobby(currentLobby);
        setCoOpMode(currentLobby.mode);
        if (currentLobby.my_roster.length) setRoster(resizeRoster(currentLobby.my_roster, 3));
        if (currentLobby.status === 'waiting') setShowBuilder(true);
      } else {
        const currentLobby = await getCurrentTrophyWarsCoopLobby();
        restoredLobby = currentLobby;
        setCoOpLobby(currentLobby);
        if (currentLobby) {
          setCoOpMode(currentLobby.mode);
          if (currentLobby.my_roster.length) setRoster(resizeRoster(currentLobby.my_roster, 3));
          if (currentLobby.status === 'waiting') setShowBuilder(true);
        }
      }
      setSnapshot(next);
      if (!initializedRoster.current) {
        const firstPreset = next.teams[0];
        if (!invitationId && next.match?.status === 'completed' && !restoredLobby) {
          const previous = rosterFromMatch(next.match.state, next.match.co_op_status, next.current_user_id);
          const previousRoster = resizeRoster(previous.roster, previous.mode === 'solo' ? 6 : 3);
          const previousIsValid = getRosterStatus(previousRoster, next, previous.mode === 'solo' ? 6 : 3) === '';
          setCoOpMode(previous.mode);
          if (previousIsValid) {
            setRoster(previousRoster);
          } else if (previous.mode === 'solo' && firstPreset
            && getRosterStatus(firstPreset.roster, next, 6) === '') {
            setRoster(firstPreset.roster);
            setTeamName(firstPreset.name);
            setTeamSlot(firstPreset.slot);
          } else {
            setRoster(previousRoster);
          }
        } else if (!invitationId && firstPreset && next.match?.status !== 'active' && !restoredLobby) {
          setRoster(firstPreset.roster);
          setTeamName(firstPreset.name);
          setTeamSlot(firstPreset.slot);
        }
        initializedRoster.current = true;
      }
    } catch (loadError) {
      setError(playerErrorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!coOpLobby || (coOpLobby.status !== 'waiting' && coOpLobby.status !== 'starting')) return;
    let stopped = false;
    let checking = false;
    const refreshLobby = async () => {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const updated = await getTrophyWarsCoopLobby(coOpLobby.id);
        if (stopped) return;
        setCoOpLobby(updated);
        if (updated.status === 'started') {
          setSnapshot(await loadTrophyWarsState());
          if (stopped) return;
          setIncomingLobbyId(null);
          clearLobbyQuery();
          setShowBuilder(false);
          notify('Your co-op team is ready. The match has started.', 'success');
        } else if (updated.status === 'cancelled' || updated.status === 'expired') {
          setIncomingLobbyId(null);
        }
      } catch {
        // A transient polling failure does not cancel the server-side lobby.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void refreshLobby(), 3000);
    window.addEventListener('focus', refreshLobby);
    document.addEventListener('visibilitychange', refreshLobby);
    void refreshLobby();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshLobby);
      document.removeEventListener('visibilitychange', refreshLobby);
    };
  }, [coOpLobby?.id, coOpLobby?.status, notify]);
  useEffect(() => {
    if (!coOpLobby || coOpLobby.status !== 'starting' || coOpLobby.my_confirmed) return;
    if (lastDraftLobbyId.current !== coOpLobby.id) {
      lastDraftLobbyId.current = coOpLobby.id;
      lastDraftSignature.current = '';
    }
    const draft = resizeRoster(roster, 3);
    const signature = JSON.stringify(draft);
    if (signature === lastDraftSignature.current) return;
    let stopped = false;
    const timer = window.setTimeout(() => {
      lastDraftSignature.current = signature;
      void updateTrophyWarsCoopSelection(coOpLobby.id, draft, false)
        .then((updated) => {
          if (!stopped) setCoOpLobby(updated);
        })
        .catch(() => {
          if (lastDraftSignature.current === signature) lastDraftSignature.current = '';
        });
    }, 180);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [coOpLobby?.id, coOpLobby?.status, coOpLobby?.my_confirmed, roster]);
  useEffect(() => {
    const pending = snapshot?.pending_upgrade;
    if (!pending) return;
    setUpgradeSelection(`${pending.source_trophy_id}:${pending.source_form}`);
    setUpgradeName(pending.name);
    setUpgradePrompt(pending.custom_prompt);
    setUpgradeRequestId(pending.request_id);
  }, [snapshot?.pending_upgrade?.request_id]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const match = snapshot?.match ?? null;
  const rewardBreakdown = match?.payout ? trophyWarsRewardBreakdown(match.payout) : null;
  const game = match?.state;
  useEffect(() => {
    setPendingMatchConfirmation(null);
    if (matchConfirmationTimer.current !== null) {
      window.clearTimeout(matchConfirmationTimer.current);
      matchConfirmationTimer.current = null;
    }
    return () => {
      if (matchConfirmationTimer.current !== null) {
        window.clearTimeout(matchConfirmationTimer.current);
        matchConfirmationTimer.current = null;
      }
    };
  }, [match?.id, match?.status]);
  const musicRealm = game?.map_id ? TROPHY_WARS_MAP_ART[game.map_id]?.realm ?? null : null;
  const active = (match?.status === 'active' && game?.winner == null)
    || (match?.status === 'completed' && Boolean(spinner || botAnimationActive || botAttackQueue.length));
  const coOpMatch = Boolean(game?.co_op_status && game.co_op_status !== 'solo');
  const forfeitEndsWholeMatch = Boolean(coOpMatch && (
    game?.co_op_status === 'waiting'
    || game?.co_op_left_user_id
    || game?.co_op_bot_user_id
  ));
  const matchResultTrophies = game?.pieces.filter((piece) => piece.side === 'south'
    && (!coOpMatch || piece.owner_user_id === snapshot?.current_user_id)) ?? [];
  useEffect(() => {
    const matchId = match?.id;
    const userId = snapshot?.current_user_id;
    if (!matchId || !userId) {
      setMatchLeveledTrophyIds([]);
      return;
    }
    let baseline = readTrophyWarsMatchXpBaseline(userId, matchId)
      ?? (matchXpBaselineRef.current?.matchId === matchId && matchXpBaselineRef.current.userId === userId
        ? matchXpBaselineRef.current
        : null);
    if (match.status === 'active') {
      if (!baseline) {
        baseline = {
          matchId,
          userId,
          xpBeforeByTrophy: Object.fromEntries(snapshot?.trophy_progress.map((entry) => [entry.trophy_id, entry.xp_total]) ?? []),
        };
      }
      matchXpBaselineRef.current = baseline;
      writeTrophyWarsMatchXpBaseline(baseline);
      setMatchLeveledTrophyIds([]);
      return;
    }
    if (!baseline) {
      setMatchLeveledTrophyIds([]);
      return;
    }
    matchXpBaselineRef.current = baseline;
    const visibleTrophyIds = game?.pieces
      .filter((piece) => piece.side === 'south'
        && (!coOpMatch || piece.owner_user_id === userId))
      .map((piece) => piece.trophy_id) ?? [];
    setMatchLeveledTrophyIds(trophyWarsNewLevelTrophyIds(
      visibleTrophyIds,
      baseline.xpBeforeByTrophy,
      snapshot?.trophy_progress ?? [],
    ));
  }, [coOpMatch, game?.pieces, match?.id, match?.status, snapshot?.current_user_id, snapshot?.trophy_progress]);
  const waitingForTeammate = game?.co_op_status === 'waiting';
  const coOpPlayerLeft = Boolean(snapshot?.current_user_id && game?.co_op_left_user_id === snapshot.current_user_id);
  const myCoOpMoveUsed = Boolean(snapshot?.current_user_id && (game?.co_op_moves?.[snapshot.current_user_id] ?? 0) > 0);
  const rosterSize = coOpMode === 'solo' ? 6 : 3;
  const rosterStatus = getRosterStatus(roster, snapshot, rosterSize);
  const validRoster = rosterStatus === '';
  const lobbyLocked = (coOpLobby?.status === 'waiting' && !incomingLobbyId)
    || (coOpLobby?.status === 'starting' && coOpLobby.my_confirmed);
  const selectionSecondsLeft = coOpLobby?.selection_deadline_at
    ? Math.max(0, Math.ceil((Date.parse(coOpLobby.selection_deadline_at) - now) / 1000))
    : 30;

  const changeCoOpMode = (nextMode: TrophyWarsLobbyMode) => {
    if (coOpLobby?.status === 'waiting') return;
    setCoOpMode(nextMode);
    setRoster((current) => resizeRoster(current, nextMode === 'solo' ? 6 : 3));
    setCoOpLobby(null);
    setIncomingLobbyId(null);
    clearLobbyQuery();
  };
  const choices = useMemo(() => snapshot ? getInventoryChoices(snapshot) : [], [snapshot]);
  const sortedChoices = useMemo(() => snapshot
    ? sortTrophyWarsInventoryChoices(choices, snapshot.owned_trophies, snapshot.trophy_progress, trophySort)
    : choices, [choices, snapshot, trophySort]);
  const upgradeCopies = useMemo<UpgradeCopyChoice[]>(() => {
    if (!snapshot) return [];
    const available: UpgradeCopyChoice[] = [];
    for (const trophy of snapshot.owned_trophies) {
      const progress = snapshot.trophy_progress.find((entry) => entry.trophy_id === trophy.id);
      const xp_total = progress?.xp_total ?? 0;
      const upgrades_used = progress?.upgrades_used ?? 0;
      if (!trophyWarsUpgradeReady(xp_total, upgrades_used)) continue;
      const forms = [
        { form: 'normal' as const, copies: Math.max(0, trophy.quantity - (trophy.invaluable_quantity ?? 0) - (trophy.monochrome_quantity ?? 0)) },
        { form: 'monochrome' as const, copies: trophy.monochrome_quantity ?? 0 },
        { form: 'invaluable' as const, copies: trophy.invaluable_quantity ?? 0 },
      ];
      for (const { form, copies } of forms) if (copies > 0) {
        available.push({
          key: `${trophy.id}:${form}`, trophy_id: trophy.id, form, name: trophy.name,
          image_url: trophy.image_url ?? '', xp_total, level: trophyWarsLevel(xp_total),
          upgrades_used, copies,
        });
      }
    }
    return available;
  }, [snapshot]);
  const selectedUpgradeCopy = upgradeCopies.find((copy) => copy.key === upgradeSelection) ?? null;
  const selectedPiece = game?.pieces.find((piece) => piece.id === selectedPieceId) ?? null;
  const supportPiece = game?.pieces.find((piece) => piece.id === supportPieceId) ?? null;
  const myTurn = Boolean(active && !waitingForTeammate && !coOpPlayerLeft && game?.active_side === 'south' && !busy && !spinner && !botAnimationActive);
  const canMoveSelected = Boolean(selectedPiece && snapshot?.current_user_id
    && (!coOpMatch || (selectedPiece.owner_user_id === snapshot.current_user_id && !myCoOpMoveUsed)));
  const validMoveNodeIds = selectedPiece && game && myTurn && canMoveSelected && game.moves_used < 2
    ? trophyWarsLegalMoves(selectedPiece, game.pieces, game.edges, game.nodes, game.base_nodes)
      .filter((nodeId) => nodeId !== (game.forest_bear?.active ? game.forest_bear.node_id : null))
    : [];
  const attackPieces = [selectedPiece, supportPiece].filter((piece): piece is TrophyWarsPiece => piece !== null);
  const attacksUsed = game ? trophyWarsAttacksUsed(game) : 0;
  const validAttackTargets = selectedPiece && game && myTurn && attacksUsed < 2
    ? [...new Map(attackPieces.flatMap((piece) => trophyWarsAttackTargets(piece, game.pieces, game.edges))
      .map((piece) => [piece.id, piece])).values()]
    : [];
  const validAttackPieceIds = validAttackTargets.map((piece) => piece.id);
  const validBearAttack = Boolean(selectedPiece && game && myTurn && attacksUsed < 2
    && game.forest_bear?.active && game.forest_bear.node_id
    && attackPieces.some((piece) => {
      if (!piece.node_id) return false;
      const distance = trophyWarsNodeDistance(piece.node_id, game.forest_bear!.node_id!, game.edges, 2);
      return distance !== null && distance <= (piece.class === 'ranger' ? 2 : 1);
    }));
  const eventSummary = game ? describeLastEvent(game) : '';
  const lastEventForAnnouncement = game?.last_event as Record<string, unknown> | undefined;
  const eventActorSide = game ? trophyWarsEventActorSide(game.last_event, game.pieces) : null;
  const currentActionNotice: TrophyWarsActionNotice | null = match && game && eventActorSide && eventSummary
    ? {
      id: `${match.id}:${game.turn_number}:${game.moves_used}:${trophyWarsAttacksUsed(game)}:${JSON.stringify(game.last_event)}`,
      side: eventActorSide,
      text: eventSummary,
    }
    : null;
  const [recentActionNoticeState, setRecentActionNoticeState] = useState<{
    matchId: string;
    notices: TrophyWarsActionNotices;
  } | null>(null);
  const recentActionNotices: TrophyWarsActionNotices = recentActionNoticeState && recentActionNoticeState.matchId === match?.id
    ? recentActionNoticeState.notices
    : { north: null, south: null };
  const currentMatchActions = currentActionNotice
    ? updateTrophyWarsActionNotices(recentActionNotices, currentActionNotice)
    : recentActionNotices;
  const actionAnnouncement = combineTrophyWarsActionNotices(currentMatchActions);
  const eventActionAnnouncement = currentActionNotice ? actionAnnouncement : null;
  useEffect(() => {
    if (!match?.id || !currentActionNotice) return;
    setRecentActionNoticeState((current) => {
      const isSameMatch = current?.matchId === match.id;
      const previous = isSameMatch ? current.notices : { north: null, south: null };
      const notices = updateTrophyWarsActionNotices(previous, currentActionNotice);
      if (isSameMatch && notices === previous) return current;
      return { matchId: match.id, notices };
    });
  }, [currentActionNotice?.id, currentActionNotice?.side, currentActionNotice?.text, match?.id]);
  const isMovementEvent = ['move', 'bot_move', 'coop_bot_move', 'forest_bear_move']
    .includes(String(lastEventForAnnouncement?.kind ?? ''));
  const eventAnnouncementText = eventActionAnnouncement?.text ?? eventSummary;
  const eventAnnouncementParts = !eventActionAnnouncement && game && lastEventForAnnouncement && eventSummary
    ? describeLastEventAnnouncementParts(game, eventAnnouncementText)
    : undefined;
  const centerAnnouncement = match && game
    ? game.winner
      ? {
        id: `${match.id}:result:${game.winner}`,
        text: game.winner === 'south' ? 'Victory' : 'Defeat',
        tone: game.winner === 'south' ? 'victory' as const : 'defeat' as const,
        durationMs: 4500,
      }
      : lastEventForAnnouncement && eventSummary
        ? {
          id: `${match.id}:event:${eventActionAnnouncement?.id ?? `${game.turn_number}:${game.moves_used}:${trophyWarsAttacksUsed(game)}:${JSON.stringify(lastEventForAnnouncement)}`}`,
          text: eventAnnouncementText,
          parts: eventAnnouncementParts,
          ...(eventActionAnnouncement ? { playerActions: eventActionAnnouncement.actions } : {}),
          tone: isMovementEvent
            ? 'movement' as const
            : lastEventForAnnouncement.kind === 'forest_bear_attack' ? 'danger' as const : 'event' as const,
          durationMs: isMovementEvent ? 1400 : 1600,
        }
        : null
    : null;
  const forestBearPiece = game?.forest_bear ? forestBearAsPiece(game.forest_bear) : undefined;
  const fightAttacker = spinner?.resolvedAttacker
    ?? (spinner?.pieceId === 'forest_bear' ? forestBearPiece : game?.pieces.find((piece) => piece.id === (spinner?.pieceId ?? '')));
  const fightDefender = spinner?.resolvedDefender
    ?? (spinner?.targetId === 'forest_bear' ? forestBearPiece : game?.pieces.find((piece) => piece.id === (spinner?.targetId ?? '')));
  const fightAttackerName = fightAttacker?.trophy_name
    ?? (spinner?.pieceId === 'forest_bear' ? 'Grizzly Bear' : 'Your trophy');
  const fightDefenderName = spinner?.targetBase
    ? spinner.targetName
    : fightDefender?.trophy_name ?? spinner?.targetName ?? 'opposing trophy';
  const fightOutlineByPieceId = trophyWarsPlayerOutlinesByPieceId(game?.pieces ?? []);
  const fightAttackerOutline = fightAttacker ? fightOutlineByPieceId.get(fightAttacker.id) : undefined;
  const fightDefenderOutline = fightDefender ? fightOutlineByPieceId.get(fightDefender.id) : undefined;
  const fightAttackerNameStyle = fightAttackerOutline
    ? { color: fightAttackerOutline.color, textShadow: `0 0 10px ${fightAttackerOutline.glow}` }
    : undefined;
  const fightDefenderNameStyle = fightDefenderOutline
    ? { color: fightDefenderOutline.color, textShadow: `0 0 10px ${fightDefenderOutline.glow}` }
    : undefined;
  const spinnerOutline = spinner
    ? (spinner.botReplay && spinner.replayDefense
      ? fightDefenderOutline
      : fightAttackerOutline) ?? TROPHY_WARS_PLAYER_OUTLINES[spinner.spinnerSide === 'south' ? 1 : 0]
    : undefined;
  const spinnerOutlineStyle = spinnerOutline ? {
    '--tw-spinner-outline': spinnerOutline.color,
    '--tw-spinner-glow': spinnerOutline.glow,
  } as CSSProperties : undefined;
  const attackWheelOutline = fightAttackerOutline
    ?? (spinner ? TROPHY_WARS_PLAYER_OUTLINES[spinner.spinnerSide === 'south' ? 1 : 0] : undefined);
  const defenseWheelOutline = fightDefenderOutline
    ?? (fightDefender ? TROPHY_WARS_PLAYER_OUTLINES[fightDefender.side === 'south' ? 1 : 0] : undefined);
  const spinnerWheelStyleFor = (outline: typeof spinnerOutline) => outline ? {
    '--tw-spinner-outline': outline.color,
    '--tw-spinner-glow': outline.glow,
  } as CSSProperties : spinnerOutlineStyle;

  useSoundEvents(match?.id, game, trophyWarsSoundEvents);
  useGameVictory(match?.id, Boolean(match?.status === 'completed' && match.payout?.winner === 'south'), match?.status === 'active');
  useGameDefeat(match?.id, Boolean(match?.status === 'completed' && match.payout?.winner === 'north'), match?.status === 'active');

  useEffect(() => {
    if (!match?.id || !game) return;
    if (bearEventMatchId.current !== match.id) {
      bearEventMatchId.current = match.id;
      bearEventQueue.current = [];
      seenBearEventIds.current.clear();
      for (const event of game.forest_bear_events ?? []) seenBearEventIds.current.add(event.id);
      return;
    }
    for (const event of game.forest_bear_events ?? []) {
      if (!event.id || seenBearEventIds.current.has(event.id)) continue;
      seenBearEventIds.current.add(event.id);
      bearEventQueue.current.push(event);
    }
  }, [match?.id, game?.forest_bear_events]);

  useEffect(() => {
    if (!match?.id || !game) return;
    if (skipBattleAnimations) {
      bearEventQueue.current = [];
      automaticBearSpinner.current = false;
      return;
    }
    if (spinner || automaticBearSpinner.current) return;
    while (bearEventQueue.current.length) {
      const event = bearEventQueue.current.shift()!;
      if (event.kind !== 'forest_bear_attack' || (event.outcome !== 'hit' && event.outcome !== 'miss')) continue;
      const bear = game.forest_bear;
      const target = game.pieces.find((piece) => piece.id === event.target_id);
      if (!bear || !target || target.side !== 'south'
        || (coOpMatch && target.owner_user_id !== snapshot?.current_user_id)) continue;
      automaticBearSpinner.current = true;
      setSpinner({
        pieceId: 'forest_bear',
        spinnerSide: target.side,
        attackerIds: ['forest_bear'],
        targetId: target.id,
        targetName: target.trophy_name,
          odds: TROPHY_WARS_FOREST_BEAR_ODDS,
        phase: 'result',
        outcome: event.outcome,
        rotation: 0,
        resolvedAttacker: forestBearAsPiece(bear),
        resolvedDefender: target,
        attackerDamage: 0,
        targetDamage: event.damage ?? 0,
        special: 'forest-bear-attacking',
      });
      return;
    }
  }, [coOpMatch, game, match?.id, skipBattleAnimations, snapshot?.current_user_id, spinner]);

  useEffect(() => {
    if (!coOpMatch || !match || match.status !== 'active') return;
    let inFlight = false;
    let stopped = false;
    const refreshMatch = () => {
      if (document.hidden || inFlight || actionBusy.current) return;
      inFlight = true;
      const requestRevision = matchSnapshotRevision.current;
      void loadTrophyWarsState().then((next) => {
        if (stopped || !shouldApplyTrophyWarsMatchRefresh(requestRevision, matchSnapshotRevision.current, actionBusy.current)) return;
        setSnapshot(next);
      }).catch(() => {
        // The current board remains usable while a temporary refresh failure recovers.
      }).finally(() => { inFlight = false; });
    };
    const timer = window.setInterval(refreshMatch, 2200);
    window.addEventListener('focus', refreshMatch);
    document.addEventListener('visibilitychange', refreshMatch);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshMatch);
      document.removeEventListener('visibilitychange', refreshMatch);
    };
  }, [coOpMatch, match?.id, match?.status]);

  const updateMatch = useCallback((updated: { id: string; status: 'active' | 'completed'; state: TrophyWarsMatch['state']; payout: TrophyWarsMatch['payout'] }) => {
    setSnapshot((current) => current ? ({
      ...current,
      match: current.match
        ? { ...current.match, id: updated.id, status: updated.status, state: updated.state, payout: updated.payout }
        : {
          id: updated.id,
          status: updated.status,
          state: updated.state,
          payout: updated.payout,
          forfeited: false,
          created_at: new Date().toISOString(),
          completed_at: updated.status === 'completed' ? new Date().toISOString() : null,
        },
    }) : current);
  }, []);

  const doAction = useCallback(async (
    action: 'move' | 'attack' | 'end_turn' | 'forfeit' | 'tick',
    payload: Record<string, unknown> = {},
  ) => {
    if (!match || actionBusy.current) return;
    matchSnapshotRevision.current += 1;
    actionBusy.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await performTrophyWarsAction(match.id, crypto.randomUUID(), action, payload, coOpMatch);
      if (action === 'forfeit' && coOpMatch && result.status === 'active') {
        setBotAttackQueue([]);
        setBotAnimationActive(false);
        setSelectedPieceId(null);
        setSupportPieceId(null);
        setSpinner(null);
        setSnapshot((current) => current ? { ...current, match: null } : current);
        setCoOpLobby(null);
        setIncomingLobbyId(null);
        clearLobbyQuery();
        setShowBuilder(true);
        notify('You left and forfeited all rewards. Your teammate can continue against the bot, and you can start another match.', 'success');
        try {
          setSnapshot(await loadTrophyWarsState());
        } catch {
          // The local match is already cleared, so the player can still begin another match.
        }
        return result;
      }
      const allReplayAttacks = trophyWarsBotReplayAttacks(result.state);
      const replayAttacks = trophyWarsVisibleSpinnerAttacks(
        allReplayAttacks,
        snapshot?.current_user_id,
        coOpMatch,
      );
      const botMovedBeforeAttacks = Boolean(game && trophyWarsBotMovedPieces(game, result.state));
      if (!skipBattleAnimations && allReplayAttacks.length > 0 && botMovedBeforeAttacks) {
        setBotAnimationActive(true);
      }
      updateMatch(result);
      if (skipBattleAnimations) setBotAttackQueue([]);
      else setBotAttackQueue(replayAttacks);
      if (action === 'tick' && result.status === 'active') {
        timeoutKey.current = '';
        timeoutRetryAt.current = Date.now() + 1000;
      }
      if (result.status === 'completed') {
        setSelectedPieceId(null);
        setSupportPieceId(null);
        automaticBearSpinner.current = false;
        if (action !== 'attack' || skipBattleAnimations) setSpinner(null);
        refresh();
        if (result.payout) {
          const won = result.payout.winner === 'south';
          setPendingMatchNotice({
            message: `${won ? 'Trophy Wars victory' : 'Trophy Wars loss'} · +${result.payout.coins.toLocaleString()} coins · +${result.payout.xp.toLocaleString()} account XP · +${result.payout.gems} gems.`,
            ...(won ? { tone: 'success' as const } : {}),
          });
        }
        try {
          const latest = await loadTrophyWarsState();
          if (latest.match?.id === match.id) {
            setSnapshot(latest);
          } else {
            setSnapshot((current) => current ? {
              ...current,
              owned_trophies: latest.owned_trophies,
              trophy_progress: latest.trophy_progress,
              pending_upgrade: latest.pending_upgrade,
            } : latest);
          }
        } catch {
          // Keep the completed match visible if the post-match progression refresh is temporarily unavailable.
        }
      }
      return result;
    } catch (actionError) {
      setError(playerErrorMessage(actionError));
      if (action === 'tick') {
        timeoutKey.current = '';
        timeoutRetryAt.current = Date.now() + 1000;
      }
      try {
        const refreshed = await loadTrophyWarsState();
        setSnapshot(refreshed);
      } catch {
        // Keep the original action error visible if the reconciliation read also fails.
      }
      return null;
    } finally {
      actionBusy.current = false;
      setBusy(false);
    }
  }, [clearLobbyQuery, coOpMatch, game, match, notify, refresh, skipBattleAnimations, snapshot?.current_user_id, updateMatch]);

  useEffect(() => {
    if (!pendingMatchNotice || botAnimationActive || botAttackQueue.length > 0 || spinner) return;
    const timer = window.setTimeout(() => {
      notify(pendingMatchNotice.message, pendingMatchNotice.tone);
      setPendingMatchNotice(null);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [botAnimationActive, botAttackQueue.length, notify, pendingMatchNotice, spinner]);

  useEffect(() => {
    if (!active || !game?.turn_expires_at || game.active_side !== 'south') {
      timeoutKey.current = '';
      return;
    }
    const deadline = Date.parse(game.turn_expires_at);
    const key = `${match?.id}:${game.turn_expires_at}`;
    if (Number.isFinite(deadline) && deadline <= now && now >= timeoutRetryAt.current && timeoutKey.current !== key && !actionBusy.current) {
      timeoutKey.current = key;
      void doAction('tick');
    }
  }, [active, doAction, game?.active_side, game?.turn_expires_at, match?.id, now]);

  const beginMatch = async () => {
    if (!validRoster || busy) return;
    setBotAttackQueue([]);
    actionBusy.current = true;
    setBusy(true);
    setError('');
    try {
      if (coOpMode === 'solo') {
        createRequestId.current ??= crypto.randomUUID();
        const created = await createTrophyWarsMatch(createRequestId.current, roster, false);
        createRequestId.current = null;
        setSnapshot((current) => current ? { ...current, match: created } : current);
        setCoOpLobby(null);
        clearLobbyQuery();
        setShowBuilder(false);
        setSelectedPieceId(null);
        notify('Your Trophy Wars match is ready.', 'success');
      } else {
        coOpRequestId.current ??= crypto.randomUUID();
        const createdLobby = await createTrophyWarsCoopLobby(
          coOpRequestId.current,
          coOpMode as TrophyWarsCoopMode,
          roster,
        );
        coOpRequestId.current = null;
        setCoOpLobby(createdLobby);
        setShowBuilder(false);
        if (createdLobby.status === 'waiting') {
          setSnapshot((current) => current ? { ...current, match: null } : current);
        }
        const url = new URL(window.location.href);
        url.searchParams.delete('invite');
        url.searchParams.set('lobby', createdLobby.id);
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
        if (createdLobby.status === 'started') {
          setSnapshot(await loadTrophyWarsState());
          clearLobbyQuery();
          setSelectedPieceId(null);
          notify(coOpMode === 'bot'
            ? 'Your bot teammate is ready. Each of you has three trophies.'
            : 'Your co-op match is ready.', 'success');
        } else {
          notify(coOpMode === 'matchmaking'
            ? 'You are in the co-op queue. We will start when a partner is found.'
            : 'Your lobby is ready. Invite a friend to choose their three trophies.', 'success');
        }
      }
    } catch (createError) {
      setError(playerErrorMessage(createError));
    } finally {
      actionBusy.current = false;
      setBusy(false);
    }
  };

  const openFriendInvites = async () => {
    setInviteOpen(true);
    setFriendsLoading(true);
    setSelectedFriendId('');
    try {
      setFriends((await loadFriendsState()).friends);
    } catch (friendError) {
      setError(playerErrorMessage(friendError, 'Could not load your friends.'));
    } finally {
      setFriendsLoading(false);
    }
  };

  const sendFriendInvite = async () => {
    if ((!match && !coOpLobby) || !selectedFriendId || inviteBusy) return;
    setInviteBusy(true);
    setError('');
    try {
      const result = coOpLobby
        ? await inviteTrophyWarsCoopFriend(coOpLobby.id, selectedFriendId)
        : await inviteTrophyWarsFriend(match!.id, selectedFriendId);
      if (coOpLobby) setCoOpLobby(await getTrophyWarsCoopLobby(coOpLobby.id));
      setInviteOpen(false);
      notify(result.already_sent ? 'Your friend already has this invitation in their Inbox.' : 'Trophy Wars invitation sent to their Inbox.', 'success');
    } catch (inviteError) {
      setError(playerErrorMessage(inviteError, 'Could not send the invitation.'));
    } finally {
      setInviteBusy(false);
    }
  };

  const joinIncomingLobby = async () => {
    if (!incomingLobbyId || !validRoster || busy) return;
    setLobbyBusy(true);
    setError('');
    coOpRequestId.current ??= crypto.randomUUID();
    try {
      const joined = await joinTrophyWarsCoopLobby(incomingLobbyId, coOpRequestId.current, roster);
      coOpRequestId.current = null;
      setCoOpLobby(joined);
      setIncomingLobbyId(null);
      clearLobbyQuery();
      setSnapshot(await loadTrophyWarsState());
      setShowBuilder(false);
      setSelectedPieceId(null);
      notify('You joined the co-op team. Each player controls three trophies.', 'success');
    } catch (joinError) {
      setError(playerErrorMessage(joinError));
    } finally {
      setLobbyBusy(false);
    }
  };

  const confirmCoOpLineup = async () => {
    if (!coOpLobby || coOpLobby.status !== 'starting' || !validRoster || lobbyBusy) return;
    setLobbyBusy(true);
    setError('');
    try {
      const updated = await updateTrophyWarsCoopSelection(coOpLobby.id, resizeRoster(roster, 3), true);
      setCoOpLobby(updated);
      lastDraftSignature.current = JSON.stringify(resizeRoster(roster, 3));
      if (updated.status === 'started') {
        setSnapshot(await loadTrophyWarsState());
        setIncomingLobbyId(null);
        clearLobbyQuery();
        setShowBuilder(false);
        setSelectedPieceId(null);
      }
    } catch (confirmError) {
      setError(playerErrorMessage(confirmError, 'Could not confirm this lineup.'));
    } finally {
      setLobbyBusy(false);
    }
  };

  const refreshCoOpLobby = async () => {
    if (!coOpLobby) return;
    setLobbyBusy(true);
    try {
      const updated = await getTrophyWarsCoopLobby(coOpLobby.id);
      setCoOpLobby(updated);
      if (updated.status === 'started') {
        setSnapshot(await loadTrophyWarsState());
        setIncomingLobbyId(null);
        clearLobbyQuery();
        setShowBuilder(false);
      } else if (updated.status === 'cancelled' || updated.status === 'expired') {
        setIncomingLobbyId(null);
      }
    } catch (lobbyError) {
      setError(playerErrorMessage(lobbyError, 'Could not refresh this co-op lobby.'));
    } finally {
      setLobbyBusy(false);
    }
  };

  const cancelCoOpLobby = async () => {
    if (!coOpLobby) return;
    if (coOpLobby.status !== 'waiting') {
      setCoOpLobby(null);
      setIncomingLobbyId(null);
      clearLobbyQuery();
      return;
    }
    setLobbyBusy(true);
    try {
      await cancelTrophyWarsCoopLobby(coOpLobby.id);
      setCoOpLobby(null);
      setIncomingLobbyId(null);
      coOpRequestId.current = null;
      clearLobbyQuery();
      setShowBuilder(true);
      notify('Co-op lobby cancelled. Your trophies are still yours.', 'success');
    } catch (cancelError) {
      setError(playerErrorMessage(cancelError, 'Could not cancel this co-op lobby.'));
    } finally {
      setLobbyBusy(false);
    }
  };

  const saveTeam = async () => {
    if (coOpMode !== 'solo' || !validRoster || busy || !snapshot) return;
    setBusy(true);
    setError('');
    try {
      await saveTrophyWarsTeam(teamSlot, teamName, roster);
      await load();
      notify('Trophy Wars team saved.', 'success');
    } catch (saveError) {
      setError(playerErrorMessage(saveError));
    } finally {
      setBusy(false);
    }
  };

  const submitTrophyUpgrade = async () => {
    if (!snapshot || !selectedUpgradeCopy || upgradeBusy || !upgradeName.trim() || upgradePrompt.trim().length < 8) return;
    const requestId = upgradeRequestId ?? crypto.randomUUID();
    setUpgradeRequestId(requestId);
    setUpgradeBusy(true);
    setUpgradeMessage('');
    const input: TrophyWarsUpgradeInput = {
      request_id: requestId,
      source_trophy_id: selectedUpgradeCopy.trophy_id,
      source_form: selectedUpgradeCopy.form,
      name: upgradeName.trim(),
      custom_prompt: upgradePrompt.trim(),
    };
    try {
      const result = await requestTrophyWarsUpgrade(input);
      setUpgradeRequestId(null);
      setUpgradeSelection('');
      setUpgradeName('');
      setUpgradePrompt('');
      setUpgradeMessage('');
      notify(`${result.trophy.name} is now in the shared Trophy Wars catalog. Your copy is ready.`, 'success');
      refresh();
      try { setSnapshot(await loadTrophyWarsState()); } catch { /* The completed upgrade remains confirmed above. */ }
    } catch (upgradeError) {
      setUpgradeMessage(playerErrorMessage(upgradeError, 'The evolution could not finish. Your original trophy and coins are safe; retry when ready.'));
      try {
        const latest = await loadTrophyWarsState();
        setSnapshot(latest);
      } catch { /* Keep the request ID so retry uses the same idempotency key. */ }
    } finally {
      setUpgradeBusy(false);
    }
  };

  const cancelPendingTrophyUpgrade = async () => {
    if (!upgradeRequestId || upgradeBusy) return;
    setUpgradeBusy(true);
    setUpgradeMessage('');
    try {
      const cancelled = await cancelTrophyWarsUpgrade(upgradeRequestId);
      if (cancelled) {
        setUpgradeRequestId(null);
        setUpgradeName('');
        setUpgradePrompt('');
        setUpgradeMessage('Evolution cancelled. No trophy or coins were used.');
      } else {
        setUpgradeMessage('This request already finished or was cancelled. Retry with the same request to confirm its result.');
      }
      setSnapshot(await loadTrophyWarsState());
    } catch (cancelError) {
      setUpgradeMessage(playerErrorMessage(cancelError, 'Could not cancel this evolution.'));
    } finally {
      setUpgradeBusy(false);
    }
  };

  const chooseClass = (index: number, nextClass: TrophyWarsClass) => {
    const next = roster.map((item, currentIndex) => currentIndex === index ? { ...item, class: nextClass } : item);
    const count = next.filter((item) => item.class === nextClass).length;
    if (count > TROPHY_WARS_CLASS_RULES[nextClass].maxPerTeam) {
      notify(`A team can have at most ${TROPHY_WARS_CLASS_RULES[nextClass].maxPerTeam} ${TROPHY_WARS_CLASS_RULES[nextClass].label}${TROPHY_WARS_CLASS_RULES[nextClass].maxPerTeam === 1 ? '' : 's'}.`, 'error');
      return;
    }
    setRoster(next);
  };

  const randomizeTeam = () => {
    if (!snapshot) return;
    const pool: InventoryChoice[] = [];
    for (const trophy of snapshot.owned_trophies) {
      const counts = ownedFormCounts(trophy.quantity, trophy.invaluable_quantity ?? 0, trophy.monochrome_quantity ?? 0);
      const progress = snapshot.trophy_progress.find((entry) => entry.trophy_id === trophy.id);
      const goldUnlocked = Boolean(progress?.gold_unlocked_at) || (progress?.wins ?? 0) >= 20;
      for (let index = 0; index < counts.standard; index++) {
        const form: TrophyWarsForm = goldUnlocked && Math.random() < 0.15 ? 'gold' : 'standard';
        pool.push({ trophy_id: trophy.id, form, stockKey: stockKey(trophy.id, form), label: `${trophy.name} · ${FORM_LABELS[form]}` });
      }
      for (let index = 0; index < counts.invaluable; index++) {
        pool.push({ trophy_id: trophy.id, form: 'invaluable', stockKey: stockKey(trophy.id, 'invaluable'), label: `${trophy.name} · Invaluable` });
      }
      for (let index = 0; index < counts.monochrome; index++) {
        pool.push({ trophy_id: trophy.id, form: 'monochrome', stockKey: stockKey(trophy.id, 'monochrome'), label: `${trophy.name} · Monochrome` });
      }
    }
    const shuffled = pool.sort(() => Math.random() - 0.5);
    const picked: InventoryChoice[] = [];
    const used = new Map<string, number>();
    for (const choice of shuffled) {
      if (picked.length === rosterSize) break;
      const current = used.get(choice.stockKey) ?? 0;
      const trophy = snapshot.owned_trophies.find((item) => item.id === choice.trophy_id);
      if (!trophy || current >= remainingFormCount(choice, snapshot, [], -1)) continue;
      picked.push(choice);
      used.set(choice.stockKey, current + 1);
    }
    if (picked.length < rosterSize) {
      notify(`You need ${rosterSize} available trophy copies to randomize this team.`, 'error');
      return;
    }
    const classList: TrophyWarsClass[] = ['defender'];
    while (classList.length < rosterSize) {
      const remaining = CLASS_OPTIONS.filter((className) =>
        classList.filter((current) => current === className).length < TROPHY_WARS_CLASS_RULES[className].maxPerTeam,
      );
      classList.push(remaining[Math.floor(Math.random() * remaining.length)]!);
    }
    setRoster(picked.map((choice, index) => ({
      trophy_id: choice.trophy_id,
      form: choice.form,
      class: classList[index]!,
    })));
  };

  const selectPreset = (slotValue: string) => {
    const slot = Number(slotValue);
    setTeamSlot(slot);
    const preset = snapshot?.teams.find((team) => team.slot === slot);
    if (preset) {
      setRoster(preset.roster);
      setTeamName(preset.name);
    } else {
      setRoster(makeInitialRoster());
      setTeamName(`Team ${slot}`);
    }
  };

  const attackEnemy = (piece: TrophyWarsPiece) => {
    if (!game || !myTurn || !selectedPiece || !validAttackPieceIds.includes(piece.id)) return;
    const attackers = attackPieces
      .filter((attacker) => trophyWarsAttackTargets(attacker, [piece], game.edges).length > 0)
      .sort((a, b) => Number(b.owner_user_id === snapshot?.current_user_id) - Number(a.owner_user_id === snapshot?.current_user_id));
    const attackerIds = attackers.map((attacker) => attacker.id);
    if (!attackerIds.length) return;
    setInspectedPieceId(null);
    const needsSpinner = attackers.some((attacker) => {
      const distance = attacker.node_id && piece.node_id
        ? trophyWarsNodeDistance(attacker.node_id, piece.node_id, game.edges, 2)
        : null;
      return !(distance === 1 && (attacker.class === 'exploder' || piece.class === 'exploder'));
    });
    if (!needsSpinner || skipBattleAnimations) {
      setSelectedPieceId(null);
      setSupportPieceId(null);
      void doAction('attack', { piece_id: attackerIds[0]!, attacker_ids: attackerIds, target_id: piece.id });
      return;
    }
    const spinnerPiece = attackers[0]!;
    setSpinner({
      pieceId: attackerIds[0]!,
      spinnerSide: spinnerPiece.side,
      attackerIds,
      targetId: piece.id,
      targetName: piece.trophy_name,
      odds: trophyWarsSpinnerChances(spinnerPiece, 'attack'),
      phase: 'spinning',
    });
  };

  const selectPiece = (pieceId: string) => {
    if (!game) return;
    const piece = game.pieces.find((entry) => entry.id === pieceId);
    if (!piece) return;
    if (piece.side !== 'south') {
      setInspectedPieceId(piece.id);
      return;
    }
    if (!myTurn) return;
    if (piece.side === 'south') {
      if (coOpMatch && piece.owner_user_id !== snapshot?.current_user_id && !selectedPieceId) return;
      if (piece.id === selectedPieceId) {
        setSelectedPieceId(null);
        setSupportPieceId(null);
      } else if (piece.id === supportPieceId) {
        setSupportPieceId(selectedPieceId);
        setSelectedPieceId(piece.id);
      } else if (!selectedPieceId) {
        setSelectedPieceId(piece.id);
      } else if (!supportPieceId) {
        setSupportPieceId(piece.id);
      } else {
        setSelectedPieceId(piece.id);
        setSupportPieceId(null);
      }
      return;
    }
  };

  const selectForestBear = () => {
    if (!game || !selectedPiece || !validBearAttack || trophyWarsAttacksUsed(game) >= 2) return;
    const bear = game.forest_bear;
    if (!bear?.active || !bear.node_id) return;
    const attackers = attackPieces
      .filter((attacker) => {
        if (!attacker.node_id) return false;
        const distance = trophyWarsNodeDistance(attacker.node_id, bear.node_id!, game.edges, 2);
        return distance !== null && distance <= (attacker.class === 'ranger' ? 2 : 1);
      })
      .sort((a, b) => Number(b.owner_user_id === snapshot?.current_user_id) - Number(a.owner_user_id === snapshot?.current_user_id));
    const attackerIds = attackers.map((attacker) => attacker.id);
    if (!attackerIds.length) return;
    const primaryAttacker = attackers[0]!;
    const primaryDistance = primaryAttacker.node_id
      ? trophyWarsNodeDistance(primaryAttacker.node_id, bear.node_id!, game.edges, 2)
      : null;
    const needsSpinner = !(primaryDistance === 1 && primaryAttacker.class === 'exploder');
    if (!needsSpinner || skipBattleAnimations) {
      setSelectedPieceId(null);
      setSupportPieceId(null);
      void doAction('attack', { piece_id: attackerIds[0], attacker_ids: attackerIds, target_id: 'forest_bear' });
      return;
    }
    setSpinner({
      pieceId: attackerIds[0]!,
      spinnerSide: primaryAttacker.side,
      attackerIds,
      targetId: 'forest_bear',
      targetName: bear.trophy_name,
      odds: trophyWarsSpinnerChances(primaryAttacker, 'attack'),
      phase: 'spinning',
      special: 'forest-bear-target',
    });
  };

  const closeSpinner = useCallback(() => {
    automaticBearSpinner.current = false;
    if (document.fullscreenElement === spinnerCardRef.current) {
      void document.exitFullscreen().catch(() => {});
    }
    setSpinnerFullscreen(false);
    setSpinner(null);
  }, []);

  const toggleSpinnerFullscreen = useCallback(async () => {
    const card = spinnerCardRef.current;
    if (!card) return;
    if (spinnerFullscreen) {
      if (document.fullscreenElement === card) {
        await document.exitFullscreen().catch(() => {});
      }
      setSpinnerFullscreen(false);
      return;
    }
    setSpinnerFullscreen(true);
    if (card.requestFullscreen) {
      try {
        await card.requestFullscreen();
      } catch {
        // Keep the CSS full-screen layout as a browser-compatible fallback.
      }
    }
  }, [spinnerFullscreen]);

  useEffect(() => {
    const syncFullscreenState = () => {
      const fullscreenElement = document.fullscreenElement;
      const spinnerCard = spinnerCardRef.current;
      setSpinnerFullscreen(fullscreenElement === spinnerCard);
      setFullscreenBoardSurface(
        fullscreenElement instanceof HTMLElement && fullscreenElement.classList.contains('trophy-wars-surface')
          ? fullscreenElement
          : fullscreenElement === spinnerCard
            ? spinnerCard?.closest<HTMLElement>('.trophy-wars-surface') ?? null
            : null,
      );
    };
    document.addEventListener('fullscreenchange', syncFullscreenState);
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState);
  }, []);

  const resolveSpinner = useCallback(async () => {
    const current = spinner;
    if (!current || current.phase !== 'spinning' || actionBusy.current) return;
    if (current.botReplay) {
      if (skipBattleAnimations) {
        closeSpinner();
        return;
      }
      setSpinner({
        ...current,
        phase: 'result',
        rotation: readWheelRotation(spinnerWheelRef.current),
        ...(current.replayDefense
          ? { replayDefense: { ...current.replayDefense, rotation: readWheelRotation(spinnerDefenseWheelRef.current) } }
          : {}),
      });
      return;
    }
    setSpinner({ ...current, phase: 'resolving' });
    setSelectedPieceId(null);
    setSupportPieceId(null);
    const result = await doAction('attack', {
      piece_id: current.pieceId,
      attacker_ids: current.attackerIds,
      ...(current.targetId ? { target_id: current.targetId } : {}),
      ...(current.targetBase ? { target_base: current.targetBase } : {}),
    });
    if (!result) {
      closeSpinner();
      return;
    }
    if (skipBattleAnimations) {
      closeSpinner();
      return;
    }
    const event = result.state.last_event as Record<string, unknown> | undefined;
    const presentation = trophyWarsSpinnerAttackPresentation(
      typeof event?.attacker_outcome === 'string' ? event.attacker_outcome : null,
      typeof event?.target_outcome === 'string' ? event.target_outcome : null,
    );
    if (!presentation) {
      closeSpinner();
      return;
    }
    const resolvedAttackerId = String(event?.attacker_id ?? current.pieceId);
    const resolvedTargetId = String(event?.target_id ?? current.targetId ?? '');
    setSpinner({
      ...current,
      phase: 'result',
      ...presentation,
      rotation: readWheelRotation(spinnerWheelRef.current),
      resolvedAttacker: result.state.pieces.find((piece) => piece.id === resolvedAttackerId)
        ?? (resolvedAttackerId === 'forest_bear' && result.state.forest_bear
          ? forestBearAsPiece(result.state.forest_bear)
          : undefined),
      resolvedDefender: result.state.pieces.find((piece) => piece.id === resolvedTargetId)
        ?? (resolvedTargetId === 'forest_bear' && result.state.forest_bear
          ? forestBearAsPiece(result.state.forest_bear)
          : undefined),
      attackerDamage: Number(event?.attacker_damage ?? 0),
      targetDamage: Number(event?.target_damage ?? event?.damage ?? 0),
      special: presentation.special
        ?? (resolvedTargetId === 'forest_bear' ? 'forest-bear-target' : current.special),
    });
  }, [closeSpinner, doAction, skipBattleAnimations, spinner]);

  useEffect(() => {
    if (!skipBattleAnimations) return;
    if (botAttackQueue.length > 0) setBotAttackQueue([]);
    if (!spinner || spinner.phase === 'resolving') return;
    if (spinner.phase === 'spinning' && !spinner.botReplay) {
      void resolveSpinner();
      return;
    }
    closeSpinner();
  }, [botAttackQueue.length, closeSpinner, resolveSpinner, skipBattleAnimations, spinner]);

  useEffect(() => {
    if (skipBattleAnimations) {
      if (botAttackQueue.length > 0) setBotAttackQueue([]);
      return;
    }
    if (spinner || botAnimationActive || botAttackQueue.length === 0) return;
    const [next, ...remaining] = botAttackQueue;
    if (!next) return;
    setBotAttackQueue(remaining);
    const { event, attacker, defender, forestBear } = next;
    const presentation = trophyWarsSpinnerAttackPresentation(event.attacker_outcome, event.target_outcome);
    if (!presentation) return;
    const defenseOutcome = event.target_outcome;
    const defenderBelongsToCurrentPlayer = Boolean(
      defender
      && defender.side === 'south'
      && (!coOpMatch || Boolean(snapshot?.current_user_id && defender.owner_user_id === snapshot.current_user_id)),
    );
    const pairedOutcomes = trophyWarsSpinnerPairedOutcomes(presentation, defenderBelongsToCurrentPlayer);
    const replayDefense = pairedOutcomes && defender
      ? { odds: trophyWarsSpinnerChances(defender, 'defense'), outcome: pairedOutcomes.defenseOutcome }
      : undefined;
    const targetBase = event.kind === 'base_attack' ? event.base_side ?? undefined : undefined;
    const targetIsBear = event.target_id === 'forest_bear';
    setSpinner({
      pieceId: attacker.id,
      spinnerSide: attacker.side,
      attackerIds: [attacker.id],
      ...(event.target_id ? { targetId: event.target_id } : {}),
      ...(targetBase ? { targetBase } : {}),
      targetName: targetBase
        ? `the ${targetBase === 'south' ? 'South' : 'North'} base`
        : forestBear?.trophy_name ?? defender?.trophy_name ?? 'opposing trophy',
      odds: event.attacker_odds ?? trophyWarsSpinnerChances(attacker, 'attack'),
      phase: 'spinning',
      ...presentation,
      rotation: 0,
      ...(replayDefense ? { replayDefense } : {}),
      resolvedAttacker: attacker,
      resolvedDefender: targetIsBear && forestBear
        ? forestBearAsPiece(forestBear)
        : defender ?? undefined,
      attackerDamage: event.attacker_damage ?? 0,
      targetDamage: event.target_damage ?? event.damage ?? 0,
      special: presentation.special ?? (targetIsBear ? 'forest-bear-target' : undefined),
      botReplay: true,
    });
  }, [botAnimationActive, botAttackQueue, coOpMatch, skipBattleAnimations, snapshot?.current_user_id, spinner]);

  useEffect(() => {
    if (!spinner || spinner.phase !== 'spinning') return;
    const timer = window.setTimeout(
      resolveSpinner,
      spinner.botReplay ? 4_200 : SPINNER_AUTO_STOP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [resolveSpinner, spinner?.botReplay, spinner?.phase]);

  useEffect(() => {
    if (skipBattleAnimations || spinner?.phase !== 'result' || !spinner.outcome || !spinnerWheelRef.current) return;
    const wheels = [
      {
        element: spinnerWheelRef.current,
        odds: spinner.odds,
        outcome: spinner.outcome,
        rotation: spinner.rotation ?? 0,
      },
      ...(spinner.botReplay && spinner.replayDefense
        ? [{
          element: spinnerDefenseWheelRef.current,
          odds: spinner.replayDefense.odds,
          outcome: spinner.replayDefense.outcome,
          rotation: spinner.replayDefense.rotation ?? 0,
        }]
        : []),
    ];
    const animations: Animation[] = [];
    let resultHoldTimer: number | undefined;
    let completedAnimations = 0;
    for (const entry of wheels) {
      if (!entry.element) continue;
      const slice = spinnerSlices(entry.odds).find((item) => item.outcome === entry.outcome);
      if (!slice) continue;
      const end = trophyWarsSpinnerLandingRotation(entry.rotation, slice.middle);
      const animation = entry.element.animate(
        [{ transform: `rotate(${entry.rotation}deg)` }, { transform: `rotate(${end}deg)` }],
        { duration: 1450, easing: 'cubic-bezier(.12,.76,.2,1)', fill: 'forwards' },
      );
      animations.push(animation);
      animation.onfinish = () => {
        completedAnimations += 1;
        if (completedAnimations < animations.length) return;
        resultHoldTimer = window.setTimeout(() => {
          setSpinner((value) => value?.phase === 'result' ? { ...value, phase: 'fight' } : value);
        }, SPINNER_RESULT_HOLD_MS);
      };
    }
    return () => {
      animations.forEach((animation) => animation.cancel());
      if (resultHoldTimer !== undefined) window.clearTimeout(resultHoldTimer);
    };
  }, [skipBattleAnimations, spinner?.phase, spinner?.outcome, spinner?.replayDefense, spinner?.odds, spinner?.rotation]);

  useEffect(() => {
    if (skipBattleAnimations || spinner?.phase !== 'fight') return;
    const timer = window.setTimeout(closeSpinner, 3600);
    return () => window.clearTimeout(timer);
  }, [closeSpinner, skipBattleAnimations, spinner?.phase]);

  const attackBase = () => {
    if (!game || !selectedPiece?.node_id) return;
    if (!game.base_nodes?.north.includes(selectedPiece.node_id)) return;
    if (skipBattleAnimations) {
      setSelectedPieceId(null);
      setSupportPieceId(null);
      void doAction('attack', { piece_id: selectedPiece.id, attacker_ids: [selectedPiece.id], target_base: 'north' });
      return;
    }
    setSpinner({
      pieceId: selectedPiece.id,
      spinnerSide: selectedPiece.side,
      attackerIds: [selectedPiece.id],
      targetBase: 'north',
      targetName: 'the North base',
      odds: trophyWarsSpinnerChances(selectedPiece, 'attack'),
      phase: 'spinning',
    });
  };

  const requestMatchAction = (action: MatchActionConfirmation) => {
    if (pendingMatchConfirmation !== action) {
      if (matchConfirmationTimer.current !== null) window.clearTimeout(matchConfirmationTimer.current);
      setPendingMatchConfirmation(action);
      matchConfirmationTimer.current = window.setTimeout(() => {
        matchConfirmationTimer.current = null;
        setPendingMatchConfirmation(null);
      }, 5000);
      return;
    }

    if (matchConfirmationTimer.current !== null) {
      window.clearTimeout(matchConfirmationTimer.current);
      matchConfirmationTimer.current = null;
    }
    setPendingMatchConfirmation(null);
    if (action === 'end_turn') {
      setSelectedPieceId(null);
      setSupportPieceId(null);
    }
    void doAction(action);
  };

  const renderMatchActionButtons = () => <>
    {(selectedPieceId || supportPieceId) && (
      <button
        type="button"
        className="tw-button tw-match-action-button"
        onClick={() => {
          setSelectedPieceId(null);
          setSupportPieceId(null);
        }}
        aria-label="Deselect selected trophies"
        data-testid="button-trophy-wars-deselect"
      >
        <X size={15} />Deselect
      </button>
    )}
    {selectedPiece && game && !waitingForTeammate && !coOpPlayerLeft && trophyWarsAttacksUsed(game) < 2 && selectedPiece.class !== 'exploder'
      && selectedPiece.node_id && game?.base_nodes?.north.includes(selectedPiece.node_id) && (
        <button type="button" className="tw-button tw-button-attack" disabled={!myTurn} onClick={attackBase} data-testid="button-trophy-wars-attack-base">
          <Swords size={15} />Attack enemy base
        </button>
      )}
    {!waitingForTeammate && !coOpPlayerLeft && <>
      <button
        type="button"
        className={`tw-button tw-match-action-button ${pendingMatchConfirmation === 'end_turn' ? 'tw-button-confirming' : ''}`}
        disabled={!myTurn || busy}
        aria-label={pendingMatchConfirmation === 'end_turn' ? 'Confirm end turn' : 'End turn'}
        onClick={() => requestMatchAction('end_turn')}
        data-testid="button-trophy-wars-end-turn"
      >
        {pendingMatchConfirmation === 'end_turn' ? <Check size={15} /> : <Clock3 size={15} />}
        {pendingMatchConfirmation === 'end_turn' ? 'Are you sure?' : 'End turn'}
      </button>
      <button
        type="button"
        className={`tw-button tw-match-action-button tw-button-danger ${pendingMatchConfirmation === 'forfeit' ? 'tw-button-confirming' : ''}`}
        disabled={busy || botAnimationActive}
        aria-label={pendingMatchConfirmation === 'forfeit'
          ? 'Confirm forfeit'
          : coOpMatch && !forfeitEndsWholeMatch ? 'Leave and forfeit' : 'Forfeit match'}
        onClick={() => requestMatchAction('forfeit')}
        data-testid="button-trophy-wars-forfeit"
      >
        {pendingMatchConfirmation === 'forfeit' ? <Check size={15} /> : <Shield size={15} />}
        {pendingMatchConfirmation === 'forfeit'
          ? 'Are you sure?'
          : coOpMatch && !forfeitEndsWholeMatch ? 'Leave & forfeit' : 'Forfeit match'}
      </button>
      {pendingMatchConfirmation && <p className="tw-action-confirmation" role="status">
        {pendingMatchConfirmation === 'end_turn'
          ? 'Press “Are you sure?” again within 5 seconds to end your turn.'
          : coOpMatch && !forfeitEndsWholeMatch
            ? 'You receive no match rewards. A bot takes over for your teammate, who can continue, and you can start another match.'
            : 'Forfeiting ends your participation and awards no match rewards or leaderboard credit.'}
      </p>}
    </>}
  </>;

  const useMove = (nodeId: string) => {
    if (!selectedPiece || !validMoveNodeIds.includes(nodeId)) return;
    void doAction('move', { piece_id: selectedPiece.id, node_id: nodeId });
    setSelectedPieceId(null);
    setSupportPieceId(null);
  };

  const ownedCopyCount = snapshot?.owned_trophies.reduce((sum, trophy) => sum + trophy.quantity, 0) ?? 0;

  const renderSpinnerWheel = (
    label: string,
    odds: Record<TrophyWarsOutcome, number>,
    outcome: TrophyWarsOutcome | undefined,
    rotation: number | undefined,
    wheelRef: typeof spinnerWheelRef,
    testId: string,
    ownerStyle?: CSSProperties,
    rimStyle?: CSSProperties,
  ) => {
    const slices = spinnerSlices(odds);
    const sliceRadiusPercent = spinner?.botReplay && spinner.replayDefense ? 32 : 26.3;
    const gradient = `conic-gradient(${slices.map((slice) =>
      `${SPINNER_COLORS[slice.outcome]} ${slice.start}% ${slice.end}%`,
    ).join(', ')})`;
    return <div className="tw-spinner-wheel-column" style={rimStyle}>
      <strong className="tw-spinner-wheel-owner" style={ownerStyle}>{label}</strong>
      <div className="tw-spinner-wheel-frame">
        <div
          ref={wheelRef}
          className={`tw-spinner-wheel ${spinner?.phase === 'result' ? 'is-landed' : 'is-spinning'}`}
          role="img"
          aria-label={`${label} spinner. ${slices.map((slice) => `${SPINNER_LABELS[slice.outcome]} ${Math.round(odds[slice.outcome])} percent`).join(', ')}`}
          style={{
            background: gradient,
            ...(rotation != null ? { transform: `rotate(${rotation}deg)` } : {}),
          }}
          data-testid={testId}
        >
          {slices.filter((slice) => odds[slice.outcome] > 0).map((slice) => {
            const radians = (slice.middle * 3.6 - 90) * Math.PI / 180;
            const x = Math.cos(radians) * sliceRadiusPercent;
            const y = Math.sin(radians) * sliceRadiusPercent;
            return <span
              className={`tw-spinner-slice ${spinner?.phase === 'result' && outcome === slice.outcome ? 'is-result' : ''}`}
              key={slice.outcome}
              style={{ left: `calc(50% + ${x}%)`, top: `calc(50% + ${y}%)` }}
            >
              <strong>{SPINNER_LABELS[slice.outcome]}</strong>
              <small>{Math.round(odds[slice.outcome])}%</small>
            </span>;
          })}
          <span className="tw-spinner-hub">
            {spinner?.phase === 'result'
              ? spinner.special === 'explosion' ? 'BLAST' : outcome ? SPINNER_LABELS[outcome] : 'RESULT'
              : spinner?.phase === 'resolving' ? 'FIGHT' : 'SPIN'}
          </span>
        </div>
        <span className="tw-spinner-pointer" aria-hidden="true" />
      </div>
    </div>;
  };

  if (loading) {
    return <div className="page-wrap tw-page"><div className="tw-panel tw-loading"><div className="loading-shimmer" /><div className="loading-shimmer" /></div></div>;
  }

  return (
    <MinigameMonthlyLeagueProvider>
    <div className="page-wrap tw-page">
      <div className="tw-audio-controls">
        <GameSoundToggle />
        <TrophyWarsMusic realm={match ? musicRealm : null} />
      </div>
      <header className="tw-page-head">
        <Link href="/minigames" className="icon-btn" aria-label="Back to minigames"><ArrowLeft size={16} /></Link>
        <div className="row-main">
          <div className="eyebrow">New tactical trophy game</div>
          <h1>Trophy Wars</h1>
        </div>
        <div className="tw-gem-balance" aria-label={`${snapshot?.gems ?? 0} Trophy Wars gems`}>
          <img className="tw-gem-icon" src={trophyWarsGemArt} alt="" aria-hidden="true" draggable="false" />
          <strong>{(snapshot?.gems ?? 0).toLocaleString()}</strong><span>GEMS</span>
        </div>
      </header>

      <section className="tw-monthly-league" data-testid="trophy-wars-monthly-league">
        <div className="eyebrow">Monthly Trophy Wars league</div>
        <MinigameMonthlyLeagueProgress game="trophy_wars" />
      </section>

      <label className="tw-battle-animation-toggle">
        <input
          type="checkbox"
          role="switch"
          checked={skipBattleAnimations}
          aria-checked={skipBattleAnimations}
          aria-describedby="tw-battle-animation-toggle-description"
          onChange={(event) => setSkipBattleAnimations(event.currentTarget.checked)}
          data-testid="toggle-trophy-wars-skip-battle-animations"
        />
        <span className="tw-battle-animation-toggle-copy">
          <strong>Skip Battle Animations</strong>
          <small id="tw-battle-animation-toggle-description">Bypass spinners and fight reveals. Battle results still apply.</small>
        </span>
        <span className="tw-battle-animation-toggle-state" aria-hidden="true">{skipBattleAnimations ? 'On' : 'Off'}</span>
      </label>

      <section className="tw-intro tw-panel">
        <div className="tw-intro-mark"><Swords size={22} /></div>
        <div>
          <h2>Move your trophies. Break their line.</h2>
          <p>Bring six trophies solo or three with a co-op partner. Take the enemy base in three hits or knock out their whole team.</p>
        </div>
      </section>

      {error && <div className="tw-error" role="alert"><span>{error}</span><div className="tw-error-actions">
        <button type="button" onClick={() => void load()} aria-label="Retry loading Trophy Wars"><RefreshCw size={14} />Retry</button>
        <button type="button" onClick={() => setError('')} aria-label="Dismiss error"><X size={15} /></button>
      </div></div>}

      {game && match && !showBuilder ? (
        <section className="tw-match-shell" aria-label="Trophy Wars match">
          <TrophyWarsBoard
            state={game}
            inspectionPiece={inspectedPieceId ? game.pieces.find((piece) => piece.id === inspectedPieceId) ?? null : null}
            canAttackInspection={Boolean(
              myTurn
              && inspectedPieceId
              && selectedPiece
              && validAttackPieceIds.includes(inspectedPieceId),
            )}
            onCloseInspection={closePieceInspection}
            onAttackInspection={() => {
              const piece = game.pieces.find((entry) => entry.id === inspectedPieceId);
              if (piece) attackEnemy(piece);
            }}
            matchId={match.id}
            centerAnnouncement={centerAnnouncement}
            pauseCenterAnnouncement={Boolean(spinner || botAnimationActive || botAttackQueue.length)}
            attackAnimationActive={Boolean(spinner || botAnimationActive || botAttackQueue.length)}
            skipBattleAnimations={skipBattleAnimations}
            mySide="south"
            playerName={playerName}
            onBotAnimationChange={setBotAnimationActive}
            autoFullscreenOnActive={active}
            fullscreenActions={active ? <div className="tw-action-buttons">{renderMatchActionButtons()}</div> : null}
            selectedPieceId={selectedPieceId}
            supportPieceId={supportPieceId}
            validMoveNodeIds={validMoveNodeIds}
            validAttackPieceIds={validAttackPieceIds}
            validBearAttack={validBearAttack}
            onSelectPiece={selectPiece}
            onSelectBear={selectForestBear}
            onSelectNode={useMove}
            onDropPiece={(pieceId, nodeId) => {
              if (!game || !myTurn) return;
              const piece = game.pieces.find((entry) => entry.id === pieceId);
              if (coOpMatch && (piece?.owner_user_id !== snapshot?.current_user_id || myCoOpMoveUsed)) {
                notify('You can move one of your assigned trophies each team turn.', 'error');
                return;
              }
              if (!piece || !trophyWarsLegalMoves(piece, game.pieces, game.edges, game.nodes, game.base_nodes).includes(nodeId)) {
                notify('That is not a legal landing spot.', 'error');
                return;
              }
              setSelectedPieceId(null);
              setSupportPieceId(null);
              void doAction('move', { piece_id: pieceId, node_id: nodeId });
            }}
          />
          {eventAnnouncementText && <div className="tw-event-banner" role="status" aria-live="polite" data-testid="status-trophy-wars-last-event">
            <Sparkles size={15} />{eventAnnouncementText}
          </div>}
          {coOpMatch && <div className="tw-coop-status" role="status" data-testid="status-trophy-wars-coop">
            <Users size={17} />
            <span>{waitingForTeammate
              ? match?.co_op_invited_user_id
                ? 'Your invitation is in their Inbox. The match starts when they join.'
                : 'Co-op match is waiting for you to invite a friend.'
              : coOpPlayerLeft
                ? 'You left this match. The bot is now playing your role.'
                : game?.co_op_status === 'bot'
                  ? game.co_op_bot_user_id === 'trophy-bot'
                    ? 'You are playing with a bot teammate. Each side controls three trophies.'
                    : 'Your teammate left; the bot is controlling their three trophies.'
                  : 'Co-op match · you each control three trophies. One move per teammate each turn.'}</span>
            {waitingForTeammate && snapshot?.current_user_id === game?.co_op_host_user_id && (
              <button type="button" className="tw-button" onClick={() => void openFriendInvites()} disabled={busy}>
                <UserPlus size={15} />{match?.co_op_invited_user_id ? 'Invite another friend' : 'Invite friend'}
              </button>
            )}
          </div>}
          {attackPieces.length > 0 && <div className="tw-piece-inspector" aria-live="polite">
            {attackPieces.map((piece) => {
              const odds = trophyWarsSpinnerChances(piece);
              const classRules = TROPHY_WARS_CLASS_RULES[piece.class];
              return <article className="tw-piece-inspector-card" key={piece.id}>
                <strong>{piece.trophy_name}</strong>
                <span>{FORM_LABELS[piece.form]} · {classRules.label} · {piece.hp}/{piece.max_hp} hits</span>
                <span>Moves {classRules.movement + piece.movement_bonus} · Attack range {piece.class === 'ranger' ? 2 : 1}</span>
                {piece.class === 'exploder'
                  ? <span>Adjacent explosions hit both trophies; no spinner.</span>
                  : <span>Hit {odds.hit}% · Miss {odds.miss}% · Protect {odds.protect}% · Counter {odds.counter}%</span>}
              </article>;
            })}
          </div>}
          {active && <div className="tw-controls">
            <p className="tw-turn-hint">{waitingForTeammate
              ? 'Invite your friend from the Inbox invitation flow to start the match.'
              : coOpPlayerLeft
                ? 'You are spectating while the bot plays your role.'
                : myTurn
                  ? coOpMatch && myCoOpMoveUsed
                    ? 'Your move is used. You may still attack once or wait for your teammate.'
                    : game.pieces.some((piece) => piece.side === 'south' && piece.node_id === null && piece.hp > 0
                      && (!coOpMatch || piece.owner_user_id === snapshot?.current_user_id))
                      ? 'Choose one of your trophies in base, then move it to a glowing home-row node. Deploy them one at a time.'
                    : 'Select one of your assigned trophies to move, or select an ally to support an attack.'
                  : 'The opposing bot is taking its turn.'}</p>
            {renderMatchActionButtons()}
          </div>}
          {match.status === 'completed' && match.payout && !spinner && botAttackQueue.length === 0 && !botAnimationActive && <section className="tw-payout" role="status" data-testid="panel-trophy-wars-result">
            <div className="tw-result-mark">{match.payout.winner === 'south' ? <Crown size={21} /> : <Shield size={21} />}</div>
            <div className="row-main">
              <div className="eyebrow">{match.payout.winner === 'south' ? 'Victory' : 'Match complete'}</div>
              <h2>{match.payout.winner === 'south' ? 'Your team held the field.' : 'The battle is over.'}</h2>
              <p>{match.payout.coins.toLocaleString()} coins · {match.payout.xp.toLocaleString()} account XP · {match.payout.gems} gems</p>
              {(match.payout.coins > 0 || match.payout.xp > 0) && <HumanRewardMultiplierDisclosure
                receipt={match.payout}
                testId="text-trophy-wars-reward-multipliers"
              />}
              <p className="row-sub">{match.payout.knockouts} trophy knockouts · {match.payout.base_hits} base hits</p>
              {matchResultTrophies.length > 0 && <div className="tw-result-xp" data-testid="panel-trophy-wars-result-xp">
                <div className="tw-result-xp-heading">
                  <strong>Your trophy XP</strong>
                  <span>Progress toward the next level</span>
                </div>
                <div className="tw-result-xp-list">
                  {matchResultTrophies.map((piece) => {
                     const progress = snapshot?.trophy_progress.find((entry) => entry.trophy_id === piece.trophy_id);
                     const xpTotal = progress?.xp_total ?? 0;
                     const leveledUp = matchLeveledTrophyIds.includes(piece.trophy_id);
                    return <article className="tw-result-xp-card" key={piece.id}>
                      {piece.image_url && <button
                        type="button"
                        className="tw-result-xp-art-button"
                        onClick={() => setTrophyArtPreview({ imageUrl: piece.image_url!, name: piece.trophy_name })}
                        aria-label={`Enlarge ${piece.trophy_name} trophy artwork`}
                      >
                        <img src={piece.image_url} alt="" />
                      </button>}
                      <div className="tw-result-xp-card-info">
                         <strong className="tw-result-xp-card-title">
                           <span className="tw-result-xp-card-name">{piece.trophy_name}</span>
                           {leveledUp && <span className="tw-leveled-up-arrow" title="Leveled up this match" aria-label="Leveled up this match" role="img">
                             <ArrowUp size={14} strokeWidth={3} aria-hidden="true" />
                           </span>}
                         </strong>
                        <span>{FORM_LABELS[piece.form]} · {TROPHY_WARS_CLASS_RULES[piece.class].label}</span>
                        <TrophyXpProgressBar trophyName={piece.trophy_name} xpTotal={xpTotal} />
                      </div>
                    </article>;
                  })}
                </div>
              </div>}
              {rewardBreakdown && <div className="tw-reward-breakdown" data-testid="trophy-wars-reward-breakdown">
                {rewardBreakdown.noRewardForfeit ? (
                  <p className="tw-reward-no-reward">
                    No match rewards were awarded because you forfeited this match.
                  </p>
                ) : <>
                  <div className="tw-reward-breakdown-group">
                    <h3>Coin breakdown</h3>
                    <p><span>{rewardBreakdown.won ? 'Win' : 'Loss'} base</span><strong>+{rewardBreakdown.coins.base.toLocaleString()}</strong></p>
                    <p><span>{rewardBreakdown.knockouts} knockouts × 25</span><strong>+{rewardBreakdown.coins.knockouts.toLocaleString()}</strong></p>
                    <p><span>{rewardBreakdown.baseHits} base hits × 50</span><strong>+{rewardBreakdown.coins.baseHits.toLocaleString()}</strong></p>
                  </div>
                  <div className="tw-reward-breakdown-group">
                    <h3>Account XP breakdown</h3>
                    <p><span>{rewardBreakdown.won ? 'Win' : 'Loss'} base</span><strong>+{rewardBreakdown.accountXp.base.toLocaleString()}</strong></p>
                    <p><span>{rewardBreakdown.knockouts} knockouts × 25</span><strong>+{rewardBreakdown.accountXp.knockouts.toLocaleString()}</strong></p>
                    <p><span>{rewardBreakdown.baseHits} base hits × 50</span><strong>+{rewardBreakdown.accountXp.baseHits.toLocaleString()}</strong></p>
                  </div>
                  <p className="tw-reward-breakdown-note">Trophy XP is awarded separately to each trophy.</p>
                </>}
              </div>}
              <MinigameTreasureBonus game="trophy_wars" id={match.id} refresh={refresh} />
            </div>
            <button type="button" className="tw-button tw-button-primary" disabled={busy} onClick={() => {
              if (validRoster) void beginMatch();
              else {
                setError('');
                setShowBuilder(true);
              }
            }} data-testid="button-trophy-wars-rematch">
              <RefreshCw size={15} />{validRoster ? 'New match' : 'Choose team'}
            </button>
            <button type="button" className="tw-button" onClick={() => {
              setShowBuilder(true);
              setCoOpLobby(null);
              setIncomingLobbyId(null);
              clearLobbyQuery();
              setRoster((current) => resizeRoster(current, coOpMode === 'solo' ? 6 : 3));
            }} data-testid="button-trophy-wars-change-team">
              <Shield size={15} />Change team
            </button>
          </section>}
          {spinner && createPortal(
            <div className="tw-spinner-cover" role="dialog" aria-modal="true" aria-labelledby="tw-spinner-title">
            <div
              ref={spinnerCardRef}
              className={`tw-spinner-card ${spinnerFullscreen ? 'is-fullscreen' : ''}`}
              style={spinnerOutlineStyle}
              data-spinner-side={spinner.spinnerSide}
              data-owner-color={spinnerOutline?.name}
            >
              <div className="tw-spinner-controls">
                <button type="button" className="tw-close" onClick={() => void toggleSpinnerFullscreen()}
                  aria-label={spinnerFullscreen ? 'Exit full-screen fight view' : 'Enter full-screen fight view'}>
                  {spinnerFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
                </button>
                <button type="button" className="btn secondary tw-close" onClick={closeSpinner}
                  disabled={spinner.phase === 'resolving'} aria-label="Back to battle">
                  <ArrowLeft size={15} />Back
                </button>
              </div>
              <div className="eyebrow tw-spinner-matchup">
                {spinner.targetBase ? 'TROPHY VS PLAYER BASE' : 'TROPHY VS TROPHY'}
                {spinner.special === 'forest-bear-attacking' || spinner.special === 'forest-bear-target'
                  ? ' · FOREST BEAR · 40% HIT / 60% MISS'
                  : spinner.phase === 'fight'
                    ? ' · FIGHT RESULT'
                    : spinner.botReplay && spinner.replayDefense
                      ? ' · ATTACK + DEFENSE SPIN'
                      : ' · ATTACK SPIN'}
              </div>
              <h2 id="tw-spinner-title">
                <span className={fightAttackerOutline ? 'tw-player-colored-name' : undefined} style={fightAttackerNameStyle}>{fightAttackerName}</span>
                {' vs '}
                <span className={fightDefenderOutline ? 'tw-player-colored-name' : undefined} style={fightDefenderNameStyle}>{fightDefenderName}</span>
              </h2>
              <p>{spinner.phase === 'fight'
                ? spinner.special === 'explosion'
                  ? 'Exploder blast · both trophies were struck.'
                  : trophyWarsFightDamageSummary(spinner, fightAttacker, fightDefender)
                : spinner.phase === 'result'
                  ? spinner.special === 'explosion'
                    ? 'The Exploder detonated. The fight result is next.'
                    : spinner.replayDefense && spinner.targetOutcome
                      ? `Attack: ${SPINNER_LABELS[spinner.outcome!].toLowerCase()} · Defense: ${SPINNER_LABELS[spinner.targetOutcome].toLowerCase()}. The fight is next.`
                      : `The attack wheel stopped on ${SPINNER_LABELS[spinnerWheelOutcome(spinner)!].toLowerCase()}. The fight is next.`
                  : spinner.botReplay && spinner.replayDefense
                    ? 'The opponent’s attack and your defense are rolling together. Both results are already decided by the game.'
                    : spinner.botReplay
                      ? `The opposing bot is rolling its attack wheel. This result is already decided by the game.`
                      : `Stop the wheel to resolve the fight. It stops automatically after ${SPINNER_AUTO_STOP_MS / 1000} seconds.`}</p>

              {spinner.phase === 'fight' ? (
                <div
                  className={`tw-fight-stage ${Number(spinner.targetDamage) > 0 ? 'attacker-hit' : ''} ${Number(spinner.attackerDamage) > 0 ? 'defender-hit' : ''} ${spinner.special === 'explosion' ? 'is-explosion' : ''}`}
                  role="img"
                  aria-label={`${fightAttacker?.trophy_name ?? 'Your trophy'} versus ${fightDefender?.trophy_name ?? spinner.targetName}. ${spinner.special === 'explosion' ? 'Explosion result' : `${SPINNER_LABELS[spinner.outcome!]} result`}. ${trophyWarsFightDamageSummary(spinner, fightAttacker, fightDefender)}`}
                  data-testid="panel-trophy-wars-fight-reveal"
                >
                  <div className="tw-fight-divider" aria-hidden="true" />
                  <div className="tw-fight-result-cues" role="status" aria-live="assertive">
                    <strong className={`tw-fight-result-label outcome-${spinner.outcome}`}>
                      {spinner.special === 'explosion'
                        ? 'Explosion!'
                        : spinner.outcome === 'counter'
                          ? 'Counter!'
                          : `${SPINNER_LABELS[spinner.outcome!]}${spinner.outcome === 'hit' ? '!' : ''}`}
                    </strong>
                    {spinner.targetOutcome && <span className={`tw-fight-secondary-result outcome-${spinner.targetOutcome}`}>
                      Defending side: {SPINNER_LABELS[spinner.targetOutcome]}
                    </span>}
                    <span className="tw-fight-damage-summary" data-testid="text-trophy-wars-fight-damage">
                      {trophyWarsFightDamageSummary(spinner, fightAttacker, fightDefender)}
                    </span>
                  </div>
                  <article className="tw-fighter-card attacker">
                    <div className="tw-fighter-art">
                      {fightAttacker?.image_url
                        ? <img src={fightAttacker.image_url} alt="" draggable="false" />
                        : <Trophy size={34} aria-hidden="true" />}
                      {Number(spinner.attackerDamage) > 0 && renderFightHitEffect('attacker')}
                      {shouldShowMissEffect(spinner.outcome, spinner.attackerDamage)
                        && renderFightOutcomeEffect(spinner.outcome, 'attacker')}
                    </div>
                    <div className="tw-fighter-details">
                      <small>{spinner.special === 'forest-bear-attacking'
                        ? 'FOREST HAZARD'
                        : `ATTACKER · ${fightAttacker ? TROPHY_WARS_CLASS_RULES[fightAttacker.class].label : 'Trophy'}`}</small>
                      <strong className={fightAttackerOutline ? 'tw-player-colored-name' : undefined} style={fightAttackerNameStyle}>
                        {fightAttacker?.trophy_name ?? 'Your trophy'}
                      </strong>
                      {fightAttacker && <FighterHealth
                        piece={fightAttacker}
                        side="attacker"
                        damageTaken={spinner.attackerDamage}
                      />}
                    </div>
                  </article>
                  <div className={`tw-fight-impact ${Number(spinner.targetDamage) > 0 || Number(spinner.attackerDamage) > 0 ? 'is-impact' : ''}`} aria-hidden="true">
                    <Swords size={20} />
                  </div>
                  <article className={`tw-fighter-card defender ${fightDefender ? '' : 'is-base'}`}>
                    <div className="tw-fighter-art">
                      {fightDefender?.image_url
                        ? <img src={fightDefender.image_url} alt="" draggable="false" />
                        : <Shield size={34} aria-hidden="true" />}
                      {Number(spinner.targetDamage) > 0 && renderFightHitEffect('defender')}
                      {shouldShowMissEffect(spinner.targetOutcome, spinner.targetDamage)
                        && renderFightOutcomeEffect(spinner.targetOutcome, 'defender')}
                    </div>
                    <div className="tw-fighter-details">
                      <small>{spinner.special === 'forest-bear-target' && spinner.targetId === 'forest_bear'
                        ? 'FOREST BEAR · 1 HIT'
                        : fightDefender ? `DEFENDING · ${TROPHY_WARS_CLASS_RULES[fightDefender.class].label}` : 'TARGET'}</small>
                      <strong className={fightDefenderOutline ? 'tw-player-colored-name' : undefined} style={fightDefenderNameStyle}>
                        {fightDefender?.trophy_name ?? spinner.targetName}
                      </strong>
                      {fightDefender && <FighterHealth
                        piece={fightDefender}
                        side="defender"
                        damageTaken={spinner.targetDamage}
                      />}
                    </div>
                  </article>
                </div>
              ) : (
                <>
                  <div className={`tw-spinner-wheels ${spinner.botReplay && spinner.replayDefense ? 'is-paired' : ''}`}>
                    {spinner.botReplay && spinner.replayDefense
                      ? <>
                        {renderSpinnerWheel(
                          'Opponent · Attack',
                          spinner.odds,
                          spinner.outcome,
                          spinner.rotation,
                          spinnerWheelRef,
                          'wheel-trophy-wars-outcome',
                          fightAttackerNameStyle,
                          spinnerWheelStyleFor(attackWheelOutline),
                        )}
                        {renderSpinnerWheel(
                          'You · Defense',
                          spinner.replayDefense.odds,
                          spinner.replayDefense.outcome,
                          spinner.replayDefense.rotation,
                          spinnerDefenseWheelRef,
                          'wheel-trophy-wars-defense',
                          fightDefenderNameStyle,
                          spinnerWheelStyleFor(defenseWheelOutline),
                        )}
                      </>
                      : renderSpinnerWheel(
                        spinner.botReplay ? 'Opponent · Attack' : 'Attack',
                        spinner.odds,
                        spinnerWheelOutcome(spinner),
                        spinner.rotation,
                        spinnerWheelRef,
                        'wheel-trophy-wars-outcome',
                        fightAttackerNameStyle,
                        spinnerWheelStyleFor(attackWheelOutline),
                      )}
                  </div>
                  <div className="tw-spinner-legend" aria-label="What each spinner result does">
                    {SPINNER_OUTCOMES.map((outcome) => <div className="tw-spinner-legend-item" key={outcome}>
                      <span className="tw-spinner-legend-dot" style={{ backgroundColor: SPINNER_COLORS[outcome] }} aria-hidden="true" />
                      <span><strong>{SPINNER_LABELS[outcome]}</strong><small>{SPINNER_DESCRIPTIONS[outcome]}</small></span>
                    </div>)}
                  </div>
                </>
              )}

              <button type="button" className="tw-button tw-button-primary"
                disabled={busy || spinner.phase === 'resolving' || spinner.phase === 'result'}
                onClick={() => spinner.phase === 'spinning' ? void resolveSpinner() : closeSpinner()}
                data-testid="button-trophy-wars-stop-spinner">
                {spinner.phase === 'spinning'
                  ? <><Swords size={16} />{spinner.botReplay && spinner.replayDefense ? 'Reveal both rolls' : spinner.botReplay ? 'Reveal bot roll' : 'Stop and attack'}</>
                  : spinner.phase === 'resolving'
                    ? <><Swords size={16} />Resolving attack…</>
                    : spinner.phase === 'result'
                      ? <><Swords size={16} />Showing fight…</>
                      : <><Check size={16} />Continue</>}
              </button>
            </div>
            </div>,
            fullscreenBoardSurface ?? document.body,
          )}
        </section>
      ) : (
        <section className="tw-builder tw-panel" aria-labelledby="tw-builder-title">
          <TrophyWarsLobby
            mode={coOpMode}
            onModeChange={changeCoOpMode}
            lobby={coOpLobby ? {
              ...coOpLobby,
              selectionSecondsLeft,
            } : undefined}
            incomingInvite={Boolean(incomingLobbyId)}
            busy={busy || lobbyBusy}
            canStart={validRoster}
            onInvite={() => {
              if (incomingLobbyId) void joinIncomingLobby();
              else if (coOpLobby?.status === 'waiting' && coOpLobby.mode === 'friend') void openFriendInvites();
              else void beginMatch();
            }}
            onCancel={() => void cancelCoOpLobby()}
            onRefresh={() => void refreshCoOpLobby()}
          />
          {lobbyLocked && <p className="tw-lobby-locked-note" role="status">Your three trophies are saved in this lobby. Cancel the lobby to change your team.</p>}
          {coOpLobby?.status === 'starting' && (
            <div className="tw-roster-validation" role="status">
              <Clock3 size={16} />
              <span>
                {coOpLobby.my_confirmed
                  ? `Your lineup is locked. ${coOpLobby.partner_confirmed ? 'Starting the match…' : 'Waiting for your partner to confirm.'}`
                  : `Confirm your three trophies within ${selectionSecondsLeft} seconds. If time expires, your latest valid picks are used.`}
              </span>
            </div>
          )}
          {coOpLobby?.status === 'starting' && !coOpLobby.my_confirmed && (
            <button
              type="button"
              className="tw-button tw-button-primary"
              onClick={() => void confirmCoOpLineup()}
              disabled={lobbyBusy || busy || !validRoster}
              data-testid="button-trophy-wars-confirm-lineup"
            >
              <Check size={16} />Confirm my three trophies
            </button>
          )}
          <fieldset className="tw-builder-inputs" disabled={busy || lobbyLocked}>
          <div className="tw-section-heading">
            <div>
              <div className="eyebrow">Build your side</div>
              <h2 id="tw-builder-title">Choose {rosterSize} trophies</h2>
            </div>
            <div className="tw-owned-count"><Trophy size={15} />{ownedCopyCount} owned</div>
          </div>
          <p className="tw-copy">
            {coOpMode === 'solo'
              ? 'Your saved team keeps its classes for future matches. Gold style unlocks after 20 wins with that trophy and uses a Standard copy.'
              : 'Choose three trophies for your side. Each player may bring up to one Tank; the combined team needs at least one.'}
          </p>

          {coOpMode === 'solo' && <div className="tw-team-tools">
            <label className="tw-field"><span>Team preset</span>
              <select value={teamSlot} onChange={(event) => selectPreset(event.target.value)} data-testid="select-trophy-wars-team-preset">
                {[1, 2, 3, 4, 5].map((slot) => <option value={slot} key={slot}>
                  {snapshot?.teams.find((team) => team.slot === slot)?.name ?? `Empty team slot ${slot}`}
                </option>)}
              </select>
            </label>
            <label className="tw-field"><span>Preset name</span>
              <input value={teamName} maxLength={36} onChange={(event) => setTeamName(event.target.value)} placeholder="Name this team" data-testid="input-trophy-wars-team-name" />
            </label>
            <div className="tw-team-tool-buttons">
              <button type="button" className="tw-button" onClick={randomizeTeam} disabled={busy || ownedCopyCount < 6} data-testid="button-trophy-wars-randomize">
                <Sparkles size={15} />Randomize
              </button>
              <button type="button" className="tw-button" onClick={() => void saveTeam()} disabled={!validRoster || busy || !teamName.trim()} data-testid="button-trophy-wars-save-team">
                <Save size={15} />Save team
              </button>
            </div>
          </div>}
          {coOpMode !== 'solo' && <div className="tw-team-tool-buttons">
            <button type="button" className="tw-button" onClick={randomizeTeam} disabled={busy || ownedCopyCount < rosterSize} data-testid="button-trophy-wars-randomize">
              <Sparkles size={15} />Randomize my three
            </button>
          </div>}

          <div className="tw-inventory-sort">
            <label className="tw-field">
              <span>Sort trophy choices</span>
              <select value={trophySort} onChange={(event) => setTrophySort(event.target.value as TrophyWarsInventorySort)}
                data-testid="select-trophy-wars-sort">
                <option value="newest">Newest</option>
                <option value="wins">Wins toward 20-win feat</option>
                <option value="monochrome">Monochrome first</option>
                <option value="invaluable">Invaluable first</option>
              </select>
            </label>
            <p>{trophySort === 'wins'
              ? 'Closest to the 20-win Gold unlock appears first.'
              : trophySort === 'monochrome'
                ? 'Monochrome trophies appear before other styles.'
                : trophySort === 'invaluable'
                  ? 'Invaluable trophies appear before other styles.'
                  : 'Recently added trophies appear first.'}</p>
          </div>

          <section className="tw-upgrade-panel" aria-labelledby="tw-upgrade-title">
            <div className="tw-upgrade-heading">
              <div className="tw-intro-mark"><Sparkles size={18} /></div>
              <div>
                <h3 id="tw-upgrade-title">Trophy levels and evolution</h3>
                <p>Every team trophy earns 10 XP after a loss or 30 after a win. Its own knockouts add 5 XP each; its base hits add 10 XP each.</p>
              </div>
            </div>
            <p className="tw-upgrade-rule">{TROPHY_WARS_UPGRADE_COIN_COST.toLocaleString()} coins and one chosen copy create a new public trophy at each 10-level milestone. You receive one copy, and its level and XP carry over.</p>
            <div className="tw-upgrade-progress" aria-label="Progress for selected team trophies">
              {Array.from(new Set(roster.map((item) => item.trophy_id).filter(Boolean))).map((trophyId) => {
                const trophy = snapshot?.owned_trophies.find((entry) => entry.id === trophyId);
                if (!trophy) return null;
                const progress = snapshot?.trophy_progress.find((entry) => entry.trophy_id === trophyId);
                const xp = progress?.xp_total ?? 0;
                return <div className="tw-upgrade-progress-card" key={trophyId}>
                  <strong>{trophy.name}</strong>
                  <span>Level {trophyWarsLevel(xp)} · {trophyWarsXpWithinLevel(xp)}/100 XP to next level</span>
                </div>;
              })}
            </div>
            {upgradeCopies.length > 0 ? <>
              <label className="tw-field">
                <span>Trophy copy ready to evolve</span>
                <select value={upgradeSelection} disabled={Boolean(upgradeRequestId) || upgradeBusy}
                  onChange={(event) => {
                    setUpgradeSelection(event.target.value);
                    const copy = upgradeCopies.find((entry) => entry.key === event.target.value);
                    setUpgradeName(copy ? `${copy.name} Ascendant`.slice(0, 80) : '');
                    setUpgradePrompt('');
                    setUpgradeMessage('');
                  }}>
                  <option value="">Choose a leveled trophy</option>
                  {upgradeCopies.map((copy) => <option key={copy.key} value={copy.key}>
                    {copy.name} · {copy.form === 'normal' ? 'Normal' : copy.form === 'monochrome' ? 'Monochrome' : 'Invaluable'}
                    {' · Level '}{copy.level}{' · '}{copy.copies}{copy.copies === 1 ? ' copy' : ' copies'}
                  </option>)}
                </select>
              </label>
              {selectedUpgradeCopy && <div className="tw-upgrade-form">
                <div className="tw-upgrade-source">
                  {selectedUpgradeCopy.image_url && <img src={selectedUpgradeCopy.image_url} alt="" />}
                  <span><strong>{selectedUpgradeCopy.name}</strong><small>
                    {selectedUpgradeCopy.form === 'normal' ? 'Normal' : selectedUpgradeCopy.form === 'monochrome' ? 'Monochrome' : 'Invaluable'} copy · Level {selectedUpgradeCopy.level}
                  </small></span>
                </div>
                <label className="tw-field">
                  <span>New public trophy name</span>
                  <input value={upgradeName} maxLength={80} disabled={Boolean(upgradeRequestId) || upgradeBusy}
                    onChange={(event) => setUpgradeName(event.target.value)} placeholder="Name the evolved trophy" />
                </label>
                <label className="tw-field">
                  <span>Custom artwork direction</span>
                  <textarea value={upgradePrompt} maxLength={500} minLength={8} rows={3}
                    disabled={Boolean(upgradeRequestId) || upgradeBusy}
                    onChange={(event) => setUpgradePrompt(event.target.value)}
                    placeholder="Describe the visual changes for this trophy's evolved form." />
                  <small>{upgradePrompt.length}/500 characters</small>
                </label>
                <p className="tw-upgrade-warning">The selected copy is consumed only after artwork succeeds and the new trophy is saved. If generation fails, your copy and coins remain safe so you can retry.</p>
                {upgradeMessage && <p className="tw-upgrade-message" role="status">{upgradeMessage}</p>}
                <div className="tw-upgrade-actions">
                  <button type="button" className="tw-button tw-button-primary" onClick={() => void submitTrophyUpgrade()}
                    disabled={upgradeBusy || !upgradeName.trim() || upgradePrompt.trim().length < 8}>
                    <Sparkles size={16} />{upgradeBusy ? 'Generating artwork…' : upgradeRequestId ? 'Retry evolution' : 'Evolve public trophy · 5,000 coins'}
                  </button>
                  {upgradeRequestId && <button type="button" className="tw-button" onClick={() => void cancelPendingTrophyUpgrade()} disabled={upgradeBusy}>
                    Cancel safely
                  </button>}
                </div>
              </div>}
            </> : <p className="tw-upgrade-empty">Your owned trophies will appear here when they reach their next 10-level evolution milestone.</p>}
            <TrophyWarsEvolutionAftercare notify={notify} onChanged={() => void load()} />
          </section>

          <div className="tw-roster">
            {roster.map((item, index) => {
              const currentKey = item.trophy_id ? stockKey(item.trophy_id, item.form) : '';
              const selectedTrophy = snapshot?.owned_trophies.find((trophy) => trophy.id === item.trophy_id);
              const image = selectedTrophy?.image_url;
              const trophyName = selectedTrophy?.name ?? 'Trophy';
              const xpTotal = snapshot?.trophy_progress.find((entry) => entry.trophy_id === item.trophy_id)?.xp_total ?? 0;
              const countClass = roster.filter((slot) => slot.class === item.class).length;
              return <article className="tw-roster-slot" key={index} data-testid={`row-trophy-wars-slot-${index + 1}`}>
                <span className="tw-slot-number">{String(index + 1).padStart(2, '0')}</span>
                {image
                  ? <button
                    type="button"
                    className="tw-slot-image"
                    onClick={() => setTrophyArtPreview({ imageUrl: image, name: trophyName })}
                    aria-label={`Enlarge ${trophyName} trophy artwork`}
                  >
                    <img src={image} alt="" />
                  </button>
                  : <div className="tw-slot-image"><Trophy size={19} /></div>}
                <label className="tw-field tw-trophy-choice"><span>Trophy</span>
                  <select value={item.trophy_id ? `${item.trophy_id}:${item.form}` : ''} onChange={(event) => {
                    const [trophy_id = '', formValue = 'standard'] = event.target.value.split(':');
                    const form = formValue as TrophyWarsForm;
                    setRoster((current) => current.map((entry, currentIndex) => currentIndex === index ? { ...entry, trophy_id, form } : entry));
                  }} data-testid={`select-trophy-wars-trophy-${index + 1}`}>
                    <option value="">Choose a trophy</option>
                    {sortedChoices.map((choice) => <option key={`${choice.trophy_id}:${choice.form}`} value={`${choice.trophy_id}:${choice.form}`}
                      disabled={remainingFormCount(choice, snapshot!, roster, index) <= 0 && choice.stockKey !== currentKey}>
                      {choice.label}{trophySort === 'wins'
                        ? ` · ${Math.min(20, snapshot!.trophy_progress.find((entry) => entry.trophy_id === choice.trophy_id)?.wins ?? 0)}/20 wins`
                        : ''}
                    </option>)}
                  </select>
                </label>
                <label className="tw-field tw-class-choice"><span>Class · max {TROPHY_WARS_CLASS_RULES[item.class].maxPerTeam} {coOpMode === 'solo' ? 'per team' : 'per player'}</span>
                  <select value={item.class} onChange={(event) => chooseClass(index, event.target.value as TrophyWarsClass)} data-testid={`select-trophy-wars-class-${index + 1}`}>
                    {CLASS_OPTIONS.map((className) => {
                      const max = TROPHY_WARS_CLASS_RULES[className].maxPerTeam;
                      const usedElsewhere = roster.filter((entry, currentIndex) => currentIndex !== index && entry.class === className).length;
                      return <option key={className} value={className} disabled={usedElsewhere >= max}>
                        {TROPHY_WARS_CLASS_RULES[className].label} · {className === 'defender' ? '2 hits' : `${TROPHY_WARS_CLASS_RULES[className].movement} move`}
                      </option>;
                    })}
                  </select>
                  <small>{countClass}/{TROPHY_WARS_CLASS_RULES[item.class].maxPerTeam} assigned</small>
                  {item.trophy_id && <TrophyXpProgressBar trophyName={trophyName} xpTotal={xpTotal} />}
                </label>
              </article>;
            })}
          </div>

          <div className={`tw-roster-validation ${validRoster ? 'is-valid' : ''}`} role="status">
            {validRoster ? <><Check size={16} />Your team is ready.</> : <><Info size={16} />{rosterStatus}</>}
          </div>
          <div className="tw-builder-footer">
            <span>{coOpMode === 'solo'
              ? 'All six trophies start in base and deploy one at a time · one per landing spot · 60-second turns'
              : 'Each player controls three trophies · deploy one at a time · one move per teammate each turn · 60-second turns'}</span>
          </div>

          <details className="tw-class-guide">
            <summary><Info size={15} />Class rules and spinner odds</summary>
            <div className="tw-class-grid">
              {CLASS_OPTIONS.map((className) => {
                const rules = TROPHY_WARS_CLASS_RULES[className];
                return <article key={className}>
                  <strong>{rules.label}</strong>
                  <span>{rules.movement} move · {rules.hits} {rules.hits === 1 ? 'hit' : 'hits'} · max {rules.maxPerTeam}</span>
                  <small>Hit {rules.spinner.hit}% · Protect {rules.spinner.protect}% · Miss {rules.spinner.miss}% · Counter {rules.spinner.counter}%</small>
                </article>;
              })}
            </div>
            <p>For that action only, an attacker shifts 5% from Miss to Hit, and a defending trophy shifts 5% from Hit to Protect. These adjustments reset after the action and never stack. Exploders deal one automatic hit to each adjacent fighter, with no spinner. Rangers can attack from two spaces; the target cannot spin back at that distance.</p>
          </details>
          </fieldset>
        </section>
      )}

      {inviteOpen && <div className="tw-invite-overlay" role="presentation" onMouseDown={(event) => {
        if (event.target === event.currentTarget) setInviteOpen(false);
      }}>
        <section className="tw-invite-dialog" role="dialog" aria-modal="true" aria-labelledby="tw-invite-title">
          <header><div><div className="eyebrow">Trophy Wars · co-op</div><h2 id="tw-invite-title">Invite a friend</h2></div>
            <button type="button" className="btn secondary tw-close" onClick={() => setInviteOpen(false)} aria-label="Back to Trophy Wars"><ArrowLeft size={15} />Back</button>
          </header>
          <p>Choose one accepted friend. They’ll receive an Inbox invitation and join your six-trophy team.</p>
          {friendsLoading && <div className="loading-shimmer" style={{ height: 46 }} aria-label="Loading friends" />}
          {!friendsLoading && friends.length === 0 && <p className="tw-invite-empty">You don’t have any accepted friends to invite yet.</p>}
          {!friendsLoading && friends.length > 0 && <div className="tw-friend-list">
            {friends.map((friend) => <label key={friend.user_id} className="tw-friend-option">
              <input type="radio" name="trophy-wars-friend" checked={selectedFriendId === friend.user_id}
                onChange={() => setSelectedFriendId(friend.user_id)} disabled={inviteBusy} />
              <span><strong>{friend.username}</strong><small>Level {friend.level}</small></span>
            </label>)}
          </div>}
          <div className="tw-invite-actions">
            <button type="button" className="tw-button tw-button-primary" onClick={() => void sendFriendInvite()}
              disabled={friendsLoading || inviteBusy || !selectedFriendId}>
              <UserPlus size={15} />{inviteBusy ? 'Sending…' : 'Send Inbox invite'}
            </button>
            <button type="button" className="tw-button" onClick={() => setInviteOpen(false)}><ArrowLeft size={15} />Back</button>
          </div>
        </section>
      </div>}
      {trophyArtPreview && <TrophyArtPreviewDialog preview={trophyArtPreview} onClose={closeTrophyArtPreview} />}

      <section className="tw-rules tw-panel">
        <div className="tw-section-heading"><div><div className="eyebrow">Battle rules</div><h2>Win the field</h2></div><Shield size={19} /></div>
        <div className="tw-rules-grid">
          <div><Heart size={17} /><strong>Three base hits</strong><span>Move to the far row and land three attacks on the opposing base.</span></div>
          <div><Swords size={17} /><strong>Clear the team</strong><span>Knock out all six enemy trophies to win immediately.</span></div>
              <div><Sparkles size={17} /><strong>Power-ups</strong><span>Each trophy can collect one boost. Finish forms start with +10% hit chance. Attack and defense each apply one temporary 5% spinner shift; they reset after the action and do not stack.</span></div>
          <div><Info size={17} /><strong>Forest Grizzly</strong><span>May appear on turns 2–10, then moves toward the closest trophy and attacks at 40% hit / 60% miss. Defeating it grants +10% hit chance.</span></div>
          <div><img className="tw-gem-icon" src={trophyWarsGemArt} alt="" aria-hidden="true" draggable="false" /><strong>Earn gems</strong><span>Wins and losses award gems for the upcoming Trophy Wars shop.</span></div>
        </div>
      </section>

      <section className="tw-leaderboard tw-panel">
        <div className="tw-section-heading">
          <div><div className="eyebrow">Week of {snapshot?.week_start ?? '—'}</div><h2>Weekly standings</h2></div>
          <span className="tw-weekly-icon"><Trophy size={18} /></span>
        </div>
        {snapshot?.leaderboard.length ? <div className="tw-rank-list">
          {snapshot.leaderboard.slice(0, 10).map((entry) => <div key={entry.user_id} className="tw-rank-row">
            <span className="tw-rank-number">{entry.position}</span><strong>{entry.username}</strong>
            <span>{entry.wins} wins</span><b>{entry.score.toLocaleString()} pts</b>
          </div>)}
        </div> : <p className="tw-copy">The weekly board is open. Finish a match to post the first score.</p>}
      </section>

    </div>
    </MinigameMonthlyLeagueProvider>
  );
}

export default TrophyWarsPage;
