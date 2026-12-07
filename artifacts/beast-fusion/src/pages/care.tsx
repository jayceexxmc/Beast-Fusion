import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as RPointerEvent } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { CardEffectsToggle } from '@/components/card-effects-toggle';
import { ArrowLeft, ArrowUp, BookOpen, ChevronDown, Compass, Cpu, Dices, Footprints, Flower2, Hand, Leaf, PawPrint, RefreshCw, Snowflake, Sparkles, Star, Sun, Swords, Utensils } from 'lucide-react';
import { cardDisplayArtPath, cardImageUrl, type CardRecord } from '@/lib/beast-db';
import { careAction, careClaimLevels, careFeedPreview, careFeedXp, careFoodToFull, carePlaypenBallCatch, carePlaypenPetTap, carePlaypenTraining, careState, careStateForPage, setCarePagePresence, setCarePetNickname, type CareAction, type CareEvent, type CareFeedQuantity, type CarePlaypenBallResult, type CarePlaypenPetTapResult, type CarePlaypenResult, type CarePlaypenStat, type CarePlaypenTraining as CarePlaypenTrainingState, type CareProgress, type CareResult, type CareState, type CareTreasureReward, type ExplorationRewardOdds, type LevelRewardOddsRow } from '@/lib/care-db';
import { withCareExplorationDialogue } from '@/lib/care-exploration-dialogue';
import type { ExplorationTier } from '@/lib/care-db';
import { CareExplorationChoice, availableExplorationTier, explorationTierLabel, nextExplorationUnlock } from '@/components/care-exploration-choice';
import { CarePetPicker } from '@/components/care-pet-picker';
import { getAmericanSeason, type AmericanSeason } from '@/lib/seasons';
import { useHubAppearance } from '@/components/hub-appearance-provider';
import { borderClass, CardEffects, CardParticles, CosmeticSticker, nameClass } from '@/components/cosmetics';
import { ProceduralArt, ElementPills, RarityBadge } from '@/components/card-traits';
import { useEconomy } from '@/components/economy-provider';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { CareActivities } from '@/components/care-activities';
import { CareActivityPet } from '@/components/care-activity-pet';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { CareRewardBonus } from '@/components/care-reward-bonus';
import { useTapHold } from '@/lib/use-tap-hold';
import { CarePossibleRewards } from '@/components/care-possible-rewards';
import { PetPillPanel } from '@/components/pet-pill-panel';
import { CareReward, CARE_REWARD_LOCATION, type CareRewardLocation } from '@/components/care-reward';
import { CarePlaypenOverlay, type CarePlaypenPet, type CarePlaypenReward } from '@/components/care-playpen-overlay';
import type { CarePlaypenPageKey } from '@/components/care-playpen-bottom-nav';
import { useCarePlaypenSession } from '@/lib/use-care-playpen-session';
import { careHasMultipleReadyLevels, careLevelClaimMessage } from '@/lib/care-level-utils';
import { careTreasureChance } from '@/lib/care-treasure-odds';
import type { CrateOpening } from '@/lib/economy-db';
import './care.css';
import './care-panels.css';
import './care-pet-leaderboard.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;

function fmt(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function fmtWait(ms: number) {
  const totalMinutes = Math.ceil(Math.max(0, ms) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m`;
}

const FEED_BATCHES: Exclude<CareFeedQuantity, 'max'>[] = [1, 5, 10, 20];
const EXPLORATION_TAP_BATCH_SIZE = 100;
const PLAYPEN_TAPS_PER_SECOND = 8;
const CARE_SEASON_ICONS = { winter: Snowflake, spring: Flower2, summer: Sun, fall: Leaf } satisfies Record<AmericanSeason, typeof Snowflake>;

type CareLevelRewardEntry = NonNullable<CareEvent['level_rewards']>[number];
type CareLevelClaimBatch = {
  startLevel: number;
  nextLevel: number;
  nextStep: number;
  totalClaimed: number;
  rewards: CareLevelRewardEntry[];
};

function careLevelStepRequestId(batchRequestId: string, step: number) {
  if (step === 0) return batchRequestId;
  const seed = batchRequestId.replaceAll('-', '').toLowerCase();
  const counter = step.toString(16).padStart(8, '0').slice(-8);
  const hex = `${seed.slice(0, 24)}${counter}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function careLevelClaimEvent(batch: CareLevelClaimBatch, moreLevelsReady: boolean): CareEvent {
  return {
    kind: 'level',
    message: careLevelClaimMessage({
      kind: 'level',
      message: '',
      levels_claimed: batch.totalClaimed,
      level_before: batch.startLevel,
      level_after: batch.nextLevel,
      more_levels_ready: moreLevelsReady,
    }),
    level_before: batch.startLevel,
    level_after: batch.nextLevel,
    levels_claimed: batch.totalClaimed,
    more_levels_ready: moreLevelsReady,
    level_rewards: [...batch.rewards],
  };
}

function CareFeedOptions({ progress, food, busy, feeding = false, testIdPrefix = '', compact = false, onFeed }: {
  progress: CareProgress | null; food: number; busy: boolean; feeding?: boolean; testIdPrefix?: string; compact?: boolean;
  onFeed: (quantity: CareFeedQuantity) => void;
}) {
  return <div className={compact ? 'care-slot-feed-options' : 'care-feed-options'}>
    {([...FEED_BATCHES, 'max'] as CareFeedQuantity[]).map(quantity => {
      const preview = careFeedPreview(quantity, food);
      const disabled = busy || !progress || food < preview.quantity || preview.quantity < 1;
      return <button key={quantity} className={`btn ${compact ? 'care-slot-feed-choice' : 'care-feed-choice'}${quantity === 'max' ? ' care-feed-max' : ''}`} type="button" disabled={disabled}
        onClick={() => onFeed(quantity)} data-testid={`button-feed-${testIdPrefix}${quantity}`}>
        <span>{quantity === 'max' ? feeding ? 'Feeding…' : `Feed all · ${preview.quantity} food` : `Feed ×${quantity}`}</span>
        <small data-testid={`text-feed-xp-${testIdPrefix}${quantity}`}>+{preview.xp.toLocaleString()} Pet XP</small>
        <small data-testid={`text-feed-bonus-${testIdPrefix}${quantity}`}>Includes {preview.bonusXp.toLocaleString()} bonus XP</small>
      </button>;
    })}
  </div>;
}

function CarePetNicknameEditor({ cardId, nickname, notify, onSaved }: {
  cardId: string; nickname?: string | null;
  notify: Notify; onSaved: () => void;
}) {
  const [draft, setDraft] = useState(nickname ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => { setDraft(nickname ?? ''); }, [cardId, nickname]);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setMessage('');
    try {
      const updated = await setCarePetNickname(cardId, draft);
      setDraft(updated ?? '');
      setMessage(updated ? 'Nickname saved. It now appears in your collection.' : 'Nickname removed.');
      onSaved();
    } catch (error) {
      notify(errText(error), 'error');
    } finally { setSaving(false); }
  };
  const changed = draft.trim() !== (nickname ?? '');
  return <form className="care-nickname" onSubmit={(event) => void save(event)} data-testid="form-care-pet-nickname">
    <label htmlFor="care-pet-nickname">Pet nickname <span>(up to 24 characters)</span>
      <input id="care-pet-nickname" className="input" value={draft} maxLength={24}
        onChange={(event) => setDraft(event.target.value)} placeholder="Give this companion a nickname"
        aria-describedby="care-pet-nickname-help" data-testid="input-care-pet-nickname" />
    </label>
    <div className="care-nickname-actions">
      <span id="care-pet-nickname-help" className="row-sub">Your card’s original name stays unchanged.</span>
      <button className="btn secondary" type="submit" disabled={saving || !changed}
        data-testid="button-save-care-pet-nickname">{saving ? 'Saving…' : draft.trim() ? 'Save nickname' : 'Remove nickname'}</button>
    </div>
    {message && <p className="care-nickname-status" role="status">{message}</p>}
  </form>;
}

function OddsPanel({ active, tiers }: { active: ExplorationRewardOdds | null; tiers?: ExplorationRewardOdds[] }) {
  const has = !!active || !!tiers?.length;
  const chanceRows = active ? [] : [...new Map<string, ExplorationRewardOdds>((tiers ?? [])
    .map(row => [row.tier ?? `minutes-${row.minutes}`, row] as const)).values()];
  return <details className="care-odds" data-testid="panel-explore-odds">
    <summary><Dices size={14} /><span>Possible rewards</span>{active && <small>{active.minutes} min trip</small>}</summary>
    {!has ? <p className="care-odds-note">Reward information is unavailable right now.</p> : <>
      <CarePossibleRewards rewards={['Creature card', 'Coins', 'Food', 'Account XP', 'Pet XP', 'Cosmetics']} />
      <p className="care-odds-note care-treasure-odds" data-testid="text-care-treasure-odds">
        {active
          ? `${active.treasure_chance ?? 5}% chance to find a treasure on this trip. The separate 1/1 chance is one in 1,000.`
          : `Treasure chance by trip: ${chanceRows.map(row => `${row.tier ? explorationTierLabel(row.tier) : `${row.minutes} min`} ${row.treasure_chance ?? 5}%`).join(' · ')}. The separate 1/1 chance is one in 1,000.`}
        {' '}Treasure rarity uses Wild Pack odds.
      </p>
      <p className="care-odds-note">Trips can result in injury instead of rewards. Injured pets must recover before exploring or sparring. Waiting or tapping home gives the same rewards. Pet XP keeps accumulating past level thresholds until you claim the ready level-ups.</p>
    </>}
  </details>;
}

const LVL_LABEL: Record<LevelRewardOddsRow['kind'], string> = { fusion_cell: 'Fusion Cells', crate: 'Free crates', account_xp: 'Account XP', coins: 'Coins', card: 'Creature card' };
function LevelOdds({ rows }: { rows?: LevelRewardOddsRow[] }) {
  return <details className="care-odds" data-testid="panel-level-odds">
    <summary><Dices size={14} /><span>Possible level rewards</span></summary>
    {rows?.length ? <CarePossibleRewards rewards={rows.filter(row => row.chance > 0).map(row => LVL_LABEL[row.kind])} />
      : <p className="care-odds-note">Odds unavailable right now.</p>}
    {rows?.some((r) => r.fallback) && <p className="care-odds-note">{rows.find((r) => r.fallback)?.fallback}</p>}
    <p className="care-odds-note">Rewards are chosen when you claim a level.</p>
  </details>;
}

export function CareArt({ card, className = '', effects = true }: { card: CardRecord; className?: string; effects?: boolean }) {
  const [img, setImg] = useState<string | null>(null);
  const path = cardDisplayArtPath(card);
  useEffect(() => { let alive = true; setImg(null); if (path) cardImageUrl(path).then((u) => { if (alive) setImg(u); }).catch(() => undefined); return () => { alive = false; }; }, [path]);
  return <div className={`care-art ${card.element.toLowerCase()} ${borderClass(card.cosmetics)} ${effects ? '' : 'care-art-effects-off'} ${className}`}>
    <CosmeticSticker cosmetics={card.cosmetics} />
    {img ? <img src={img} alt="" style={{ objectPosition: `${card.crop_x ?? 50}% ${card.crop_y ?? 50}%` }} /> : <ProceduralArt species={card.species || card.name} seed={card.art_seed} element={card.element} secondary={card.secondary_element} />}
    <CardParticles cosmetics={card.cosmetics} />
    {effects && <CardEffects card={card} />}
  </div>;
}

function HungerMeter({ value }: { value: number }) {
  const hunger = Math.max(0, Math.min(100, value));
  const tone = hunger <= 20 ? 'low' : hunger <= 50 ? 'warn' : '';
  return <div className={`care-hunger ${tone}`} aria-label={`Hunger ${hunger} out of 100`}>
    <div className="care-hunger-head"><span>Hunger</span><strong>{hunger}/100</strong></div>
    <div className="care-hunger-track" role="meter" aria-label="Pet hunger" aria-valuemin={0} aria-valuemax={100} aria-valuenow={hunger}>
      <span style={{ transform: `scaleX(${hunger / 100})` }} />
    </div>
  </div>;
}

export function CarePage({ userId, cards, refresh, notify }: { userId: string; cards: CardRecord[]; refresh: () => void; notify: Notify }) {
  const { seasonal } = useHubAppearance();
  const eco = useEconomy();
  const coinBalance = eco.walletBalance ?? eco.state?.balance ?? 0;
  const [state, setState] = useState<CareState | null>(null);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<CareAction | ''>('');
  const [quickFeeding, setQuickFeeding] = useState(false);
  const [playpenOpen, setPlaypenOpen] = useState(true);
  const [playpenReward, setPlaypenReward] = useState<CarePlaypenReward | null>(null);
  const [playpenTraining, setPlaypenTraining] = useState<CarePlaypenTrainingState | null>(null);
  const [playpenTrainingLoading, setPlaypenTrainingLoading] = useState(false);
  const [playpenTrainingBusy, setPlaypenTrainingBusy] = useState(false);
  const [playpenTrainingError, setPlaypenTrainingError] = useState('');
  const [events, setEvents] = useState<Partial<Record<CareRewardLocation, CareEvent>>>({});
  const [slotEvents, setSlotEvents] = useState<Partial<Record<number, { event: CareEvent; location: CareRewardLocation }>>>({});
  const [slotPicker, setSlotPicker] = useState<number | null>(null);
  const [slotPage, setSlotPage] = useState(0);
  const [showBackToSlots, setShowBackToSlots] = useState(false);
  const [pendingGoTap, setPendingGoTap] = useState<{ cardId: string; slotNumber: number } | null>(null);
  const rosterRef = useRef<HTMLElement | null>(null);
  const trainingPending = useRef<{ signature: string; request: string } | null>(null);
  const ballCatchPending = useRef<{ sessionId: string; requestId: string } | null>(null);
  const petTapPending = useRef<{ sessionId: string; requestId: string } | null>(null);
  const lastPlaypenGlobalSyncAt = useRef(0);
  const lastCareResumeRefreshAt = useRef(0);
  const exploreActivityRef = useRef<HTMLElement | null>(null);
  const tapPadRef = useRef<HTMLButtonElement | null>(null);
  const explorationKeyboardActivation = useRef(false);
  const returnToSlotRef = useRef<number | null>(null);
  const [explorationChoices, setExplorationChoices] = useState<Record<string, ExplorationTier>>({});
  useEffect(() => {
    setExplorationChoices({});
    setSlotPage(0);
    setSlotPicker(null);
    setPlaypenReward(null);
    setPlaypenOpen(true);
    setPlaypenTraining(null);
    setPlaypenTrainingError('');
    lastPlaypenGlobalSyncAt.current = 0;
    lastCareResumeRefreshAt.current = 0;
    trainingPending.current = null;
  }, [userId]);
  const careSessionId = useMemo(() => crypto.randomUUID(), [userId]);
  const [openings, setOpenings] = useState<CrateOpening[]>([]);
  const [now, setNow] = useState(Date.now());
  const busyRef = useRef(false);
  const quickFeedInProgressRef = useRef(false);
  const loadInFlightRef = useRef(false);
  const careStateRevisionRef = useRef(0);
  const queuedCareLoadRef = useRef(false);
  const loadRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    careStateRevisionRef.current += 1;
    queuedCareLoadRef.current = false;
  }, [userId]);
  const initialCareLoadStarted = useRef(false);
  const pending = useRef<{ signature: string; request: string; playpenMode?: boolean; claimBatch?: CareLevelClaimBatch } | null>(null);
  const refreshRef = useRef(refresh); refreshRef.current = refresh;
  const ecoReloadRef = useRef(eco.reload); ecoReloadRef.current = eco.reload;

  const adopt = useCallback((s: CareState) => { setState(s); setOffset(new Date(s.server_time).getTime() - Date.now()); }, []);
  const load = useCallback(async () => {
    if (loadInFlightRef.current) {
      queuedCareLoadRef.current = true;
      return;
    }
    loadInFlightRef.current = true;
    const requestRevision = careStateRevisionRef.current;
    const useWarmState = !initialCareLoadStarted.current;
    initialCareLoadStarted.current = true;
    try {
      // Presence is independent of the Care Den snapshot. Start it promptly,
      // but don't hold the screen's main data behind this auxiliary write.
      if (document.visibilityState === 'visible') void setCarePagePresence(true, careSessionId).catch(() => undefined);
      const nextState = await (useWarmState ? careStateForPage(userId) : careState());
      if (requestRevision === careStateRevisionRef.current) {
        adopt(nextState);
        setError('');
      }
    } catch (e) {
      if (requestRevision === careStateRevisionRef.current) setError(errText(e));
    } finally {
      setLoading(false);
      loadInFlightRef.current = false;
      if (queuedCareLoadRef.current && aliveRef.current) {
        queuedCareLoadRef.current = false;
        window.setTimeout(() => loadRef.current(), 0);
      } else {
        queuedCareLoadRef.current = false;
      }
    }
  }, [adopt, careSessionId, userId]);
  loadRef.current = () => { void load(); };
  const handlePlaypenAward = useCallback((result: CarePlaypenResult) => {
    setPlaypenReward({
      secondsAwarded: result.seconds_awarded,
      coins: result.coins,
      accountXp: result.account_xp,
      petXp: result.pet_xp,
      totalActiveSeconds: result.total_active_seconds,
      secondsUntilCosmetic: result.seconds_until_cosmetic,
      cosmetic: result.cosmetic,
    });
    if (result.seconds_awarded > 0 || result.cosmetic) {
      const now = Date.now();
      if (result.cosmetic || now - lastPlaypenGlobalSyncAt.current >= 60_000) {
        lastPlaypenGlobalSyncAt.current = now;
        refreshRef.current();
      }
    }
  }, []);
  const playpen = useCarePlaypenSession(playpenOpen, state?.active?.id ?? null, handlePlaypenAward);
  useEffect(() => {
    const cardId = state?.active?.id;
    if (!playpenOpen || !cardId) {
      setPlaypenTraining(null);
      setPlaypenTrainingError('');
      return;
    }
    let current = true;
    trainingPending.current = null;
    setPlaypenTrainingLoading(true);
    setPlaypenTrainingError('');
    void carePlaypenTraining('state', cardId)
      .then((training) => { if (current) setPlaypenTraining(training); })
      .catch((cause) => { if (current) setPlaypenTrainingError(errText(cause)); })
      .finally(() => { if (current) setPlaypenTrainingLoading(false); });
    return () => { current = false; };
  }, [playpenOpen, state?.active?.id]);

  useEffect(() => {
    void load();
    lastCareResumeRefreshAt.current = Date.now();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        if (!busyRef.current) void load();
      } else {
        void setCarePagePresence(true, careSessionId).catch(() => undefined);
      }
    }, playpenOpen ? 60_000 : 30_000);
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return;
      const currentTime = Date.now();
      if (playpenOpen && currentTime - lastCareResumeRefreshAt.current < 1500) return;
      lastCareResumeRefreshAt.current = currentTime;
      if (!busyRef.current) void load();
    };
    const closePresence = () => { void setCarePagePresence(false, careSessionId).catch(() => undefined); };
    const onVis = () => { if (document.visibilityState === 'visible') onFocus(); };
    window.addEventListener('focus', onFocus); document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', closePresence);
    return () => { window.clearInterval(t); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', closePresence); closePresence(); };
  }, [careSessionId, load, playpenOpen]);
  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible') setNow(Date.now()); };
    const t = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', update); };
  }, []);
  useEffect(() => {
    if (!state) return;
    const updateVisibility = () => {
      const top = rosterRef.current?.getBoundingClientRect().top;
      setShowBackToSlots(top != null && top < -24);
    };
    updateVisibility();
    window.addEventListener('scroll', updateVisibility, { passive: true });
    document.addEventListener('scroll', updateVisibility, { capture: true, passive: true });
    window.addEventListener('resize', updateVisibility);
    return () => {
      window.removeEventListener('scroll', updateVisibility);
      document.removeEventListener('scroll', updateVisibility, true);
      window.removeEventListener('resize', updateVisibility);
    };
  }, [state?.active?.id]);
  useEffect(() => {
    const slotNumber = returnToSlotRef.current;
    if (slotNumber == null) return;
    const slot = rosterRef.current?.querySelector<HTMLElement>(`[data-testid="care-slot-${slotNumber}"]`);
    if (!slot) return;
    slot.scrollIntoView({ behavior: 'smooth', block: 'center' });
    returnToSlotRef.current = null;
  }, [slotPage]);
  useEffect(() => {
    if (!pendingGoTap || state?.active?.id !== pendingGoTap.cardId) return;
    const frame = window.requestAnimationFrame(() => {
      (tapPadRef.current ?? exploreActivityRef.current)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setPendingGoTap((current) => current?.cardId === pendingGoTap.cardId ? null : current);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingGoTap, state?.active?.id, state?.exploration?.id]);

  /* ---- Tap queue: batches pointer taps, one request in flight, same request_id on retry ---- */
  const aliveRef = useRef(true);
  const tapQ = useRef<{ task: string | null; queued: number; inflight: { id: string; count: number; task: string; playpen: boolean } | null; failed: boolean; timer: number | null }>({ task: null, queued: 0, inflight: null, failed: false, timer: null });
  const tapActionRef = useRef<((event?: RPointerEvent<HTMLButtonElement>) => void) | null>(null);
  const tapHoldHandlers = useTapHold((event) => tapActionRef.current?.(event));
  const playpenTapHoldHandlers = useTapHold((event) => tapActionRef.current?.(event), PLAYPEN_TAPS_PER_SECOND);
  const [tapView, setTapView] = useState({ queued: 0, inflight: 0, saving: false, error: '' });
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const rippleId = useRef(0);
  const syncTapView = useCallback((error?: string) => { const q = tapQ.current; setTapView((v) => ({ queued: q.queued, inflight: q.inflight?.count ?? 0, saving: !!q.inflight && !q.failed, error: error ?? (q.failed ? v.error : '') })); }, []);
  const flushRef = useRef<() => void>(() => undefined);
  const flushTaps = useCallback(async () => {
    const q = tapQ.current;
    if (q.timer) { window.clearTimeout(q.timer); q.timer = null; }
    if (!aliveRef.current || q.failed || busyRef.current || !q.task) return;
    if (!q.inflight) {
      if (q.queued <= 0) return;
      const count = Math.min(EXPLORATION_TAP_BATCH_SIZE, q.queued); q.queued -= count;
      q.inflight = { id: crypto.randomUUID(), count, task: q.task, playpen: playpenOpen };
    }
    const batch = q.inflight;
    busyRef.current = true;
    careStateRevisionRef.current += 1;
    syncTapView();
    try {
      const r = await careAction('tap', { task_id: batch.task, count: batch.count, playpen: batch.playpen, request_id: batch.id });
      if (!aliveRef.current) return;
      if (tapQ.current.inflight?.id === batch.id) tapQ.current.inflight = null;
      careStateRevisionRef.current += 1;
      if (tapQ.current.task === batch.task) {
        adopt(r.state);
      }
      syncTapView('');
    } catch (e) {
      if (!aliveRef.current) return;
      tapQ.current.failed = true; syncTapView(errText(e));
    } finally {
      busyRef.current = false;
      if (aliveRef.current && !tapQ.current.failed && tapQ.current.queued > 0) flushRef.current();
    }
  }, [adopt, playpenOpen, syncTapView]);
  flushRef.current = () => { void flushTaps(); };
  const retryTaps = () => { tapQ.current.failed = false; syncTapView(''); void flushTaps(); };
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; if (tapQ.current.timer) window.clearTimeout(tapQ.current.timer); }; }, []);

  const act = async (action: CareAction, payload: Record<string, unknown> = {}, quiet = false, slotNumber?: number, suppressEvent = false, onSuccess?: (event: CareEvent) => void, onFailure?: (message: string) => void, fromQuickFeed = false, requestSignatureSuffix?: string): Promise<boolean> => {
    const isLevelClaim = action === 'claim_level' || action === 'claim_slot_level';
    const isPlaypenSpar = action === 'battle' && Object.hasOwn(payload, 'playpen_spar_extra_taps');
    if (quickFeedInProgressRef.current && !fromQuickFeed) return false;
    if (busyRef.current) {
      const message = isPlaypenSpar
        ? 'Another Care Den action is still saving. Wait for it to finish, then retry the spar result.'
        : 'Another Care Den action is still saving. Wait for it to finish, then try again.';
      onFailure?.(message);
      if (isLevelClaim) {
        notify(message, 'error');
      }
      return false;
    }
    const tq = tapQ.current;
    if (tq.queued > 0 || tq.inflight) {
      const message = isPlaypenSpar
        ? tq.failed
          ? 'A previous Care Den tap is still unsaved. Retry that save, then retry the spar result.'
          : 'A previous Care Den tap is still syncing. Wait for it to finish, then retry the spar result.'
        : tq.failed
          ? 'Some recent Care Den taps could not be saved. Retry saving them before continuing.'
          : 'Recent Care Den taps are still saving. Wait for them to finish, then try again.';
      onFailure?.(message);
      if (isLevelClaim) {
        notify(message, 'error');
      }
      return false;
    }
    busyRef.current = true; setBusy(action);
    careStateRevisionRef.current += 1;
    try {
      const claimAll = (action === 'claim_level' || action === 'claim_slot_level') && payload.claim_all === true;
      const claimPetId = action === 'claim_level'
        ? state?.active?.id
        : action === 'claim_slot_level'
          ? state?.pet_slots?.find((slot) => slot.slot_number === slotNumber)?.card?.id
          : undefined;
      const signature = JSON.stringify({
        action,
        payload: claimAll ? { claim_all: true, slot_number: slotNumber ?? null, card_id: claimPetId ?? null } : payload,
        ...(requestSignatureSuffix ? { requestSignatureSuffix } : {}),
      });
      if (pending.current?.signature !== signature) {
        const request = crypto.randomUUID();
        pending.current = {
          signature,
          request,
          ...(action === 'start_explore' ? { playpenMode: playpenOpen } : {}),
          ...(claimAll ? {
            claimBatch: {
              startLevel: Number(payload.level),
              nextLevel: Number(payload.level),
              nextStep: 0,
              totalClaimed: 0,
              rewards: [],
            },
          } : {}),
        };
      }
      const pendingAction = pending.current!;
      const requestPayload = {
        ...payload,
        ...(action === 'start_explore' ? { playpen: pendingAction.playpenMode ?? playpenOpen } : {}),
        request_id: pendingAction.request,
      };
      let r: CareResult;
      if (claimAll && (action === 'claim_level' || action === 'claim_slot_level')) {
        const batch = pendingAction.claimBatch ??= {
          startLevel: Number(payload.level),
          nextLevel: Number(payload.level),
          nextStep: 0,
          totalClaimed: 0,
          rewards: [],
        };
        let moreLevelsReady = true;
        let lastResult: CareResult | null = null;
        while (moreLevelsReady) {
          const stepResult = await careClaimLevels(action, {
            ...payload,
            level: batch.nextLevel,
            claim_all: true,
            request_id: careLevelStepRequestId(pendingAction.request, batch.nextStep),
          });
          adopt(stepResult.state);
          const entries = stepResult.event.level_rewards ?? [];
          batch.rewards.push(...entries);
          const claimedThisStep = stepResult.event.levels_claimed ?? (entries.length || 1);
          batch.totalClaimed += claimedThisStep;
          batch.nextLevel = Number(stepResult.event.level_after ?? batch.nextLevel + claimedThisStep);
          batch.nextStep += 1;
          moreLevelsReady = !!stepResult.event.more_levels_ready;
          lastResult = stepResult;
        }
        if (!lastResult) throw new Error('No pet levels were claimed.');
        r = { ...lastResult, event: careLevelClaimEvent(batch, false) };
      } else {
        r = action === 'claim_level' || action === 'claim_slot_level'
          ? await careClaimLevels(action, requestPayload)
          : await careAction(action, requestPayload);
      }
      pending.current = null;
      careStateRevisionRef.current += 1;
      adopt(r.state);
      const event = action === 'finish_explore'
        ? withCareExplorationDialogue(r.event)
        : action === 'claim_level' || action === 'claim_slot_level'
          ? { ...r.event, message: careLevelClaimMessage(r.event) }
          : r.event;
      onSuccess?.(event);
      if (!suppressEvent && (!quiet || r.event.kind !== 'tap')) {
        const location = CARE_REWARD_LOCATION[action];
        if (slotNumber != null) setSlotEvents((previous) => ({ ...previous, [slotNumber]: { event, location } }));
        else setEvents((previous) => ({ ...(action === 'select' ? {} : previous), [location]: event }));
      }
      if (r.event.new_card || r.event.card || r.event.random_cards?.length) refreshRef.current();
      if (r.event.coins || r.event.cells || r.event.account_xp || r.event.variant_tokens) void ecoReloadRef.current();
      if (r.event.account_xp) refreshRef.current();
      if (action === 'claim_level' || action === 'claim_slot_level') {
        refreshRef.current(); void ecoReloadRef.current();
        const rewardOpenings = r.event.level_rewards?.flatMap(({ reward }) => reward.opening ? [reward.opening] : []) ?? [];
        const op = r.event.reward?.opening ?? r.event.opening;
        if (rewardOpenings.length) setOpenings(rewardOpenings);
        else if (op) setOpenings([op]);
      }
      if (r.event.cosmetic) refreshRef.current();
      if (action === 'select' || action === 'assign_slot') setSlotPicker(null);
      return true;
    } catch (e) {
      const batch = pending.current?.claimBatch;
      if (batch?.rewards.length) {
        const partialEvent = careLevelClaimEvent(batch, true);
        const location = CARE_REWARD_LOCATION[action];
        if (slotNumber != null) setSlotEvents((previous) => ({ ...previous, [slotNumber]: { event: partialEvent, location } }));
        else setEvents((previous) => ({ ...previous, [location]: partialEvent }));
        const rewardOpenings = batch.rewards.flatMap(({ reward }) => reward.opening ? [reward.opening] : []);
        if (rewardOpenings.length) setOpenings(rewardOpenings);
        batch.rewards = [];
        refreshRef.current();
        void ecoReloadRef.current();
        const message = 'Some levels were claimed before the rest could finish. Their rewards are shown; claim all ready levels again to continue.';
        onFailure?.(message);
        notify(message, 'error');
      } else {
        const message = errText(e, isLevelClaim
          ? 'Could not finish the level claim. Your Pet XP is safe; try again. If it already completed, it will not award the same level twice.'
          : undefined);
        onFailure?.(message);
        notify(message, 'error');
      }
      void load();
      return false;
    }
    finally { busyRef.current = false; setBusy(''); if (tapQ.current.queued > 0) flushRef.current(); }
  };
  const actFromActivity = async (action: CareAction, payload: Record<string, unknown> = {}) => {
    await act(action, payload);
    if (['clean', 'battle', 'start_explore', 'finish_explore'].includes(action)) setShowBackToSlots(true);
  };

  const exId = state?.exploration?.id ?? null;
  useEffect(() => { setTapView({ queued: 0, inflight: 0, saving: false, error: '' }); setRipples([]); }, [exId]);
  const serverNow = now + offset;
  const owned = useMemo(() => cards.filter((c) => c.category === 'Animal' || c.category === 'Fusion' || c.category === 'Fakimal'), [cards]);

  if (loading && !state) return <div className="page-wrap care"><div className="loading-shimmer" style={{ height: 300 }} /><div className="grid care-skel"><div className="loading-shimmer" /><div className="loading-shimmer" /><div className="loading-shimmer" /></div></div>;
  if (!state) return <div className="page-wrap care"><div className="notice error" role="alert" data-testid="error-care"><strong>Care den unavailable</strong><br />{error || 'The care service did not respond.'}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => { setLoading(true); void load(); }} data-testid="button-retry-care"><RefreshCw size={15} /> Try again</button></div></div></div>;

  const { active, progress: p, exploration: ex } = state;
  const petSlots = state.pet_slots ?? [];
  const activePetSlot = petSlots.find((slot) => slot.card.id === active?.id);
  const playpenPets: CarePlaypenPet[] = petSlots.map((slot) => {
    const cleanAt = state.cleaning_cooldown_scope === 'account' ? state.next_clean_at : slot.next_clean_at ?? null;
    const cleanAtMs = cleanAt ? Date.parse(cleanAt) : null;
    const cleanMsLeft = cleanAtMs == null || !Number.isFinite(cleanAtMs) ? null : Math.max(0, cleanAtMs - serverNow);
    const cleanliness = cleanMsLeft == null ? 100 : Math.max(0, Math.min(100, cleanMsLeft / 3_600_000 * 100));
    return {
      card: slot.card,
      slotNumber: slot.slot_number,
      nickname: cards.find((ownedCard) => ownedCard.id === slot.card.id)?.pet_nickname ?? slot.card.pet_nickname ?? null,
      progress: slot.progress,
      exploration: slot.exploration,
      explorationTimeLeft: slot.exploration
        ? fmt(Math.max(0, Date.parse(slot.exploration.ends_at) - serverNow))
        : null,
      hunger: Math.max(0, Math.min(100, slot.hunger ?? 100)),
      cleanliness,
      cleanTimeLeft: cleanMsLeft == null ? 'Fresh' : cleanMsLeft === 0 ? 'Ready now' : `Dirty in ${fmtWait(cleanMsLeft)}`,
      dirty: cleanMsLeft === 0,
    };
  });
  const playpenPet = playpenPets.find((pet) => pet.card.id === active?.id);
  const hideClassicCare = playpenOpen && !!playpenPet;
  const goTap = async (slotNumber: number, cardId: string) => {
    setShowBackToSlots(true);
    setPendingGoTap({ cardId, slotNumber });
    if (active?.id === cardId) return;
    const activated = await act('activate_slot', { slot_number: slotNumber }, false, slotNumber, true);
    if (!activated) setPendingGoTap((current) => current?.cardId === cardId ? null : current);
  };
  const activeHunger = Math.max(0, Math.min(100, activePetSlot?.hunger ?? 100));
  const activeInjuryLeft = activePetSlot?.injured_until ? Date.parse(activePetSlot.injured_until) - serverNow : 0;
  const activeInjured = activeInjuryLeft > 0;
  const quickFeedFood = careFoodToFull(activeHunger, state.food);
  const quickFeedToFull = async () => {
    if (!activePetSlot || quickFeedInProgressRef.current || busyRef.current || activePetSlot.exploration || quickFeedFood < 1) return;
    quickFeedInProgressRef.current = true;
    setQuickFeeding(true);
    try {
      await act('feed_slot', {
        card_id: activePetSlot.card.id,
        quantity: quickFeedFood,
        quick_feed: true,
      }, true, activePetSlot.slot_number, true, undefined, undefined, true, `quick-feed-${activeHunger}-${quickFeedFood}`);
    } finally {
      quickFeedInProgressRef.current = false;
      setQuickFeeding(false);
    }
  };
  const slotCount = Math.min(6, Math.max(2, state.pet_slot_count ?? 2));
  const occupiedSlots = new Set(petSlots.map((slot) => slot.slot_number));
  let firstOpenSlot = 1;
  while (occupiedSlots.has(firstOpenSlot)) firstOpenSlot += 1;
  const rosterSlotNumbers = [...new Set([
    ...petSlots.map((slot) => slot.slot_number),
    ...(firstOpenSlot <= slotCount ? [firstOpenSlot] : []),
  ])].sort((a, b) => a - b);
  const rosterPageCount = Math.max(1, Math.ceil(rosterSlotNumbers.length / 3));
  const rosterPage = Math.min(slotPage, rosterPageCount - 1);
  const visibleRosterSlots = new Set(rosterSlotNumbers.slice(rosterPage * 3, rosterPage * 3 + 3));
  const nextSlotCost = Math.max(1, slotCount - 1) * 10_000;
  const toggleSlotPicker = (slotNumber: number) => {
    if (slotPicker === slotNumber) { setSlotPicker(null); return; }
    const index = rosterSlotNumbers.indexOf(slotNumber);
    if (index >= 0) setSlotPage(Math.floor(index / 3));
    setSlotPicker(slotNumber);
  };
  const backToActivePetSlot = () => {
    setSlotPicker(null);
    setShowBackToSlots(false);
    if (!activePetSlot) {
      rosterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const slotIndex = rosterSlotNumbers.indexOf(activePetSlot.slot_number);
    const targetPage = slotIndex < 0 ? rosterPage : Math.floor(slotIndex / 3);
    returnToSlotRef.current = activePetSlot.slot_number;
    if (targetPage !== rosterPage) {
      setSlotPage(targetPage);
      return;
    }
    const slot = rosterRef.current?.querySelector<HTMLElement>(`[data-testid="care-slot-${activePetSlot.slot_number}"]`);
    if (slot) {
      slot.scrollIntoView({ behavior: 'smooth', block: 'center' });
      returnToSlotRef.current = null;
    } else {
      rosterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
  const renderSlotPagination = (position: 'top' | 'bottom') => rosterPageCount > 1
    ? <nav className={`care-roster-pages${position === 'bottom' ? ' care-roster-pages-bottom' : ''}`}
        aria-label={`Care Den pet slot pages ${position}`}>
        <button className="btn secondary" type="button" disabled={rosterPage <= 0}
          onClick={() => { setSlotPicker(null); setSlotPage(rosterPage - 1); }}
          data-testid={`button-care-slot-page-prev${position === 'bottom' ? '-bottom' : ''}`}>Previous</button>
        <span className="row-sub" aria-live="polite"
          data-testid={`text-care-slot-page${position === 'bottom' ? '-bottom' : ''}`}>
          Page {rosterPage + 1} of {rosterPageCount} · Slots {rosterSlotNumbers[rosterPage * 3]}–{rosterSlotNumbers[Math.min(rosterSlotNumbers.length - 1, rosterPage * 3 + 2)]}
        </span>
        <button className="btn secondary" type="button" disabled={rosterPage >= rosterPageCount - 1}
          onClick={() => { setSlotPicker(null); setSlotPage(rosterPage + 1); }}
          data-testid={`button-care-slot-page-next${position === 'bottom' ? '-bottom' : ''}`}>Next</button>
      </nav>
    : null;
  const availableSlotCards = owned.filter((card) => {
    const assignedElsewhere = petSlots.some((slot) => slot.card.id === card.id && slot.slot_number !== slotPicker);
    return !assignedElsewhere;
  });
  const slotPickerPanel = (slotNumber: number) => slotPicker === slotNumber ? <CarePetPicker key={`${userId}-${slotNumber}`}
    userId={userId} slotNumber={slotNumber} cards={availableSlotCards}
    currentCardId={petSlots.find(slot => slot.slot_number === slotNumber)?.card.id}
    liveLevels={Object.fromEntries(petSlots.map(slot => [slot.card.id, slot.progress.level]))}
    busy={!!busy} renderArt={card => <CareArt card={card} effects={false} />} onCancel={() => setSlotPicker(null)}
    onAssign={cardId => void act('assign_slot', { slot_number: slotNumber, card_id: cardId })} /> : null;
  const activeNickname = active ? cards.find((card) => card.id === active.id)?.pet_nickname ?? null : null;
  const exLeft = ex ? new Date(ex.ends_at).getTime() - serverNow : 0;
  const canFinishServer = !!ex && (exLeft <= 0 || ex.taps >= ex.required_taps);
  const battleLeft = state.next_battle_at ? new Date(state.next_battle_at).getTime() - serverNow : 0;
  const sparDisabledMessage = !playpen.session?.session_active
    ? playpen.error || 'Wait for the Playpen session to connect.'
    : busy || playpen.busy
      ? 'Wait for the current Care Den action to finish.'
      : activePetSlot?.exploration
        ? 'Your pet must return from exploring before sparring.'
      : battleLeft > 0
        ? `Rest for ${fmtWait(battleLeft)} before sparring again.`
        : activeInjured
          ? `Your pet needs to rest for ${fmtWait(activeInjuryLeft)}.`
          : activeHunger <= 20
            ? 'Feed your pet until hunger is above 20.'
            : null;
  const pct = p ? Math.min(100, (p.xp / Math.max(1, p.needed)) * 100) : 0;
  if (tapQ.current.task !== (ex?.id ?? null)) { const q = tapQ.current; if (q.timer) window.clearTimeout(q.timer); tapQ.current = { task: ex?.id ?? null, queued: 0, inflight: null, failed: false, timer: null }; }
  const unsaved = tapView.queued + tapView.inflight;
  const shownTaps = ex ? Math.min(ex.required_taps, ex.taps + unsaved) : 0;
  const tapPct = ex ? Math.min(100, (shownTaps / Math.max(1, ex.required_taps)) * 100) : 0;
  const tapsOpen = !!ex && exLeft > 0 && shownTaps < ex.required_taps;
  const addTap = (x?: number, y?: number) => {
    const q = tapQ.current;
    if (!ex || q.task !== ex.id || exLeft <= 0) return;
    if (ex.taps + q.queued + (q.inflight?.count ?? 0) >= ex.required_taps) return;
    q.queued += 1; syncTapView();
    if (x != null && y != null) { const id = ++rippleId.current; setRipples((r) => [...r.slice(-11), { id, x, y }]); window.setTimeout(() => { if (aliveRef.current) setRipples((r) => r.filter((v) => v.id !== id)); }, 520); }
    if (q.failed) return;
    if (q.queued >= EXPLORATION_TAP_BATCH_SIZE) void flushTaps();
    else if (!q.timer) q.timer = window.setTimeout(() => { tapQ.current.timer = null; void flushTaps(); }, 100);
  };
  tapActionRef.current = (event) => {
    if (!event) return addTap();
    const bounds = event.currentTarget.getBoundingClientRect();
    addTap(event.clientX - bounds.left, event.clientY - bounds.top);
  };
  const timePct = ex ? Math.min(100, Math.max(0, 100 - (exLeft / (ex.minutes * 60000)) * 100)) : 0;
  const season = getAmericanSeason(now);
  const SeasonIcon = CARE_SEASON_ICONS[season];
  const seasonLabel = season.charAt(0).toUpperCase() + season.slice(1);
  const reward = (location: CareRewardLocation) => <CareReward event={events[location]} location={location}
    dismiss={() => setEvents((previous) => ({ ...previous, [location]: undefined }))}
    viewCrate={(opening) => setOpenings([opening])} />;
  const slotReward = (slotNumber: number) => {
    const entry = slotEvents[slotNumber];
    return entry && <CareReward event={entry.event} location={entry.location} testId={`panel-care-slot-event-${slotNumber}`}
      dismiss={() => setSlotEvents((previous) => ({ ...previous, [slotNumber]: undefined }))}
      viewCrate={(opening) => setOpenings([opening])} />;
  };
  const investPlaypenTraining = async (stat: CarePlaypenStat) => {
    const cardId = state?.active?.id;
    if (!cardId || playpenTrainingBusy) return false;
    const signature = `${cardId}:${stat}`;
    if (trainingPending.current?.signature !== signature) {
      trainingPending.current = { signature, request: crypto.randomUUID() };
    }
    const requestId = trainingPending.current.request;
    setPlaypenTrainingBusy(true);
    setPlaypenTrainingError('');
    try {
      const updated = await carePlaypenTraining('invest', cardId, stat, requestId);
      trainingPending.current = null;
      setPlaypenTraining(updated);
      return true;
    } catch (cause) {
      setPlaypenTrainingError(errText(cause));
      return false;
    } finally {
      setPlaypenTrainingBusy(false);
    }
  };
  const completePlaypenBallCatch = async (): Promise<CarePlaypenBallResult> => {
    const sessionId = playpen.session?.session_id;
    if (!active?.id || !sessionId) throw new Error('Your Playpen session is not ready for fetch.');
    if (ballCatchPending.current?.sessionId !== sessionId) {
      ballCatchPending.current = { sessionId, requestId: crypto.randomUUID() };
    }
    const requestId = ballCatchPending.current.requestId;
    try {
      const result = await carePlaypenBallCatch(sessionId, requestId);
      ballCatchPending.current = null;
      if (result.pet_xp > 0) void load();
      if (result.treasures.length > 0) refreshRef.current();
      return result;
    } catch (cause) {
      notify(errText(cause), 'error');
      throw cause;
    }
  };
  const completePlaypenPetTap = async (): Promise<CarePlaypenPetTapResult> => {
    const sessionId = playpen.session?.session_id;
    if (!active?.id || !sessionId) throw new Error('Your Playpen session is not ready for petting.');
    if (petTapPending.current?.sessionId !== sessionId) {
      petTapPending.current = { sessionId, requestId: crypto.randomUUID() };
    }
    const requestId = petTapPending.current.requestId;
    try {
      const result = await carePlaypenPetTap(sessionId, requestId);
      petTapPending.current = null;
      if (result.treasures.length > 0) refreshRef.current();
      return result;
    } catch (cause) {
      notify(errText(cause), 'error');
      throw cause;
    }
  };
  const petPillPanel = active ? <PetPillPanel
    key={`${userId}:${active.id}`}
    userId={userId}
    cardId={active.id}
    level={p?.level ?? 1}
    count={state.pet_pills ?? 0}
    disabled={!!busy || tapView.saving}
    onUsed={async (pillResult) => {
      let claimedRewardCount = 0;
      const claimed = await act('claim_level', { level: pillResult.level, claim_all: true }, false, undefined, false, (event) => {
        claimedRewardCount = event.level_rewards?.length ?? 0;
      });
      await load(); refresh(); void eco.reload();
      if (!claimed) throw new Error('Pet Pills were used, but the level rewards could not be claimed yet.');
      return claimedRewardCount
        ? `${claimedRewardCount.toLocaleString()} level reward${claimedRewardCount === 1 ? '' : 's'} were claimed. Review the reward list shown in the Care Den.`
        : 'Pet level increased. No unclaimed level rewards were pending.';
    }}
  /> : null;
  const renderPlaypenActivityPage = (page: CarePlaypenPageKey) => {
    if (!active) return <p className="care-empty">Choose an active pet first.</p>;
    if (page === 'compete') return null;
    if (page === 'breed') {
      const breedLeft = state.breeding?.ends_at ? Math.max(0, new Date(state.breeding.ends_at).getTime() - serverNow) : 0;
      return <div className="playpen-breed-page">
        <aside className="playpen-breed-timer" aria-live="polite">
          <span>{state.breeding?.started_at ? 'RESULTS IN' : 'BREEDING'}</span>
          <strong>{state.breeding?.started_at ? (breedLeft > 0 ? fmtWait(breedLeft) : 'Ready') : 'Choose a pet'}</strong>
          <small>{state.breeding?.started_at ? "Runs while you're away." : 'Timer starts after setup.'}</small>
          {state.breeding?.started_at && <div className="playpen-breed-hearts" aria-hidden="true"><i>♥</i><i>♥</i><i>♥</i></div>}
        </aside>
        <CareActivities state={state} activeNickname={activeNickname} busy={!!busy} serverNow={serverNow}
          act={actFromActivity} reward={reward} includeCleaning={false} playpenPresentation />
      </div>;
    }
    if (page === 'spar') return <section className="care-act a-battle care-spar-ring">
      <div className="care-act-top"><Swords size={18} /><h3>Spar</h3><span className="care-act-mark" aria-hidden="true">Ring</span></div>
      <p>Each drill randomly needs 12–20 targets in 15 seconds. Reach the quota to guarantee a win; extra targets add 1% Pet XP each, while misses remove 1% from that bonus and pause the drill for one second.</p>
      {state.activity_reward_bonus_percent != null && <CareRewardBonus level={p?.level ?? 1} spar />}
      <CarePossibleRewards rewards={['Pet XP']} />
      {reward('battle')}
    </section>;
    if (page === 'explore') {
      const tripTier = availableExplorationTier(p?.level ?? 1, explorationChoices[active.id]);
      const tripTreasureChance = ex
        ? careTreasureChance(ex.tier, ex.minutes)
        : careTreasureChance(tripTier);
      const playpenExLeft = ex
        ? Math.max(0, exLeft - unsaved * (ex.minutes * 60_000 / Math.max(1, ex.required_taps)))
        : 0;
      const playpenTimePct = ex
        ? Math.min(100, Math.max(0, 100 - (playpenExLeft / (ex.minutes * 60_000)) * 100))
        : 0;
      return <section className="care-act a-explore">
      <div className="care-act-top"><Compass size={18} /><h3>Explore</h3><span className="care-act-mark" aria-hidden="true">Field map</span></div>
      <CareActivityPet card={active} nickname={activeNickname} />
      {!ex ? <>
        <p>Choose a trip length. Longer trips take more time and can bring home larger rewards. Exploring costs 10 hunger; pets must be uninjured.</p>
        {activeHunger < 100 && <div className="playpen-quick-feed" data-testid="panel-playpen-quick-feed">
          <div>
            <strong>Hunger {activeHunger}/100</strong>
            <span>{quickFeedFood > 0
              ? quickFeedFood < Math.ceil((100 - activeHunger) / 10)
                ? `You have ${state.food} food; this restores as much hunger as possible.`
                : `Uses ${quickFeedFood} food to fill hunger.`
              : 'No food available to feed this pet.'}</span>
          </div>
          <button className="btn secondary" type="button" disabled={!!busy || quickFeeding || quickFeedFood < 1}
            onClick={() => void quickFeedToFull()} data-testid="button-playpen-quick-feed-full">
            <Utensils size={16} />{quickFeeding ? 'Feeding…' : quickFeedFood > 0
              ? quickFeedFood < Math.ceil((100 - activeHunger) / 10)
                ? `Quick feed · ${quickFeedFood} food`
                : `Quick feed to full · ${quickFeedFood} food`
              : 'Need food'}
          </button>
        </div>}
        <p className="playpen-explore-treasure-odds" data-testid="text-playpen-explore-treasure-odds">
          Treasure chance: {tripTreasureChance}% for this trip; a separate 1/1 treasure roll is 0.1%.
        </p>
        <OddsPanel active={null} tiers={state.exploration_reward_tiers} />
        <CareExplorationChoice level={p?.level ?? 1} value={explorationChoices[active.id]} disabled={!!busy || quickFeeding}
          id="select-playpen-exploration-length" onChange={tier => setExplorationChoices(current => ({ ...current, [active.id]: tier }))} />
        <button className="btn" disabled={!!busy || quickFeeding || activeInjured || activeHunger <= 20}
          onClick={() => void actFromActivity('start_explore', { card_id: active.id, tier: availableExplorationTier(p?.level ?? 1, explorationChoices[active.id]) })}
          data-testid="button-playpen-start-explore">
          {busy === 'start_explore' ? 'Sending…' : activeInjured ? `Injured · ${fmtWait(activeInjuryLeft)}` : activeHunger <= 20 ? 'Feed until hunger is above 20' : 'Send exploring'}
        </button>
        {nextExplorationUnlock(p?.level ?? 1) && <p className="row-sub">{nextExplorationUnlock(p?.level ?? 1)}</p>}
      </> : <>
        <div className="care-ex-grid">
          <div><span className="eyebrow">Time left</span><strong className="mono">{playpenExLeft > 0 ? fmt(playpenExLeft) : 'Done'}</strong><div className="care-thin"><div style={{ transform: `scaleX(${playpenTimePct / 100})` }} /></div></div>
          <div><span className="eyebrow">Taps</span><strong className="mono">{shownTaps}/{ex.required_taps}</strong><div className="care-thin t"><div style={{ transform: `scaleX(${tapPct / 100})` }} /></div></div>
        </div>
        <div className="row-sub">{ex.tier ? `${explorationTierLabel(ex.tier)} exploration · ` : ''}{ex.minutes} minute trip · each tap removes an equal share of the trip time</div>
        <p className="playpen-explore-treasure-odds" data-testid="text-playpen-explore-treasure-odds">
          Treasure chance: {tripTreasureChance}% for this trip; a separate 1/1 treasure roll is 0.1%.
        </p>
        <OddsPanel active={state.exploration_rewards ?? null} tiers={state.exploration_reward_tiers} />
        {tapsOpen && <button type="button" className="btn playpen-explore-tap" disabled={!!busy || unsaved >= ex.required_taps}
          onPointerDown={playpenTapHoldHandlers.onPointerDown}
          onPointerUp={playpenTapHoldHandlers.onPointerUp}
          onPointerCancel={playpenTapHoldHandlers.onPointerCancel}
          onLostPointerCapture={playpenTapHoldHandlers.onLostPointerCapture}
          onContextMenu={playpenTapHoldHandlers.onContextMenu}
          onClick={(event) => {
            if (event.detail !== 0) return;
            if (event.detail === 0 && explorationKeyboardActivation.current) {
              explorationKeyboardActivation.current = false;
              return;
            }
            addTap();
          }}
          onKeyDown={(event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            explorationKeyboardActivation.current = true;
            addTap();
          }}
          onKeyUp={(event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            window.setTimeout(() => { explorationKeyboardActivation.current = false; }, 0);
          }}
          aria-keyshortcuts="Space Enter"
          aria-label={`Tap or hold to call ${active.name} home. Holding repeats ${PLAYPEN_TAPS_PER_SECOND} taps per second; multi-touch works. You have ${shownTaps} of ${ex.required_taps} taps.`}
          data-testid="button-playpen-explore-tap"><Hand size={16} />Tap or hold to call {active.name} home · hold repeats {PLAYPEN_TAPS_PER_SECOND} taps/sec</button>}
        <div className="care-tapstat" role="status">
          <span>Saved <b className="mono">{ex.taps}</b></span>{unsaved > 0 && <span>Pending <b className="mono">{unsaved}</b></span>}
          {tapView.error && <span className="err">Taps not saved: {tapView.error} <button type="button" className="btn care-retry" onClick={retryTaps}>Retry saving taps</button></span>}
        </div>
        <button className="btn" disabled={!!busy || !canFinishServer || unsaved > 0}
          onClick={() => void actFromActivity('finish_explore', { task_id: ex.id })} data-testid="button-playpen-finish-explore">
          {busy === 'finish_explore' ? 'Returning…' : unsaved > 0 ? 'Saving taps first…' : 'Bring them home'}
        </button>
      </>}
      {reward('explore')}
    </section>;
    }
    return null;
  };

  return <div
    className={`page-wrap care${hideClassicCare ? ' care-playpen-host-hidden' : ''}`}
    aria-hidden={hideClassicCare}
    data-season={seasonal ? season : undefined}
  >
    {showBackToSlots && <button type="button" className="care-back-to-slots"
      onClick={backToActivePetSlot}
      data-testid="button-care-back-to-pet-slots">
      <ArrowUp size={16} aria-hidden="true" />Back to active pet slot
    </button>}
    {seasonal && (season === 'spring' || season === 'fall') && <div className="care-fireflies" aria-hidden="true" />}
    {seasonal && season === 'fall' && <div className="care-fall-leaves" aria-hidden="true" />}
    {seasonal && season === 'winter' && <div className="care-winter-weather" aria-hidden="true" />}
    <div className="care-head">
      <Link href="/minigames" className="icon-btn" aria-label="Back to minigames" data-testid="link-care-back"><ArrowLeft size={16} /></Link>
      <div className="row-main"><div className="eyebrow">Minigame · care den</div><h1>Raise your pets into companions here</h1></div>
      {seasonal && <div className={`care-season-mark season-${season}`} aria-label={`${seasonLabel} seasonal Care Den`}>
        <SeasonIcon size={15} aria-hidden="true" /><span>{seasonLabel} den</span>
      </div>}
      <div className="care-wallet">
        <span className="care-chip food" data-testid="text-food"><Utensils size={14} />{state.food}<small>food</small></span>
        <span className="care-chip cell" data-testid="text-cells"><FusionCellIcon size={16} />{state.fusion_cells}<small>cells</small></span>
      </div>
      {playpenPet && <button type="button" className="btn secondary care-playpen-toggle" onClick={() => { setPlaypenReward(null); setPlaypenOpen(true); }}
        aria-label="Open full-screen Care Den" data-testid="button-enter-playpen"><PawPrint size={16} aria-hidden="true" />Open Care Den</button>}
    </div>
    <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}><CardEffectsToggle /></div>
    <div className="panel care-leaderboard-cta">
      <div><strong>Public Care Den rankings</strong><span className="row-sub">Compare the 100 highest-level pets across the game.</span></div>
      <Link href="/minigames/care/leaderboard" className="btn secondary" data-testid="link-care-global-leaderboard">View leaderboard</Link>
    </div>
    <p className="row-sub" data-testid="text-care-odds"><BookOpen size={13} /> Possible rewards are listed beside each activity.</p>
    {openings.length > 0 && <CrateOpeningDialog key={openings.map((o) => o.id).join('|')} openings={openings} initialMode="tap" allowPackMode onClose={() => setOpenings([])} />}
    {error && <div className="notice error" role="alert">Last refresh failed: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}
    <section className="panel care-roster" id="care-pet-slots" ref={rosterRef} data-testid="panel-care-pet-slots">
      <div className="section-head care-roster-head">
        <div><div className="eyebrow">Care Den roster</div><h2>Active pet slots</h2></div>
        <span className="pill" data-testid="text-care-slot-count">{petSlots.length} / {slotCount} occupied</span>
      </div>
      <p className="row-sub">Every assigned pet earns Pet XP while you’re away. Each pet can explore independently; finished trips show here until their rewards are claimed.</p>
      <p className="care-hunger-rate" data-testid="text-care-hunger-rate"><strong>Hunger drops by 10 points every hour</strong>, including time away. Each exploration still costs 10 hunger. Feed pets to restore hunger; they need more than 20 hunger to explore or spar.</p>
      {battleLeft > 0 && <p className="care-spar-cooldown" role="status" data-testid="text-care-spar-cooldown">
        <Swords size={14} /><span>One Care Den spar cooldown for the whole account · ready in <strong>{fmt(battleLeft)}</strong>. Each spar awards XP to only the pet that fought.</span>
      </p>}
      {renderSlotPagination('top')}
      <div className="care-roster-grid">
        {petSlots.filter((slot) => visibleRosterSlots.has(slot.slot_number)).map((slot) => {
          const card = slot.card;
          const nickname = cards.find((ownedCard) => ownedCard.id === card.id)?.pet_nickname ?? null;
          const slotPct = Math.min(100, (slot.progress.xp / Math.max(1, slot.progress.needed)) * 100);
          const selected = active?.id === card.id;
          const slotExplore = slot.exploration;
          const slotExploreLeft = slotExplore ? new Date(slotExplore.ends_at).getTime() - serverNow : 0;
          const slotExploreDone = !!slotExplore && (slotExploreLeft <= 0 || slotExplore.taps >= slotExplore.required_taps);
            const slotHunger = Math.max(0, Math.min(100, slot.hunger ?? 100));
            const slotInjuryLeft = slot.injured_until ? Date.parse(slot.injured_until) - serverNow : 0;
            const slotInjured = slotInjuryLeft > 0;
            const slotCleanLeft = slot.next_clean_at ? Math.max(0, Date.parse(slot.next_clean_at) - serverNow) : 0;
          return <div className={`care-slot-group${slotPicker === slot.slot_number ? ' is-choosing' : ''}`} key={slot.slot_number}>
          <article className={`care-slot ${selected ? 'selected' : ''}`} data-testid={`care-slot-${slot.slot_number}`}>
            <div className="care-slot-top"><span className="care-slot-number">Slot {slot.slot_number}</span>{selected
              ? <span className="care-slot-active">Using for activities</span>
              : <span className="care-slot-inactive" data-testid={`text-pet-not-active-${slot.slot_number}`}>NOT ACTIVE</span>}</div>
            <div className="care-slot-creature">
              <CareArt card={card} />
              <div className="care-slot-details">
                <strong>{nickname || card.name}</strong>
                {nickname && <span className="row-sub">{card.name}</span>}
                <span className="row-sub">Level {slot.progress.level} · {slot.progress.xp}/{slot.progress.needed} XP</span>
              </div>
            </div>
            <div className="care-slot-xp" aria-label={`${Math.round(slotPct)}% toward next pet level`}><span style={{ transform: `scaleX(${slotPct / 100})` }} className={slot.progress.ready ? 'full' : ''} /></div>
            <HungerMeter value={slotHunger} />
            {state.cleaning_cooldown_scope === 'pet' && <div className="care-slot-cleaning">Cleaning: {slotCleanLeft > 0 ? `ready in ${fmtWait(slotCleanLeft)}` : 'ready now'}</div>}
            {slotInjured && <div className="care-injury-banner" role="status">
              <strong>Injured</strong>
              <span>{slot.injury_reason || 'This pet needs time to recover.'} · Recovery in {fmtWait(slotInjuryLeft)}. A quick heal costs 20 food and does not award feeding XP.</span>
              {!selected && <button className="btn care-heal-button" type="button" disabled={!!busy || state.food < 20}
                onClick={() => void act('heal', { card_id: card.id }, false, slot.slot_number)} data-testid={`button-heal-slot-${slot.slot_number}`}>
                {busy === 'heal' ? 'Healing…' : 'Heal · 20 food'}
              </button>}
            </div>}
            {slotExplore && <div className={`care-slot-exploration ${slotExploreDone ? 'ready' : ''}`} role={slotExploreDone ? 'status' : undefined} data-testid={`care-slot-explore-${slot.slot_number}`}>
              <strong>{slotExploreDone ? 'Done exploring' : 'Out exploring'}</strong>
              <span>{slotExploreDone ? 'Ready to return for rewards' : `${fmt(slotExploreLeft)} left · ${slotExplore.taps}/${slotExplore.required_taps} taps`}</span>
            </div>}
            <div className="care-slot-actions">
              <button className="btn secondary" type="button" disabled={!!busy || unsaved > 0 || selected}
                onClick={() => void act('activate_slot', { slot_number: slot.slot_number }, false, slot.slot_number)}
                data-testid={`button-use-slot-${slot.slot_number}`}>{selected ? 'Current activity pet' : 'Use for activities'}</button>
              <button className="btn ghost" type="button" disabled={!!busy || !!slotExplore}
                aria-expanded={slotPicker === slot.slot_number}
                onClick={() => toggleSlotPicker(slot.slot_number)}
                data-testid={`button-change-slot-${slot.slot_number}`}>Change pet</button>
            </div>
            <div className="care-slot-actions care-slot-quick-actions" role="group" aria-label={`Quick actions for ${nickname || card.name}`}>
              <button className="btn secondary" type="button" disabled={!!busy || !!slotExplore || slotCleanLeft > 0}
                onClick={() => void act('clean', { card_id: card.id }, false, slot.slot_number)} data-testid={`button-clean-slot-${slot.slot_number}`}>
                <Sparkles size={14} />{slotExplore ? 'Out exploring' : busy === 'clean' ? 'Cleaning…' : slotCleanLeft > 0 ? `Clean · ${fmtWait(slotCleanLeft)}` : 'Clean pet'}
              </button>
              <button className="btn" type="button" disabled={!!busy || !!slotExplore || battleLeft > 0 || slotInjured || slotHunger <= 20}
                onClick={() => void act('battle', { card_id: card.id }, false, slot.slot_number)} data-testid={`button-spar-slot-${slot.slot_number}`}>
                <Swords size={14} />{slotExplore ? 'Out exploring' : busy === 'battle' ? 'Sparring…' : slotInjured ? `Injured · ${fmtWait(slotInjuryLeft)}` : slotHunger <= 20 ? 'Too hungry' : battleLeft > 0 ? 'Spar · account cooldown' : 'Spar pet'}
              </button>
            </div>
            <details className="care-slot-feed" data-testid={`panel-feed-slot-${slot.slot_number}`}>
              <summary>
                <span><Utensils size={15} aria-hidden="true" />Feed this pet</span>
                <span>{state.food} food<ChevronDown size={14} aria-hidden="true" /></span>
              </summary>
              <p>Food restores hunger and gives Pet XP to {nickname || card.name}. Choose a meal size:</p>
              <CareFeedOptions progress={slot.progress} food={state.food} busy={!!busy || unsaved > 0 || !!slotExplore} feeding={busy === 'feed_slot'} compact
                testIdPrefix={`slot-${slot.slot_number}-`}
                onFeed={quantity => void act('feed_slot', { quantity, card_id: card.id }, false, slot.slot_number)} />
            </details>
            {!slotExplore && <CareExplorationChoice level={slot.progress.level} value={explorationChoices[card.id]} disabled={!!busy}
              id={`select-slot-exploration-${slot.slot_number}`} onChange={tier => setExplorationChoices(current => ({ ...current, [card.id]: tier }))} />}
            {!slotExplore && <button className="btn care-slot-explore" type="button" disabled={!!busy || slotInjured || slotHunger <= 20}
              onClick={() => void act('start_explore', { card_id: card.id, tier: availableExplorationTier(slot.progress.level, explorationChoices[card.id]) }, false, slot.slot_number)}
              data-testid={`button-slot-explore-${slot.slot_number}`}>
              {slotInjured ? `Injured · ${fmtWait(slotInjuryLeft)}` : slotHunger <= 20 ? 'Feed before exploring' : 'Send this pet exploring'}
            </button>}
            {slotExplore && !slotExploreDone && <button className="btn care-slot-explore" type="button" disabled={!!busy || unsaved > 0}
              onClick={() => void goTap(slot.slot_number, card.id)} data-testid={`button-slot-explore-${slot.slot_number}`}>Go Tap</button>}
            {!slotExplore && <span className="care-slot-explore-note" data-testid={`text-slot-explore-unlock-${slot.slot_number}`}>
              {nextExplorationUnlock(slot.progress.level)}
            </span>}
            {slotExploreDone && <button className="btn care-slot-explore-return" type="button" disabled={!!busy || unsaved > 0}
              onClick={() => void act('finish_explore', { task_id: slotExplore.id }, false, slot.slot_number)}
              data-testid={`button-slot-explore-return-${slot.slot_number}`}>Bring this pet home</button>}
              {slot.progress.ready && <div className="care-level-claim-actions">
                <button className="btn care-slot-claim" type="button" disabled={!!busy}
                  onClick={() => void act('claim_slot_level', { slot_number: slot.slot_number, level: slot.progress.level, claim_all: false }, false, slot.slot_number)}
                  data-testid={`button-claim-slot-${slot.slot_number}`}>
                  <Star size={15} />{busy === 'claim_slot_level' ? 'Claiming…' : 'Claim one level'}
                </button>
                {careHasMultipleReadyLevels(slot.progress) && <button className="btn secondary care-slot-claim" type="button" disabled={!!busy}
                  onClick={() => void act('claim_slot_level', { slot_number: slot.slot_number, level: slot.progress.level, claim_all: true }, false, slot.slot_number)}
                  data-testid={`button-claim-all-slot-${slot.slot_number}`}>Claim all ready levels</button>}
              </div>}
            {slotReward(slot.slot_number)}
          </article>{slotPickerPanel(slot.slot_number)}</div>;
        })}
        {firstOpenSlot <= slotCount && visibleRosterSlots.has(firstOpenSlot) && <div className={`care-slot-group${slotPicker === firstOpenSlot ? ' is-choosing' : ''}`}>
        <button type="button" className="care-slot care-slot-empty"
          aria-expanded={slotPicker === firstOpenSlot}
          onClick={() => toggleSlotPicker(firstOpenSlot)} disabled={!owned.length || !!busy}
          data-testid={`button-assign-slot-${firstOpenSlot}`}>
          <span className="care-slot-number">Slot {firstOpenSlot} · empty</span>
          <span className="care-slot-plus">+</span>
          <strong>{owned.length ? 'Assign a pet' : 'No creatures to assign'}</strong>
          <span className="row-sub">{slotCount - petSlots.length} open slot{slotCount - petSlots.length === 1 ? '' : 's'}</span>
        </button>{slotPickerPanel(firstOpenSlot)}</div>}
      </div>
      {renderSlotPagination('bottom')}
      <div className="care-slot-purchase">
        <div><strong>{slotCount >= 6 ? 'All six Care Den slots are unlocked' : 'More room for companions'}</strong><span className="row-sub">{slotCount >= 6 ? 'You can keep up to six pets in the Care Den.' : `Next slot: ${nextSlotCost.toLocaleString()} coins. The price rises by 10,000 coins with each purchase. Current balance: ${coinBalance.toLocaleString()}.`}</span></div>
        <button className="btn" type="button" disabled={slotCount >= 6 || !!busy || coinBalance < nextSlotCost}
          onClick={() => void act('buy_slot')} data-testid="button-buy-care-slot">
          {busy === 'buy_slot' ? 'Unlocking…' : slotCount >= 6 ? 'Maximum reached' : `Unlock another slot · ${nextSlotCost.toLocaleString()} coins`}
        </button>
      </div>
    </section>

    {!active ? <section className="care-empty">
      {owned.length ? <><div className="empty-mark"><Hand size={22} /></div><h2>Choose a pet for care activities</h2><p>Assign a creature to a slot, then choose which assigned pet handles shared Care Den activities.</p></>
        : <><div className="empty-mark"><Footprints size={22} /></div><h2>The den is empty</h2><p>You do not own any creatures yet. Visit the trading post or initialize your starter collection.</p><Link href="/shop" className="btn">Trading post</Link></>}
    </section> : <section className="care-stage">
      <div className="care-portrait">
        <CareArt card={active} className={busy === 'feed' ? 'munch' : ex ? 'away' : ''} />
        {ex && <span className="care-away-tag">Out exploring</span>}
      </div>
      <div className="care-info">
        <div className="care-name-row"><h2 data-testid="text-active-name" className={nameClass(active.cosmetics)}>{active.name}</h2><span className="care-lvl" data-testid="text-care-level">Lv {p?.level ?? 1}</span></div>
        <CarePetNicknameEditor key={active.id} cardId={active.id} nickname={activeNickname} notify={notify} onSaved={refresh} />
        <div className="care-meta"><ElementPills card={active} small /><RarityBadge rarity={active.rarity} compact /><span className="pill">Power {active.power}</span></div>
        <HungerMeter value={activeHunger} />
        {activeInjured && <div className="care-injury-banner" role="status">
          <strong>Injured</strong>
          <span>{activePetSlot?.injury_reason || 'This pet needs time to recover.'} · Recovery in {fmtWait(activeInjuryLeft)}. A quick heal costs 20 food and does not award feeding XP.</span>
          <button className="btn care-heal-button" type="button" disabled={!!busy || state.food < 20}
            onClick={() => void act('heal', { card_id: active.id })} data-testid="button-heal-active">
            {busy === 'heal' ? 'Healing…' : 'Heal now · 20 food'}
          </button>
        </div>}
        {p && <><div className="care-xpbar"><div style={{ transform: `scaleX(${pct / 100})` }} className={p.ready ? 'full' : ''} /></div>
          <div className="care-xprow"><span className="mono" data-testid="text-care-xp">{p.xp.toLocaleString()} / {p.needed.toLocaleString()} XP</span><span className="row-sub">{p.ready ? careHasMultipleReadyLevels(p) ? 'Multiple levels ready to claim' : 'Level ready to claim · extra XP carries forward' : `Passive +${p.passive_per_hour} XP per hour`}</span></div></>}
        {p?.ready && <div className="care-level-claim-actions">
          <button className="btn care-claim" disabled={!!busy} onClick={() => void act('claim_level', { level: p.level, claim_all: false })} data-testid="button-claim-level"><Star size={15} />{busy === 'claim_level' ? 'Claiming…' : 'Claim one level · random reward'}</button>
          {careHasMultipleReadyLevels(p) && <button className="btn secondary care-claim-all" disabled={!!busy}
            onClick={() => void act('claim_level', { level: p.level, claim_all: true })}
            data-testid="button-claim-level-all">Claim all ready levels · random rewards</button>}
        </div>}
        {reward('level')}
        {p && <LevelOdds rows={state.level_reward_odds} />}
        <p className="row-sub">Care XP is separate from your explorer level and never changes the card's original Power.</p>
      </div>
    </section>}
    {reward('companion')}

    {active && <div className="care-actions">
      <section className="care-act a-feed">
        <div className="care-act-top"><Utensils size={18} /><h3>Feed</h3><span className="care-act-mark" aria-hidden="true">Pantry</span></div>
        <CareActivityPet card={active} nickname={activeNickname} />
        <p>Food restores hunger and grants Pet XP. Larger meals include bonus Pet XP. XP carries forward across level-ups, so you can feed before claiming. You have {state.food} food. An exploring pet must return before being fed.</p>
        <CarePossibleRewards rewards={['Pet XP']} />
        <CareFeedOptions progress={p} food={state.food} busy={!!busy || !!ex} feeding={busy === 'feed'}
          onFeed={quantity => void act('feed', { quantity })} />
        {!playpenOpen && petPillPanel}
        <p className="care-feed-note">XP totals already include the bonus shown. Feed all uses all your available food; you can claim ready levels one at a time or all together. Hunger falls by 10 every hour and each exploration. Pets need more than 20 hunger and must be uninjured to explore or spar.</p>
        {reward('feed')}
      </section>

      <section className="care-act a-explore" ref={exploreActivityRef}>
        <div className="care-act-top"><Compass size={18} /><h3>Explore</h3><span className="care-act-mark" aria-hidden="true">Field map</span></div>
        <CareActivityPet card={active} nickname={activeNickname} />
        {!ex ? <><p>Choose an exploration length. Long trips unlock at level 10, Deep at 30, then a new duration tier every 10 pet levels from 40 through 100. The final tier is 420–480 minutes; no longer tiers unlock after level 100. Longer trips offer larger rewards and can bring home more Creature cards. The duration is random within your chosen range, or tap them home sooner at 20 taps per minute. A trip costs 10 hunger. Other assigned pets can explore at the same time.</p>
          <OddsPanel active={null} tiers={state.exploration_reward_tiers} />
          <CareExplorationChoice level={p?.level ?? 1} value={explorationChoices[active.id]} disabled={!!busy}
            id="select-exploration-length" onChange={tier => setExplorationChoices(current => ({ ...current, [active.id]: tier }))} />
          <button className="btn" disabled={!!busy || activeInjured || activeHunger <= 20} onClick={() => void actFromActivity('start_explore', { card_id: active.id, tier: availableExplorationTier(p?.level ?? 1, explorationChoices[active.id]) })} data-testid="button-start-explore">{busy === 'start_explore' ? 'Sending...' : activeInjured ? `Injured · ${fmtWait(activeInjuryLeft)}` : activeHunger <= 20 ? 'Feed until hunger is above 20' : 'Send exploring'}</button></>
          : <>
            <div className="care-ex-grid">
              <div><span className="eyebrow">Time left</span><strong className="mono" data-testid="text-explore-countdown">{exLeft > 0 ? fmt(exLeft) : 'Done'}</strong><div className="care-thin"><div style={{ transform: `scaleX(${timePct / 100})` }} /></div></div>
              <div><span className="eyebrow">Taps</span><strong className="mono" data-testid="text-explore-taps">{shownTaps}/{ex.required_taps}</strong><div className="care-thin t"><div style={{ transform: `scaleX(${tapPct / 100})` }} /></div></div>
            </div>
            <div className="row-sub">{ex.tier ? `${explorationTierLabel(ex.tier)} exploration · ` : ''}{ex.minutes} minute trip</div>
            <OddsPanel active={state.exploration_rewards ?? null} tiers={state.exploration_reward_tiers} />
            {tapsOpen && <button type="button" className="care-pad" ref={tapPadRef} {...tapHoldHandlers} aria-label={`Tap or hold to call ${active.name} home. Holding repeats about 3 times per second. ${shownTaps} of ${ex.required_taps} taps.`} data-testid="button-tap">
              {ripples.map((r) => <i key={r.id} className="care-ripple" style={{ left: r.x, top: r.y }} />)}
              <Hand size={26} /><strong>Tap or hold</strong><span>Hold to repeat about 3 taps per second · multi-touch works</span>
            </button>}
            <div className="care-tapstat" role="status" data-testid="text-tap-status">
              <span>Saved <b className="mono">{ex.taps}</b></span>{unsaved > 0 && <span>Pending <b className="mono">{unsaved}</b></span>}
              {tapView.error ? <span className="err">Taps not saved: {tapView.error} <button type="button" className="btn care-retry" onClick={retryTaps} data-testid="button-retry-taps"><RefreshCw size={13} /> Retry saving taps</button></span> : tapView.saving ? <span>Saving…</span> : unsaved === 0 ? <span>All saved</span> : null}
            </div>
            <div className="mg-actions">
              <button className="btn" disabled={!!busy || !canFinishServer || unsaved > 0} onClick={() => void actFromActivity('finish_explore', { task_id: ex.id })} data-testid="button-finish-explore">{busy === 'finish_explore' ? 'Returning...' : unsaved > 0 ? 'Saving taps first…' : 'Bring them home'}</button>
             </div></>}
        {reward('explore')}
      </section>

      <section className="care-act a-battle care-spar-ring">
        <div className="care-act-top"><Swords size={18} /><h3>Spar</h3><span className="care-act-mark" aria-hidden="true">Ring</span></div>
        <CareActivityPet card={active} nickname={activeNickname} />
        <p>Winning earns Pet XP; losing can cost Pet XP. One account-wide spar per minute, and only the pet that fought gains or loses Pet XP. A pet must return from exploring before it can spar; pets also need more than 20 hunger and must be uninjured.</p>
        {state.activity_reward_bonus_percent != null && <CareRewardBonus level={p?.level ?? 1} spar />}
        <CarePossibleRewards rewards={['Pet XP']} />
        <button className="btn" disabled={!!busy || !!ex || battleLeft > 0 || activeInjured || activeHunger <= 20} onClick={() => void actFromActivity('battle')} data-testid="button-battle"><Dices size={15} />{busy === 'battle' ? 'Rolling...' : ex ? 'Out exploring' : activeInjured ? `Injured · ${fmtWait(activeInjuryLeft)}` : activeHunger <= 20 ? 'Feed until hunger is above 20' : battleLeft > 0 ? 'Spar cooldown active' : 'Spar'}</button>
        {reward('battle')}
      </section>
    </div>}

    <CareActivities state={state} activeNickname={activeNickname} busy={!!busy || unsaved > 0} serverNow={serverNow} act={actFromActivity} reward={reward} />
    <section className="soft-panel care-cells"><FusionCellIcon size={22} /><div className="row-main"><div className="row-title">Fusion Cells · {state.fusion_cells}</div><div className="row-sub">Each fusion in the lab uses one cell. Earn them by chance from care level rewards, cleaning or crates.</div></div><Link href="/fusion" className="btn secondary" data-testid="link-care-fusion">Fusion lab</Link></section>
    {playpenOpen && playpenPet && <CarePlaypenOverlay
      key={playpenPet.card.id}
      pet={playpenPet}
      pets={playpenPets}
      userId={userId}
      availablePets={owned}
      liveLevels={Object.fromEntries(petSlots.map((slot) => [slot.card.id, slot.progress.level]))}
      slotCount={slotCount}
      coinBalance={coinBalance}
      nextSlotCost={nextSlotCost}
      food={state.food}
      petPillCount={state.pet_pills ?? 0}
      petPillContent={petPillPanel}
      secondsUntilCosmetic={playpen.session?.seconds_until_cosmetic ?? 7200}
      dailyCapsReached={playpen.session?.daily_caps_reached ?? null}
      reward={playpenReward}
      busy={!!busy || quickFeeding || playpen.busy}
      error={playpen.error}
      training={playpenTraining?.card_id === playpenPet.card.id ? playpenTraining : null}
      trainingLoading={playpenTrainingLoading || (!!playpenTraining && playpenTraining.card_id !== playpenPet.card.id)}
      trainingBusy={playpenTrainingBusy}
      trainingError={playpenTrainingError || null}
      sparOpponents={owned.filter((card) => card.id !== playpenPet.card.id)}
      sparCanStart={!sparDisabledMessage}
      sparDisabledMessage={sparDisabledMessage}
      sparQuickFeedContent={activeHunger <= 20 && !activePetSlot?.exploration
        ? <div className="playpen-spar-quick-feed" data-testid="panel-playpen-spar-quick-feed">
          <div>
            <strong>Hunger {activeHunger}/100</strong>
            <span>{quickFeedFood > 0
              ? `Quick feed uses ${quickFeedFood} food to fill hunger.`
              : 'No food available to feed this pet.'}</span>
          </div>
          <button className="playpen-spar-feed-button" type="button" disabled={!!busy || quickFeeding || quickFeedFood < 1}
            onClick={() => void quickFeedToFull()} data-testid="button-playpen-spar-quick-feed">
            <Utensils size={15} aria-hidden="true" />
            {quickFeeding ? 'Feeding…' : quickFeedFood > 0 ? `Quick feed to full · ${quickFeedFood} food` : 'Need food'}
          </button>
        </div>
        : null}
      renderArt={(card, effects = true) => <CareArt card={card} effects={effects} />}
      renderActivityPage={renderPlaypenActivityPage}
      onClose={() => setPlaypenOpen(false)}
      onClaimLevel={async (claimAll = false, onError) => {
        let claimEvent: CareEvent | null = null;
        const claimed = await act(
          'claim_level',
          { level: playpenPet.progress.level, claim_all: claimAll },
          false,
          undefined,
          false,
          (event) => { claimEvent = event; },
          onError,
        );
        return claimed ? claimEvent : null;
      }}
      onViewLevelCrate={(opening) => setOpenings([opening])}
      onSwapPet={async (cardId) => {
        const slot = petSlots.find((candidate) => candidate.card.id === cardId);
        if (!slot || slot.card.id === active?.id) return;
        setSlotPicker(null);
        await act('activate_slot', { slot_number: slot.slot_number }, true, slot.slot_number, true);
      }}
      onAssignSlot={async (slotNumber, cardId) => {
        const assigned = await act('assign_slot', { slot_number: slotNumber, card_id: cardId }, true, slotNumber, true);
        if (!assigned) return false;
        return act('activate_slot', { slot_number: slotNumber }, true, slotNumber, true);
      }}
      onRemoveSlot={(slotNumber) => act('remove_slot', { slot_number: slotNumber }, true, slotNumber, true)}
      onBuySlot={() => act('buy_slot', {}, true)}
      onInvestTraining={investPlaypenTraining}
      onFeed={(quantity) => activePetSlot
        ? act('feed_slot', { card_id: activePetSlot.card.id, quantity }, true, activePetSlot.slot_number, true)
        : Promise.resolve(false)}
      onClean={async () => {
        const sessionId = playpen.session?.session_id;
        if (!activePetSlot || !sessionId) return null;
        let treasures: CareTreasureReward[] = [];
        const success = await act(
          'clean',
          { card_id: activePetSlot.card.id, playpen_session_id: sessionId },
          false,
          activePetSlot.slot_number,
          true,
          (event) => { treasures = event.treasures ?? []; },
        );
        if (!success) return null;
        if (treasures.length > 0) refreshRef.current();
        return treasures;
      }}
      onBallCatch={completePlaypenBallCatch}
      onPetTap={completePlaypenPetTap}
      onSparComplete={async (extraTaps, onError) => {
          if (!active || !activePetSlot) {
            onError('The active Care Den pet is no longer available. Reopen the Playpen before sparring again.');
            return null;
          }
          try {
            await playpen.ensureActive();
          } catch (cause) {
            const message = errText(cause, 'Could not refresh the Care Den session before saving this spar. Retry the result.');
            onError(message);
            return null;
          }
          let xpEarned: number | null = null;
          const success = await act(
            'battle',
            { card_id: active.id, playpen_spar_extra_taps: extraTaps },
            false,
            activePetSlot.slot_number,
            false,
            (event) => { xpEarned = Number.isFinite(event.xp_change) ? event.xp_change! : 0; },
            onError,
          );
          return success ? xpEarned : null;
        }}
      onHeartbeatActivity={playpen.onActivity}
    />}
  </div>;
}
