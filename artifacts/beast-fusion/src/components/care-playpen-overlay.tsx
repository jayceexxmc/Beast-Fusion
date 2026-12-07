import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { ArrowLeft, ArrowUp, Brush, ChevronDown, Clock3, Heart, Home, LoaderCircle, PawPrint, Star, Trash2, Trophy, Utensils, X } from 'lucide-react';
import { cardHasElement, cardImageUrl, type CardRecord } from '@/lib/beast-db';
import { careFeedPreview, type CareEvent, type CareExploration, type CareFeedQuantity, type CarePlaypenBallResult, type CarePlaypenPetTapResult, type CarePlaypenStat, type CarePlaypenTraining, type CareProgress, type CareTreasureReward } from '@/lib/care-db';
import { playerErrorMessage } from '@/lib/player-message';
import type { CrateOpening } from '@/lib/economy-db';
import { GAME_TIME_ZONE, gameDateKey } from '@/lib/game-time';
import { careHasMultipleReadyLevels } from '@/lib/care-level-utils';
import { petPillCostForLevels } from '@/lib/pet-pill-policy';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { getAmericanSeason } from '@/lib/seasons';
import type { CosmeticItem } from '@/lib/cosmetics-db';
import { CarePetPicker } from './care-pet-picker';
import { CareReward } from './care-reward';
import yardScene from '@assets/file_00000000e4f081f5b5704fc29e82c9ee_1793127137308.png';
import nightYardScene from '@assets/file_00000000c5b881f9bfbefd424a2e0e84_1793159052310.png';
import halloweenDayYardScene from '@assets/file_00000000fc6881f99cc04cd0994190b8_1793159091818.png';
import halloweenNightYardScene from '@assets/file_00000000358081f98978eb976db3ba74_1793159091840.png';
import fallDayYardScene from '@assets/file_00000000b92881f9ada4702439c45a51_1793159224481.png';
import fallNightYardScene from '@assets/file_00000000033c81f98357b194d38dfe65_1793159228040.png';
import winterDayYardScene from '@assets/0_9567_1793161948084.png';
import winterNightYardScene from '@assets/0_9568_1793161950511.png';
import dirtyPetOverlay from '@/assets/care-dirty-overlay.png';
import cleaningSponge from '@assets/file_000000001fac81f5ab060330c7c9bcb7_1793128001283.png';
import playpenBall from '@assets/file_00000000625081f5a07208d950fd96b8_1793128066728.png';
import explorationBindle from '@assets/file_00000000302081f5a02fd11a1f7bca26_1793128107023.png';
import playpenTreat from '@assets/file_000000007e9c81f9b56080c5b34a220e_1793130053363.png';
import { CarePlaypenBottomNav, type CarePlaypenPageKey } from './care-playpen-bottom-nav';
import { CarePlaypenDecathlon } from './care-playpen-decathlon';
import { CarePlaypenSparGame } from './care-playpen-spar-game';
import { TreasureRewardCelebration } from './treasure-reward-celebration';
import './care-playpen-overlay.css';

export type CarePlaypenPet = {
  card: CardRecord;
  slotNumber: number;
  nickname: string | null;
  progress: CareProgress;
  exploration: CareExploration | null;
  explorationTimeLeft: string | null;
  hunger: number;
  cleanliness: number;
  cleanTimeLeft: string;
  dirty: boolean;
};

export type CarePlaypenReward = {
  secondsAwarded: number;
  coins: number;
  accountXp: number;
  petXp: number;
  totalActiveSeconds: number;
  secondsUntilCosmetic: number;
  cosmetic: CosmeticItem | null;
};

export type CarePlaypenOverlayProps = {
  pet: CarePlaypenPet;
  pets: CarePlaypenPet[];
  userId: string;
  availablePets: CardRecord[];
  liveLevels: Record<string, number>;
  slotCount: number;
  coinBalance: number;
  nextSlotCost: number;
  food: number;
  petPillCount: number;
  petPillContent: ReactNode;
  secondsUntilCosmetic: number;
  dailyCapsReached: { coins: boolean; account_xp: boolean; pet_xp: boolean } | null;
  reward: CarePlaypenReward | null;
  busy: boolean;
  error: string | null;
  training: CarePlaypenTraining | null;
  trainingLoading: boolean;
  trainingBusy: boolean;
  trainingError: string | null;
  sparOpponents: CardRecord[];
  sparCanStart: boolean;
  sparDisabledMessage: string | null;
  sparQuickFeedContent: ReactNode;
  renderArt(card: CardRecord, effects?: boolean): ReactNode;
  renderActivityPage(page: CarePlaypenPageKey): ReactNode;
  onClose(): void;
  onClaimLevel(claimAll?: boolean, onError?: (message: string) => void): Promise<CareEvent | null>;
  onViewLevelCrate(opening: CrateOpening): void;
  onSwapPet(cardId: string): Promise<void> | void;
  onAssignSlot(slotNumber: number, cardId: string): Promise<boolean>;
  onRemoveSlot(slotNumber: number): Promise<boolean>;
  onBuySlot(): Promise<boolean>;
  onInvestTraining(stat: CarePlaypenStat): Promise<boolean>;
  onFeed(quantity: CareFeedQuantity): Promise<boolean>;
  onClean(): Promise<CareTreasureReward[] | null>;
  onBallCatch(): Promise<CarePlaypenBallResult>;
  onPetTap(): Promise<CarePlaypenPetTapResult>;
  onSparComplete(extraTaps: number, onError: (message: string) => void): Promise<number | null>;
  onHeartbeatActivity(): void;
};

const clamp = (value: number) => Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
const formatClock = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remainder = safe % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${minutes}m ${String(remainder).padStart(2, '0')}s`;
};
const formatBallCooldown = (seconds: number) => seconds < 60
  ? `${seconds}s`
  : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const waitForFetchFrame = () => new Promise<void>((resolve) => {
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
});
const waitForFetchDelay = (milliseconds: number) => new Promise<void>((resolve) => {
  window.setTimeout(resolve, milliseconds);
});
const CLEANUP_POOP_SPOTS = [
  { id: 'garden-left', left: '13%', top: '25%' },
  { id: 'garden-right', left: '81%', top: '27%' },
  { id: 'lower-left', left: '18%', top: '73%' },
  { id: 'lower-right', left: '78%', top: '71%' },
] as const;
const EASTERN_HOUR_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: GAME_TIME_ZONE,
  hour: '2-digit',
  hourCycle: 'h23',
});
const isEasternNightTime = (date = new Date()) => {
  const hour = Number(EASTERN_HOUR_FORMATTER.format(date));
  return hour >= 18 || hour < 6;
};
const isEasternOctober = (date = new Date()) => gameDateKey(date).slice(5, 7) === '10';
type PlaypenIdlePose = 'none' | 'rest' | 'lean-left' | 'lean-right' | 'tilt-left' | 'tilt-right' | 'shake' | 'spin' | 'stretch';
const PLAYPEN_IDLE_POSES: PlaypenIdlePose[] = ['rest', 'lean-left', 'lean-right', 'tilt-left', 'tilt-right', 'shake', 'spin', 'stretch'];
const PLAYPEN_HEART_COLORS = ['#ff5d8f', '#ffaf45', '#ffe34d', '#65dc98', '#55c9ff', '#a784ff', '#f47dff'] as const;
type FloatingPetHeart = { id: number; color: string; offset: number };

export function CarePlaypenOverlay({
  pet, pets, userId, availablePets, liveLevels, slotCount, coinBalance, nextSlotCost, food, petPillCount, petPillContent, secondsUntilCosmetic, dailyCapsReached, reward, busy, error,
  training, trainingLoading, trainingBusy, trainingError, sparOpponents, sparCanStart, sparDisabledMessage, sparQuickFeedContent, renderArt, renderActivityPage,
  onClose, onClaimLevel, onViewLevelCrate, onSwapPet, onAssignSlot, onRemoveSlot, onBuySlot, onInvestTraining, onFeed, onClean, onBallCatch, onPetTap, onSparComplete, onHeartbeatActivity,
}: CarePlaypenOverlayProps) {
  const [happiness, setHappiness] = useState(() => 35 + Math.floor(Math.random() * 61));
  const [nightBackground, setNightBackground] = useState(() => isEasternNightTime());
  const [halloweenBackground, setHalloweenBackground] = useState(() => isEasternOctober());
  const [fallBackground, setFallBackground] = useState(() => getAmericanSeason() === 'fall');
  const [winterBackground, setWinterBackground] = useState(() => getAmericanSeason() === 'winter');
  const [playState, setPlayState] = useState<'idle' | 'jump' | 'ball'>('idle');
  const [idleHopping, setIdleHopping] = useState(false);
  const [idleFlying, setIdleFlying] = useState(false);
  const [idlePose, setIdlePose] = useState<PlaypenIdlePose>('none');
  const [safeHopRise, setSafeHopRise] = useState(18);
  const [safeFlightRise, setSafeFlightRise] = useState(72);
  const [flightOffset, setFlightOffset] = useState({ x: 0, y: 0 });
  const [page, setPage] = useState<CarePlaypenPageKey | null>(null);
  const [wanderOffset, setWanderOffset] = useState({ x: 0, y: 0 });
  const [floatingPetHearts, setFloatingPetHearts] = useState<FloatingPetHeart[]>([]);
  const [motionReduced, setMotionReduced] = useState(() => shouldReduceMotion());
  const [feedChoice, setFeedChoice] = useState<CareFeedQuantity>(1);
  const [feedback, setFeedback] = useState('');
  const [showSavingNotice, setShowSavingNotice] = useState(false);
  const [levelClaimEvent, setLevelClaimEvent] = useState<CareEvent | null>(null);
  const [levelClaimError, setLevelClaimError] = useState('');
  const [trophyReward, setTrophyReward] = useState<NonNullable<CarePlaypenBallResult['trophy']> | null>(null);
  const [trophyRewardImageUrl, setTrophyRewardImageUrl] = useState<string | null>(null);
  const [cosmeticReward, setCosmeticReward] = useState<CosmeticItem | null>(null);
  const [treasureRewards, setTreasureRewards] = useState<CareTreasureReward[]>([]);
  const [claimLevelBusy, setClaimLevelBusy] = useState(false);
  const [claimingAllLevels, setClaimingAllLevels] = useState(false);
  const [dragFood, setDragFood] = useState<{ x: number; y: number } | null>(null);
  const [spongePosition, setSpongePosition] = useState<{ x: number; y: number } | null>(null);
  const [swapping, setSwapping] = useState(false);
  const [showRoster, setShowRoster] = useState(false);
  const [assigningSlot, setAssigningSlot] = useState<number | null>(null);
  const [confirmRemoveSlot, setConfirmRemoveSlot] = useState<number | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [clearedPoopSpots, setClearedPoopSpots] = useState<string[]>([]);
  const [feedBusy, setFeedBusy] = useState(false);
  const [ballPosition, setBallPosition] = useState<{ x: number; y: number } | null>(null);
  const [ballDragging, setBallDragging] = useState(false);
  const [ballBusy, setBallBusy] = useState(false);
  const [fetchPhase, setFetchPhase] = useState<'idle' | 'waiting' | 'chasing' | 'catching' | 'returning'>('idle');
  const [fetchOffset, setFetchOffset] = useState({ x: 0, y: 0 });
  const [ballCooldownUntil, setBallCooldownUntil] = useState<number | null>(null);
  const [ballCooldownSeconds, setBallCooldownSeconds] = useState(0);
  const [chaseDirection, setChaseDirection] = useState<'left' | 'right'>('right');
  const artRef = useRef<HTMLDivElement>(null);
  const petCardAnchorRef = useRef<HTMLDivElement>(null);
  const petArtRef = useRef<HTMLDivElement>(null);
  const petPlayButtonRef = useRef<HTMLButtonElement>(null);
  const yardRef = useRef<HTMLElement>(null);
  const rubRef = useRef<{ pointerId: number; x: number; y: number; distance: number; startedOverArt: boolean; touchedArt: boolean } | null>(null);
  const ballDragRef = useRef<{ pointerId: number; x: number; y: number; distance: number } | null>(null);
  const ballPositionRef = useRef<{ x: number; y: number } | null>(null);
  const ballBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const keyboardRub = useRef<{ direction: string; distance: number }>({ direction: '', distance: 0 });
  const happinessRef = useRef(happiness);
  const petTapHeartIdRef = useRef(0);
  const timers = useRef<number[]>([]);
  const levelRewardDialogRef = useRef<HTMLElement | null>(null);
  const trophyRewardDialogRef = useRef<HTMLElement | null>(null);
  const cosmeticRewardDialogRef = useRef<HTMLElement | null>(null);
  const seenCosmeticRewardKeyRef = useRef<string | null>(null);
  const activePetName = pet.nickname || pet.card.pet_nickname || pet.card.name;
  const nextPetPillCost = petPillCostForLevels(pet.progress.level, 1);
  const petIsExploring = !!pet.exploration;
  const isAirPet = cardHasElement(pet.card, 'Air');
  const isDecathlon = page === 'compete';
  const yardBackground = halloweenBackground
    ? (nightBackground ? halloweenNightYardScene : halloweenDayYardScene)
    : winterBackground
      ? (nightBackground ? winterNightYardScene : winterDayYardScene)
      : fallBackground
        ? (nightBackground ? fallNightYardScene : fallDayYardScene)
        : (nightBackground ? nightYardScene : yardScene);
  const level = Math.max(1, pet.progress.level || 1);
  const canClaimLevel = pet.progress.needed > 0 && pet.progress.xp >= pet.progress.needed;
  useEffect(() => {
    if (!busy) {
      setShowSavingNotice(false);
      return;
    }
    const timeout = window.setTimeout(() => setShowSavingNotice(true), 600);
    return () => window.clearTimeout(timeout);
  }, [busy]);
  useEffect(() => {
    if (!reward?.cosmetic || levelClaimEvent) return;
    const rewardKey = `${reward.cosmetic.id}:${reward.totalActiveSeconds}`;
    if (seenCosmeticRewardKeyRef.current === rewardKey) return;
    seenCosmeticRewardKeyRef.current = rewardKey;
    setCosmeticReward(reward.cosmetic);
  }, [levelClaimEvent, reward?.cosmetic, reward?.totalActiveSeconds]);
  useEffect(() => {
    if (cosmeticReward) cosmeticRewardDialogRef.current?.focus();
  }, [cosmeticReward]);
  useEffect(() => {
    if (!trophyReward?.image_path) {
      setTrophyRewardImageUrl(null);
      return;
    }
    let current = true;
    setTrophyRewardImageUrl(null);
    void cardImageUrl(`shared:${trophyReward.image_path}`)
      .then((url) => { if (current) setTrophyRewardImageUrl(url); })
      .catch(() => { if (current) setTrophyRewardImageUrl(null); });
    return () => { current = false; };
  }, [trophyReward?.id, trophyReward?.image_path]);
  useEffect(() => {
    if (!trophyReward) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    trophyRewardDialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      else petPlayButtonRef.current?.focus({ preventScroll: true });
    };
  }, [petPlayButtonRef, trophyReward]);
  const xpPercent = pet.progress.needed > 0 ? clamp((pet.progress.xp / pet.progress.needed) * 100) : 100;
  const isPetPage = page == null || page === 'feed' || page === 'clean' || page === 'play';
  const idleMotionPaused = page !== null || petIsExploring || motionReduced || showRoster || swapping || busy || playState !== 'idle';
  const flightStyle = {
    transform: `translate3d(${flightOffset.x}px, ${flightOffset.y}px, 0)`,
    '--air-flight-mid-x': `${Math.round(flightOffset.x * 0.48)}px`,
    '--air-flight-low-x': `${Math.round(flightOffset.x * 0.82)}px`,
    '--air-flight-x': `${flightOffset.x}px`,
    '--air-flight-y': '0px',
    '--air-flight-first-rise': `-${Math.min(18, safeFlightRise)}px`,
    '--air-flight-rise': `-${safeFlightRise}px`,
    '--air-flight-low-rise': `-${Math.round(safeFlightRise * 0.52)}px`,
    '--playpen-hop-rise': `-${safeHopRise}px`,
    '--playpen-hop-settle-rise': `-${Math.round(safeHopRise * 0.82)}px`,
  } as CSSProperties;
  const poopSpotsRemaining = Math.max(0, CLEANUP_POOP_SPOTS.length - clearedPoopSpots.length);
  const mood = petIsExploring
    ? '🧭'
    : cleaning
      ? '🧼'
      : playState === 'ball'
        ? '🐕‍🦺'
        : happiness >= 85
          ? '🥰'
          : happiness >= 60
            ? '😊'
            : happiness >= 35
              ? '😐'
              : '🥺';
  const feedCount = (quantity: CareFeedQuantity) => quantity === 'max' ? food : quantity;
  const pageTitles: Record<CarePlaypenPageKey, string> = {
    train: 'Train',
    compete: 'Decathlon',
    feed: 'Feed',
    breed: 'Breed',
    clean: 'Clean',
    play: 'Play',
    spar: 'Spar',
    explore: 'Explore',
  };
  const careStats = useMemo(() => [
    { label: 'Hunger', value: clamp(pet.hunger), tone: 'hunger', icon: Utensils },
    { label: 'Clean', value: clamp(pet.cleanliness), tone: 'clean', icon: Brush },
    { label: 'Happy', value: happiness, tone: 'happy', icon: Heart },
  ], [pet.hunger, pet.cleanliness, happiness]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const claimReadyLevel = async (claimAll = false) => {
    if (!canClaimLevel || busy || claimLevelBusy) return;
    setLevelClaimError('');
    setClaimLevelBusy(true);
    setClaimingAllLevels(claimAll);
    try {
      const event = await onClaimLevel(claimAll, setLevelClaimError);
      if (event) {
        setLevelClaimError('');
        setLevelClaimEvent(event);
      } else {
        setLevelClaimError((current) => current || 'The claim did not finish. Your XP is safe; tap to retry.');
      }
    } catch (error) {
      setLevelClaimError(playerErrorMessage(error, 'Could not claim this level. Your XP is safe; please try again.'));
    } finally {
      setClaimLevelBusy(false);
      setClaimingAllLevels(false);
    }
  };

  useEffect(() => {
    if (!levelClaimEvent) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = levelRewardDialogRef.current;
    if (dialog) {
      dialog.scrollTop = 0;
      dialog.focus({ preventScroll: true });
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setLevelClaimEvent(null);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [levelClaimEvent]);

  useEffect(() => {
    let intervalId: number | undefined;
    const updateBackground = () => {
      const now = new Date();
      setNightBackground(isEasternNightTime(now));
      setHalloweenBackground(isEasternOctober(now));
      setFallBackground(getAmericanSeason(now) === 'fall');
      setWinterBackground(getAmericanSeason(now) === 'winter');
    };
    const delayToNextMinute = 60_000 - (Date.now() % 60_000);
    const timeoutId = window.setTimeout(() => {
      updateBackground();
      intervalId = window.setInterval(updateBackground, 60_000);
    }, delayToNextMinute);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    const updateMotionPreference = () => setMotionReduced(shouldReduceMotion());
    window.addEventListener('beast-motion-preference-change', updateMotionPreference);
    return () => window.removeEventListener('beast-motion-preference-change', updateMotionPreference);
  }, []);

  useEffect(() => {
    const stage = artRef.current;
    const anchor = petCardAnchorRef.current;
    if (!stage || !anchor) return;
    const measureSafeMovement = () => {
      const verticalRoom = Math.max(0, (stage.clientHeight - anchor.clientHeight) / 2 - 10);
      setSafeHopRise(Math.min(30, verticalRoom));
      setSafeFlightRise(Math.min(96, verticalRoom));
    };
    measureSafeMovement();
    const observer = new ResizeObserver(measureSafeMovement);
    observer.observe(stage);
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [page, pet.card.id]);

  useEffect(() => {
    if (ballCooldownUntil == null) {
      setBallCooldownSeconds(0);
      return;
    }
    const updateCooldown = () => {
      const remaining = Math.max(0, Math.ceil((ballCooldownUntil - Date.now()) / 1000));
      setBallCooldownSeconds(remaining);
      if (remaining === 0) setBallCooldownUntil(null);
    };
    updateCooldown();
    const interval = window.setInterval(updateCooldown, 250);
    return () => window.clearInterval(interval);
  }, [ballCooldownUntil]);

  useEffect(() => {
    const storageKey = `care-playpen-ball-ready-at:${userId}`;
    let readyAt = 0;
    try {
      readyAt = Number(window.sessionStorage.getItem(storageKey)) || 0;
    } catch {
      // Cooldown display remains available for the current session if storage is blocked.
    }
    setBallCooldownUntil(readyAt > Date.now() ? readyAt : null);
    setBallCooldownSeconds(Math.max(0, Math.ceil((readyAt - Date.now()) / 1000)));
    if (readyAt <= Date.now()) {
      try { window.sessionStorage.removeItem(storageKey); } catch { /* Ignore unavailable storage. */ }
    }
  }, [userId]);

  useEffect(() => {
    if (idleMotionPaused) {
      setWanderOffset({ x: 0, y: 0 });
      setIdleHopping(false);
      setIdleFlying(false);
      setIdlePose('none');
      setFlightOffset({ x: 0, y: 0 });
      return;
    }

    let timeoutId: number | undefined;
    let hopStartTimeoutId: number | undefined;
    let hopEndTimeoutId: number | undefined;
    let poseEndTimeoutId: number | undefined;
    let stopped = false;
    const wander = () => {
      if (stopped) return;
      if (isAirPet && Math.random() < 0.24) {
        const yardBounds = yardRef.current?.getBoundingClientRect();
        const petBounds = petArtRef.current?.getBoundingClientRect();
        const leftRoom = yardBounds && petBounds ? Math.max(0, petBounds.left - yardBounds.left - 14) : 90;
        const rightRoom = yardBounds && petBounds ? Math.max(0, yardBounds.right - petBounds.right - 14) : 90;
        const preferredDirection = Math.random() < 0.5 ? -1 : 1;
        const preferredRoom = preferredDirection < 0 ? leftRoom : rightRoom;
        const alternateRoom = preferredDirection < 0 ? rightRoom : leftRoom;
        const direction = preferredRoom >= 24
          ? preferredDirection
          : alternateRoom >= 24 ? -preferredDirection : preferredDirection;
        const availableDistance = direction > 0 ? rightRoom : leftRoom;
        const desiredDistance = yardBounds ? Math.min(240, yardBounds.width * 0.3) : 100;
        const travelDistance = Math.min(desiredDistance, availableDistance);
        if (travelDistance >= 24) {
          setIdleHopping(false);
          setIdlePose('none');
          setWanderOffset({ x: 0, y: 0 });
          setFlightOffset({ x: direction * travelDistance, y: 0 });
          setIdleFlying(true);
          timeoutId = window.setTimeout(() => {
            if (stopped) return;
            setIdleFlying(false);
            setFlightOffset({ x: 0, y: 0 });
            timeoutId = window.setTimeout(wander, 4200 + Math.random() * 3000);
          }, 3100);
          return;
        }
      }
      const stageBounds = artRef.current?.getBoundingClientRect();
      const petBounds = petCardAnchorRef.current?.getBoundingClientRect();
      const horizontalRoom = stageBounds && petBounds
        ? Math.max(0, (stageBounds.width - petBounds.width) / 2 - 30)
        : 12;
      const verticalRoom = stageBounds && petBounds
        ? Math.max(0, (stageBounds.height - petBounds.height) / 2 - 30)
        : 12;
      const radiusLimit = Math.min(44, horizontalRoom, verticalRoom);
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.sqrt(Math.random()) * radiusLimit;
      setWanderOffset({
        x: Math.round(Math.cos(angle) * radius),
        y: Math.round(Math.sin(angle) * radius),
      });
      setIdleHopping(false);
      if (Math.random() < 0.3) {
        setIdlePose('none');
        hopStartTimeoutId = window.setTimeout(() => {
          if (stopped) return;
          setIdleHopping(true);
          hopEndTimeoutId = window.setTimeout(() => setIdleHopping(false), 820);
        }, 700 + Math.random() * 1300);
      } else {
        const pose = PLAYPEN_IDLE_POSES[Math.floor(Math.random() * PLAYPEN_IDLE_POSES.length)];
        setIdlePose(pose);
        const poseDuration = pose === 'spin' ? 1500 : pose === 'rest' ? 1800 : 1050;
        poseEndTimeoutId = window.setTimeout(() => {
          if (!stopped) setIdlePose('none');
        }, poseDuration);
      }
      timeoutId = window.setTimeout(() => {
        if (stopped) return;
        setIdleHopping(false);
        setIdlePose('none');
        setWanderOffset({ x: 0, y: 0 });
        timeoutId = window.setTimeout(wander, 4200 + Math.random() * 3000);
      }, 4500 + Math.random() * 1500);
    };

    timeoutId = window.setTimeout(wander, 1000 + Math.random() * 2000);
    return () => {
      stopped = true;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      if (hopStartTimeoutId !== undefined) window.clearTimeout(hopStartTimeoutId);
      if (hopEndTimeoutId !== undefined) window.clearTimeout(hopEndTimeoutId);
      if (poseEndTimeoutId !== undefined) window.clearTimeout(poseEndTimeoutId);
    };
  }, [page, petIsExploring, isAirPet, motionReduced, showRoster, swapping, busy, playState, pet.card.id, idleMotionPaused]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      timers.current.forEach(window.clearTimeout);
    };
  }, [onClose]);

  useEffect(() => {
    if (!petIsExploring) return;
    rubRef.current = null;
    ballDragRef.current = null;
    setBallDragging(false);
    setBallPosition(null);
    ballPositionRef.current = null;
    setFetchOffset({ x: 0, y: 0 });
    setFetchPhase('idle');
    setPlayState('idle');
  }, [petIsExploring, pet.exploration?.id]);

  useEffect(() => {
    if (page === 'clean' && pet.dirty) setClearedPoopSpots([]);
  }, [page, pet.card.id, pet.dirty]);

  const giveHappiness = useCallback((maxIncrease: number, message: string) => {
    const increase = 3 + Math.floor(Math.random() * Math.max(1, maxIncrease));
    happinessRef.current = Math.min(100, happinessRef.current + increase);
    setHappiness(happinessRef.current);
    setFeedback(message);
    timers.current.push(window.setTimeout(() => setFeedback(''), 1800));
    onHeartbeatActivity();
  }, [onHeartbeatActivity]);

  const showPetTapHeart = () => {
    const heart: FloatingPetHeart = {
      id: ++petTapHeartIdRef.current,
      color: PLAYPEN_HEART_COLORS[Math.floor(Math.random() * PLAYPEN_HEART_COLORS.length)],
      offset: Math.round((Math.random() - 0.5) * 62),
    };
    setFloatingPetHearts((current) => [...current.slice(-5), heart]);
    timers.current.push(window.setTimeout(() => {
      setFloatingPetHearts((current) => current.filter((item) => item.id !== heart.id));
    }, 1250));
  };

  const feed = useCallback(async (quantity: CareFeedQuantity) => {
    const count = quantity === 'max' ? food : quantity;
    if (petIsExploring || feedBusy || busy || food < 1 || count < 1 || count > food) return;
    setFeedBusy(true);
    try {
      const success = await onFeed(quantity);
      if (success) {
        giveHappiness(7, `${activePetName} enjoyed a meal`);
      }
    } catch {
      // Parent-owned errors are rendered in the persistent status area.
    } finally {
      setFeedBusy(false);
    }
  }, [activePetName, busy, feedBusy, food, giveHappiness, onFeed, petIsExploring]);

  const tryDropFood = useCallback(async (x: number, y: number) => {
    setDragFood(null);
    const target = document.elementFromPoint(x, y);
    if (target && petArtRef.current?.contains(target)) await feed(feedChoice);
  }, [feed, feedChoice]);

  const placeBallAt = (clientX: number, clientY: number) => {
    const bounds = yardRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    const nextPosition = {
      x: Math.max(20, Math.min(bounds.width - 20, clientX - bounds.left)),
      y: Math.max(20, Math.min(bounds.height - 20, clientY - bounds.top)),
    };
    ballPositionRef.current = nextPosition;
    setBallPosition(nextPosition);
    return nextPosition;
  };

  const onOverlayPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragFood) setDragFood({ x: event.clientX, y: event.clientY });
    const ballDrag = ballDragRef.current;
    if (ballDrag && ballDrag.pointerId === event.pointerId) {
      const dx = event.clientX - ballDrag.x;
      const dy = event.clientY - ballDrag.y;
      ballDrag.distance += Math.hypot(dx, dy);
      ballDrag.x = event.clientX;
      ballDrag.y = event.clientY;
      placeBallAt(event.clientX, event.clientY);
      const stageBounds = artRef.current?.getBoundingClientRect();
      if (stageBounds) setChaseDirection(event.clientX < stageBounds.left + stageBounds.width / 2 ? 'left' : 'right');
      setPlayState('ball');
    }
    const rub = rubRef.current;
    if (!rub || rub.pointerId !== event.pointerId) return;
    setSpongePosition({ x: event.clientX, y: event.clientY });
    const dx = event.clientX - rub.x;
    const dy = event.clientY - rub.y;
    const bounds = petArtRef.current?.getBoundingClientRect();
    const overArt = bounds && event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
    if (overArt) {
      rub.touchedArt = true;
      rub.distance += Math.hypot(dx, dy);
    }
    rub.x = event.clientX;
    rub.y = event.clientY;
  };

  const onOverlayPointerUp = async (event: PointerEvent<HTMLDivElement>) => {
    if (dragFood) {
      await tryDropFood(event.clientX, event.clientY);
      return;
    }
    const ballDrag = ballDragRef.current;
    if (ballDrag && ballDrag.pointerId === event.pointerId) {
      ballDragRef.current = null;
      setBallDragging(false);
      if (ballDrag.distance < 70) {
        setPlayState('idle');
        setFeedback('Drag and swipe the ball farther for a throw.');
        timers.current.push(window.setTimeout(() => setFeedback(''), 1800));
        return;
      }
      await finishBallCatch(placeBallAt(event.clientX, event.clientY) ?? ballPositionRef.current ?? undefined);
      return;
    }
    const rub = rubRef.current;
    if (!rub || rub.pointerId !== event.pointerId) return;
    rubRef.current = null;
    setSpongePosition(null);
    if (page !== 'clean' || !(rub.startedOverArt || rub.touchedArt) || rub.distance < 55 || !pet.dirty || busy || cleaning) return;
    if (poopSpotsRemaining > 0) {
      setFeedback(`Clear the ${poopSpotsRemaining} remaining mess ${poopSpotsRemaining === 1 ? 'spot' : 'spots'} first.`);
      timers.current.push(window.setTimeout(() => setFeedback(''), 1800));
      return;
    }
    await cleanAfterGesture();
  };

  const startRub = (event: PointerEvent<HTMLDivElement>) => {
    if (petIsExploring || page !== 'clean' || !pet.dirty || busy || cleaning || dragFood) return;
    const bounds = petArtRef.current?.getBoundingClientRect();
    if (!bounds || event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) return;
    event.preventDefault();
    rubRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, startedOverArt: true, touchedArt: true };
    setSpongePosition({ x: event.clientX, y: event.clientY });
  };

  const startSpongeRub = (event: PointerEvent<HTMLButtonElement>) => {
    if (petIsExploring || page !== 'clean' || !pet.dirty || busy || cleaning || dragFood) return;
    event.preventDefault();
    rubRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, startedOverArt: false, touchedArt: false };
    setSpongePosition({ x: event.clientX, y: event.clientY });
  };

  const cleanAfterGesture = useCallback(async () => {
    if (petIsExploring || !pet.dirty || busy || cleaning) return;
    setCleaning(true);
    try {
      const rewards = await onClean();
      if (rewards !== null) {
        if (rewards.length) setTreasureRewards(rewards);
        giveHappiness(6, `${activePetName} is fresh again`);
      }
    } catch {
      // Parent-owned errors are rendered in the persistent status area.
    } finally {
      setCleaning(false);
    }
  }, [activePetName, busy, cleaning, giveHappiness, onClean, pet.dirty, petIsExploring]);

  const startBallCooldown = useCallback((seconds: number) => {
    const safeSeconds = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
    const until = safeSeconds > 0 ? Date.now() + safeSeconds * 1000 : null;
    if (mountedRef.current) {
      setBallCooldownUntil(until);
      setBallCooldownSeconds(safeSeconds);
    }
    try {
      const storageKey = `care-playpen-ball-ready-at:${userId}`;
      if (until) window.sessionStorage.setItem(storageKey, String(until));
      else window.sessionStorage.removeItem(storageKey);
    } catch {
      // The server still enforces the cooldown if browser storage is unavailable.
    }
  }, [userId]);

  const finishBallCatch = useCallback(async (requestedTarget?: { x: number; y: number }) => {
    if (petIsExploring || ballBusyRef.current || ballCooldownSeconds > 0 || busy) return;
    const yardBounds = yardRef.current?.getBoundingClientRect();
    const target = requestedTarget ?? ballPositionRef.current ?? {
      x: yardBounds ? yardBounds.width / 2 : 0,
      y: yardBounds ? yardBounds.height * 0.78 : 0,
    };
    const anchorBounds = petCardAnchorRef.current?.getBoundingClientRect();
    const origin = yardBounds && anchorBounds
      ? {
        x: anchorBounds.left + anchorBounds.width / 2 - yardBounds.left - wanderOffset.x,
        y: anchorBounds.top + anchorBounds.height / 2 - yardBounds.top - wanderOffset.y,
      }
      : null;
    const fetchOffset = origin
      ? { x: Math.round(target.x - origin.x), y: Math.round(target.y - origin.y) }
      : { x: 0, y: 0 };
    const throwStartedAt = Date.now();

    ballBusyRef.current = true;
    setBallBusy(true);
    setFetchPhase('waiting');
    setPlayState('ball');
    setBallPosition(null);
    ballPositionRef.current = null;
    setWanderOffset({ x: 0, y: 0 });
    setFetchOffset({ x: 0, y: 0 });

    try {
      const result = await onBallCatch();
      const cooldownLeft = Math.max(
        0,
        result.cooldown_seconds - Math.floor((Date.now() - throwStartedAt) / 1000),
      );
      startBallCooldown(cooldownLeft);
      if (!mountedRef.current) return;
      if (result.outcome === 'cooldown') {
        setFeedback(`${activePetName}'s ball is resting. Ready in ${formatBallCooldown(Math.max(1, cooldownLeft))}.`);
        timers.current.push(window.setTimeout(() => setFeedback(''), 1800));
        return;
      }

      if (!motionReduced && origin) {
        setChaseDirection(fetchOffset.x < 0 ? 'left' : 'right');
        setFetchPhase('chasing');
        await waitForFetchFrame();
        if (!mountedRef.current) return;
        setFetchOffset(fetchOffset);
        await waitForFetchDelay(620);
        if (!mountedRef.current) return;
        setFetchPhase('catching');
        await waitForFetchDelay(320);
        if (!mountedRef.current) return;
        setFetchPhase('returning');
        setFetchOffset({ x: 0, y: 0 });
        await waitForFetchDelay(620);
        if (!mountedRef.current) return;
      }

      setFetchPhase('idle');
      setFetchOffset({ x: 0, y: 0 });
      if (result.trophy_awarded && result.trophy) setTrophyReward(result.trophy);
      if (result.treasures.length) setTreasureRewards(result.treasures);
      const rewards = [
        result.pet_xp > 0 ? `+${result.pet_xp} Pet XP` : '',
        result.trophy_awarded && result.trophy
          ? `Found ${result.trophy.name}! Added to your trophies.`
          : '',
      ].filter(Boolean);
      const catchMessage = `${activePetName} brought the ball back! Happiness up${rewards.length
        ? ` · ${rewards.join(' · ')}`
        : ' — no XP bonus this catch'}`;
      giveHappiness(8, catchMessage);
    } catch {
      startBallCooldown(0);
      if (mountedRef.current) {
        setFeedback('The ball toss could not be saved. Try again.');
        timers.current.push(window.setTimeout(() => setFeedback(''), 2200));
      }
    } finally {
      if (mountedRef.current) {
        setFetchPhase('idle');
        setFetchOffset({ x: 0, y: 0 });
        ballBusyRef.current = false;
        setBallBusy(false);
        setBallPosition(null);
        ballPositionRef.current = null;
        setPlayState((current) => current === 'ball' ? 'idle' : current);
      }
    }
  }, [activePetName, ballCooldownSeconds, busy, giveHappiness, motionReduced, onBallCatch, petIsExploring, startBallCooldown, wanderOffset.x, wanderOffset.y]);

  const swap = async (cardId: string) => {
    if (cardId === pet.card.id || swapping || busy || ballBusy) return;
    setSwapping(true);
    try { await onSwapPet(cardId); }
    catch {
      // Parent-owned errors are rendered in the persistent status area.
    }
    finally { setSwapping(false); }
  };
  const assignPetToSlot = async (slotNumber: number, cardId: string) => {
    if (swapping || busy || ballBusy) return;
    setSwapping(true);
    try {
      if (await onAssignSlot(slotNumber, cardId)) {
        setAssigningSlot(null);
        setShowRoster(false);
      }
    } finally {
      setSwapping(false);
    }
  };
  const removePetFromSlot = async (slotNumber: number) => {
    if (swapping || busy || ballBusy) return;
    setSwapping(true);
    try {
      if (await onRemoveSlot(slotNumber)) {
        setConfirmRemoveSlot(null);
        setAssigningSlot(slotNumber);
        setShowRoster(true);
      }
    } finally {
      setSwapping(false);
    }
  };
  const buyAnotherSlot = async () => {
    if (slotCount >= 6 || swapping || busy || ballBusy || coinBalance < nextSlotCost) return;
    setSwapping(true);
    try {
      if (await onBuySlot()) setAssigningSlot(slotCount + 1);
    } finally {
      setSwapping(false);
    }
  };

  const startBallDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (petIsExploring || page !== 'play' || busy || ballBusy || ballCooldownSeconds > 0) return;
    event.preventDefault();
    const bounds = yardRef.current?.getBoundingClientRect();
    if (!bounds) return;
    ballDragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    setBallDragging(true);
    const stageBounds = artRef.current?.getBoundingClientRect();
    if (stageBounds) setChaseDirection(event.clientX < stageBounds.left + stageBounds.width / 2 ? 'left' : 'right');
    placeBallAt(event.clientX, event.clientY);
    setPlayState('ball');
  };

  const onBallKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    void finishBallCatch();
  };

  const playJump = () => {
    if (petIsExploring || busy || ballBusy) return;
    showPetTapHeart();
    if (!motionReduced) setPlayState('jump');
    giveHappiness(4, `${activePetName} is having fun`);
    void onPetTap().then((result) => {
      if (result.treasures.length) setTreasureRewards((previous) => [...previous, ...result.treasures]);
    }).catch(() => {
      // The parent reports failed saves without interrupting the pet animation.
    });
    if (!motionReduced) timers.current.push(window.setTimeout(() => setPlayState('idle'), 820));
  };

  const onPetKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!petIsExploring && page !== 'clean' && !pet.dirty) {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); playJump(); }
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || event.repeat) return;
    event.preventDefault();
    const rub = keyboardRub.current;
    rub.distance += rub.direction && rub.direction !== event.key ? 20 : 10;
    rub.direction = event.key;
    if (rub.distance >= 70) {
      keyboardRub.current = { direction: '', distance: 0 };
      void cleanAfterGesture();
    }
  };

  const petAnimal = () => {
    if (petIsExploring || busy || ballBusy) return;
    showPetTapHeart();
    giveHappiness(2, '🥰');
    void onPetTap().then((result) => {
      if (result.treasures.length) setTreasureRewards((previous) => [...previous, ...result.treasures]);
    }).catch(() => {
      // The parent reports failed saves without interrupting the affection action.
    });
  };

  const stats = careStats.map(({ label, value, tone, icon: Icon }) => (
    <div className={`playpen-meter playpen-meter-${tone}`} key={label} data-testid={`meter-${tone}`}>
      <div className="playpen-meter-label"><span><Icon aria-hidden="true" />{label}</span><strong>{Math.round(value)}%</strong></div>
      <div className="playpen-meter-track" role="meter" aria-label={`${label} level`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
        <span style={{ transform: `scaleX(${value / 100})` }} />
      </div>
    </div>
  ));
  const navigate = (nextPage: CarePlaypenPageKey) => {
    if (ballBusy) return;
    if (petIsExploring && ['feed', 'clean', 'play', 'spar'].includes(nextPage)) return;
    setPage(nextPage);
    setFeedback('');
    setDragFood(null);
    setShowRoster(false);
    rubRef.current = null;
    ballDragRef.current = null;
    setBallDragging(false);
    ballPositionRef.current = null;
    setBallPosition(null);
    setSpongePosition(null);
  };
  const leaveActivityPage = () => {
    if (ballBusy) return;
    setPage(null);
    setFeedback('');
    setDragFood(null);
    rubRef.current = null;
    ballDragRef.current = null;
    setBallDragging(false);
    ballPositionRef.current = null;
    setBallPosition(null);
    setSpongePosition(null);
  };
  const feedChoices: CareFeedQuantity[] = [1, 5, 10, 20, 'max'];
  const selectedFeedPreview = careFeedPreview(feedChoice, food);
  const selectedFeedCount = selectedFeedPreview.quantity;
  const trainingRows: { stat: CarePlaypenStat; label: string }[] = [
    { stat: 'strength', label: 'Strength' },
    { stat: 'luck', label: 'Luck' },
    { stat: 'beauty', label: 'Beauty' },
    { stat: 'speed', label: 'Speed' },
    { stat: 'endurance', label: 'Endurance' },
  ];
  const trainingGainPercent = training?.training_gain_percent ?? 0.1;
  const luckTrainingCap = training
    ? training.stats.strength + training.stats.beauty + training.stats.speed + training.stats.endurance
    : 0;

  if (typeof document === 'undefined') return null;
  return createPortal(
    <>
      <div className={`playpen-overlay${isDecathlon ? ' is-decathlon' : ''}`} aria-hidden={!!levelClaimEvent || !!cosmeticReward} onPointerMove={onOverlayPointerMove} onPointerUp={(event) => void onOverlayPointerUp(event)} onPointerCancel={() => { rubRef.current = null; ballDragRef.current = null; setBallDragging(false); setPlayState((current) => current === 'ball' ? 'idle' : current); setDragFood(null); setSpongePosition(null); }}>
      <section
        className={`playpen-shell${page ? ' has-activity-page' : ''}${isDecathlon ? ' playpen-decathlon-page' : ''}${nightBackground && !isDecathlon ? ' is-night' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${activePetName}'s Care Den`}
        style={{ backgroundImage: isDecathlon ? 'none' : `linear-gradient(180deg,rgba(21,56,40,.1),rgba(24,46,27,.18)),url("${yardBackground}")` }}
      >
        <header className="playpen-header">
          <div className="playpen-title">
            <span className="playpen-title-mark"><PawPrint aria-hidden="true" /></span>
            <div>
              <span className="playpen-kicker">CARE DEN · PRIVATE YARD</span>
              {canClaimLevel && <div className="playpen-level-claim-actions">
                <button
                  className="playpen-level-claim"
                  type="button"
                  disabled={busy || claimLevelBusy}
                  onClick={() => { void claimReadyLevel(); }}
                  data-testid="button-playpen-claim-level"
                >{claimLevelBusy && !claimingAllLevels ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : <Star aria-hidden="true" />}{claimLevelBusy && !claimingAllLevels ? 'Claiming…' : 'Claim level'}</button>
                {careHasMultipleReadyLevels(pet.progress) && <button
                  className="playpen-level-claim playpen-level-claim-all"
                  type="button"
                  disabled={busy || claimLevelBusy}
                  onClick={() => { void claimReadyLevel(true); }}
                  data-testid="button-playpen-claim-all-levels"
                >{claimingAllLevels ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : null}{claimingAllLevels ? 'Claiming all…' : 'Claim all'}</button>}
              </div>}
              {levelClaimError && <div className="playpen-level-claim-error" role="alert" data-testid="playpen-level-claim-error">{levelClaimError}</div>}
            </div>
          </div>
        </header>

        <div className="playpen-topline">
          <div className="playpen-pet-identity">
            <span className="playpen-level">LV {level}</span>
            <div className="playpen-xp">
              <div className="playpen-xp-copy"><span>{activePetName}</span><strong>{pet.progress.xp} / {pet.progress.needed} XP</strong></div>
              <div className="playpen-xp-track" role="meter" aria-label="Pet experience" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(xpPercent)}><span className={pet.progress.ready ? 'full' : ''} style={{ transform: `scaleX(${xpPercent / 100})` }} /></div>
            </div>
          </div>
          <div className="playpen-meters">{stats}</div>
        </div>

        <nav className="playpen-roster" aria-label="Care Den pet slots">
          <button className="playpen-roster-toggle" type="button" aria-expanded={showRoster} aria-controls="playpen-roster-list" onClick={() => setShowRoster((visible) => {
            const next = !visible;
            if (!next) { setAssigningSlot(null); setConfirmRemoveSlot(null); }
            return next;
          })}>
            <PawPrint aria-hidden="true" /><span>Swap pet</span><ChevronDown aria-hidden="true" className={showRoster ? 'is-open' : ''} />
          </button>
          {showRoster && <div className="playpen-roster-list" id="playpen-roster-list">
            <div className="playpen-roster-heading">
              <strong>Your pet slots</strong>
              <span>{pets.length} / {slotCount} assigned</span>
            </div>
            <div className="playpen-roster-slots">
              {Array.from({ length: slotCount }, (_, index) => index + 1).map((slotNumber) => {
                const assigned = pets.find((candidate) => candidate.slotNumber === slotNumber);
                if (!assigned) return <button
                  key={`empty-${slotNumber}`}
                  type="button"
                  className="playpen-roster-slot is-empty"
                  disabled={busy || swapping || !availablePets.some((card) => !pets.some((candidate) => candidate.slotNumber !== slotNumber && candidate.card.id === card.id))}
                  aria-expanded={assigningSlot === slotNumber}
                  onClick={() => setAssigningSlot((current) => current === slotNumber ? null : slotNumber)}
                  data-testid={`button-playpen-assign-slot-${slotNumber}`}
                >
                  <span className="playpen-roster-slot-plus" aria-hidden="true">+</span>
                  <span className="playpen-roster-slot-copy"><strong>Slot {slotNumber} · Empty</strong><small>{availablePets.some((card) => !pets.some((candidate) => candidate.slotNumber !== slotNumber && candidate.card.id === card.id)) ? 'Choose a pet for this slot' : 'No unassigned pets available'}</small></span>
                  <ChevronDown className={assigningSlot === slotNumber ? 'is-open' : ''} aria-hidden="true" />
                </button>;
                const name = assigned.nickname || assigned.card.pet_nickname || assigned.card.name;
                const selected = assigned.card.id === pet.card.id;
                const away = !!assigned.exploration;
                const assignedXpNeeded = Math.max(1, assigned.progress.needed || 1);
                const assignedXpPercent = clamp((assigned.progress.xp / assignedXpNeeded) * 100);
                const assignedXpText = `${assigned.progress.xp.toLocaleString()} / ${assigned.progress.needed.toLocaleString()} XP`;
                return <div className="playpen-roster-entry" key={assigned.card.id}>
                  <div className="playpen-roster-assigned-row">
                    <button
                      type="button"
                      className={`playpen-roster-slot${selected ? ' is-selected' : ''}${away ? ' is-away' : ''}`}
                      aria-pressed={selected}
                      aria-label={`${name}, level ${assigned.progress.level}, ${assignedXpText}${assigned.progress.ready ? ', level ready to claim' : ''}, slot ${slotNumber}${away ? ', out exploring' : ''}`}
                      disabled={selected || swapping || busy}
                      onClick={() => { void swap(assigned.card.id); setShowRoster(false); }}
                      data-testid={`button-swap-pet-${assigned.card.id}`}
                    >
                      <span className="playpen-roster-art">{renderArt(assigned.card)}</span>
                      <span className="playpen-roster-slot-copy">
                        <strong>{name}{away ? ' · exploring' : ''}</strong>
                        <small data-testid={`text-playpen-slot-xp-${slotNumber}`}>
                          Slot {slotNumber} · Level {assigned.progress.level} · {assignedXpText}{assigned.progress.ready ? ' · Ready to claim' : ''}
                        </small>
                        <span
                          className="playpen-roster-xp-track"
                          role="meter"
                          aria-label={`${name} XP progress`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(assignedXpPercent)}
                          aria-valuetext={`${assignedXpText} toward level ${assigned.progress.level + 1}`}
                          data-testid={`meter-playpen-slot-xp-${slotNumber}`}
                        >
                          <span className={assigned.progress.ready ? 'is-full' : ''} style={{ transform: `scaleX(${assignedXpPercent / 100})` }} />
                        </span>
                      </span>
                      {selected && <span className="playpen-roster-current">Current</span>}
                    </button>
                    <button type="button" className="playpen-roster-remove" disabled={busy || swapping || ballBusy || away}
                      title={away ? 'Wait for this pet to return from exploration before removing it.' : undefined}
                      aria-label={`Remove ${name} from Care Den slots${away ? ' after it returns' : ''}`}
                      onClick={(event) => { event.stopPropagation(); setConfirmRemoveSlot(slotNumber); }}
                      data-testid={`button-remove-playpen-slot-${slotNumber}`}>
                      <Trash2 aria-hidden="true" /><span>Remove</span>
                    </button>
                  </div>
                  {confirmRemoveSlot === slotNumber && <div className="playpen-roster-remove-confirm" role="group" aria-label={`Confirm removal of ${name}`}>
                    <div><strong>Remove this pet from Care Den slots?</strong>
                      <span>The card stays in your collection. Another assigned pet becomes active if needed.</span></div>
                    <button type="button" className="btn ghost" disabled={swapping || busy || ballBusy} onClick={() => setConfirmRemoveSlot(null)}>Keep pet</button>
                    <button type="button" className="btn danger" disabled={swapping || busy || ballBusy} onClick={() => { void removePetFromSlot(slotNumber); }} data-testid="button-confirm-remove-playpen-slot">
                      {swapping ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}Remove
                    </button>
                  </div>}
                </div>;
              })}
            </div>
            {assigningSlot != null && <CarePetPicker
                userId={userId}
                slotNumber={assigningSlot}
                cards={availablePets}
                assignedCardIds={pets.filter((candidate) => candidate.slotNumber !== assigningSlot).map((candidate) => candidate.card.id)}
                currentCardId={pets.find((candidate) => candidate.slotNumber === assigningSlot)?.card.id}
                liveLevels={liveLevels}
                busy={busy || swapping}
                renderArt={(card) => renderArt(card, false)}
                onAssign={(cardId) => { void assignPetToSlot(assigningSlot, cardId); }}
                onCancel={() => setAssigningSlot(null)}
              />}
            <div className="playpen-roster-purchase">
              <div><strong>{slotCount >= 6 ? 'Maximum pet slots reached' : 'Unlock another pet slot'}</strong><small>{slotCount >= 6 ? 'You can have up to six Care Den pets.' : `Next slot costs ${nextSlotCost.toLocaleString()} coins · Balance ${coinBalance.toLocaleString()}`}</small></div>
              <button type="button" disabled={slotCount >= 6 || busy || swapping || coinBalance < nextSlotCost} onClick={() => { void buyAnotherSlot(); }} data-testid="button-playpen-buy-slot">
                {swapping ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : null}
                {slotCount >= 6 ? 'Slots full' : `Unlock · ${nextSlotCost.toLocaleString()}`}
              </button>
            </div>
          </div>}
        </nav>

        <main ref={yardRef} className={`playpen-yard${page ? ` has-activity-page playpen-yard-page-${page}` : ''}`}>
          <div className="playpen-yard-wash" aria-hidden="true" />
          {page != null && page !== 'compete' && <div className="playpen-page-heading">
            <button className="playpen-page-back" type="button" onClick={leaveActivityPage} aria-label="Back to the Playpen"><ArrowLeft aria-hidden="true" /></button>
            <h2>{pageTitles[page]}</h2>
          </div>}
          {isPetPage ? <>
            <div
              className={`playpen-pet-stage state-${playState}${playState === 'ball' ? ` chase-${chaseDirection}` : ''}${fetchPhase !== 'idle' ? ` is-fetch-${fetchPhase}` : ''}${pet.dirty ? ' is-dirty' : ''}${page === 'clean' ? ' is-cleaning-mode' : ''}${petIsExploring ? ' is-exploring' : ''}${page === null && !petIsExploring && !motionReduced ? ' is-wandering' : ''}${idleMotionPaused ? ' is-idle-paused' : ''}${idleHopping ? ' is-idle-hopping' : ''}${idleFlying ? ' is-air-flying' : ''}${idlePose !== 'none' && !idleMotionPaused ? ` is-idle-${idlePose}` : ''}${motionReduced ? ' is-motion-reduced' : ''}`}
              ref={artRef}
              style={flightStyle}
              onPointerDown={startRub}
              onClick={() => { if ((page == null || page === 'play') && !pet.dirty) playJump(); }}
              onKeyDown={onPetKeyDown}
              role={page === 'clean' ? undefined : 'button'}
              tabIndex={page === 'clean' ? -1 : 0}
              aria-disabled={petIsExploring}
              aria-label={`${activePetName}${petIsExploring ? ', out exploring' : page === 'clean' ? ', wipe the pet with the sponge to clean' : page === 'play' ? ', tap to play' : ''}`}
            >
              <div
                className={`playpen-pet-card-anchor${page === null && !petIsExploring && !motionReduced ? ' is-wandering' : ''}${['chasing', 'catching', 'returning'].includes(fetchPhase) ? ' is-fetching' : ''}`}
                ref={petCardAnchorRef}
                style={{ transform: `translate3d(${wanderOffset.x + fetchOffset.x}px, ${wanderOffset.y + fetchOffset.y}px, 0)` }}
              >
                <div className="playpen-pet-art" aria-hidden="true" ref={petArtRef}>
                  {renderArt(pet.card)}
                  {pet.dirty && <img className="playpen-pet-dirt-overlay" src={dirtyPetOverlay} alt="" draggable={false} />}
                </div>
                {(fetchPhase === 'catching' || fetchPhase === 'returning') && <img
                  className="playpen-fetch-ball"
                  src={playpenBall}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  data-testid="playpen-fetch-ball"
                />}
                {page !== 'play' && <span className="playpen-mood" role="img" aria-label={`Pet mood: ${mood}`} data-testid="playpen-pet-mood">{mood}</span>}
                {petIsExploring && <img
                  className="playpen-exploration-bindle"
                  src={explorationBindle}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  data-testid="playpen-exploration-bindle"
                />}
                {floatingPetHearts.map((heart) => <span
                  key={heart.id}
                  className="playpen-floating-heart"
                  style={{ left: `calc(50% + ${heart.offset}px)`, color: heart.color }}
                  aria-hidden="true"
                  data-testid="playpen-floating-heart"
                >♥</span>)}
              </div>
              {pet.dirty && page === 'clean' && <span className="playpen-clean-hint"><Brush aria-hidden="true" />Wipe with sponge</span>}
              {pet.dirty && page === 'clean' && CLEANUP_POOP_SPOTS.map((spot, index) => clearedPoopSpots.includes(spot.id) ? null : (
                <button
                  key={spot.id}
                  type="button"
                  className="playpen-poop"
                  style={{ left: spot.left, top: spot.top }}
                  aria-label={`Clean up mess ${index + 1}`}
                  title="Tap to clean up"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => {
                    setClearedPoopSpots((current) => current.includes(spot.id) ? current : [...current, spot.id]);
                    setFeedback(poopSpotsRemaining <= 1 ? 'All mess cleared. Now wipe your pet.' : 'Mess cleared!');
                    timers.current.push(window.setTimeout(() => setFeedback(''), 1700));
                  }}
                  data-testid={`button-clean-poop-${spot.id}`}
                >💩</button>
              ))}
              {petIsExploring && <span className="playpen-away-banner"><PawPrint aria-hidden="true" />Out exploring · {pet.explorationTimeLeft || 'returning soon'}</span>}
              {feedback && <span className={`playpen-feedback${feedback === '🥰' ? ' is-pet-reaction' : ''}`} role="status">{feedback}</span>}
            </div>
            {page === 'play' && !ballBusy && ballCooldownSeconds === 0 && <button
              className={`playpen-ball-drag${ballDragging ? ' is-dragging' : ''}`}
              type="button"
              style={ballPosition ? { left: ballPosition.x, top: ballPosition.y } : undefined}
              disabled={petIsExploring || ballBusy || busy}
              onPointerDown={startBallDrag}
              onKeyDown={onBallKeyDown}
              aria-label="Drag and swipe the ball for your pet to chase"
              data-testid="button-playpen-ball"
            ><img src={playpenBall} alt="" aria-hidden="true" draggable={false} /></button>}
            {dragFood && <span className="playpen-food-cursor" style={{ left: dragFood.x, top: dragFood.y }} aria-hidden="true"><img src={playpenTreat} alt="" draggable={false} /><b>{selectedFeedCount}</b></span>}
            {page === 'feed' && <section className="playpen-page-controls playpen-feed-page" aria-label="Feed your pet">
              <div className="playpen-activity-copy"><strong>Choose a meal for {activePetName}</strong><span>{food} food available · +{selectedFeedPreview.xp.toLocaleString()} Pet XP, including {selectedFeedPreview.bonusXp.toLocaleString()} bonus XP.</span></div>
              <div className="playpen-feed-choices" role="group" aria-label="Meal size">
                {feedChoices.map((quantity) => {
                  const count = feedCount(quantity);
                  const selected = quantity === feedChoice;
                  return <button key={String(quantity)} type="button" className={`playpen-feed-choice${selected ? ' is-selected' : ''}`} aria-pressed={selected} disabled={petIsExploring || count < 1 || count > food} onClick={() => setFeedChoice(quantity)}>
                    {quantity === 'max' ? 'All' : quantity}
                  </button>;
                })}
              </div>
              <div className="playpen-page-actions">
                <button className="playpen-button playpen-snack" type="button" disabled={petIsExploring || selectedFeedCount < 1 || selectedFeedCount > food || busy || feedBusy} aria-label={`Drag ${selectedFeedCount} treats onto your pet`} onPointerDown={(event) => { if (petIsExploring || selectedFeedCount < 1 || selectedFeedCount > food || busy || feedBusy) return; event.preventDefault(); setDragFood({ x: event.clientX, y: event.clientY }); }} data-testid="button-drag-food">
                  <span className="playpen-snack-art"><img src={playpenTreat} alt="" aria-hidden="true" draggable={false} /></span>Drag {selectedFeedCount} treat{selectedFeedCount === 1 ? '' : 's'}
                </button>
                <button className="playpen-button playpen-feed" type="button" disabled={petIsExploring || selectedFeedCount < 1 || selectedFeedCount > food || busy || feedBusy} onClick={() => void feed(feedChoice)} data-testid="button-feed-one">
                  {feedBusy ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : <Utensils aria-hidden="true" />} Feed {selectedFeedCount || ''}
                </button>
              </div>
              <details className="playpen-pet-pill-details" data-testid="details-playpen-pet-pills">
                <summary><span>Pet Pills</span><small>{petPillCount.toLocaleString()} available · next level costs {nextPetPillCost.toLocaleString()} Pet Pill{nextPetPillCost === 1 ? '' : 's'}</small></summary>
                {petPillContent}
              </details>
            </section>}
            {page === 'clean' && <section className="playpen-page-controls playpen-clean-page" aria-label="Clean your pet">
              <div className="playpen-activity-copy"><strong>{petIsExploring ? 'Your pet is out exploring' : pet.dirty ? (cleaning ? 'Cleaning…' : 'Clean the yard and your pet') : 'Your pet is fresh'}</strong><span>{petIsExploring ? 'They must return before they can be cleaned.' : pet.dirty ? `${poopSpotsRemaining} mess ${poopSpotsRemaining === 1 ? 'spot' : 'spots'} left · tap each, then drag the sponge over your pet.` : pet.cleanTimeLeft}</span></div>
              <span className="playpen-treasure-odds" data-testid="text-playpen-clean-treasure-odds">Successful clean: 5% treasure chance; separate 1/1 roll: 0.1%.</span>
              <button className={`playpen-sponge${cleaning ? ' is-cleaning' : ''}`} type="button" aria-label="Drag the sponge over your pet" disabled={petIsExploring || !pet.dirty || busy || cleaning} onPointerDown={startSpongeRub}>
                <img src={cleaningSponge} alt="" draggable={false} />
              </button>
            </section>}
            {page === 'play' && <section className="playpen-page-controls playpen-play-page" aria-label="Play with your pet">
              <div className="playpen-activity-copy"><strong>Play fetch with {activePetName}</strong><span>Drag and swipe the ball across the yard. Each catch raises happiness; some catches give Pet XP.</span></div>
              <span className="playpen-treasure-odds" data-testid="text-playpen-play-treasure-odds">Pet tap: 1% chance; successful fetch: 5% chance. Each also has a separate 1/1 roll: 0.1%.</span>
              <div className="playpen-page-actions">
                <span className="playpen-ball-hint" aria-live="polite" role={ballCooldownSeconds > 0 ? 'timer' : undefined}
                  aria-label={ballCooldownSeconds > 0 ? `Ball ready in ${formatBallCooldown(ballCooldownSeconds)}` : undefined}
                  data-testid="playpen-ball-hint">
                  {ballCooldownSeconds > 0
                    ? <><Clock3 aria-hidden="true" />Ball ready in {formatBallCooldown(ballCooldownSeconds)}</>
                    : ballBusy
                      ? <><LoaderCircle className="playpen-spin" aria-hidden="true" />{fetchPhase === 'waiting' ? 'Saving the throw…' : 'Fetching the ball…'}</>
                      : <><img src={playpenBall} alt="" aria-hidden="true" draggable={false} />Drag the ball, then swipe</>}
                </span>
                <button ref={petPlayButtonRef} className="playpen-button playpen-play" type="button" onClick={petAnimal} disabled={petIsExploring || busy || ballBusy} data-testid="button-pet-playpen"><Heart aria-hidden="true" />Pet</button>
              </div>
            </section>}
            {page == null && <div className="playpen-scene-caption">Choose an activity below to spend time together.</div>}
          </> : <div className={`playpen-activity-page playpen-activity-page-${page}`} data-testid={`playpen-page-${page}`}>
            {page === 'compete' ? <CarePlaypenDecathlon pet={pet} pets={pets} renderArt={renderArt} onBack={leaveActivityPage} />
              : page === 'train' ? <section className="playpen-training-panel" aria-label="Pet training">
              <div className="playpen-training-intro">
                <div className="playpen-training-art">{renderArt(pet.card)}</div>
                <div><strong>{activePetName} · Level {training?.level ?? level}</strong><span>{training?.available_points ?? 0} training points available</span></div>
              </div>
              <p className="playpen-training-note">Each level earns one point; spend a point to add +{trainingGainPercent.toFixed(1)}% to a stat without lowering pet level or XP. Luck is capped at the combined points in Strength, Beauty, Speed, and Endurance.</p>
              {trainingError && <p className="playpen-training-error" role="alert">{trainingError}</p>}
              {trainingLoading && <p className="playpen-training-loading"><LoaderCircle className="playpen-spin" aria-hidden="true" /> Loading training stats…</p>}
              <div className="playpen-training-stats">
                {trainingRows.map(({ stat, label }) => {
                  const points = training?.stats[stat] ?? 0;
                  const luckCapReached = stat === 'luck' && Boolean(training) && points >= luckTrainingCap;
                  return <div className="playpen-training-stat" key={stat}>
                    <div><strong>{label}</strong><span>+{(points * trainingGainPercent).toFixed(1)}%</span></div>
                    <small>{points} training {points === 1 ? 'point' : 'points'}{stat === 'luck' ? ` · cap ${luckTrainingCap}` : ''}</small>
                    <button
                      type="button"
                      disabled={!training || training.available_points < 1 || trainingBusy || trainingLoading || luckCapReached}
                      onClick={() => void onInvestTraining(stat)}
                      aria-label={luckCapReached ? 'Luck cap reached; train another stat first' : `Spend one point on ${label}`}
                      title={luckCapReached ? 'Train another stat to raise the Luck cap.' : undefined}
                      data-testid={`button-train-${stat}`}
                    >
                      {trainingBusy ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : luckCapReached ? null : <ArrowUp aria-hidden="true" />}
                      {luckCapReached ? 'Cap reached' : 'Invest 1 point'}
                    </button>
                  </div>;
                })}
              </div>
            </section> : page === 'spar' ? <>
              {sparQuickFeedContent}
              <CarePlaypenSparGame
                pet={pet.card}
                petName={activePetName}
                opponents={sparOpponents}
                canStart={sparCanStart}
                disabledMessage={sparDisabledMessage}
                busy={busy}
                renderArt={renderArt}
                onComplete={onSparComplete}
                onActivity={onHeartbeatActivity}
              />
              {renderActivityPage(page)}
            </> : renderActivityPage(page)}
          </div>}
          {spongePosition && page === 'clean' && <span className="playpen-sponge-cursor" style={{ left: spongePosition.x, top: spongePosition.y }} aria-hidden="true">
            <img src={cleaningSponge} alt="" draggable={false} />
          </span>}
        </main>

        <footer className="playpen-footer">
          <div className="playpen-live-reward">
            <div className="playpen-passive">
              <span className="playpen-passive-label"><Clock3 aria-hidden="true" /> While you’re here</span>
              <span>+1 account XP · +1 pet XP · +1 coin/sec · 10k daily cap each
                {dailyCapsReached && Object.values(dailyCapsReached).some(Boolean) && <strong className="playpen-cap-alert" role="status">
                  {' '}· Daily cap reached: {[
                    dailyCapsReached.coins ? 'coins' : '',
                    dailyCapsReached.account_xp ? 'account XP' : '',
                    dailyCapsReached.pet_xp ? 'pet XP' : '',
                  ].filter(Boolean).join(', ')}.
                </strong>}
              </span>
              <span className="playpen-cosmetic-countdown"><span>Next cosmetic in</span><strong>{formatClock(secondsUntilCosmetic)}</strong></span>
            </div>
          </div>
          <CarePlaypenBottomNav
            onNavigate={navigate}
            currentPage={page ?? undefined}
            disabledPages={petIsExploring ? ['feed', 'clean', 'play', 'spar'] : undefined}
            disabledReason="Pet is out exploring"
          />
          {page == null && <div className="playpen-footer-home">
            <Link href="/" className="playpen-home-link" data-testid="link-playpen-home">
              <Home aria-hidden="true" /> Return Home
            </Link>
          </div>}
          {(showSavingNotice || error) && <div className={`playpen-status${error ? ' has-error' : ''}`} role={error ? 'alert' : 'status'}>{showSavingNotice && !error && <LoaderCircle className="playpen-spin" aria-hidden="true" />}{error || 'Saving your time together…'}</div>}
        </footer>
      </section>
    </div>,
    {levelClaimEvent && <div
      className="playpen-level-reward-backdrop"
      role="presentation"
      onClick={(event) => { if (event.target === event.currentTarget) setLevelClaimEvent(null); }}
    >
      <section
        ref={levelRewardDialogRef}
        className="playpen-level-reward-dialog care"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playpen-level-reward-title"
        tabIndex={-1}
        data-testid="dialog-playpen-level-reward"
      >
        <header className="playpen-level-reward-heading">
          <div><Star aria-hidden="true" /><h2 id="playpen-level-reward-title">Your level-up reward</h2></div>
          <button type="button" className="btn secondary playpen-level-reward-close" aria-label="Back to Care Den" onClick={() => setLevelClaimEvent(null)}><ArrowLeft aria-hidden="true" />Back</button>
        </header>
        <CareReward
          event={levelClaimEvent}
          location="level"
          dismiss={() => setLevelClaimEvent(null)}
          viewCrate={onViewLevelCrate}
          scrollIntoView={false}
          testId="panel-playpen-level-reward"
        />
      </section>
    </div>}
    {cosmeticReward && <div
      className="playpen-level-reward-backdrop playpen-cosmetic-reward-backdrop"
      role="presentation"
      onClick={(event) => { if (event.target === event.currentTarget) setCosmeticReward(null); }}
    >
      <section
        ref={cosmeticRewardDialogRef}
        className="playpen-level-reward-dialog playpen-cosmetic-reward-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playpen-cosmetic-reward-title"
        tabIndex={-1}
        onKeyDown={(event) => { if (event.key === 'Escape') setCosmeticReward(null); }}
        data-testid="dialog-playpen-cosmetic-reward"
      >
        <header className="playpen-level-reward-heading">
          <div><Star aria-hidden="true" /><h2 id="playpen-cosmetic-reward-title">Care Den cosmetic earned!</h2></div>
          <button type="button" className="btn secondary playpen-level-reward-close" aria-label="Back to Care Den" onClick={() => setCosmeticReward(null)}><ArrowLeft aria-hidden="true" />Back</button>
        </header>
        <div className="playpen-cosmetic-reward-content">
          <span className="playpen-cosmetic-reward-symbol" aria-hidden="true">{cosmeticReward.symbol}</span>
          <span className="playpen-cosmetic-reward-kind">{cosmeticReward.kind.replaceAll('_', ' ')}</span>
          <h3>{cosmeticReward.name}</h3>
          <p>You earned this cosmetic by spending time in the Care Den. It is now available in your collection.</p>
        </div>
        <button type="button" className="playpen-cosmetic-reward-done" onClick={() => setCosmeticReward(null)}>Continue</button>
      </section>
    </div>}
    {trophyReward && <div
      className="playpen-level-reward-backdrop playpen-trophy-reward-backdrop"
      role="presentation"
      onClick={(event) => { if (event.target === event.currentTarget) setTrophyReward(null); }}
    >
      <section
        ref={trophyRewardDialogRef}
        className="playpen-level-reward-dialog playpen-trophy-reward-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playpen-trophy-reward-title"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === 'Tab') {
            const closeButton = trophyRewardDialogRef.current?.querySelector<HTMLElement>('[data-testid="button-close-playpen-trophy-reward"]');
            if (closeButton) {
              event.preventDefault();
              closeButton.focus();
            }
            return;
          }
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          setTrophyReward(null);
        }}
        data-testid="dialog-playpen-trophy-reward"
      >
        <header className="playpen-level-reward-heading">
          <div><Trophy aria-hidden="true" /><h2 id="playpen-trophy-reward-title">Your pet found a trophy!</h2></div>
          <button
            type="button"
            className="btn secondary playpen-level-reward-close"
            aria-label="Continue in Care Den"
            onClick={() => setTrophyReward(null)}
            data-testid="button-close-playpen-trophy-reward"
          ><ArrowLeft aria-hidden="true" />Continue</button>
        </header>
        <div className="playpen-trophy-reward-content">
          <div className="playpen-trophy-reward-art" data-testid="playpen-trophy-reward-art">
            {trophyRewardImageUrl
              ? <img src={trophyRewardImageUrl} alt={`${trophyReward.name} trophy`} loading="eager" data-testid="playpen-trophy-reward-image" />
              : <Trophy aria-hidden="true" />}
          </div>
          <strong>{trophyReward.name}</strong>
          <span>Added to your trophy collection.</span>
        </div>
      </section>
    </div>}
    {treasureRewards.length > 0 && !trophyReward && <div
      className="playpen-level-reward-backdrop playpen-treasure-reward-backdrop"
      role="presentation"
      onClick={(event) => { if (event.target === event.currentTarget) setTreasureRewards([]); }}
    >
      <section
        className="playpen-level-reward-dialog playpen-treasure-reward-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playpen-treasure-reward-title"
        tabIndex={-1}
        onKeyDown={(event) => { if (event.key === 'Escape') setTreasureRewards([]); }}
        data-testid="dialog-playpen-treasure-reward"
      >
        <header className="playpen-level-reward-heading">
          <div><Star aria-hidden="true" /><h2 id="playpen-treasure-reward-title">Your pet just found a treasure!</h2></div>
          <button
            type="button"
            className="btn secondary playpen-level-reward-close"
            aria-label="Continue in Care Den"
            onClick={() => setTreasureRewards([])}
            autoFocus
            data-testid="button-close-playpen-treasure-reward"
          ><ArrowLeft aria-hidden="true" />Continue</button>
        </header>
        <div className="playpen-treasure-reward-list">
          {treasureRewards.map((treasure, index) => {
            const isOneOfOne = treasure.is_one_of_one || treasure.rarity === 'one_of_one';
            return <TreasureRewardCelebration key={`${treasure.id}-${index}`} treasureId={treasure.id} isOneOfOne={isOneOfOne} playFanfare>
              <article className="playpen-treasure-reward-item" data-testid={`playpen-treasure-reward-${index + 1}`}>
                {treasure.image_url && <img src={treasure.image_url} alt={treasure.name} loading="eager" />}
                <strong>{treasure.name}</strong>
                <span className={`playpen-treasure-rarity rarity-${treasure.rarity}`}>
                  {isOneOfOne ? '1/1 · ' : ''}{treasure.rarity.replaceAll('_', ' ')}
                </span>
                <span className="playpen-treasure-value">{treasure.sell_value.toLocaleString()} coin value</span>
              </article>
            </TreasureRewardCelebration>;
          })}
        </div>
      </section>
    </div>}
    </>,
    document.body,
  );
}

export default CarePlaypenOverlay;
