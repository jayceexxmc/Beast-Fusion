import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowUp, Flag, Heart, Maximize2, Minimize2, Shield, Sparkles, Swords, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import exploderExplosionArt from '@assets/explosion-9370824_1280_1793124050541.png';
import {
  TROPHY_WARS_CLASS_RULES,
  trophyWarsAvailablePowerUpsByNode,
  trophyWarsAttacksUsed,
  trophyWarsSpinnerChances,
  type TrophyWarsBoardViewProps,
  type TrophyWarsPiece,
  type TrophyWarsPowerUp,
  type TrophyWarsPowerUpType,
} from '@/lib/trophy-wars-engine';
import { TROPHY_WARS_PLAYER_OUTLINES, trophyWarsPlayerOutlinesByPieceId, type TrophyWarsPlayerOutline } from '@/lib/trophy-wars-colors';
import { TROPHY_WARS_MAP_ART } from '@/lib/trophy-wars-maps';
import { trophyWarsFullscreenViewportSize } from '@/lib/trophy-wars-fullscreen';
import { trophyWarsAnimationTiming } from '@/lib/trophy-wars-animation-timing';
import { lockPageScroll } from '@/lib/page-scroll-lock';
import { trophyWarsKnockoutRevealActors, type TrophyWarsKnockoutRevealActor } from '@/lib/trophy-wars-knockout-reveal';
import northBaseArt from '@/assets/trophy-wars-north-base.webp';
import southBaseArt from '@/assets/trophy-wars-south-base.webp';
import './trophy-wars-board.css';

const powerUpLabels: Record<TrophyWarsPowerUpType, string> = {
  extra_hit: 'Extra hit',
  extra_movement: 'Extra movement',
  hit_chance: 'Hit chance',
  counter_chance: 'Counter chance',
  base_health: 'Base health',
  trophy_health: 'Trophy health',
};

const powerUpMarks: Record<TrophyWarsPowerUpType, string> = {
  extra_hit: 'HIT',
  extra_movement: 'MOVE',
  hit_chance: 'AIM',
  counter_chance: 'GUARD',
  base_health: 'BASE',
  trophy_health: 'VITAL',
};
const powerUpDetails: Record<TrophyWarsPowerUpType, string> = {
  extra_hit: 'Adds 1 damage to successful attacks by the trophy that collects it.',
  extra_movement: 'Lets the trophy move one additional space per move action.',
  hit_chance: 'Adds 10% hit chance, up to a maximum +20% bonus.',
  counter_chance: 'Adds 10% counter chance.',
  base_health: 'Adds 1 health to the collecting player’s base.',
  trophy_health: 'Adds 1 maximum hit point to the trophy that collects it.',
};
type BotAttackFeedback = {
  eventId: string;
  attackerId: string;
  targetId: string;
  targetNodeId: string;
  message: string;
  didDamage: boolean;
};

function EnemyTrophyInspection({
  piece,
  canAttack,
  onClose,
  onAttack,
}: {
  piece: TrophyWarsPiece;
  canAttack: boolean;
  onClose: () => void;
  onAttack: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const odds = trophyWarsSpinnerChances(piece);
  const classRules = TROPHY_WARS_CLASS_RULES[piece.class];
  const formName = piece.form === 'standard' ? 'Standard' : piece.form[0]!.toUpperCase() + piece.form.slice(1);
  const buffs: string[] = [];
  const currentHitBonus = Math.min(20, Math.max(
    0,
    piece.hit_bonus,
    piece.form === 'invaluable' || piece.form === 'monochrome' || piece.form === 'gold' ? 10 : 0,
  ));
  if (currentHitBonus > 0) buffs.push(`+${currentHitBonus}% hit from form and knockout bonuses`);
  if (piece.counter_bonus > 0) buffs.push(`+${piece.counter_bonus}% counter`);
  if (piece.damage_bonus > 0) buffs.push(`+${piece.damage_bonus} damage`);
  if (piece.movement_bonus > 0) buffs.push(`+${piece.movement_bonus} movement`);
  const extraHealth = Math.max(0, piece.max_hp - classRules.hits);
  if (extraHealth > 0) buffs.push(`+${extraHealth} maximum hit point${extraHealth === 1 ? '' : 's'}`);

  useEffect(() => {
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [piece.id]);

  return (
    <div
      className="trophy-wars-inspect-cover"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      data-testid="dialog-trophy-wars-enemy-details"
    >
      <section className="trophy-wars-inspect-dialog" role="dialog" aria-modal="true" aria-labelledby="tw-inspect-title">
        <header>
          {piece.image_url
            ? <img src={piece.image_url} alt="" />
            : <span className="trophy-wars-inspect-fallback">{piece.trophy_name.slice(0, 1).toUpperCase()}</span>}
          <div>
            <span className="trophy-wars-inspect-kicker">{classRules.label} · {formName}</span>
            <h2 id="tw-inspect-title">{piece.trophy_name}</h2>
            <p>{piece.hp}/{piece.max_hp} hits remaining{piece.knockouts > 0 ? ` · ${piece.knockouts} knockout${piece.knockouts === 1 ? '' : 's'}` : ''}</p>
          </div>
          <button ref={closeButton} className="btn secondary trophy-wars-inspect-close" type="button" onClick={onClose} aria-label="Back to board">
            <ArrowLeft size={15} />Back
          </button>
        </header>
        <section className="trophy-wars-inspect-odds" aria-label="Current spinner odds">
          {([
            ['Hit', odds.hit],
            ['Miss', odds.miss],
            ['Protect', odds.protect],
            ['Counter', odds.counter],
          ] as const).map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value}%</strong>
            </div>
          ))}
        </section>
        <section className="trophy-wars-inspect-buffs">
          <h3>Power-ups &amp; buffs</h3>
          {buffs.length > 0
            ? <ul>{buffs.map((buff) => <li key={buff}>{buff}</li>)}</ul>
            : <p>No active power-ups or buffs.</p>}
        </section>
        {canAttack
          ? <button className="trophy-wars-inspect-attack" type="button" onClick={onAttack}>
              <Swords size={16} /> Attack this trophy
            </button>
          : <p className="trophy-wars-inspect-hint">Select one of your trophies in range to attack. You can inspect opponents at any time.</p>}
      </section>
    </div>
  );
}

type BoardCenterAnnouncement = {
  id: string;
  text: string;
  parts?: Array<{ text: string; pieceId?: string }>;
  playerActions?: Array<{ label: string; text: string }>;
  tone: 'event' | 'movement' | 'turn' | 'danger' | 'victory' | 'defeat';
  durationMs?: number;
};

type ExploderRevealActor = {
  id: string;
  nodeId: string;
  name: string;
  imageUrl?: string | null;
  side?: TrophyWarsBoardViewProps['mySide'];
  knockedOut: boolean;
};

type ExploderReveal = {
  eventKey: string;
  actors: ExploderRevealActor[];
  heldForAnimation: boolean;
};

type KnockoutReveal = {
  eventKey: string;
  actors: TrophyWarsKnockoutRevealActor[];
  heldForAnimation: boolean;
};

function renderColorizedAnnouncementText(
  text: string,
  pieces: TrophyWarsPiece[],
  outlines: Map<string, TrophyWarsPlayerOutline>,
): ReactNode {
  const namedPieces = [...new Map(
    pieces
      .filter((piece) => piece.trophy_name.trim())
      .sort((a, b) => b.trophy_name.length - a.trophy_name.length)
      .map((piece) => [piece.trophy_name.toLocaleLowerCase(), piece]),
  ).values()];
  if (namedPieces.length === 0) return text;

  const escapedNames = namedPieces.map((piece) =>
    piece.trophy_name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  const namePattern = new RegExp(`(${escapedNames.join('|')})`, 'giu');
  return text.split(namePattern).map((segment, index) => {
    const piece = namedPieces.find((candidate) =>
      candidate.trophy_name.toLocaleLowerCase() === segment.toLocaleLowerCase(),
    );
    const outline = piece ? outlines.get(piece.id) : undefined;
    return piece && outline
      ? <span
          key={`${piece.id}:${index}`}
          className="trophy-wars-callout-player-name"
          style={{ color: outline.color, textShadow: `0 0 9px ${outline.glow}` }}
        >{segment}</span>
      : segment;
  });
}

function isBotControlledPiece(piece: TrophyWarsPiece, state: TrophyWarsBoardViewProps['state'], mySide: TrophyWarsBoardViewProps['mySide']) {
  const ownedByBotTeammate = state.co_op_status === 'bot'
    && Boolean(piece.owner_user_id)
    && (piece.owner_user_id === state.co_op_bot_user_id || piece.owner_user_id === state.co_op_left_user_id);
  return piece.side !== mySide || ownedByBotTeammate;
}

function useTurnClock(deadline: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  const target = deadline ? Date.parse(deadline) : Number.NaN;
  if (!Number.isFinite(target)) return null;
  const seconds = Math.max(0, Math.ceil((target - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function PowerUpInspection({ powerup, onClose }: { powerup: TrophyWarsPowerUp; onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [powerup.id]);

  return (
    <div
      className="trophy-wars-inspect-cover"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      data-testid={`dialog-trophy-wars-powerup-${powerup.id}`}
    >
      <section className="trophy-wars-inspect-dialog trophy-wars-powerup-dialog" role="dialog" aria-modal="true" aria-labelledby="tw-powerup-title">
        <header>
          <span className="trophy-wars-powerup-dialog-icon" aria-hidden="true"><Sparkles size={25} /></span>
          <div>
            <span className="trophy-wars-inspect-kicker">MAP POWER-UP</span>
            <h2 id="tw-powerup-title">{powerUpLabels[powerup.type]}</h2>
            <p>{powerUpDetails[powerup.type]}</p>
          </div>
          <button ref={closeButton} className="btn secondary trophy-wars-inspect-close" type="button" onClick={onClose} aria-label="Back to board">
            <ArrowLeft size={15} />Back
          </button>
        </header>
        <p className="trophy-wars-powerup-dialog-hint">Move a trophy onto this glowing spot to collect its effect.</p>
        <button className="trophy-wars-powerup-dialog-done" type="button" onClick={onClose}>Got it</button>
      </section>
    </div>
  );
}

function PieceToken({
  piece,
  selected,
  dragging,
  support,
  attackTarget,
  poweredUp = false,
  outline,
  draggable,
  onSelect,
  onDragStart,
  onDragEnd,
}: {
  piece: TrophyWarsPiece;
  selected: boolean;
  dragging: boolean;
  support: boolean;
  attackTarget: boolean;
  poweredUp?: boolean;
  outline: TrophyWarsPlayerOutline;
  draggable: boolean;
  onSelect: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const formName = piece.form === 'standard' ? 'Standard' : piece.form[0]!.toUpperCase() + piece.form.slice(1);
  const className = TROPHY_WARS_CLASS_RULES[piece.class].label;
  const health = Math.max(0, Math.min(piece.hp, piece.max_hp));
  const hitsText = `${health} of ${piece.max_hp} hits remaining`;

  return (
    <button
      type="button"
      className={`trophy-wars-piece ${piece.side} ${selected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''} ${support ? 'is-support' : ''} ${attackTarget ? 'is-attack-target' : ''}`}
      onClick={onSelect}
      style={{
        '--trophy-player-outline': outline.color,
        '--trophy-player-glow': outline.glow,
      } as CSSProperties}
      data-owner-color={outline.name}
      data-trophy-form={piece.form}
      aria-label={`${piece.trophy_name}, ${piece.side} side, ${className}, ${formName}, ${hitsText}, ${outline.name} outline${selected ? ', selected' : ''}${attackTarget ? ', attack target' : ''}${poweredUp ? ', power-up active' : ''}`}
      aria-pressed={selected}
      title={`${piece.trophy_name} · ${className} · ${formName} · ${hitsText}`}
      draggable={draggable}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', piece.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      data-testid={`piece-trophy-wars-${piece.id}`}
    >
      <span className="trophy-wars-piece-art">
        {piece.image_url
          ? <img src={piece.image_url} alt="" draggable="false" />
          : <span className="trophy-wars-piece-fallback" aria-hidden="true">{piece.trophy_name.slice(0, 1).toUpperCase()}</span>}
      </span>
      {poweredUp && <span className="trophy-wars-powered-arrow" aria-hidden="true" title="Power-up active"><ArrowUp size={10} strokeWidth={3.5} /></span>}
      <span className="trophy-wars-piece-hits" aria-label={hitsText}>{health}<span aria-hidden="true">/{piece.max_hp}</span></span>
      <span className="trophy-wars-piece-caption">
        <span>{className}</span>
        <span>{formName}</span>
      </span>
      {attackTarget && <span className="trophy-wars-target-mark" aria-hidden="true"><Swords size={12} /></span>}
    </button>
  );
}

export function TrophyWarsBoard({
  state,
  inspectionPiece,
  canAttackInspection = false,
  onCloseInspection,
  onAttackInspection,
  matchId,
  centerAnnouncement,
  pauseCenterAnnouncement = false,
  skipBattleAnimations = false,
  mySide,
  selectedPieceId,
  supportPieceId,
  validMoveNodeIds,
  validAttackPieceIds,
  validBearAttack,
  onSelectPiece,
  onSelectBear,
  onSelectNode,
  onDropPiece,
  fullscreenActions,
  autoFullscreenOnActive = false,
  onBotAnimationChange,
  attackAnimationActive = false,
}: TrophyWarsBoardViewProps & {
  matchId: string;
  centerAnnouncement?: BoardCenterAnnouncement | null;
  pauseCenterAnnouncement?: boolean;
  fullscreenActions?: ReactNode;
  autoFullscreenOnActive?: boolean;
  onBotAnimationChange?: (animating: boolean) => void;
  attackAnimationActive?: boolean;
}) {
  const [draggingPieceId, setDraggingPieceId] = useState<string | null>(null);
  const [turnNotice, setTurnNotice] = useState<string | null>(null);
  const [actionMoveNotice, setActionMoveNotice] = useState<BoardCenterAnnouncement | null>(null);
  const [centerBoardNotice, setCenterBoardNotice] = useState<BoardCenterAnnouncement | null>(null);
  const [botDeploymentDelays, setBotDeploymentDelays] = useState<Map<string, number>>(() => new Map());
  const [exploderReveal, setExploderReveal] = useState<ExploderReveal | null>(null);
  const [knockoutReveal, setKnockoutReveal] = useState<KnockoutReveal | null>(null);
  const [selectedPowerUp, setSelectedPowerUp] = useState<TrophyWarsPowerUp | null>(null);
  const [fullscreenFallback, setFullscreenFallback] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoFullscreenDismissedMatchId, setAutoFullscreenDismissedMatchId] = useState<string | null>(null);
  const appFullscreen = fullscreenFallback || (autoFullscreenOnActive && autoFullscreenDismissedMatchId !== matchId);
  const reducedMotion = typeof document !== 'undefined' && document.documentElement.dataset.motionEffects === 'reduced';
  const animationTiming = trophyWarsAnimationTiming(reducedMotion);
  const [botAnimating, setBotAnimating] = useState(false);
  const [botAttackFeedback, setBotAttackFeedback] = useState<BotAttackFeedback | null>(null);
  const surfaceRef = useRef<HTMLElement | null>(null);
  const suppressNodeClick = useRef<string | null>(null);
  const previousTurnKey = useRef<string | null>(null);
  const previousAnnouncementId = useRef<string | null>(null);
  const announcementInitialized = useRef(false);
  const centerBoardNoticeQueue = useRef<BoardCenterAnnouncement[]>([]);
  const activeCenterBoardNotice = useRef<BoardCenterAnnouncement | null>(null);
  const seenCenterBoardNoticeIds = useRef(new Set<string>());
  const centerAnnouncementPaused = useRef(pauseCenterAnnouncement);
  centerAnnouncementPaused.current = pauseCenterAnnouncement;
  const turnNoticeTimer = useRef<number | null>(null);
  const botAnimationTimer = useRef<number | null>(null);
  const movementNoticeTimer = useRef<number | null>(null);
  const botDeploymentTimer = useRef<number | null>(null);
  const botAttackFeedbackTimers = useRef(new Set<number>());
  const seenBotAttackEvents = useRef(new Set<string>());
  const previousMatchId = useRef(matchId);
  const botMovementFinishesAt = useRef(0);
  const previousPieceNodes = useRef<Map<string, string | null> | null>(null);
  const previousExploderSnapshot = useRef<TrophyWarsBoardViewProps['state'] | null>(null);
  const exploderRevealTimer = useRef<number | null>(null);
  const knockoutRevealTimer = useRef<number | null>(null);
  const botAnimationCallback = useRef(onBotAnimationChange);
  botAnimationCallback.current = onBotAnimationChange;
  const clock = useTurnClock(state.turn_expires_at);
  const mapArt = TROPHY_WARS_MAP_ART[state.map_id ?? 'ridgeback'] ?? TROPHY_WARS_MAP_ART.ridgeback!;
  const mapName = state.map_name ?? mapArt.name;
  const nodeById = new Map(state.nodes.map((node) => [node.id, node]));
  const piecesAtNode = new Map(state.pieces.filter((piece) => piece.node_id && piece.hp > 0).map((piece) => [piece.node_id!, piece]));
  const poweredUpPieceIds = new Set(state.powerups
    .filter((powerup) => powerup.collected_by && powerup.type !== 'base_health')
    .map((powerup) => powerup.collected_by!));
  const outlineByPieceId = trophyWarsPlayerOutlinesByPieceId(state.pieces);
  const northReserve = state.pieces.filter((piece) => piece.side === 'north' && piece.node_id === null && piece.hp > 0);
  const southReserve = state.pieces.filter((piece) => piece.side === 'south' && piece.node_id === null && piece.hp > 0);
  const powerupsAtNode = trophyWarsAvailablePowerUpsByNode(state.powerups);
  const isFinished = state.winner !== null;
  const isWaiting = state.co_op_status === 'waiting';
  const myTurn = state.active_side === mySide && !isFinished && !isWaiting && !botAnimating;
  const reserveCount = state.pieces.filter((piece) => piece.side === mySide && piece.node_id === null && piece.hp > 0).length;
  const attacksRemaining = Math.max(0, 2 - trophyWarsAttacksUsed(state));
  const movesRemaining = Math.max(0, 2 - state.moves_used);
  const activeLabel = isWaiting ? 'Waiting for teammate' : botAnimating ? 'Opponent is moving' : state.active_side === mySide ? 'Your move' : 'Opponent turn';

  useLayoutEffect(() => {
    const previous = previousExploderSnapshot.current;
    previousExploderSnapshot.current = state;

    if (skipBattleAnimations) {
      if (exploderRevealTimer.current !== null) window.clearTimeout(exploderRevealTimer.current);
      exploderRevealTimer.current = null;
      if (knockoutRevealTimer.current !== null) window.clearTimeout(knockoutRevealTimer.current);
      knockoutRevealTimer.current = null;
      setExploderReveal(null);
      setKnockoutReveal(null);
      return;
    }
    if (!previous) return;

    const event = state.last_event;
    const newBotEvents = (state.bot_attack_events ?? []).some((botEvent) =>
      !(previous.bot_attack_events ?? []).some((previousEvent) => previousEvent.event_id === botEvent.event_id),
    );
    if (!event && !newBotEvents) return;
    const sameEvent = JSON.stringify(previous.last_event) === JSON.stringify(event);
    const repeatedAttack = sameEvent
      && previous.turn_number === state.turn_number
      && previous.active_side === state.active_side
      && trophyWarsAttacksUsed(state) > trophyWarsAttacksUsed(previous);
    if (sameEvent && !repeatedAttack && !newBotEvents) return;

    const explosionEvent = event?.attacker_outcome === 'explosion' || event?.target_outcome === 'explosion';
    const knockoutActors = trophyWarsKnockoutRevealActors(previous, state);
    if (!explosionEvent && knockoutActors.length > 0) {
      const eventKey = `${state.turn_number}:${state.active_side}:${trophyWarsAttacksUsed(state)}:${JSON.stringify(event)}:${(state.bot_attack_events ?? []).map((item) => item.event_id).join(',')}`;
      if (exploderRevealTimer.current !== null) window.clearTimeout(exploderRevealTimer.current);
      exploderRevealTimer.current = null;
      if (knockoutRevealTimer.current !== null) window.clearTimeout(knockoutRevealTimer.current);
      knockoutRevealTimer.current = null;
      setExploderReveal(null);
      setKnockoutReveal({ eventKey, actors: knockoutActors, heldForAnimation: attackAnimationActive });
      if (!attackAnimationActive) {
        knockoutRevealTimer.current = window.setTimeout(() => {
          knockoutRevealTimer.current = null;
          setKnockoutReveal((current) => current?.eventKey === eventKey ? null : current);
        }, animationTiming.exploderRevealMs);
      }
      return;
    }
    if (knockoutRevealTimer.current !== null) window.clearTimeout(knockoutRevealTimer.current);
    knockoutRevealTimer.current = null;
    setKnockoutReveal(null);

    if (!event || !explosionEvent) return;

    const actors: ExploderRevealActor[] = [];
    const actorIds = new Set(
      [event.attacker_id, event.target_id]
        .filter((id): id is string => typeof id === 'string' && id !== 'forest_bear'),
    );
    for (const id of actorIds) {
      const previousPiece = previous.pieces.find((piece) => piece.id === id);
      if (!previousPiece?.node_id) continue;
      const currentPiece = state.pieces.find((piece) => piece.id === id);
      actors.push({
        id,
        nodeId: previousPiece.node_id,
        name: previousPiece.trophy_name,
        imageUrl: previousPiece.image_url,
        side: previousPiece.side,
        knockedOut: !currentPiece || currentPiece.hp <= 0 || !currentPiece.node_id,
      });
    }

    const bearsInvolved = event.kind === 'trophy_attacks_forest_bear' || event.target_id === 'forest_bear';
    const previousBear = previous.forest_bear;
    if (bearsInvolved && previousBear?.active && previousBear.node_id) {
      const currentBear = state.forest_bear;
      actors.push({
        id: 'forest_bear',
        nodeId: previousBear.node_id,
        name: previousBear.trophy_name || 'Grizzly Bear',
        imageUrl: previousBear.image_url,
        knockedOut: !currentBear?.active || currentBear.hp <= 0 || !currentBear.node_id,
      });
    }
    if (actors.length === 0) return;

    const eventKey = `${state.turn_number}:${state.active_side}:${trophyWarsAttacksUsed(state)}:${JSON.stringify(event)}`;
    if (exploderRevealTimer.current !== null) window.clearTimeout(exploderRevealTimer.current);
    setExploderReveal({ eventKey, actors, heldForAnimation: attackAnimationActive });
    if (!attackAnimationActive) {
      exploderRevealTimer.current = window.setTimeout(() => {
        exploderRevealTimer.current = null;
        setExploderReveal((current) => current?.eventKey === eventKey ? null : current);
      }, animationTiming.exploderRevealMs);
    }
  }, [animationTiming.exploderRevealMs, attackAnimationActive, skipBattleAnimations, state]);

  useEffect(() => {
    if (!exploderReveal) return;
    if (attackAnimationActive) {
      if (exploderRevealTimer.current !== null) window.clearTimeout(exploderRevealTimer.current);
      exploderRevealTimer.current = null;
      if (!exploderReveal.heldForAnimation) {
        setExploderReveal((current) => current?.eventKey === exploderReveal.eventKey
          ? { ...current, heldForAnimation: true }
          : current);
      }
      return;
    }
    if (exploderReveal.heldForAnimation) {
      if (exploderRevealTimer.current !== null) window.clearTimeout(exploderRevealTimer.current);
      const eventKey = exploderReveal.eventKey;
      setExploderReveal((current) => current?.eventKey === eventKey
        ? { ...current, heldForAnimation: false }
        : current);
      exploderRevealTimer.current = window.setTimeout(() => {
        exploderRevealTimer.current = null;
        setExploderReveal((current) => current?.eventKey === eventKey ? null : current);
      }, animationTiming.exploderRevealMs);
    }
  }, [animationTiming.exploderRevealMs, attackAnimationActive, exploderReveal]);

  useEffect(() => {
    if (!knockoutReveal) return;
    if (attackAnimationActive) {
      if (knockoutRevealTimer.current !== null) window.clearTimeout(knockoutRevealTimer.current);
      knockoutRevealTimer.current = null;
      if (!knockoutReveal.heldForAnimation) {
        setKnockoutReveal((current) => current?.eventKey === knockoutReveal.eventKey
          ? { ...current, heldForAnimation: true }
          : current);
      }
      return;
    }
    if (knockoutReveal.heldForAnimation) {
      if (knockoutRevealTimer.current !== null) window.clearTimeout(knockoutRevealTimer.current);
      knockoutRevealTimer.current = null;
      setKnockoutReveal((current) => current?.eventKey === knockoutReveal.eventKey ? null : current);
    }
  }, [attackAnimationActive, knockoutReveal]);

  const enqueueCenterAnnouncement = useCallback((notice: BoardCenterAnnouncement) => {
    if (seenCenterBoardNoticeIds.current.has(notice.id)) return;
    seenCenterBoardNoticeIds.current.add(notice.id);
    if (seenCenterBoardNoticeIds.current.size > 160) {
      const oldest = seenCenterBoardNoticeIds.current.values().next().value;
      if (oldest) seenCenterBoardNoticeIds.current.delete(oldest);
    }

    if (notice.tone === 'movement') {
      setActionMoveNotice(notice);
      if (movementNoticeTimer.current !== null) window.clearTimeout(movementNoticeTimer.current);
      movementNoticeTimer.current = window.setTimeout(() => {
        movementNoticeTimer.current = null;
        setActionMoveNotice((current) => current?.id === notice.id ? null : current);
      }, notice.durationMs ?? 2800);
      return;
    }

    if (notice.tone === 'turn') {
      centerBoardNoticeQueue.current = centerBoardNoticeQueue.current.filter((queued) => queued.tone !== 'turn');
      if (activeCenterBoardNotice.current?.tone === 'turn') {
        activeCenterBoardNotice.current = notice;
        setCenterBoardNotice(notice);
        return;
      }
    }

    if (notice.tone === 'victory' || notice.tone === 'defeat') {
      centerBoardNoticeQueue.current = [];
      activeCenterBoardNotice.current = notice;
      setCenterBoardNotice(notice);
      return;
    }

    if (activeCenterBoardNotice.current || centerAnnouncementPaused.current) {
      centerBoardNoticeQueue.current.push(notice);
      return;
    }
    activeCenterBoardNotice.current = notice;
    setCenterBoardNotice(notice);
  }, []);

  useEffect(() => {
    if (!centerAnnouncement) {
      previousAnnouncementId.current = null;
      announcementInitialized.current = true;
      return;
    }
    if (!announcementInitialized.current) {
      announcementInitialized.current = true;
      previousAnnouncementId.current = centerAnnouncement.id;
      if (centerAnnouncement.tone === 'victory' || centerAnnouncement.tone === 'defeat') {
        enqueueCenterAnnouncement(centerAnnouncement);
      }
      return;
    }
    if (previousAnnouncementId.current === centerAnnouncement.id) return;
    previousAnnouncementId.current = centerAnnouncement.id;
    enqueueCenterAnnouncement(centerAnnouncement);
  }, [
    centerAnnouncement?.durationMs,
    centerAnnouncement?.id,
    centerAnnouncement?.text,
    centerAnnouncement?.tone,
    enqueueCenterAnnouncement,
  ]);

  useLayoutEffect(() => {
    if (!pauseCenterAnnouncement || centerBoardNotice?.tone !== 'turn') return;
    const activeNotice = activeCenterBoardNotice.current;
    if (activeNotice?.id !== centerBoardNotice.id) return;

    activeCenterBoardNotice.current = null;
    centerBoardNoticeQueue.current = [
      activeNotice,
      ...centerBoardNoticeQueue.current.filter((queued) => queued.id !== activeNotice.id),
    ];
    setCenterBoardNotice(null);
  }, [centerBoardNotice, pauseCenterAnnouncement]);

  useEffect(() => {
    if (pauseCenterAnnouncement) return;
    if (!centerBoardNotice) {
      if (activeCenterBoardNotice.current) return;
      const nextNotice = centerBoardNoticeQueue.current.shift() ?? null;
      if (nextNotice) {
        activeCenterBoardNotice.current = nextNotice;
        setCenterBoardNotice(nextNotice);
      } else {
        activeCenterBoardNotice.current = null;
      }
      return;
    }

    const timer = window.setTimeout(() => {
      if (activeCenterBoardNotice.current?.id !== centerBoardNotice.id) return;
      const nextNotice = centerBoardNoticeQueue.current.shift() ?? null;
      activeCenterBoardNotice.current = nextNotice;
      setCenterBoardNotice(nextNotice);
    }, centerBoardNotice.durationMs ?? 3000);
    return () => window.clearTimeout(timer);
  }, [centerBoardNotice, pauseCenterAnnouncement]);

  useEffect(() => {
    const currentNodes = new Map(state.pieces.map((piece) => [piece.id, piece.node_id]));
    const previousNodes = previousPieceNodes.current;
    previousPieceNodes.current = currentNodes;
    const currentEvents = state.bot_attack_events ?? [];
    const matchChanged = previousMatchId.current !== matchId;
    previousMatchId.current = matchId;

    if (matchChanged || skipBattleAnimations) {
      currentEvents.forEach((event) => seenBotAttackEvents.current.add(event.event_id));
      botAttackFeedbackTimers.current.forEach((timer) => window.clearTimeout(timer));
      botAttackFeedbackTimers.current.clear();
      if (botAnimationTimer.current !== null) window.clearTimeout(botAnimationTimer.current);
      if (botDeploymentTimer.current !== null) window.clearTimeout(botDeploymentTimer.current);
      botAnimationTimer.current = null;
      botDeploymentTimer.current = null;
      botMovementFinishesAt.current = 0;
      setBotAttackFeedback(null);
      setBotDeploymentDelays(new Map());
      setBotAnimating(false);
      botAnimationCallback.current?.(false);
      seenBotAttackEvents.current.clear();
      currentEvents.forEach((event) => seenBotAttackEvents.current.add(event.event_id));
      return;
    }

    if (!previousNodes) {
      currentEvents.forEach((event) => seenBotAttackEvents.current.add(event.event_id));
      return;
    }

    const botMoved = state.pieces.some((piece) =>
      isBotControlledPiece(piece, state, mySide)
      && previousNodes.has(piece.id)
      && previousNodes.get(piece.id) !== piece.node_id);
    const deployedBotPieces = botMoved ? state.pieces.filter((piece) =>
      isBotControlledPiece(piece, state, mySide)
      && previousNodes.has(piece.id)
      && previousNodes.get(piece.id) === null
      && piece.node_id !== null) : [];

    const animationDuration = deployedBotPieces.length > 0
      ? Math.max(
          animationTiming.botMoveMs,
          animationTiming.botDeployMs + (deployedBotPieces.length - 1) * animationTiming.botDeployStaggerMs,
      )
      : animationTiming.botMoveMs;
    if (botMoved) {
      botMovementFinishesAt.current = Date.now() + animationDuration;
      if (botDeploymentTimer.current !== null) window.clearTimeout(botDeploymentTimer.current);
      setBotDeploymentDelays(new Map(
        deployedBotPieces.map((piece, index) => [piece.id, index * animationTiming.botDeployStaggerMs]),
      ));
      if (deployedBotPieces.length > 0) {
        const deploymentDuration = animationTiming.botDeployMs
          + (deployedBotPieces.length - 1) * animationTiming.botDeployStaggerMs;
        botDeploymentTimer.current = window.setTimeout(() => {
          botDeploymentTimer.current = null;
          setBotDeploymentDelays(new Map());
        }, deploymentDuration);
      }
    }

    const newBotEvents = currentEvents.filter((event) => !seenBotAttackEvents.current.has(event.event_id));
    currentEvents.forEach((event) => seenBotAttackEvents.current.add(event.event_id));
    const visualAttacks = newBotEvents.flatMap((event) => {
      if (event.kind === 'base_attack') return [];
      const attacker = state.pieces.find((piece) => piece.id === event.attacker_id);
      if (!attacker || !isBotControlledPiece(attacker, state, mySide)) return [];
      const target = event.target_id ? state.pieces.find((piece) => piece.id === event.target_id) : undefined;
      const targetNodeId = target?.node_id
        ?? previousNodes.get(event.target_id ?? '')
        ?? (event.target_id === 'forest_bear' ? state.forest_bear?.node_id : null);
      if (!event.target_id || !targetNodeId) return [];
      const targetDamage = Number(event.target_damage ?? event.damage ?? 0);
      const attackerDamage = Number(event.attacker_damage ?? 0);
      const targetName = target?.trophy_name ?? 'defending trophy';
      const damageMessage = [
        targetDamage > 0 ? `${targetName} −${targetDamage} HP${event.target_knocked_out ? ' · knocked out' : ''}` : '',
        attackerDamage > 0 ? `${attacker.trophy_name} −${attackerDamage} HP${event.attacker_knocked_out ? ' · knocked out' : ''}` : '',
      ].filter(Boolean).join(' · ');
      const missMessage = event.attacker_outcome === 'miss'
        ? 'Miss · no damage'
        : event.target_outcome === 'protect'
          ? 'Protected · no damage'
          : event.target_outcome === 'counter'
            ? 'Countered · no damage'
            : event.attacker_outcome === 'explosion'
              ? 'Exploder blast'
              : 'No damage';
      return [{
        eventId: event.event_id,
        attackerId: attacker.id,
        targetId: event.target_id,
        targetNodeId,
        message: damageMessage || missMessage,
        didDamage: targetDamage > 0 || attackerDamage > 0,
      }];
    });

    const movementWait = Math.max(0, botMovementFinishesAt.current - Date.now());
    visualAttacks.forEach((attack, index) => {
      const showTimer = window.setTimeout(() => {
        botAttackFeedbackTimers.current.delete(showTimer);
        setBotAttackFeedback(attack);
        const clearTimer = window.setTimeout(() => {
          botAttackFeedbackTimers.current.delete(clearTimer);
          setBotAttackFeedback((current) => current?.eventId === attack.eventId ? null : current);
        }, animationTiming.botAttackFeedbackDurationMs);
        botAttackFeedbackTimers.current.add(clearTimer);
      }, movementWait + index * animationTiming.botAttackFeedbackGapMs);
      botAttackFeedbackTimers.current.add(showTimer);
    });

    const attackSequenceDuration = visualAttacks.length > 0
      ? movementWait + (visualAttacks.length - 1) * animationTiming.botAttackFeedbackGapMs + animationTiming.botAttackFeedbackDurationMs
      : 0;
    const totalAnimationDuration = Math.max(botMoved ? animationDuration : 0, attackSequenceDuration);
    if (totalAnimationDuration <= 0) return;

    setBotAnimating(true);
    botAnimationCallback.current?.(true);
    if (botAnimationTimer.current !== null) window.clearTimeout(botAnimationTimer.current);
    botAnimationTimer.current = window.setTimeout(() => {
      botAnimationTimer.current = null;
      setBotAnimating(false);
      botAnimationCallback.current?.(false);
    }, totalAnimationDuration);
  }, [animationTiming.botAttackFeedbackDurationMs, animationTiming.botAttackFeedbackGapMs, animationTiming.botDeployMs, animationTiming.botDeployStaggerMs, animationTiming.botMoveMs, matchId, mySide, skipBattleAnimations, state.bot_attack_events, state.co_op_bot_user_id, state.co_op_left_user_id, state.co_op_status, state.forest_bear, state.pieces]);

  useEffect(() => () => {
    if (botAnimationTimer.current !== null) window.clearTimeout(botAnimationTimer.current);
    if (movementNoticeTimer.current !== null) window.clearTimeout(movementNoticeTimer.current);
    if (botDeploymentTimer.current !== null) window.clearTimeout(botDeploymentTimer.current);
    botAttackFeedbackTimers.current.forEach((timer) => window.clearTimeout(timer));
    botAttackFeedbackTimers.current.clear();
    if (exploderRevealTimer.current !== null) window.clearTimeout(exploderRevealTimer.current);
    if (knockoutRevealTimer.current !== null) window.clearTimeout(knockoutRevealTimer.current);
    botAnimationCallback.current?.(false);
  }, []);

  useEffect(() => {
    const currentTurnKey = `${matchId}:${state.turn_number}:${state.active_side}`;
    if (previousTurnKey.current === null) {
      previousTurnKey.current = currentTurnKey;
      return;
    }
    if (previousTurnKey.current === currentTurnKey) return;
    previousTurnKey.current = currentTurnKey;
    if (state.winner !== null || isWaiting) return;

    const activeTurnText = state.active_side === mySide ? 'Your turn' : 'Opponent turn';
    setTurnNotice(activeTurnText);
    enqueueCenterAnnouncement({
      id: `turn:${currentTurnKey}`,
      text: activeTurnText,
      tone: 'turn',
      durationMs: 900,
    });
    if (turnNoticeTimer.current !== null) window.clearTimeout(turnNoticeTimer.current);
    turnNoticeTimer.current = window.setTimeout(() => {
      setTurnNotice(null);
      turnNoticeTimer.current = null;
    }, 900);
  }, [enqueueCenterAnnouncement, isWaiting, matchId, mySide, state.active_side, state.turn_number, state.winner]);

  useEffect(() => () => {
    if (turnNoticeTimer.current !== null) window.clearTimeout(turnNoticeTimer.current);
  }, []);

  useLayoutEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(document.fullscreenElement === surfaceRef.current || appFullscreen);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    syncFullscreen();
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, [appFullscreen]);

  useLayoutEffect(() => {
    if (!appFullscreen) return;
    document.body.classList.add('trophy-wars-fullscreen-active');
    const unlockScroll = lockPageScroll();
    return () => {
      document.body.classList.remove('trophy-wars-fullscreen-active');
      unlockScroll();
    };
  }, [appFullscreen]);

  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;

    const updateViewportSize = () => {
      const activeFullscreen = appFullscreen || document.fullscreenElement === surface;
      if (!activeFullscreen) {
        surface.style.removeProperty('--trophy-wars-fullscreen-width');
        surface.style.removeProperty('--trophy-wars-fullscreen-height');
        return;
      }

      const { width, height } = trophyWarsFullscreenViewportSize(
        window.innerWidth,
        window.innerHeight,
        window.visualViewport?.height,
      );
      if (surface.style.getPropertyValue('--trophy-wars-fullscreen-width') !== width) {
        surface.style.setProperty('--trophy-wars-fullscreen-width', width);
      }
      if (surface.style.getPropertyValue('--trophy-wars-fullscreen-height') !== height) {
        surface.style.setProperty('--trophy-wars-fullscreen-height', height);
      }
    };

    updateViewportSize();
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateViewportSize);
    resizeObserver?.observe(surface);
    window.addEventListener('resize', updateViewportSize);
    window.addEventListener('orientationchange', updateViewportSize);
    window.visualViewport?.addEventListener('resize', updateViewportSize);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', updateViewportSize);
      window.removeEventListener('orientationchange', updateViewportSize);
      window.visualViewport?.removeEventListener('resize', updateViewportSize);
    };
  }, [appFullscreen, isFullscreen]);

  useEffect(() => {
    if (autoFullscreenOnActive) {
      setFullscreenFallback(false);
      return;
    }
    setFullscreenFallback(false);
    if (document.fullscreenElement === surfaceRef.current) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }, [autoFullscreenOnActive, matchId]);

  const toggleFullscreen = async () => {
    const surface = surfaceRef.current;
    if (!surface) return;

    if (document.fullscreenElement === surface) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (appFullscreen) {
      setFullscreenFallback(false);
      if (autoFullscreenOnActive) setAutoFullscreenDismissedMatchId(matchId);
      return;
    }
    try {
      if (!surface.requestFullscreen) throw new Error('Fullscreen is not supported');
      await surface.requestFullscreen();
    } catch {
      setFullscreenFallback(true);
    }
  };

  return (
    <section
      ref={surfaceRef}
      className={`trophy-wars-surface ${appFullscreen ? 'is-fullscreen-fallback' : ''}`}
      aria-label="Trophy Wars tactical board"
      data-testid="trophy-wars-board"
    >
      <header className="trophy-wars-status">
        <div className="trophy-wars-status-main">
          <span className="trophy-wars-kicker"><span className="trophy-wars-kicker-mark" />{mapName} · Random field</span>
          <div className="trophy-wars-turnline">
            <span className={`trophy-wars-turn-dot ${myTurn ? 'is-yours' : ''}`} aria-hidden="true" />
            <strong
              className={turnNotice ? 'is-announcing' : ''}
              role="status"
              aria-live="polite"
              aria-atomic="true"
              data-testid="status-trophy-wars-turn"
            >
              {botAnimating ? activeLabel : turnNotice ?? (isFinished ? `${state.winner === mySide ? 'Victory' : 'Defeat'} · match complete` : activeLabel)}
            </strong>
            <span className="trophy-wars-round">TURN {state.turn_number}</span>
          </div>
        </div>
        <div className="trophy-wars-status-actions">
          <div className="trophy-wars-clock" role="timer" aria-live="off" aria-label={clock ? `${clock} remaining on turn` : 'Turn timer unavailable'} data-testid="timer-trophy-wars-turn">
            <span>TURN CLOCK</span>
            <strong>{clock ?? '—:—'}</strong>
          </div>
          <button
            type="button"
            className="trophy-wars-fullscreen"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? 'Exit full-screen board' : 'Enter full-screen board'}
            title={isFullscreen ? 'Exit full screen' : 'Full screen'}
            data-testid="button-trophy-wars-fullscreen"
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            <span>{isFullscreen ? 'Exit' : 'Full screen'}</span>
          </button>
        </div>
      </header>

      <div className="trophy-wars-board-frame">
        <div className="trophy-wars-base-dock north" role="group" aria-label={`North base, ${state.base_hp.north} health, ${northReserve.length} trophies in base`}>
          <div className="trophy-wars-base-health" data-testid="base-health-north">
            <span className="trophy-wars-base-icon"><Flag size={13} /></span>
            <span><small>NORTH BASE</small><strong><Heart size={12} fill="currentColor" />{state.base_hp.north}</strong></span>
          </div>
          <div className="trophy-wars-reserve-pieces" aria-label={`${northReserve.length} opposing trophies in base`}>
            {northReserve.length > 0 ? northReserve.map((piece) => <PieceToken
              key={piece.id}
              piece={piece}
              outline={outlineByPieceId.get(piece.id) ?? TROPHY_WARS_PLAYER_OUTLINES[0]}
              poweredUp={poweredUpPieceIds.has(piece.id)}
              selected={selectedPieceId === piece.id}
              dragging={draggingPieceId === piece.id}
              support={supportPieceId === piece.id}
              attackTarget={false}
              draggable={false}
              onSelect={() => onSelectPiece(piece.id)}
              onDragStart={() => {}}
              onDragEnd={() => {}}
            />) : <span className="trophy-wars-reserve-empty">All deployed</span>}
          </div>
        </div>
        <div className="trophy-wars-map" style={{ backgroundImage: `url("${mapArt.image}")` }} role="group" aria-label={`${mapName} Trophy Wars path board`}>
          <div className="trophy-wars-map-shade" aria-hidden="true" />
          <img className="trophy-wars-north-base-art" src={northBaseArt} alt="" aria-hidden="true" draggable="false" />
          <img className="trophy-wars-south-base-art" src={southBaseArt} alt="" aria-hidden="true" draggable="false" />
          <svg className="trophy-wars-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {state.edges.map(([from, to]) => {
              const a = nodeById.get(from);
              const b = nodeById.get(to);
              if (!a || !b) return null;
              return <line key={`${from}-${to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
            })}
          </svg>

          {state.nodes.map((node) => {
            const bearOccupiesNode = Boolean(state.forest_bear?.active && state.forest_bear.node_id === node.id);
            const occupied = piecesAtNode.has(node.id) || bearOccupiesNode;
            const movable = validMoveNodeIds.includes(node.id);
            const nodePowerups = powerupsAtNode.get(node.id) ?? [];
            return (
              <button
                type="button"
                key={node.id}
                className={`trophy-wars-node ${movable ? 'is-valid-move' : ''} ${occupied ? 'is-occupied' : ''} ${nodePowerups.length ? 'is-powerup-node' : ''}`}
                style={{ left: `${node.x}%`, top: `${node.y}%` }}
                onClick={() => {
                  if (suppressNodeClick.current === node.id) {
                    suppressNodeClick.current = null;
                    return;
                  }
                  onSelectNode(node.id);
                }}
                disabled={(!movable && !draggingPieceId) || isFinished || botAnimating}
                aria-label={`Row ${node.row + 1}, column ${node.column + 1}${movable ? ', legal move destination' : occupied ? bearOccupiesNode ? ', occupied by the Grizzly Bear' : ', occupied' : ''}${nodePowerups.length ? `, ${nodePowerups.length} power-up${nodePowerups.length === 1 ? '' : 's'}` : ''}`}
                onDragOver={(event: DragEvent<HTMLButtonElement>) => {
                  if (draggingPieceId && !occupied && !isFinished) event.preventDefault();
                }}
                onDrop={(event: DragEvent<HTMLButtonElement>) => {
                  event.preventDefault();
                  const pieceId = event.dataTransfer.getData('text/plain') || draggingPieceId;
                  if (pieceId && !occupied && !isFinished) {
                    suppressNodeClick.current = node.id;
                    window.setTimeout(() => {
                      if (suppressNodeClick.current === node.id) suppressNodeClick.current = null;
                    }, 500);
                    if (onDropPiece) onDropPiece(pieceId, node.id);
                    else {
                      onSelectPiece(pieceId);
                      onSelectNode(node.id);
                    }
                  }
                  setDraggingPieceId(null);
                }}
                data-testid={`node-trophy-wars-${node.id}`}
              >
                {nodePowerups.length > 0 && <span className="trophy-wars-node-powerup-ring" aria-hidden="true" />}
                <span className="trophy-wars-node-core" aria-hidden="true" />
                {movable && <span className="trophy-wars-node-halo" aria-hidden="true" />}
              </button>
            );
          })}

          {state.nodes.flatMap((node) => {
            const piece = piecesAtNode.get(node.id);
            if (!piece) return [];
            const botStriking = botAttackFeedback?.attackerId === piece.id;
            const botHit = (botAttackFeedback?.targetId === piece.id && botAttackFeedback.didDamage)
              || (botAttackFeedback?.attackerId === piece.id && botAttackFeedback.didDamage);
            return [
              <div
                key={`piece-position-${piece.id}`}
                className={`trophy-wars-piece-position ${piece.side} ${isBotControlledPiece(piece, state, mySide) ? 'is-bot-controlled' : ''} ${botDeploymentDelays.has(piece.id) ? 'is-deploying' : ''} ${botStriking ? 'is-bot-striking' : ''} ${botHit ? 'is-bot-hit' : ''} ${skipBattleAnimations ? 'is-skipping-battle-animation' : ''}`}
                style={{
                  left: `${node.x}%`,
                  top: `${node.y}%`,
                  ...(botDeploymentDelays.has(piece.id)
                    ? { animationDelay: `${botDeploymentDelays.get(piece.id) ?? 0}ms` }
                    : {}),
                }}
              >
                <PieceToken
                  piece={piece}
                  outline={outlineByPieceId.get(piece.id) ?? TROPHY_WARS_PLAYER_OUTLINES[0]}
                  poweredUp={poweredUpPieceIds.has(piece.id)}
                  selected={selectedPieceId === piece.id}
                  dragging={draggingPieceId === piece.id}
                  support={supportPieceId === piece.id}
                  attackTarget={validAttackPieceIds.includes(piece.id)}
                  draggable={piece.side === mySide && myTurn}
                  onSelect={() => onSelectPiece(piece.id)}
                  onDragStart={() => {
                    setDraggingPieceId(piece.id);
                    onSelectPiece(piece.id);
                  }}
                  onDragEnd={() => setDraggingPieceId(null)}
                />
              </div>,
            ];
          })}

          {state.forest_bear?.active && state.forest_bear.hp > 0 && state.forest_bear.node_id
            && nodeById.get(state.forest_bear.node_id) && (() => {
              const bear = state.forest_bear!;
              const node = nodeById.get(bear.node_id!)!;
              return <button
                type="button"
                className={`trophy-wars-forest-bear ${validBearAttack ? 'is-attack-target' : ''}`}
                style={{ left: `${node.x}%`, top: `${node.y}%` }}
                onClick={onSelectBear}
                disabled={!validBearAttack || isFinished}
                aria-label={`Grizzly Bear, forest hazard, ${bear.hp} hit${bear.hp === 1 ? '' : 's'} remaining${validBearAttack ? ', attack target' : ''}`}
                title={`Grizzly Bear · ${bear.hp} hit${bear.hp === 1 ? '' : 's'} remaining`}
                data-testid="forest-bear-trophy-wars"
              >
                <span className="trophy-wars-forest-bear-art">
                  {bear.image_url
                    ? <img src={bear.image_url} alt="" draggable="false" />
                    : <span aria-hidden="true">🐻</span>}
                </span>
                <span className="trophy-wars-forest-bear-label">GRIZZLY BEAR</span>
                {validBearAttack && <span className="trophy-wars-target-mark" aria-hidden="true"><Swords size={12} /></span>}
              </button>;
            })()}

          {exploderReveal && <div
            className="trophy-wars-explosion-layer"
            aria-hidden="true"
            data-testid="trophy-wars-exploder-reveal"
          >
            {exploderReveal.actors.map((actor) => {
              const node = nodeById.get(actor.nodeId);
              if (!node) return null;
              const outline = outlineByPieceId.get(actor.id);
              return actor.knockedOut ? <div
                key={`ghost:${exploderReveal.eventKey}:${actor.id}`}
                className={`trophy-wars-explosion-ghost ${actor.side ?? 'forest-bear'}`}
                style={{
                  left: `${node.x}%`,
                  top: `${node.y}%`,
                  borderColor: outline?.color,
                  boxShadow: outline ? `0 0 13px ${outline.glow}` : undefined,
                }}
                title={`${actor.name} knocked out`}
              >
                {actor.imageUrl
                  ? <img src={actor.imageUrl} alt="" draggable="false" />
                  : <span>{actor.name.slice(0, 1).toUpperCase()}</span>}
              </div> : null;
            })}
            {exploderReveal.actors.map((actor) => {
              const node = nodeById.get(actor.nodeId);
              return node ? <img
                key={`explosion:${exploderReveal.eventKey}:${actor.id}`}
                className="trophy-wars-explosion-sprite"
                src={exploderExplosionArt}
                alt=""
                draggable="false"
                style={{ left: `${node.x}%`, top: `${node.y}%` }}
                data-testid={`trophy-wars-explosion-${actor.id}`}
              /> : null;
            })}
          </div>}

          {knockoutReveal && <div
            className="trophy-wars-knockout-layer"
            aria-hidden="true"
            data-testid="trophy-wars-knockout-reveal"
          >
            {knockoutReveal.actors.map((actor) => {
              const node = nodeById.get(actor.nodeId);
              if (!node) return null;
              const outline = outlineByPieceId.get(actor.id)
                ?? (actor.side ? TROPHY_WARS_PLAYER_OUTLINES[actor.side === 'south' ? 1 : 0] : undefined);
              return <div
                key={`knockout:${knockoutReveal.eventKey}:${actor.id}`}
                className={`trophy-wars-knockout-ghost ${actor.side ?? 'forest-bear'}`}
                style={{
                  left: `${node.x}%`,
                  top: `${node.y}%`,
                  borderColor: outline?.color ?? '#ef655d',
                  boxShadow: `0 0 15px ${outline?.glow ?? '#ef655d88'}`,
                }}
                title={`${actor.name} knocked out`}
                data-testid={`trophy-wars-knockout-${actor.id}`}
              >
                {actor.imageUrl
                  ? <img src={actor.imageUrl} alt="" draggable="false" />
                  : <span>{actor.name.slice(0, 1).toUpperCase()}</span>}
                <span className="trophy-wars-knockout-label">OUT</span>
              </div>;
            })}
          </div>}

          {botAttackFeedback && (() => {
            const node = nodeById.get(botAttackFeedback.targetNodeId);
            if (!node) return null;
            return <div
              className={`trophy-wars-bot-attack-feedback ${botAttackFeedback.didDamage ? 'is-damage' : 'is-no-damage'}`}
              style={{ left: `${node.x}%`, top: `${node.y}%` }}
              role="status"
              aria-live="polite"
              data-testid={`trophy-wars-bot-attack-feedback-${botAttackFeedback.eventId}`}
            >
              {botAttackFeedback.message}
            </div>;
          })()}

          {state.nodes.flatMap((node) => (powerupsAtNode.get(node.id) ?? []).map((powerup, index) => (
            <button
              type="button"
              key={powerup.id}
              className="trophy-wars-powerup"
              style={{ left: `calc(${node.x}% + ${index * 19}px)`, top: `calc(${node.y}% - 24px)` }}
              onClick={() => setSelectedPowerUp(powerup)}
              aria-label={`View details for ${powerUpLabels[powerup.type]} power-up`}
              title={`${powerUpLabels[powerup.type]}: ${powerUpDetails[powerup.type]}`}
              data-testid={`powerup-trophy-wars-${powerup.id}`}
            >
              <Sparkles size={12} aria-hidden="true" />
              <span>{powerUpMarks[powerup.type]}</span>
            </button>
          )))}

          {(state.map_id ?? 'ridgeback') === 'ridgeback' && <>
            <span className="trophy-wars-column-label col-one">01</span>
            <span className="trophy-wars-column-label col-two">02</span>
            <span className="trophy-wars-column-label col-three">03</span>
          </>}
          {centerBoardNotice && (
            <div
              key={centerBoardNotice.id}
              className={`trophy-wars-map-callout is-${centerBoardNotice.tone}`}
              role="status"
              aria-live="polite"
              aria-atomic="true"
              data-testid="announcement-trophy-wars-center"
            >
              {centerBoardNotice.playerActions?.length
                ? <span className="trophy-wars-callout-actions">
                  {centerBoardNotice.playerActions.map((action) => (
                    <span className="trophy-wars-callout-action" key={`${centerBoardNotice.id}:${action.label}`}>
                      <strong>{action.label}</strong>
                      <span className="trophy-wars-callout-action-text">
                        {renderColorizedAnnouncementText(action.text, state.pieces, outlineByPieceId)}
                      </span>
                    </span>
                  ))}
                </span>
                : centerBoardNotice.parts?.length
                ? centerBoardNotice.parts.map((part, index) => {
                  const outline = part.pieceId ? outlineByPieceId.get(part.pieceId) : undefined;
                  return <span
                    key={`${part.pieceId ?? 'text'}:${index}`}
                    className={outline ? 'trophy-wars-callout-player-name' : undefined}
                    style={outline ? { color: outline.color, textShadow: `0 0 9px ${outline.glow}` } : undefined}
                  >{part.text}</span>;
                })
                : renderColorizedAnnouncementText(centerBoardNotice.text, state.pieces, outlineByPieceId)}
            </div>
          )}
        </div>
        <div className="trophy-wars-base-dock south" role="group" aria-label={`South base, ${state.base_hp.south} health, ${southReserve.length} of your trophies in base`}>
          <div className="trophy-wars-base-health" data-testid="base-health-south">
            <span className="trophy-wars-base-icon"><Flag size={13} /></span>
            <span><small>SOUTH BASE</small><strong><Heart size={12} fill="currentColor" />{state.base_hp.south}</strong></span>
          </div>
          <div className="trophy-wars-reserve-pieces" aria-label={`${southReserve.length} of your trophies in base`}>
            {southReserve.length > 0 ? southReserve.map((piece) => <PieceToken
              key={piece.id}
              piece={piece}
              outline={outlineByPieceId.get(piece.id) ?? TROPHY_WARS_PLAYER_OUTLINES[0]}
              poweredUp={poweredUpPieceIds.has(piece.id)}
              selected={selectedPieceId === piece.id}
              dragging={draggingPieceId === piece.id}
              support={supportPieceId === piece.id}
              attackTarget={false}
              draggable={myTurn}
              onSelect={() => onSelectPiece(piece.id)}
              onDragStart={() => setDraggingPieceId(piece.id)}
              onDragEnd={() => setDraggingPieceId(null)}
            />) : <span className="trophy-wars-reserve-empty">All deployed</span>}
          </div>
        </div>
      </div>

      <footer className="trophy-wars-footer">
        <div className="trophy-wars-side-key" data-testid="text-trophy-wars-side">
          <span className={`trophy-wars-side-swatch ${mySide}`} />
          <span>You command <strong>{mySide === 'north' ? 'North' : 'South'}</strong></span>
        </div>
        <div className="trophy-wars-action-readout" role="status" data-testid="status-trophy-wars-actions">
          {actionMoveNotice && <span className="trophy-wars-move-notice">{actionMoveNotice.text}</span>}
          <span className="trophy-wars-action-counts">
            {isFinished
              ? <><Shield size={14} />The field is quiet.</>
              : myTurn
                ? <><Swords size={14} />{movesRemaining} move{movesRemaining === 1 ? '' : 's'} left · {attacksRemaining} attack{attacksRemaining === 1 ? '' : 's'} left{reserveCount > 0 ? ` · ${reserveCount} in base` : ''}</>
                : <><Shield size={14} />Waiting for the other side.</>}
          </span>
        </div>
      </footer>
      {isFullscreen && fullscreenActions && (
        <div className="trophy-wars-fullscreen-actions" data-testid="trophy-wars-fullscreen-actions">
          {fullscreenActions}
        </div>
      )}
      {inspectionPiece && onCloseInspection && (
        createPortal(
          <EnemyTrophyInspection
            piece={inspectionPiece}
            canAttack={canAttackInspection}
            onClose={onCloseInspection}
            onAttack={onAttackInspection ?? onCloseInspection}
          />,
          isFullscreen && surfaceRef.current
            ? surfaceRef.current
            : document.body,
        )
      )}
      {selectedPowerUp && createPortal(
        <PowerUpInspection powerup={selectedPowerUp} onClose={() => setSelectedPowerUp(null)} />,
        isFullscreen && surfaceRef.current ? surfaceRef.current : document.body,
      )}
    </section>
  );
}

export default TrophyWarsBoard;
