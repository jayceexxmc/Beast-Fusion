import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Info, LoaderCircle, Swords, Target, Timer } from 'lucide-react';
import type { CardRecord } from '@/lib/beast-db';
import sparSmash from '@assets/file_00000000be4481f9851733f55606c3b6_1793128285664.png';
import {
  calculateSparBonusTaps,
  getSparWaveTargetCount,
  MAX_TARGET_GOAL,
  MIN_TARGET_GOAL,
} from './care-playpen-spar-rules';

const ROUND_MS = 15_000;
const TARGET_INTERVAL_MS = 650;
const TARGET_LIFETIME_MS = 1_500;
const SMASH_REVEAL_MS = 460;

type SparTarget = { id: number; x: number; y: number; expiresAt: number; hit: boolean };
type SparTargetPosition = { x: number; y: number };
type RoundState = 'ready' | 'running' | 'resolving' | 'finished';
type RoundResult = 'win' | 'miss' | 'error' | null;

type Props = {
  pet: CardRecord;
  petName: string;
  opponents: CardRecord[];
  canStart: boolean;
  disabledMessage: string | null;
  busy: boolean;
  renderArt(card: CardRecord): ReactNode;
  onComplete(extraTaps: number, onError: (message: string) => void): Promise<number | null>;
  onActivity(): void;
};

export function CarePlaypenSparGame({
  pet, petName, opponents, canStart, disabledMessage, busy, renderArt, onComplete, onActivity,
}: Props) {
  const [round, setRound] = useState<RoundState>('ready');
  const [result, setResult] = useState<RoundResult>(null);
  const [completionError, setCompletionError] = useState('');
  const [targetCards, setTargetCards] = useState<SparTarget[]>([]);
  const [hits, setHits] = useState(0);
  const [misses, setMisses] = useState(0);
  const [targetGoal, setTargetGoal] = useState(MIN_TARGET_GOAL);
  const [xpEarned, setXpEarned] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(ROUND_MS);
  const [opponent, setOpponent] = useState<CardRecord | null>(null);
  const [usingMirror, setUsingMirror] = useState(false);
  const [showXpGuide, setShowXpGuide] = useState(false);
  const [missed, setMissed] = useState(false);
  const timerIds = useRef<number[]>([]);
  const runningRef = useRef(false);
  const missPenaltyUntilRef = useRef(0);
  const hitsRef = useRef(0);
  const missesRef = useRef(0);
  const targetGoalRef = useRef(MIN_TARGET_GOAL);
  const hitTargetsRef = useRef(new Set<number>());
  const activeTargetIdsRef = useRef(new Set<number>());
  const targetExpiryRef = useRef(new Map<number, number>());
  const targetIdRef = useRef(0);
  const targetCapRef = useRef(2);
  const availablePositionsRef = useRef<SparTargetPosition[]>([]);
  const spawnTargetRef = useRef<(() => void) | null>(null);
  const registerMissRef = useRef<(() => void) | null>(null);
  const gameRef = useRef<HTMLElement | null>(null);
  const savingResultRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;

  const inputLocked = round === 'running' || round === 'resolving';
  useLayoutEffect(() => {
    const overlay = gameRef.current?.closest<HTMLElement>('.playpen-overlay');
    if (!inputLocked || !overlay) return;
    overlay.classList.add('is-spar-active');
    return () => overlay.classList.remove('is-spar-active');
  }, [inputLocked]);

  const clearRoundTimers = useCallback(() => {
    timerIds.current.forEach((timer) => {
      window.clearInterval(timer);
      window.clearTimeout(timer);
    });
    timerIds.current = [];
  }, []);

  useEffect(() => () => {
    runningRef.current = false;
    clearRoundTimers();
  }, [clearRoundTimers]);

  const saveCompletedSpar = useCallback(async () => {
    if (savingResultRef.current) return;
    savingResultRef.current = true;
    setRound('resolving');
    setResult(null);
    setCompletionError('');
    let reportedError = '';
    try {
      const awardedXp = await onCompleteRef.current(calculateSparBonusTaps(
        hitsRef.current,
        targetGoalRef.current,
        missesRef.current,
      ), (message) => { reportedError = message; });
      setXpEarned(awardedXp);
      setResult(awardedXp === null ? 'error' : 'win');
      if (awardedXp === null) {
        setCompletionError(reportedError || 'The spar result was not saved. Retry saving it before starting another spar.');
      }
    } catch {
      setResult('error');
      setCompletionError(reportedError || 'The spar result could not be saved. Retry saving it before starting another spar.');
    } finally {
      setRound('finished');
      savingResultRef.current = false;
    }
  }, []);

  const finishRound = useCallback(async () => {
    if (!runningRef.current) return;
    runningRef.current = false;
    clearRoundTimers();
    setRemainingMs(0);
    setTargetCards([]);
    activeTargetIdsRef.current.clear();
    targetExpiryRef.current.clear();
    spawnTargetRef.current = null;
    registerMissRef.current = null;
    missPenaltyUntilRef.current = 0;
    setMissed(false);
    if (hitsRef.current < targetGoalRef.current) {
      setResult('miss');
      setRound('finished');
      return;
    }
    await saveCompletedSpar();
  }, [clearRoundTimers, saveCompletedSpar]);

  const startRound = () => {
    if (!canStart || busy || round === 'running' || round === 'resolving') return;
    clearRoundTimers();
    const pool = opponents.filter((card) => card.id !== pet.id);
    setUsingMirror(pool.length === 0);
    const options = pool.length ? pool : [pet];
    setOpponent(options[Math.floor(Math.random() * options.length)]);
    const goal = MIN_TARGET_GOAL + Math.floor(Math.random() * (MAX_TARGET_GOAL - MIN_TARGET_GOAL + 1));
    targetGoalRef.current = goal;
    setTargetGoal(goal);
    hitsRef.current = 0;
    missesRef.current = 0;
    hitTargetsRef.current.clear();
    activeTargetIdsRef.current.clear();
    targetExpiryRef.current.clear();
    spawnTargetRef.current = null;
    registerMissRef.current = null;
    missPenaltyUntilRef.current = 0;
    setHits(0);
    setMisses(0);
    setXpEarned(null);
    setResult(null);
    setCompletionError('');
    setRemainingMs(ROUND_MS);
    setTargetCards([]);
    setMissed(false);
    setRound('running');
    runningRef.current = true;
    onActivityRef.current();
    const deadline = Date.now() + ROUND_MS;
    const getShuffledPositions = () => {
      const positions: SparTargetPosition[] = [
        { x: 14, y: 20 }, { x: 32, y: 20 }, { x: 50, y: 20 }, { x: 68, y: 20 }, { x: 86, y: 20 },
        { x: 14, y: 50 }, { x: 32, y: 50 }, { x: 50, y: 50 }, { x: 68, y: 50 }, { x: 86, y: 50 },
        { x: 14, y: 80 }, { x: 32, y: 80 }, { x: 50, y: 80 }, { x: 68, y: 80 }, { x: 86, y: 80 },
      ];
      for (let i = positions.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [positions[i], positions[j]] = [positions[j], positions[i]];
      }
      return positions;
    };
    const spawnTarget = () => {
      const now = Date.now();
      if (!runningRef.current || now < missPenaltyUntilRef.current) return;
      const activeCount = activeTargetIdsRef.current.size;
      if (activeCount >= targetCapRef.current) return;
      if (availablePositionsRef.current.length === 0) availablePositionsRef.current = getShuffledPositions();
      const position = availablePositionsRef.current.pop() ?? { x: 50, y: 50 };
      const id = ++targetIdRef.current;
      const expiresAt = now + TARGET_LIFETIME_MS;
      activeTargetIdsRef.current.add(id);
      targetExpiryRef.current.set(id, expiresAt);
      setTargetCards((current) => [
        ...current.filter((target) => target.expiresAt > now),
        {
          id,
          x: position.x,
          y: position.y,
          expiresAt,
          hit: false,
        },
      ]);
      timerIds.current.push(window.setTimeout(() => {
        if (!runningRef.current || !activeTargetIdsRef.current.has(id)) return;
        registerMiss();
      }, TARGET_LIFETIME_MS));
    };
    const startTargetWave = () => {
      targetCapRef.current = getSparWaveTargetCount();
      availablePositionsRef.current = getShuffledPositions();
      for (let i = 0; i < targetCapRef.current; i += 1) spawnTarget();
    };
    spawnTargetRef.current = spawnTarget;
    const registerMiss = () => {
      const missedAt = Date.now();
      if (!runningRef.current || missedAt < missPenaltyUntilRef.current) return;
      const blockedUntil = missedAt + 1000;
      missPenaltyUntilRef.current = blockedUntil;
      missesRef.current += 1;
      setMisses(missesRef.current);
      activeTargetIdsRef.current.clear();
      targetExpiryRef.current.clear();
      setTargetCards([]);
      setMissed(true);
      timerIds.current.push(window.setTimeout(() => {
        if (!runningRef.current || missPenaltyUntilRef.current !== blockedUntil) return;
        missPenaltyUntilRef.current = 0;
        setMissed(false);
        startTargetWave();
      }, 1000));
    };
    registerMissRef.current = registerMiss;
    startTargetWave();
    timerIds.current.push(window.setInterval(spawnTarget, TARGET_INTERVAL_MS));
    timerIds.current.push(window.setInterval(() => {
      const timeLeft = Math.max(0, deadline - Date.now());
      setRemainingMs(timeLeft);
      setTargetCards((current) => current.filter((target) => target.expiresAt > Date.now()));
      if (timeLeft <= 0) void finishRound();
    }, 100));
  };

  const handleArenaMiss = (event: MouseEvent<HTMLDivElement>) => {
    if (round !== 'running' || !runningRef.current
      || (event.target instanceof Element && event.target.closest('[data-testid="button-spar-target"]'))) return;
    onActivityRef.current();
    registerMissRef.current?.();
  };

  const smashTarget = (id: number) => {
    const expiresAt = targetExpiryRef.current.get(id);
    if (!runningRef.current || Date.now() < missPenaltyUntilRef.current
      || !activeTargetIdsRef.current.has(id) || !expiresAt || expiresAt <= Date.now()
      || hitTargetsRef.current.has(id)) return;
    hitTargetsRef.current.add(id);
    onActivityRef.current();
    activeTargetIdsRef.current.delete(id);
    targetExpiryRef.current.delete(id);
    hitsRef.current += 1;
    setHits(hitsRef.current);
    setTargetCards((current) => current.map((target) => target.id === id ? { ...target, hit: true } : target));
    spawnTargetRef.current?.();
    timerIds.current.push(window.setTimeout(() => {
      setTargetCards((current) => current.filter((target) => target.id !== id));
    }, SMASH_REVEAL_MS));
  };

  const secondsLeft = Math.ceil(remainingMs / 1000);
  const earnedBonusTargets = Math.max(0, hits - targetGoal);
  const extraTaps = calculateSparBonusTaps(hits, targetGoal, misses);
  const deductedBonusTargets = earnedBonusTargets - extraTaps;
  const canPlay = canStart && !busy && round !== 'running' && round !== 'resolving';
  const buttonLabel = round === 'running'
    ? 'Sparring drill in progress'
    : round === 'resolving'
      ? 'Resolving spar…'
      : result === 'error'
        ? 'Save the previous result first'
      : result === 'win'
        ? 'Start another drill'
        : 'Start sparring drill';

  return (
    <section ref={gameRef} className={`playpen-spar-game${round === 'running' ? ' is-running' : ''}${missed ? ' is-missed' : ''}`} aria-label="Timed sparring drill" data-testid="playpen-spar-game">
      <div className="playpen-spar-matchup">
        <div className="playpen-spar-card">
          <div className="playpen-spar-art">{renderArt(pet)}</div>
          <span>{petName}</span><small>YOUR PET</small>
        </div>
        <span className="playpen-spar-vs">VS</span>
        <div className="playpen-spar-card">
          <div className="playpen-spar-art">{opponent ? renderArt(opponent) : <Target aria-hidden="true" />}</div>
          <span>{opponent?.name ?? 'Training rival'}</span><small>{usingMirror ? 'PRACTICE MIRROR' : 'RANDOM RIVAL'}</small>
        </div>
      </div>

      <div className="playpen-spar-instructions">
        <div><Swords aria-hidden="true" /><span>{round === 'running'
          ? `Reach ${targetGoal} targets to secure the win. Each extra target adds 1% Pet XP; each missed target removes 1% from that bonus.`
          : `Each drill randomly needs ${MIN_TARGET_GOAL}–${MAX_TARGET_GOAL} targets in 15 seconds. Reach the quota to guarantee a win; extra targets add 1% Pet XP and misses remove 1% from that bonus.`}</span></div>
        <small>The usual one-minute Care Den spar cooldown still applies.</small>
        <div className="playpen-spar-level-help">
          <button
            className="playpen-spar-level-help-toggle"
            type="button"
            aria-expanded={showXpGuide}
            aria-controls="playpen-spar-xp-guide"
            onClick={() => setShowXpGuide((open) => !open)}
            data-testid="button-spar-level-help"
          >
            <Info aria-hidden="true" />
            How to level up?
          </button>
          <div className="playpen-spar-level-help-panel" id="playpen-spar-xp-guide" role="region" aria-label="Best ways to earn pet XP" hidden={!showXpGuide}>
            <strong>Best ways to level up your pet</strong>
            <ul>
              <li>Do raids to earn Pet XP.</li>
              <li>Send your pet exploring.</li>
              <li>Keep the Care Den open for passive Pet XP.</li>
              <li>Feed your pet Pet Pills.</li>
            </ul>
          </div>
        </div>
      </div>

      <div className={`playpen-spar-hud${round === 'running' ? ' is-active' : ''}`}>
        <span><Timer aria-hidden="true" />{round === 'running' ? `${secondsLeft}s` : round === 'finished' ? '0s' : '15s'}</span>
        <div className="playpen-spar-progress" role="meter" aria-label="Spar targets hit" aria-valuemin={0} aria-valuemax={targetGoal} aria-valuenow={Math.min(hits, targetGoal)}>
          <i style={{ transform: `scaleX(${Math.min(hits, targetGoal) / targetGoal})` }} />
        </div>
        <strong><Target aria-hidden="true" />{hits}/{targetGoal}{extraTaps > 0 ? ` · +${extraTaps}%` : ''}{misses > 0 ? ` · −${misses}%` : ''}</strong>
      </div>

      <div
        className={`playpen-spar-arena${round === 'running' ? ' is-live' : ''}`}
        aria-label="Tap the target symbols"
        onClick={handleArenaMiss}
      >
        {round !== 'running' && <div className="playpen-spar-arena-prompt">
          {round === 'resolving' ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : <Target aria-hidden="true" />}
          <span>{round === 'ready' ? 'Ready when you are' : round === 'resolving' ? 'Your spar is resolving…' : 'Round over'}</span>
        </div>}
        {targetCards.map((target) => (
          <button
            key={target.id}
            type="button"
            className={`playpen-spar-target${target.hit ? ' is-smashed' : ''}`}
            style={{ left: `${target.x}%`, top: `${target.y}%` }}
            disabled={round !== 'running' || target.hit}
            onClick={() => smashTarget(target.id)}
            aria-label="Smash target"
            data-testid="button-spar-target"
          >{target.hit
            ? <img className="playpen-spar-smash" src={sparSmash} alt="" aria-hidden="true" draggable={false} />
            : <Target aria-hidden="true" />}</button>
        ))}
      </div>

      <div className="playpen-spar-feedback" role="status" aria-live="polite">
        {missed && 'Missed a target — 1-second timeout and −1% from the bonus.'}
        {!missed && result === 'win' && `Victory! Your pet earned ${xpEarned ?? 0} Pet XP.${extraTaps > 0 ? ` Net target bonus: +${extraTaps}%.` : deductedBonusTargets > 0 ? ` Misses removed ${deductedBonusTargets}% from the target bonus.` : ''}`}
        {!missed && result === 'miss' && `You hit ${hits} targets. This round needed ${targetGoal} to win.`}
        {!missed && result === 'error' && (completionError || 'The spar result could not be saved. Retry saving it before starting another spar.')}
        {!missed && round === 'running' && hits >= targetGoal && `Win secured! Net bonus: +${extraTaps}% Pet XP${deductedBonusTargets > 0 ? ` after −${deductedBonusTargets}% from misses` : ''}. Keep tapping for ${secondsLeft}s.`}
        {!missed && round === 'running' && hits < targetGoal && `${targetGoal - hits} more ${targetGoal - hits === 1 ? 'target' : 'targets'} to secure the win · ${secondsLeft}s left.`}
      </div>
      {disabledMessage && !canStart && <p className="playpen-spar-disabled">{disabledMessage}</p>}
      {result === 'error' && round === 'finished' && <button
        className="playpen-spar-start"
        type="button"
        onClick={() => { void saveCompletedSpar(); }}
        disabled={busy}
        data-testid="button-retry-spar-save"
      ><Swords aria-hidden="true" />Retry saving result</button>}
      <button className="playpen-spar-start" type="button" onClick={startRound} disabled={!canPlay || result === 'error'} data-testid="button-start-spar-drill">
        {busy ? <LoaderCircle className="playpen-spin" aria-hidden="true" /> : <Swords aria-hidden="true" />}
        {buttonLabel}
      </button>
    </section>
  );
}
