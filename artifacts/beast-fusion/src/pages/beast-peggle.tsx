import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import { ArrowLeft, ArrowUpRight, Check, CircleHelp, Coins, Layers, LoaderCircle, Play, RefreshCw, Sparkles, Target, Trophy } from 'lucide-react';
import { GameFullscreen } from '@/components/game-fullscreen';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import {
  getGetBeastPeggleStateQueryKey,
  useGetBeastPeggleState,
  usePostBeastPegglePreview,
  usePostBeastPegglePowerup,
  usePostBeastPeggleShot,
  usePostBeastPeggleStart,
} from '@workspace/api-client-react';
import type { BeastPegglePeg, BeastPegglePowerUp } from '@workspace/api-client-react';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { playerErrorMessage } from '@/lib/player-message';
import { requireDb } from '@/lib/beast-db';
import { playGameSound, unlockGameAudio } from '@/lib/game-audio';
import { getBeastPeggleBackground } from '@/lib/beast-peggle-backgrounds';
import { GAME_BIOME_ART } from '@/lib/game-biome-art';
import {
  BEAST_PEGGLE_AIM_GUIDE_LENGTH,
  BEAST_PEGGLE_LAUNCH_ORIGIN,
  BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE,
  getBeastPeggleAimAngle,
  getBeastPeggleAimArrowPath,
  getBeastPeggleAimPoint,
  getPathDistanceAtTimeMs,
  getPathDurationMs,
  getPathPositionAtDistance,
  getPathTravelTimeMs,
  getVisibleShotPosition,
  getPegHitRevealDelayMs,
  locateHitOnPaths,
  pathLength,
  type PathSlowRange,
} from '@/lib/beast-peggle-motion';
import './beast-peggle.css';

type BeastPegglePageProps = { onReward?: () => void | Promise<void> };
type Point = { x: number; y: number };
type ShotHitEffect = {
  peg_id: number;
  kind: BeastPegglePeg['kind'];
  x: number;
  y: number;
  points: number;
  path_index?: number;
  path_distance?: number;
  pathIndex: number;
  pathDistance: number;
  delay: number;
};
type AcidSplashEffect = { x: number; y: number; delay: number };
type BallLostEffect = { x: number; id: number };
const BUCKET_PHASE_RADIANS_PER_SECOND = 0.017 * 60;
const POWERUPS: { id: BeastPegglePowerUp; label: string; description: string }[] = [
  { id: 'marker', label: 'Marker', description: 'Reveal the next ball’s path.' },
  { id: 'cannon', label: 'Cannon', description: 'Break through pegs and brown bricks.' },
  { id: 'acidifier', label: 'Acidifier', description: 'Splash-clear nearby pegs.' },
  { id: 'shotgun', label: 'Shotgun', description: 'Fan out three balls as one shot.' },
  { id: 'savior', label: 'Savior', description: 'Save the next two balls.' },
];

const angleLabel = (angle: number) => `${angle > 0 ? '+' : ''}${angle.toFixed(2)} rad`;
const pegTone: Record<BeastPegglePeg['kind'], string> = {
  blue: 'blue',
  orange: 'orange',
  green: 'green',
  purple: 'purple',
  card: 'card',
  rainbow: 'rainbow',
};

function requestId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // Fall through for browsers that expose but cannot use randomUUID.
  }
  return `peg-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function pathFromPoints(points: Point[]) {
  return points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');
}

function getHitEffects(
  paths: Point[][],
  hits: {
    peg_id: number;
    kind: BeastPegglePeg['kind'];
    x: number;
    y: number;
    points: number;
    path_index?: number;
    path_distance?: number;
  }[],
  finalOrangePathIndex?: number,
  finalOrangeSlowRange?: PathSlowRange,
): ShotHitEffect[] {
  return hits.flatMap((hit) => {
    const location = locateHitOnPaths(paths, hit);
    if (!location) return [];
    const slowRange = location.pathIndex === finalOrangePathIndex ? finalOrangeSlowRange : undefined;
    return [{
      ...hit,
      pathIndex: location.pathIndex,
      pathDistance: location.distance,
      delay: getPegHitRevealDelayMs(location.distance, slowRange),
    }];
  });
}

function finalOrangeSlowRangeForPath(hits: ShotHitEffect[], pathIndex: number): PathSlowRange | undefined {
  const finalOrange = [...hits].reverse().find((hit) => hit.kind === 'orange');
  if (!finalOrange || finalOrange.pathIndex !== pathIndex) return undefined;
  return {
    start: Math.max(0, finalOrange.pathDistance - BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE),
    end: finalOrange.pathDistance,
  };
}

function getBucketSaveDelayMs(paths: Point[][], hits: ShotHitEffect[], phaseAtLaunch: number): number {
  const arrivals = paths.flatMap((points, index) => {
    const endpoint = points[points.length - 1];
    if (!endpoint || endpoint.y < 1440) return [];
    const slowRange = finalOrangeSlowRangeForPath(hits, index);
    const delay = getPathTravelTimeMs(pathLength(points), slowRange);
    const bucketX = 500 + Math.sin(phaseAtLaunch + delay / 1000 * BUCKET_PHASE_RADIANS_PER_SECOND) * 345;
    return [{ delay, missDistance: Math.abs(endpoint.x - bucketX) }];
  });
  if (!arrivals.length) return 0;
  return arrivals.sort((a, b) => a.missDistance - b.missDistance)[0]!.delay;
}

function angleFromPointer(event: ReactPointerEvent<SVGSVGElement>) {
  const svg = event.currentTarget;
  const bounds = svg.getBoundingClientRect();
  const boardX = ((event.clientX - bounds.left) / bounds.width) * 1000;
  const boardY = ((event.clientY - bounds.top) / bounds.height) * 1500;
  return getBeastPeggleAimAngle({ x: boardX, y: boardY });
}

function orangeContour(pegs: BeastPegglePeg[]) {
  const orange = pegs.filter((peg) => peg.kind === 'orange');
  if (orange.length < 3) return '';
  const center = orange.reduce((sum, peg) => ({ x: sum.x + peg.x / orange.length, y: sum.y + peg.y / orange.length }), { x: 0, y: 0 });
  const ordered = orange.sort((a, b) =>
    Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x),
  );
  return pathFromPoints([...ordered, ordered[0]]);
}

function Peg({ peg, hitDelay }: { peg: BeastPegglePeg; hitDelay?: number }) {
  if (peg.cleared) return null;
  const hitStyle = hitDelay === undefined ? undefined : { '--hit-delay': `${hitDelay}ms` } as CSSProperties;
  const brick = peg.shape === 'brick';
  const brickWidth = peg.width ?? 52;
  return <g className={`bp-peg bp-peg-${pegTone[peg.kind]}${peg.unbreakable ? ' bp-peg-unbreakable' : ''}${peg.cleared ? ' is-cleared' : ''}${hitDelay === undefined ? '' : ' is-hit'}`} style={hitStyle} transform={`translate(${peg.x} ${peg.y}) rotate(${peg.rotation ?? 0})`}>
    {brick ? <>
      <rect className="bp-peg-aura" x={-brickWidth / 2 - 6} y="-21" width={brickWidth + 12} height="42" rx="10" />
      <rect className="bp-peg-shadow" x={-brickWidth / 2} y="-15" width={brickWidth} height="30" rx="7" />
      <rect className="bp-peg-face" x={-brickWidth / 2} y="-15" width={brickWidth} height="30" rx="7" />
      <rect className="bp-peg-ring" x={-brickWidth / 2 - 3} y="-18" width={brickWidth + 6} height="36" rx="9" />
      <rect className="bp-peg-glint" x="-17" y="-9" width="13" height="2.5" rx="1" />
      {peg.unbreakable && <path className="bp-peg-reinforced-mark" d={`M${-brickWidth / 2 + 14} 8l16 -16 M${-brickWidth / 2 + 40} 8l16 -16 M${-brickWidth / 2 + 66} 8l16 -16`} />}
    </> : <>
      <circle className="bp-peg-aura" r={peg.kind === 'orange' ? 32 : 24} />
      <circle className="bp-peg-shadow" r={peg.kind === 'orange' ? 20 : 16} />
      <circle className="bp-peg-face" r={peg.kind === 'orange' ? 18 : 13} />
      <circle className="bp-peg-ring" r={peg.kind === 'orange' ? 22 : 17} />
      <circle className="bp-peg-glint" cx="-4" cy="-5" r="3" />
    </>}
    {peg.kind === 'card' && <path className="bp-card-mark" d="M-4 -5h8v10h-8z M-2 -2h4 M-2 1h4" />}
    {peg.kind === 'green' && <path className="bp-green-mark" d="M-4 0h8 M0-4v8" />}
    {peg.kind === 'rainbow' && <path className="bp-rainbow-mark" d="M0-8l2.5 5.5L8 0l-5.5 2.5L0 8l-2.5-5.5L-8 0l5.5-2.5z" />}
  </g>;
}

function AcidSplash({ effect }: { effect: AcidSplashEffect }) {
  const effectStyle = { '--hit-delay': `${effect.delay}ms` } as CSSProperties;
  return <g className="bp-acid-splash" style={effectStyle} transform={`translate(${effect.x} ${effect.y})`} aria-hidden="true">
    <circle className="bp-acid-cloud" r="24" />
    <circle className="bp-acid-ring" r="15" />
    <circle className="bp-acid-drop bp-acid-drop-one" r="5" />
    <circle className="bp-acid-drop bp-acid-drop-two" r="4" />
    <circle className="bp-acid-drop bp-acid-drop-three" r="3.5" />
    <circle className="bp-acid-drop bp-acid-drop-four" r="3" />
  </g>;
}

function BallLostSplash({ effect }: { effect: BallLostEffect }) {
  return <g key={effect.id} className="bp-ball-lost-splash" transform={`translate(${effect.x} 1450)`} aria-hidden="true">
    <ellipse className="bp-ball-lost-wave" cx="0" cy="0" rx="22" ry="7" />
    <circle className="bp-ball-lost-drop bp-ball-lost-drop-one" cx="0" cy="0" r="5" />
    <circle className="bp-ball-lost-drop bp-ball-lost-drop-two" cx="0" cy="0" r="4" />
    <circle className="bp-ball-lost-drop bp-ball-lost-drop-three" cx="0" cy="0" r="3.5" />
    <circle className="bp-ball-lost-drop bp-ball-lost-drop-four" cx="0" cy="0" r="3" />
  </g>;
}

function MovingBucket({ phase, savePulse }: { phase: number; savePulse: number }) {
  const [offset, setOffset] = useState(() => Math.sin(phase) * 345);
  const [reducedMotion, setReducedMotion] = useState(shouldReduceMotion);
  const [staticSavePulse, setStaticSavePulse] = useState(0);

  useEffect(() => {
    const updateMotionPreference = () => setReducedMotion(shouldReduceMotion());
    window.addEventListener('beast-motion-preference-change', updateMotionPreference);
    updateMotionPreference();
    return () => window.removeEventListener('beast-motion-preference-change', updateMotionPreference);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setOffset(Math.sin(phase) * 345);
      return;
    }
    const startedAt = performance.now();
    let frame = 0;
    const animate = (now: number) => {
      setOffset(Math.sin(phase + ((now - startedAt) / 1000) * BUCKET_PHASE_RADIANS_PER_SECOND) * 345);
      frame = window.requestAnimationFrame(animate);
    };
    frame = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frame);
  }, [phase, reducedMotion]);

  useEffect(() => {
    if (!reducedMotion || !savePulse) return;
    setStaticSavePulse(savePulse);
    const timeout = window.setTimeout(() => setStaticSavePulse(0), 850);
    return () => window.clearTimeout(timeout);
  }, [reducedMotion, savePulse]);

  const saveBurstClass = reducedMotion
    ? staticSavePulse === savePulse && savePulse > 0 ? ' is-static' : ''
    : savePulse ? ' is-active' : '';

  return <g className="bp-bucket" transform={`translate(${offset} 0)`}>
    <path d="M397 1418 Q500 1480 603 1418" />
    <path d="M415 1417 Q500 1462 585 1417" />
    <g
      key={savePulse}
      className={`bp-bucket-save-burst${saveBurstClass}`}
      aria-hidden="true"
    >
      <ellipse className="bp-bucket-save-glow" cx="500" cy="1418" rx="58" ry="18" />
      <path className="bp-bucket-save-rays" d="M500 1417V1370 M481 1416L465 1380 M519 1416L535 1380 M462 1417L440 1393 M538 1417L560 1393 M490 1412L482 1378 M510 1412L518 1378" />
    </g>
  </g>;
}

function AnimatedShotBall({
  points,
  slowRange,
  onComplete,
}: {
  points: Point[];
  slowRange?: PathSlowRange;
  onComplete: () => void;
}) {
  const first = points[0];
  const [position, setPosition] = useState(() =>
    getVisibleShotPosition(first ?? { x: BEAST_PEGGLE_LAUNCH_ORIGIN.x, y: BEAST_PEGGLE_LAUNCH_ORIGIN.y }),
  );
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const totalDistance = useMemo(() => pathLength(points), [points]);
  const durationMs = useMemo(() => getPathDurationMs(points, slowRange), [points, slowRange]);

  useEffect(() => {
    let completed = false;
    const complete = () => {
      if (completed) return;
      completed = true;
      onCompleteRef.current();
    };
    const first = points[0];
    if (!first) {
      complete();
      return;
    }
    const updatePosition = (position: Point) => {
      const visiblePosition = getVisibleShotPosition(position);
      setPosition(visiblePosition);
    };
    updatePosition(first);
    const last = points[points.length - 1] ?? first;
    if (points.length < 2 || totalDistance <= 0 || durationMs <= 0) {
      updatePosition(last);
      complete();
      return;
    }
    let frame = 0;
    let startedAt: number | null = null;
    const animate = (timestamp: number) => {
      startedAt ??= timestamp;
      const elapsed = timestamp - startedAt;
      const distance = Math.min(totalDistance, getPathDistanceAtTimeMs(elapsed, slowRange));
      updatePosition(getPathPositionAtDistance(points, distance));
      if (elapsed < durationMs) {
        frame = window.requestAnimationFrame(animate);
      } else {
        updatePosition(last);
        complete();
      }
    };
    const finishWhenHidden = () => {
      if (document.visibilityState !== 'hidden') return;
      updatePosition(last);
      complete();
    };
    document.addEventListener('visibilitychange', finishWhenHidden);
    frame = window.requestAnimationFrame(animate);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', finishWhenHidden);
    };
  }, [points, durationMs, slowRange, totalDistance]);

  if (!first || points.length < 2) return null;
  return <>
    <g
      aria-hidden="true"
      pointerEvents="none"
      className={`bp-shot-projectile${position.trackingTop ? ' is-edge-tracked' : ''}`}
      transform={`translate(${position.x} ${position.y})`}
    >
      <circle className="bp-projectile-edge-ring" r="26" />
      <circle r="27" fill="#fff1a8" opacity=".55" filter="url(#bp-ball-glow)" />
      <circle r="19" fill="url(#bp-shot-gradient)" stroke="#fffefa" strokeWidth="5" filter="url(#bp-ball-glow)" />
      <circle cx="-4" cy="-5" r="4" fill="#fffefa" opacity=".95" />
    </g>
    <g
      aria-hidden="true"
      pointerEvents="none"
      className="bp-top-tracker"
      transform={`translate(${position.x} 12)`}
      visibility={position.trackingTop ? 'visible' : 'hidden'}
    >
      <path d="M0 0V18 M-11 7L0 18L11 7" />
    </g>
  </>;
}

export default function BeastPegglePage({ onReward }: BeastPegglePageProps) {
  const queryClient = useQueryClient();
  const [authReady, setAuthReady] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const db = requireDb();
    const applySession = (session: { access_token: string; user: { id: string } } | null) => {
      if (!active) return;
      setAccessToken(session?.access_token ?? null);
      setAuthUserId(session?.user.id ?? null);
      setAuthReady(true);
    };
    const { data: { subscription } } = db.auth.onAuthStateChange((_event, session) => applySession(session));
    void db.auth.getSession().then(({ data }) => applySession(data.session)).catch(() => applySession(null));
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  const authRequest = useMemo(() => ({
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  }), [accessToken]);
  const stateQueryKey = useMemo(
    () => [...getGetBeastPeggleStateQueryKey(), authUserId ?? 'signed-out'],
    [authUserId],
  );
  const stateQuery = useGetBeastPeggleState({
    request: authRequest,
    query: {
      queryKey: stateQueryKey,
      enabled: authReady && Boolean(accessToken),
      retry: (failureCount, error) => {
        const status = (error as { status?: number } | null)?.status;
        return status !== 401 && status !== 403 && status !== 404 && failureCount < 2;
      },
    },
  });
  const startMutation = usePostBeastPeggleStart({ request: authRequest });
  const previewMutation = usePostBeastPegglePreview({ request: authRequest });
  const powerupChoiceMutation = usePostBeastPegglePowerup({ request: authRequest });
  const shotMutation = usePostBeastPeggleShot({ request: authRequest });
  const state = stateQuery.data;
  const level = state?.level ?? null;
  const backgroundScene = useMemo(() => getBeastPeggleBackground(level?.id), [level?.id]);
  const [angle, setAngle] = useState(0);
  const [darkAimLines, setDarkAimLines] = useState(() => {
    if (typeof window === 'undefined') return false;
    try { return window.localStorage.getItem('beast-peggle-dark-aim-lines') === 'true'; }
    catch { return false; }
  });
  const [selectedPowerup, setSelectedPowerup] = useState<BeastPegglePowerUp>('marker');
  const [powerupSkipShots, setPowerupSkipShots] = useState<0 | 1>(0);
  const [powerupChoiceError, setPowerupChoiceError] = useState('');
  const [previewPath, setPreviewPath] = useState<Point[] | null>(null);
  const [shotPaths, setShotPaths] = useState<Point[][]>([]);
  const [shotHitEffects, setShotHitEffects] = useState<ShotHitEffect[]>([]);
  const [acidSplashEffect, setAcidSplashEffect] = useState<AcidSplashEffect | null>(null);
  const [ballLostEffect, setBallLostEffect] = useState<BallLostEffect | null>(null);
  const [ballSavedNotice, setBallSavedNotice] = useState(false);
  const [shotPresentationPegs, setShotPresentationPegs] = useState<BeastPegglePeg[] | null>(null);
  const [shotAnimating, setShotAnimating] = useState(false);
  const [finalHitZoom, setFinalHitZoom] = useState<Point | null>(null);
  const [celebrationPhase, setCelebrationPhase] = useState<'congratulations' | 'board-cleared' | null>(null);
  const [shotBucketPhase, setShotBucketPhase] = useState<number | null>(null);
  const [bucketSavePulse, setBucketSavePulse] = useState(0);
  const [lastShotNote, setLastShotNote] = useState('');
  const [actionError, setActionError] = useState('');
  const shotInFlight = useRef(false);
  const componentActive = useRef(true);
  const shotAnimationCompletion = useRef<{ pending: Set<number>; resolve: () => void } | null>(null);
  const powerupConfirmRef = useRef<HTMLButtonElement>(null);
  const bucketPhaseAnchor = useRef({ phase: 0, startedAt: 0 });
  const aimPointerId = useRef<number | null>(null);
  const ballLostEffectId = useRef(0);
  const timers = useRef<number[]>([]);
  const busy = startMutation.isPending || powerupChoiceMutation.isPending || shotMutation.isPending || shotAnimating || celebrationPhase === 'congratulations';

  const clearTimers = () => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
  };
  const schedule = (callback: () => void, delay: number) => {
    const timer = window.setTimeout(callback, Math.max(0, delay));
    timers.current.push(timer);
    return timer;
  };
  useEffect(() => {
    componentActive.current = true;
    return () => {
      componentActive.current = false;
      clearTimers();
      shotAnimationCompletion.current?.resolve();
      shotAnimationCompletion.current = null;
    };
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem('beast-peggle-dark-aim-lines', String(darkAimLines)); }
    catch { /* Keep the per-session toggle usable when storage is unavailable. */ }
  }, [darkAimLines]);

  const markShotPathComplete = (pathIndex: number) => {
    const current = shotAnimationCompletion.current;
    if (!current || !current.pending.delete(pathIndex)) return;
    if (current.pending.size === 0) {
      shotAnimationCompletion.current = null;
      current.resolve();
    }
  };

  const isActive = level?.status === 'active';
  const gameOver = !!level && level.status !== 'active';
  const greenReady = !!level?.preview_ready && isActive;
  const powerReady = !!level?.powerup_charges && isActive;
  const remainingPegs = useMemo(() => level?.pegs.filter((peg) => !peg.cleared).length ?? 0, [level?.pegs]);
  const orangeTotal = useMemo(() => level?.pegs.filter((peg) => peg.kind === 'orange').length ?? 0, [level?.pegs]);
  const pathD = greenReady && previewPath ? pathFromPoints(previewPath) : '';
  const aimPoint = getBeastPeggleAimPoint(angle, BEAST_PEGGLE_AIM_GUIDE_LENGTH);
  const aimArrowPath = getBeastPeggleAimArrowPath(angle, BEAST_PEGGLE_AIM_GUIDE_LENGTH);
  const visiblePegs = shotPresentationPegs ?? level?.pegs ?? [];
  const contourD = useMemo(() => orangeContour(visiblePegs), [visiblePegs]);
  const hitDelays = useMemo(() => new Map(shotHitEffects.map((hit) => [hit.peg_id, hit.delay])), [shotHitEffects]);
  const shotSlowRanges = useMemo(
    () => shotPaths.map((_, index) => finalOrangeSlowRangeForPath(shotHitEffects, index)),
    [shotPaths, shotHitEffects],
  );

  useEffect(() => {
    if (!level || shotBucketPhase !== null) return;
    bucketPhaseAnchor.current = { phase: level.bucket_phase, startedAt: performance.now() };
  }, [level?.id, level?.bucket_phase, shotBucketPhase]);

  const beginAimDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!isActive || busy) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    aimPointerId.current = event.pointerId;
    setAngle(angleFromPointer(event));
    setPreviewPath(null);
    setShotPaths([]);
  };
  const updateAimDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (aimPointerId.current !== event.pointerId) return;
    setAngle(angleFromPointer(event));
    setPreviewPath(null);
    setShotPaths([]);
  };
  const endAimDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (aimPointerId.current !== event.pointerId) return;
    aimPointerId.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  useEffect(() => {
    if (level?.status !== 'active') setSelectedPowerup(level?.powerup_type ?? 'marker');
  }, [level?.id, level?.status]);

  useEffect(() => {
    if (!level?.powerup_choice_pending) return;
    setSelectedPowerup(level.powerup_type);
    setPowerupSkipShots(level.powerup_skip_shots);
    setPowerupChoiceError('');
  }, [level?.id, level?.version, level?.powerup_choice_pending]);

  useEffect(() => {
    if (!level?.powerup_choice_pending || shotAnimating) return;
    const frame = window.requestAnimationFrame(() => powerupConfirmRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [level?.id, level?.version, level?.powerup_choice_pending, shotAnimating]);

  useEffect(() => {
    if (!level || !isActive || level.powerup_type !== 'marker' || !level.powerup_charges
      || level.powerup_choice_pending || level.powerup_skip_shots > 0
      || startMutation.isPending || shotMutation.isPending) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void previewMutation.mutateAsync({
        data: { level_id: level.id, version: level.version, angle },
      }).then((result) => {
        if (live) setPreviewPath(result.path);
      }).catch(() => {
        if (live) setPreviewPath(null);
      });
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [level?.id, level?.version, level?.powerup_type, level?.powerup_charges, level?.powerup_choice_pending, level?.powerup_skip_shots, isActive, angle, startMutation.isPending, shotMutation.isPending]);

  const begin = async (action: 'play' | 'play_again' | 'new_puzzle' | 'continue') => {
    clearTimers();
    setActionError('');
    setPreviewPath(null);
    setShotPaths([]);
    setShotHitEffects([]);
    setAcidSplashEffect(null);
    setBallLostEffect(null);
    setBallSavedNotice(false);
    setShotPresentationPegs(null);
    setFinalHitZoom(null);
    setCelebrationPhase(null);
    setShotBucketPhase(null);
    try {
      await startMutation.mutateAsync({ data: { request_id: requestId(), action, powerup: selectedPowerup } });
      await queryClient.invalidateQueries({ queryKey: stateQuery.queryKey });
    } catch (error) {
      setActionError(playerErrorMessage(error, 'The level could not be started. Try again.'));
    }
  };

  const preview = async () => {
    if (!level?.preview_ready || !level || busy) return;
    setActionError('');
    setShotPaths([]);
    setShotHitEffects([]);
    setShotPresentationPegs(null);
    try {
      const result = await previewMutation.mutateAsync({
        data: { level_id: level.id, version: level.version, angle },
      });
      setPreviewPath(result.path);
    } catch (error) {
      setActionError(playerErrorMessage(error, 'The shot preview could not be loaded.'));
    }
  };

  const confirmPowerupChoice = async () => {
    if (!level?.powerup_choice_pending || powerupChoiceMutation.isPending) return;
    setPowerupChoiceError('');
    try {
      const next = await powerupChoiceMutation.mutateAsync({
        data: {
          level_id: level.id,
          version: level.version,
          powerup_type: selectedPowerup,
          skip_shots: powerupSkipShots,
        },
      });
      queryClient.setQueryData(stateQuery.queryKey, next);
    } catch (error) {
      setPowerupChoiceError(playerErrorMessage(error, 'Your power-up choice did not save. Try again.'));
      void queryClient.invalidateQueries({ queryKey: stateQuery.queryKey });
    }
  };

  const fire = async () => {
    if (!level || level.status !== 'active' || level.powerup_choice_pending || busy || shotInFlight.current) return;
    shotInFlight.current = true;
    const shotStartedAt = performance.now();
    const phaseAtLaunch = bucketPhaseAnchor.current.phase
      + ((shotStartedAt - bucketPhaseAnchor.current.startedAt) / 1000) * BUCKET_PHASE_RADIANS_PER_SECOND;
    bucketPhaseAnchor.current = { phase: phaseAtLaunch, startedAt: shotStartedAt };
    setActionError('');
    setPreviewPath(null);
    setShotPaths([]);
    setShotHitEffects([]);
    setAcidSplashEffect(null);
    setBallLostEffect(null);
    setBallSavedNotice(false);
    setShotPresentationPegs(level.pegs);
    setShotBucketPhase(phaseAtLaunch);
    setLastShotNote('');
    try {
      unlockGameAudio();
      playGameSound('peg-launch');
      const result = await shotMutation.mutateAsync({
        data: { request_id: requestId(), level_id: level.id, version: level.version, angle },
      });
      const paths = result.shot.paths?.length
        ? result.shot.paths
        : result.shot.path?.length ? [result.shot.path] : [];
      const initialHitEffects = getHitEffects(paths, result.shot.hits);
      const finalOrangeHit = result.state.level?.status === 'won'
        ? [...initialHitEffects].reverse().find((hit) => hit.kind === 'orange')
        : undefined;
      const finalOrangeSlowRange = finalOrangeHit ? {
        start: Math.max(0, finalOrangeHit.pathDistance - BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE),
        end: finalOrangeHit.pathDistance,
      } : undefined;
      const hitEffects = finalOrangeHit
        ? getHitEffects(paths, result.shot.hits, finalOrangeHit.pathIndex, finalOrangeSlowRange)
        : initialHitEffects;
      const firstImpact = [...hitEffects].sort((a, b) => a.delay - b.delay)[0];
      setAcidSplashEffect(result.shot.powerup_used === 'acidifier' && firstImpact
        ? { x: firstImpact.x, y: firstImpact.y, delay: firstImpact.delay }
        : null);
      if (!componentActive.current) return;
      const reducedMotion = shouldReduceMotion();
      let animationComplete: Promise<void> | null = null;
      if (paths.length && !reducedMotion) {
        animationComplete = new Promise<void>((resolve) => {
          shotAnimationCompletion.current = {
            pending: new Set(paths.map((_, index) => index)),
            resolve,
          };
        });
      }
      setShotPaths(reducedMotion ? [] : paths);
      setShotHitEffects(hitEffects);
      setShotAnimating(paths.length > 0 && !reducedMotion);
      if (result.shot.bucket_caught) {
        const saveDelay = reducedMotion ? 0 : getBucketSaveDelayMs(paths, hitEffects, phaseAtLaunch);
        schedule(() => setBucketSavePulse((pulse) => pulse + 1), saveDelay);
      }
      if (reducedMotion || !paths.length) setShotPresentationPegs(null);
      if (finalOrangeHit && finalOrangeSlowRange && !reducedMotion) {
        const zoomStart = getPathTravelTimeMs(finalOrangeSlowRange.start);
        const zoomEnd = getPathTravelTimeMs(finalOrangeSlowRange.end, finalOrangeSlowRange) + 240;
        schedule(() => setFinalHitZoom({ x: finalOrangeHit.x, y: finalOrangeHit.y }), zoomStart);
        schedule(() => setFinalHitZoom(null), zoomEnd);
      }
      const hits = result.shot.hits.length;
      hitEffects.slice(0, 6).forEach((hit) => {
        schedule(() => playGameSound('peg-hit'), hit.delay);
      });
      const details = [
        `+${result.shot.score_delta.toLocaleString()} points`,
        hits ? `${hits} peg${hits === 1 ? '' : 's'} hit` : 'no pegs hit',
        result.shot.wall_bounces ? `${result.shot.wall_bounces} wall bank${result.shot.wall_bounces === 1 ? '' : 's'}` : '',
        result.shot.bucket_caught ? 'bucket caught the ball' : '',
        result.shot.extra_ball_awarded ? 'extra ball returned' : '',
        result.shot.powerup_used ? `${POWERUPS.find((power) => power.id === result.shot.powerup_used)?.label ?? 'Power-up'} fired` : '',
        result.shot.saved_by_powerup ? 'Savior saved this ball' : '',
      ].filter(Boolean);
      setLastShotNote(details.join(' · '));
      if (animationComplete) {
        await animationComplete;
        if (!componentActive.current) return;
        setShotPaths([]);
        await new Promise((resolve) => window.setTimeout(resolve, 260));
      }
      if (!componentActive.current) return;
      const ballWasSaved = result.shot.bucket_caught
        || result.shot.saved_by_powerup;
      if (ballWasSaved) {
        setBallSavedNotice(true);
        schedule(() => setBallSavedNotice(false), 1500);
      } else {
        const finalPoint = paths.at(-1)?.at(-1);
        setBallLostEffect({ x: Math.max(40, Math.min(960, finalPoint?.x ?? 500)), id: ++ballLostEffectId.current });
        schedule(() => setBallLostEffect(null), 1150);
      }
      queryClient.setQueryData(stateQuery.queryKey, result.state);
      void queryClient.invalidateQueries({ queryKey: stateQuery.queryKey });
      setShotAnimating(false);
      setShotPresentationPegs(null);
      const phaseAtEnd = phaseAtLaunch
        + ((performance.now() - shotStartedAt) / 1000) * BUCKET_PHASE_RADIANS_PER_SECOND;
      const phaseAnchorTime = performance.now();
      bucketPhaseAnchor.current = { phase: phaseAtEnd, startedAt: phaseAnchorTime };
      setShotBucketPhase(phaseAtEnd);
      setShotHitEffects([]);
      setAcidSplashEffect(null);
      if (result.state.level?.status === 'won') {
        setCelebrationPhase('congratulations');
        playGameSound('victory');
        schedule(() => setCelebrationPhase('board-cleared'), 6000);
      }
      if (result.shot.reward || result.shot.rainbow_reward) void Promise.resolve(onReward?.()).catch(() => {});
    } catch (error) {
      setShotAnimating(false);
      setShotPresentationPegs(null);
      setFinalHitZoom(null);
      const phaseAtEnd = phaseAtLaunch
        + ((performance.now() - shotStartedAt) / 1000) * BUCKET_PHASE_RADIANS_PER_SECOND;
      const phaseAnchorTime = performance.now();
      bucketPhaseAnchor.current = { phase: phaseAtEnd, startedAt: phaseAnchorTime };
      setShotBucketPhase(phaseAtEnd);
      setShotHitEffects([]);
      setAcidSplashEffect(null);
      setActionError(playerErrorMessage(error, 'That shot did not go through. Your level is safe; try again.'));
      await queryClient.invalidateQueries({ queryKey: stateQuery.queryKey });
    } finally {
      shotInFlight.current = false;
    }
  };

  const startLabel = !level ? 'Start a run' : level.status === 'won' ? 'Continue the streak' : 'Play again';

  if (!authReady || stateQuery.isLoading) {
    return <main className="bp-page page-wrap" data-testid="page-beast-peggle">
      <div className="bp-skeleton-head" />
      <div className="bp-skeleton-board" aria-label="Loading Beast Peggle" />
      <div className="bp-skeleton-stats"><i /><i /></div>
    </main>;
  }

  if (!accessToken) {
    return <main className="bp-page page-wrap" data-testid="page-beast-peggle">
      <Link href="/minigames" className="bp-back"><ArrowLeft size={16} />Minigames</Link>
      <section className="bp-error-card" role="status">
        <div className="bp-error-symbol"><Target size={21} /></div>
        <p className="bp-kicker">Account needed</p>
        <h1>Sign in to play.</h1>
        <p>Sign in or continue as a guest to load your Beast Peggle run and records.</p>
        <Link className="bp-button bp-button-main" href="/sign-in">Sign in</Link>
      </section>
    </main>;
  }

  if (stateQuery.isError || !state) {
    return <main className="bp-page page-wrap" data-testid="page-beast-peggle">
      <Link href="/minigames" className="bp-back"><ArrowLeft size={16} />Minigames</Link>
      <section className="bp-error-card" role="alert">
        <div className="bp-error-symbol"><RefreshCw size={21} /></div>
        <p className="bp-kicker">Connection interrupted</p>
        <h1>The arcade is out of reach.</h1>
        <p>Beast Peggle could not load your saved run and records. Your progress has not been changed.</p>
        <button className="bp-button bp-button-main" type="button" onClick={() => void stateQuery.refetch()} data-testid="button-beast-peggle-retry">
          <RefreshCw size={16} />Try again
        </button>
      </section>
    </main>;
  }

  return <main className={`bp-page page-wrap${isActive ? ' is-playing' : ''}${darkAimLines ? ' bp-aim-dark' : ''}`} data-testid="page-beast-peggle">
    <Link href="/minigames" className="bp-back" data-testid="link-beast-peggle-back"><ArrowLeft size={16} />Minigames</Link>
    <header className="bp-header">
      <div>
        <p className="bp-kicker"><span className="bp-kicker-dot" />Beast Fusion · arcade challenge</p>
        <h1>Beast <em>Peggle</em></h1>
        <p className="bp-intro">Set your angle. Let it bounce. Clear every orange peg to keep the streak alive. Every 5 wins adds an orange peg to your next board; brown bricks only break with Cannon.</p>
      </div>
      <div className="bp-records" aria-label="Your Beast Peggle records">
        <div className="bp-record">
          <span className="bp-record-icon"><Trophy size={15} /></span>
          <span><small>Longest streak</small><strong data-testid="text-beast-peggle-best-streak">{state.best_streak}</strong></span>
          <span className="bp-record-unit">levels</span>
        </div>
        <div className="bp-record">
          <span className="bp-record-icon bp-record-score"><Target size={15} /></span>
          <span><small>Weekly best score</small><strong data-testid="text-beast-peggle-weekly-best">{state.weekly_best_score?.toLocaleString() ?? '—'}</strong></span>
          <span className="bp-record-unit">single level</span>
        </div>
      </div>
    </header>

    {actionError && <div className="bp-alert" role="alert">{actionError}</div>}

    <GameFullscreen
      game="beast-peggle"
      title="Beast Peggle"
      scope="bp-page"
      autoExpandOnMobile
      expandedExtra={() => <div className="bp-fullscreen-controls" aria-label="Beast Peggle controls">
        <label className="bp-fullscreen-aim">
          <span className="sr-only">Aim angle</span>
          <input type="range" min="-1.2" max="1.2" step="0.01" value={angle}
            disabled={!isActive || busy || level?.powerup_choice_pending}
            onChange={(event) => { setAngle(Number(event.target.value)); setPreviewPath(null); setShotPaths([]); }}
            aria-label="Choose launch angle" data-testid="input-beast-peggle-angle-fullscreen" />
          <b>{angleLabel(angle)}</b>
        </label>
        <button type="button" className="bp-aim-tone" aria-pressed={darkAimLines}
          onClick={() => setDarkAimLines((value) => !value)} data-testid="button-beast-peggle-aim-line-color-fullscreen">
          {darkAimLines ? 'Black aim' : 'White aim'}
        </button>
        {isActive && level && <button className="bp-button bp-button-fire bp-fullscreen-launch" type="button"
          disabled={busy || level.powerup_choice_pending || level.balls_remaining < 1} onClick={() => void fire()} data-testid="button-beast-peggle-shoot-fullscreen">
          {shotMutation.isPending || shotAnimating ? <LoaderCircle className="bp-spin" size={16} /> : <ArrowUpRight size={17} />}
          <span>{shotMutation.isPending || shotAnimating ? 'In play' : 'Launch'}</span>
        </button>}
        {gameOver && <button className="bp-button bp-button-main bp-fullscreen-launch" type="button" disabled={busy}
          onClick={() => void begin(level.status === 'won' ? 'continue' : 'play_again')} data-testid="button-beast-peggle-next-fullscreen">
          {startMutation.isPending ? <LoaderCircle className="bp-spin" size={16} /> : <Play size={15} />}
          <span>{startMutation.isPending ? 'Loading' : startLabel}</span>
        </button>}
        {!level && <button className="bp-button bp-button-main bp-fullscreen-launch" type="button" disabled={busy}
          onClick={() => void begin('play')} data-testid="button-beast-peggle-start-fullscreen">
          {startMutation.isPending ? <LoaderCircle className="bp-spin" size={16} /> : <Play size={15} />}
          <span>{startMutation.isPending ? 'Loading' : 'Start'}</span>
        </button>}
        <details className="bp-fullscreen-power-menu">
          <summary aria-label="Power-up information and selection" title="Power-up information">
            <CircleHelp size={18} /><span>Power-ups</span>
          </summary>
          <div className="bp-fullscreen-power-popover">
            <strong>Power-ups</strong>
            <p>{isActive ? 'After a green peg, choose an effect and when to spend its charge.' : 'Choose a preferred effect; green pegs let you confirm each new charge.'}</p>
            <div className="bp-fullscreen-power-list">
              {POWERUPS.map((power) => <button key={power.id} type="button"
                className={selectedPowerup === power.id ? 'is-selected' : ''}
                aria-pressed={selectedPowerup === power.id}
                disabled={isActive || busy}
                onClick={() => setSelectedPowerup(power.id)}>
                <span><b>{power.label}</b>{selectedPowerup === power.id && <i>Selected</i>}</span>
                <small>{power.description}</small>
              </button>)}
            </div>
            {isActive && level && <small className="bp-fullscreen-charge-count">
              {level.powerup_charges} charge{level.powerup_charges === 1 ? '' : 's'} · {level.savior_saves_remaining} Savior save{level.savior_saves_remaining === 1 ? '' : 's'} remaining
            </small>}
          </div>
        </details>
      </div>}
    >
    <div className="bp-game-layout">
      <section className="bp-machine" aria-label="Beast Peggle game">
        <div className="bp-machine-top">
          <div>
            <div className="bp-machine-label">THE PEGGLE MACHINE <span>•</span> {level ? `LEVEL ${level.level_number}` : 'READY TO PLAY'}</div>
            <div className="bp-score-line">
              <span className="bp-score" data-testid="text-beast-peggle-score">{level?.score.toLocaleString() ?? '0'}</span>
              <span className="bp-score-label">LEVEL SCORE</span>
            </div>
          </div>
          {level && <div className="bp-balls" aria-label={`${level.balls_remaining} balls remaining`}>
            <span className="bp-balls-caption">BALLS</span>
            <div className="bp-ball-row">{Array.from({ length: Math.min(level.max_balls, 8) }, (_, index) =>
              <i key={index} className={index < level.balls_remaining ? 'is-ready' : ''} />)}</div>
            <strong>{level.balls_remaining}<small> / {level.max_balls}</small></strong>
          </div>}
        </div>

        <div className={`bp-power-panel${isActive ? ' is-locked' : ''}`}>
          <div className="bp-power-panel-copy">
            <strong>{isActive ? 'LEVEL POWER-UP' : 'CHOOSE A POWER-UP'}</strong>
            <span>{isActive ? 'Green pegs open a choice after the ball finishes its path.' : 'Choose a preferred effect before play; green pegs open a choice during the run.'}</span>
          </div>
          {isActive && level ? <div className="bp-power-active" role="status">
            <b>{POWERUPS.find((power) => power.id === level.powerup_type)?.label ?? 'Marker'}</b>
            <span>{level.powerup_charges} charge{level.powerup_charges === 1 ? '' : 's'} · {level.savior_saves_remaining} Savior save{level.savior_saves_remaining === 1 ? '' : 's'} remaining</span>
          </div> : <div className="bp-power-options">
            {POWERUPS.map((power) => <button
              key={power.id}
              type="button"
              className={`bp-power-option${selectedPowerup === power.id ? ' is-selected' : ''}`}
              aria-pressed={selectedPowerup === power.id}
              disabled={busy}
              onClick={() => setSelectedPowerup(power.id)}
            >
              <strong>{power.label}</strong><span>{power.description}</span>
            </button>)}
          </div>}
        </div>

        {level ? <>
          <div className="bp-play-area">
          <div className="bp-board-frame">
            <div
              className={`bp-board-rim${finalHitZoom ? ' is-final-orange-zoom' : ''}`}
              style={finalHitZoom ? {
                '--bp-zoom-x': `${finalHitZoom.x / 10}%`,
                '--bp-zoom-y': `${finalHitZoom.y / 15}%`,
              } as CSSProperties : undefined}
            >
              <svg
                className="bp-board"
                viewBox="0 0 1000 1500"
                role="img"
                aria-label={`Level ${level.level_number}, ${backgroundScene.name} peg board. Tap or drag anywhere on the board to aim.`}
                style={{ touchAction: 'none' }}
                onPointerDown={beginAimDrag}
                onPointerMove={updateAimDrag}
                onPointerUp={endAimDrag}
                onPointerCancel={endAimDrag}
              >
                <defs>
                  <clipPath id="bp-habitat-clip"><rect width="1000" height="1500" rx="46" /></clipPath>
                  <linearGradient id="bp-shot-gradient" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#fff4a9" />
                    <stop offset=".5" stopColor="#ffab63" />
                    <stop offset="1" stopColor="#f7eaff" />
                  </linearGradient>
                  <linearGradient id="bp-rainbow-gradient" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#ff827d" />
                    <stop offset=".22" stopColor="#ffc36f" />
                    <stop offset=".44" stopColor="#f3ed83" />
                    <stop offset=".62" stopColor="#82e3a3" />
                    <stop offset=".8" stopColor="#77c9f5" />
                    <stop offset="1" stopColor="#c792ef" />
                  </linearGradient>
                  <filter id="bp-peg-glow" x="-100%" y="-100%" width="300%" height="300%">
                    <feGaussianBlur stdDeviation="7" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                  <filter id="bp-ball-glow" x="-100%" y="-100%" width="300%" height="300%">
                    <feGaussianBlur stdDeviation="5" result="blur" />
                    <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <image href={GAME_BIOME_ART[backgroundScene.biomeId]} width="1000" height="1500"
                  preserveAspectRatio="xMidYMid slice" clipPath="url(#bp-habitat-clip)" pointerEvents="none" aria-hidden="true" />
                {contourD && <path className="bp-motif-contour" d={contourD} />}
                <rect className="bp-side-rail" x="20" y="170" width="18" height="1170" rx="9" />
                <rect className="bp-side-rail" x="962" y="170" width="18" height="1170" rx="9" />
                {Array.from({ length: 15 }, (_, index) => <g key={`rail-light-${index}`}>
                  <circle className="bp-rail-light" cx="29" cy={195 + index * 78} r="4" />
                  <circle className="bp-rail-light" cx="971" cy={195 + index * 78} r="4" />
                </g>)}
                {!busy && <path
                  className="bp-aim-guide"
                  d={`M${BEAST_PEGGLE_LAUNCH_ORIGIN.x} ${BEAST_PEGGLE_LAUNCH_ORIGIN.y} L${aimPoint.x} ${aimPoint.y}`}
                />}
                {!busy && <path className="bp-aim-arrow" d={aimArrowPath} />}
                <circle className="bp-launcher-halo" cx="500" cy="68" r="39" />
                <circle className="bp-launcher" cx="500" cy="68" r="25" />
                <circle className="bp-launcher-core" cx="500" cy="68" r="11" />
                <rect className="bp-aim-zone" x="350" y="8" width="300" height="222" rx="24" aria-hidden="true" />
                <line className="bp-rail" x1="30" y1="1455" x2="970" y2="1455" />
                <MovingBucket phase={shotBucketPhase ?? level.bucket_phase} savePulse={bucketSavePulse} />
                {visiblePegs.map((peg) => <Peg key={peg.id} peg={peg} hitDelay={hitDelays.get(peg.id)} />)}
                {shotHitEffects.map((hit) => {
                  const effectStyle = { '--hit-delay': `${hit.delay}ms` } as CSSProperties;
                  return <g key={`hit-${hit.peg_id}`} className="bp-hit-burst" style={effectStyle} transform={`translate(${hit.x} ${hit.y})`}>
                    <circle className="bp-hit-ring" r="14" />
                    <path className="bp-hit-rays" d="M0 -25V-36 M25 0H36 M0 25V36 M-25 0H-36 M-18 -18L-26 -26 M18 -18L26 -26 M18 18L26 26 M-18 18L-26 26" />
                    <text className="bp-score-pop" y="-28" textAnchor="middle">
                      {hit.kind === 'rainbow' ? 'RAINBOW!' : hit.points ? `+${hit.points}` : 'CARD!'}
                    </text>
                  </g>;
                })}
                {acidSplashEffect && <AcidSplash effect={acidSplashEffect} />}
                {ballLostEffect && <BallLostSplash effect={ballLostEffect} />}
                {shotPaths.map((points, index) => (
                  <AnimatedShotBall
                    key={`shot-ball-${index}`}
                    points={points}
                    slowRange={shotSlowRanges[index]}
                    onComplete={() => markShotPathComplete(index)}
                  />
                ))}
                {!shotPaths.length && pathD && <path className="bp-flight-path is-preview" d={pathD} />}
              </svg>
              {!isActive && celebrationPhase !== 'congratulations' && <div className={`bp-board-overlay ${level.status === 'won' ? 'is-won' : ''}`}>
                <span className="bp-overlay-mark">{level.status === 'won' ? <Check size={24} /> : <Target size={23} />}</span>
                <strong>{level.status === 'won' ? 'Board cleared' : 'Run ended'}</strong>
                <span>{level.status === 'won' ? 'Every orange peg is gone.' : `${level.orange_remaining} orange ${level.orange_remaining === 1 ? 'peg remains' : 'pegs remain'}.`}</span>
              </div>}
              {ballSavedNotice && <div className="bp-ball-saved-toast" role="status" aria-live="polite" data-testid="toast-beast-peggle-ball-saved">BALL SAVED</div>}
            </div>
          </div>
          <div className="bp-controls">
            <div className="bp-aim-control">
              <label htmlFor="bp-angle">
                <span><ArrowUpRight size={15} />Launch angle</span>
                <strong data-testid="text-beast-peggle-angle">{angleLabel(angle)}</strong>
              </label>
              <input id="bp-angle" type="range" min="-1.2" max="1.2" step="0.01" value={angle}
                disabled={!isActive || busy || level.powerup_choice_pending} onChange={(event) => { setAngle(Number(event.target.value)); setPreviewPath(null); setShotPaths([]); }}
                aria-label="Choose launch angle" data-testid="input-beast-peggle-angle" />
              <div className="bp-angle-ends"><span>LEFT BANK</span><span>STRAIGHT</span><span>RIGHT BANK</span></div>
              <button type="button" className="bp-aim-tone" aria-pressed={darkAimLines}
                onClick={() => setDarkAimLines((value) => !value)} data-testid="button-beast-peggle-aim-line-color">
                {darkAimLines ? 'Use white aim lines' : 'Use black aim lines'}
              </button>
            </div>
            <div className="bp-action-row">
              {greenReady && <button className="bp-button bp-button-trace" type="button" disabled={busy || previewMutation.isPending} onClick={() => void preview()} data-testid="button-beast-peggle-preview">
                {previewMutation.isPending ? <LoaderCircle className="bp-spin" size={16} /> : <CircleHelp size={16} />}
                {previewMutation.isPending ? 'Tracing…' : 'Trace shot'}
              </button>}
              {isActive && <button className="bp-button bp-button-fire" type="button" disabled={busy || level.powerup_choice_pending || level.balls_remaining < 1} onClick={() => void fire()} data-testid="button-beast-peggle-shoot">
                {shotMutation.isPending || shotAnimating ? <LoaderCircle className="bp-spin" size={17} /> : <ArrowUpRight size={18} />}
                {shotMutation.isPending || shotAnimating ? 'Ball in play…' : 'Launch ball'}
              </button>}
              {gameOver && <button className="bp-button bp-button-main bp-next" type="button" disabled={busy}
                onClick={() => void begin(level.status === 'won' ? 'continue' : 'play_again')} data-testid="button-beast-peggle-next">
                {startMutation.isPending ? <LoaderCircle className="bp-spin" size={17} /> : <Play size={16} />}
                {startMutation.isPending ? 'Loading next board…' : startLabel}
              </button>}
            </div>
            {powerReady && <p className="bp-power-hint"><Sparkles size={13} />{level.powerup_choice_pending
              ? 'Choose and confirm how to spend your new charge.'
              : level.powerup_skip_shots > 0
                ? 'Saved: this charge is ready after your next shot.'
                : level.powerup_type === 'marker'
                  ? 'Marker ready — the next ball path is shown.'
                  : `${POWERUPS.find((power) => power.id === level.powerup_type)?.label ?? 'Power-up'} ready for your next shot.`}</p>}
            {level.savior_saves_remaining > 0 && <p className="bp-power-hint"><Sparkles size={13} />Savior will preserve your next {level.savior_saves_remaining} shot{level.savior_saves_remaining === 1 ? '' : 's'}.</p>}
              {lastShotNote.includes('extra ball returned') && <p className="bp-free-ball" role="status" aria-live="polite"><i />FREE BALL RETURNED</p>}
              {level.status === 'lost' && <p className="bp-shot-note" role="status" aria-live="polite">
              {level.receipt
                ? `Loss reward earned: +${level.receipt.coins} coins · +${level.receipt.account_xp} account XP.`
                : `Clear at least 3 orange objective pegs to earn 50 coins and 50 account XP when you lose.`}
            </p>}
            {actionError && <p className="bp-control-error" role="alert">{actionError}</p>}
            {lastShotNote && <p className="bp-shot-note" role="status" aria-live="polite">{lastShotNote}</p>}
            {previewPath && <p className="bp-shot-note bp-preview-note" role="status">Server route traced. Launch to play this angle.</p>}
          </div>
          </div>
          {gameOver && <MinigameTreasureBonus game="beast_peggle" id={level.id} />}
          {level.rainbow_reward && <div className="bp-rainbow-reward" role="status" aria-live="polite" data-testid="beast-peggle-rainbow-reward">
            <span className="bp-rainbow-reward-icon" aria-hidden="true">
              {level.rainbow_reward.kind === 'coins'
                ? <Coins size={19} />
                : level.rainbow_reward.kind === 'card'
                  ? <Layers size={19} />
                  : <span>{level.rainbow_reward.cosmetic?.symbol || '✦'}</span>}
            </span>
            <span className="bp-rainbow-reward-copy">
              <strong>Rainbow brick reward</strong>
              <span>
                {level.rainbow_reward.kind === 'coins'
                  ? `+${level.rainbow_reward.coins.toLocaleString()} coins`
                  : level.rainbow_reward.kind === 'card'
                    ? `${level.rainbow_reward.card?.name ?? level.rainbow_reward.name} added to your collection`
                    : `${level.rainbow_reward.name} added to your cosmetics`}
              </span>
            </span>
            <Sparkles size={18} aria-hidden="true" />
          </div>}
          <div className="bp-board-foot">
            <div className="bp-progress-copy">
              <span className="bp-orange-chip" />
              <strong>{level.orange_remaining}/{level.orange_total}</strong>
              <span>orange pegs left</span>
            </div>
            <div className="bp-peg-count">{remainingPegs} pegs on board</div>
          </div>
          <div className="bp-legend" aria-label="Peg colors">
            <span><i className="legend-blue" />Blue <b>points</b></span>
            <span><i className="legend-orange" />Orange <b>clear to win</b></span>
            <span><i className="legend-green" />Green <b>charge power-up</b></span>
            <span><i className="legend-purple" />Purple <b>bonus</b></span>
            {level.pegs.some((peg) => peg.kind === 'card') && <span><i className="legend-card" />Card <b>target</b></span>}
            {level.pegs.some((peg) => peg.kind === 'rainbow') && <span><i className="legend-rainbow" />Rainbow <b>reward</b></span>}
          </div>
        </> : <div className="bp-empty-board">
          <div className="bp-empty-orbit"><span /><span /><span /><Sparkles size={30} /></div>
          <p className="bp-kicker">One ball. A whole board.</p>
          <h2>Ready when you are.</h2>
          <p>Take a shot at the orange pegs, build your score, and see how far your run goes.</p>
          <button className="bp-button bp-button-main" type="button" disabled={busy} onClick={() => void begin('play')} data-testid="button-beast-peggle-start">
            {startMutation.isPending ? <LoaderCircle className="bp-spin" size={17} /> : <Play size={16} />}
            {startMutation.isPending ? 'Setting the board…' : 'Start a run'}
          </button>
        </div>}

        {isActive && level && <div className="bp-fullscreen-launch-dock">
          <button className="bp-button bp-button-fire" type="button"
            disabled={busy || level.powerup_choice_pending || level.balls_remaining < 1}
            onClick={() => void fire()} data-testid="button-beast-peggle-shoot-fullscreen-bottom">
            {shotMutation.isPending || shotAnimating ? <LoaderCircle className="bp-spin" size={18} /> : <ArrowUpRight size={19} />}
            {shotMutation.isPending || shotAnimating ? 'Ball in play…' : 'Launch ball'}
          </button>
        </div>}
      </section>

      <aside className="bp-side">
        <section className="bp-side-card bp-run-card">
          <div className="bp-side-head"><span className="bp-side-icon"><Sparkles size={17} /></span><span className="bp-kicker">YOUR RUN</span></div>
          {level ? <>
            <div className="bp-run-numbers"><div><small>Consecutive wins</small><strong data-testid="text-beast-peggle-current-streak">{level.streak}</strong></div><div><small>Run score</small><strong data-testid="text-beast-peggle-run-score">{level.run_score.toLocaleString()}</strong></div></div>
            <div className="bp-run-progress"><div><span>Orange cleared</span><strong>{orangeTotal ? Math.round(((orangeTotal - level.orange_remaining) / orangeTotal) * 100) : 0}%</strong></div><div className="bp-progress-track"><i style={{ width: `${orangeTotal ? ((orangeTotal - level.orange_remaining) / orangeTotal) * 100 : 0}%` }} /></div></div>
          </> : <p className="bp-side-copy">Your consecutive wins and run score will appear here once you start.</p>}
          <div className="bp-wins-total"><span>Levels won all-time</span><strong data-testid="text-beast-peggle-total-wins">{state.total_wins.toLocaleString()}</strong></div>
        </section>

        <section className="bp-side-card bp-weekly-rewards" data-testid="panel-beast-peggle-weekly-rewards">
          <div className="bp-side-head"><span className="bp-side-icon"><Trophy size={17} /></span><span className="bp-kicker">WEEKLY REWARDS</span></div>
          <p className="bp-side-copy">Week of {new Date(`${state.weekly_start}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</p>
          <div className={`bp-weekly-gate ${state.weekly_rewards_active ? 'is-active' : ''}`} data-testid="status-beast-peggle-weekly-gate">
            <strong>{state.weekly_rewards_active ? 'Placement prizes are active' : `Placement prizes unlock at ${state.weekly_reward_threshold} players`}</strong>
            <span>{state.weekly_registered_players.toLocaleString()} / {state.weekly_reward_threshold} registered players</span>
          </div>
          <p className="bp-side-copy">
            {state.weekly_rewards_active
              ? 'Prizes settle after the week closes and the one-hour score check finishes.'
              : 'If the week settles below the player threshold, every player with a completed level receives 2,000 coins in their Inbox.'}
          </p>
          {state.weekly_reward_position !== null && state.weekly_reward ? (
            <div className="bp-weekly-personal" data-testid="text-beast-peggle-weekly-reward">
              <span>Your current place · #{state.weekly_reward_position}</span>
              <strong>
                {state.weekly_reward.coins.toLocaleString()} coins
                {state.weekly_reward.mythics > 0 ? ` + ${state.weekly_reward.mythics} Mythic${state.weekly_reward.mythics === 1 ? '' : 's'}` : ''}
                {state.weekly_reward.unowned_cards > 0 ? ` + ${state.weekly_reward.unowned_cards} random unowned card` : ''}
              </strong>
              <small>{state.weekly_rewards_settled ? (state.weekly_reward_claimed ? 'Claimed' : 'Reward in your Inbox') : 'Projected reward'}</small>
            </div>
          ) : null}
          {state.weekly_rewards_active ? (
            <ul className="bp-weekly-prize-list">
              <li><span>1st</span><strong>20,000 coins + 3 Mythics</strong></li>
              <li><span>2nd–10th</span><strong>19,000–11,000 coins + 3 Mythics</strong></li>
              <li><span>11th–100th</span><strong>10,000 coins + 1 Mythic</strong></li>
              <li><span>101st+</span><strong>5,000 coins + random unowned card</strong></li>
            </ul>
          ) : null}
          <Link href="/inbox" className="bp-inbox-link">Open Inbox for delivered rewards</Link>
          <div className="bp-weekly-board" data-testid="list-beast-peggle-weekly-board">
            <div className="bp-weekly-board-head"><strong>Current leaders</strong><span>Best score</span></div>
            {state.weekly_board.length ? state.weekly_board.slice(0, 10).map(entry => (
              <div className="bp-weekly-board-row" key={`${entry.rank}-${entry.username}`}>
                <span>#{entry.rank} · {entry.username}</span>
                <strong>{entry.score.toLocaleString()}</strong>
              </div>
            )) : <p className="bp-side-copy">No scores recorded this week yet.</p>}
          </div>
        </section>

        {level?.card_target && <section className="bp-side-card bp-target-card">
          <div className="bp-side-head"><span className="bp-side-icon bp-target-icon"><Target size={17} /></span><span className="bp-kicker">CARD PEG TARGET</span></div>
          <div className="bp-target-art"><Sparkles size={24} /><span>{level.card_target.element}</span></div>
          <strong className="bp-target-name">{level.card_target.name}</strong>
          <span className="bp-target-rarity">{level.card_target.rarity}</span>
          <p>Hit the card peg for a chance at this eligible creature. The game handles the award.</p>
        </section>}

        <section className="bp-side-card bp-howto">
          <div className="bp-side-head"><span className="bp-side-icon bp-help-icon"><CircleHelp size={17} /></span><span className="bp-kicker">HOW TO PLAY</span></div>
          <ul>
            <li><i className="howto-mark points-mark" /><span><strong>Rack up points</strong> by hitting pegs: every consecutive peg raises the multiplier by 1×. Wall banks add points too.</span></li>
            <li><i className="howto-mark ball-mark" /><span><strong>Keep your ball</strong> with a bucket catch or by reaching the score threshold.</span></li>
            <li><i className="howto-mark win-mark" /><span><strong>Clear every orange peg</strong> before you run out of balls to win the level. Every 5 consecutive wins adds another orange peg to your next board.</span></li>
            <li><i className="howto-mark" /><span><strong>Brown reinforced bricks</strong> bounce the ball and only break when hit by Cannon.</span></li>
          </ul>
          <div className="bp-rule-note">Score and rewards are settled by the game server after each shot.</div>
        </section>
        <div className="bp-week-label">WEEK OF {new Date(`${state.weekly_start}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toUpperCase()}</div>
      </aside>

      {level?.powerup_choice_pending && !shotAnimating && <div className="bp-powerup-choice-backdrop">
        <section className="bp-powerup-choice-dialog" role="dialog" aria-modal="true" aria-labelledby="bp-powerup-choice-title" data-testid="dialog-beast-peggle-powerup">
          <div className="bp-powerup-choice-heading">
            <span className="bp-powerup-choice-icon"><Sparkles size={19} /></span>
            <div>
              <p className="bp-kicker">GREEN PEG CHARGE</p>
              <h2 id="bp-powerup-choice-title">Choose your power-up</h2>
              <p>You have {level.powerup_charges} charge{level.powerup_charges === 1 ? '' : 's'}. Pick an effect, then confirm when to use it.</p>
            </div>
          </div>
          <div className="bp-powerup-choice-grid" role="radiogroup" aria-label="Power-up">
            {POWERUPS.map((power) => <button
              key={power.id}
              type="button"
              role="radio"
              aria-checked={selectedPowerup === power.id}
              className={selectedPowerup === power.id ? 'is-selected' : ''}
              onClick={() => setSelectedPowerup(power.id)}
              data-testid={`button-beast-peggle-choice-${power.id}`}
            >
              <strong>{power.label}</strong>
              <span>{power.description}</span>
            </button>)}
          </div>
          <div className="bp-powerup-choice-detail" aria-live="polite">
            <strong>{POWERUPS.find((power) => power.id === selectedPowerup)?.label ?? 'Marker'}</strong>
            <span>{POWERUPS.find((power) => power.id === selectedPowerup)?.description}</span>
          </div>
          <fieldset className="bp-powerup-choice-timing">
            <legend>When should it activate?</legend>
            <label className={powerupSkipShots === 0 ? 'is-selected' : ''}>
              <input type="radio" name="bp-powerup-timing" checked={powerupSkipShots === 0}
                onChange={() => setPowerupSkipShots(0)} />
              <span><b>Next shot</b><small>Use this charge on your very next ball.</small></span>
            </label>
            <label className={powerupSkipShots === 1 ? 'is-selected' : ''}>
              <input type="radio" name="bp-powerup-timing" checked={powerupSkipShots === 1}
                onChange={() => setPowerupSkipShots(1)} />
              <span><b>Shot after next</b><small>Take one regular shot first, then use this charge.</small></span>
            </label>
          </fieldset>
          {powerupChoiceError && <p className="bp-powerup-choice-error" role="alert">{powerupChoiceError}</p>}
          <button ref={powerupConfirmRef} className="bp-button bp-button-fire bp-powerup-choice-confirm" type="button"
            disabled={powerupChoiceMutation.isPending} onClick={() => void confirmPowerupChoice()} data-testid="button-beast-peggle-confirm-powerup">
            {powerupChoiceMutation.isPending ? <LoaderCircle className="bp-spin" size={17} /> : <Check size={17} />}
            {powerupChoiceMutation.isPending ? 'Saving choice…' : 'Confirm power-up'}
          </button>
        </section>
      </div>}
    </div>
    </GameFullscreen>
    {celebrationPhase === 'congratulations' && typeof document !== 'undefined' && createPortal(
      <div className="bp-win-celebration" role="status" aria-live="assertive" data-testid="beast-peggle-congratulations">
        <div className="bp-win-confetti" aria-hidden="true">
          {Array.from({ length: 280 }, (_, index) => <i
            key={index}
            style={{
              '--bp-confetti-x': `${(index * 47) % 100}vw`,
              '--bp-confetti-y': `${-10 + ((index * 47) % 111)}vh`,
              '--bp-confetti-rest-y': `${(index * 29) % 101}vh`,
              '--bp-confetti-drift': `${((index * 31) % 161) - 80}px`,
              '--bp-confetti-delay': `${(index % 22) * 27}ms`,
              '--bp-confetti-hue': `${(index * 41) % 360}`,
            } as CSSProperties}
          />)}
        </div>
        <div className="bp-win-card">
          <span className="bp-win-kicker"><Sparkles size={14} />LEVEL COMPLETE</span>
          <strong>Congratulations!</strong>
          <p>You cleared every orange peg.</p>
        </div>
      </div>,
      document.body,
    )}
  </main>;
}
