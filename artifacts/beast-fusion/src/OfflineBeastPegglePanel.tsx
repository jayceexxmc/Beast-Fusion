import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BeastPegglePowerUp } from '@workspace/api-client-react';
import { OfflineGameWeeklyLeaderboard } from './OfflineGameWeeklyLeaderboard';
import {
  OfflineBeastPeggleView,
  type OfflineBeastPeggleState as ViewState,
  type Point,
  type ShotHit,
} from './OfflineBeastPeggleView';
import type { GameRewardReceipt, OfflineSaveSlot } from './lib/data-providers/contracts';
import type { SQLiteDataProvider } from './lib/data-providers/sqlite-data-provider';
import {
  advanceOfflineQuizWeeklyBoard,
  isOfflineQuizWeeklyBoard,
  rankOfflineQuizBoard,
  recordOfflineQuizWeeklyScore,
  type OfflineQuizWeeklyBoard,
} from './lib/offline-weekly-leaderboard';
import { getBeastPeggleBackground } from './lib/beast-peggle-backgrounds';
import { gameDateKey } from './lib/game-time';
import {
  BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE,
  getPegHitRevealDelayMs,
  getPathDurationMs,
} from './lib/beast-peggle-motion';
import {
  createOfflineBeastPeggleLevel,
  OFFLINE_BEAST_PEGGLE_INITIAL_STATE,
  resolveOfflineBeastPeggleShot,
  type OfflineBeastPeggleGameState,
  type OfflineBeastPeggleLevel,
  type OfflineBeastPeggleStartAction,
} from './lib/offline-beast-peggle-engine';
import { shouldReduceMotion } from './lib/motion-preference';

const SAVE_KEY = 'offline-beast-peggle';
const SAVE_VERSION = 1;
const WEEKLY_KEY = 'offline-weekly-board:beast_peggle';
const VALID_POWERUPS = new Set<BeastPegglePowerUp>(['marker', 'cannon', 'acidifier', 'shotgun', 'savior']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isPeggleLevel(value: unknown): value is OfflineBeastPeggleLevel {
  if (!isRecord(value) || !Array.isArray(value.pegs)) return false;
  const pegs = value.pegs;
  const powerup = value.powerup_type as BeastPegglePowerUp;
  return typeof value.id === 'string' && value.id.length > 0
    && typeof value.run_id === 'string' && value.run_id.length > 0
    && typeof value.seed === 'string' && value.seed.startsWith('connected-bricks-v3:')
    && Number.isSafeInteger(value.level_number) && Number(value.level_number) >= 1
    && Number.isSafeInteger(value.streak) && Number(value.streak) >= 0
    && Number.isSafeInteger(value.run_score) && Number(value.run_score) >= 0
    && Number.isSafeInteger(value.score) && Number(value.score) >= 0
    && Number.isSafeInteger(value.balls_remaining) && Number(value.balls_remaining) >= 0
    && Number.isSafeInteger(value.max_balls) && Number(value.max_balls) >= 1 && Number(value.max_balls) <= 20
    && Number.isSafeInteger(value.orange_total) && Number(value.orange_total) >= 1 && Number(value.orange_total) <= 76
    && Number.isSafeInteger(value.orange_remaining) && Number(value.orange_remaining) >= 0
    && Number(value.orange_remaining) <= Number(value.orange_total)
    && VALID_POWERUPS.has(powerup)
    && Number.isSafeInteger(value.powerup_charges) && Number(value.powerup_charges) >= 0 && Number(value.powerup_charges) <= 3
    && (value.powerup_skip_shots === 0 || value.powerup_skip_shots === 1)
    && typeof value.powerup_choice_pending === 'boolean'
    && Number.isSafeInteger(value.savior_saves_remaining) && Number(value.savior_saves_remaining) >= 0
    && Number(value.savior_saves_remaining) <= 6
    && typeof value.preview_ready === 'boolean'
    && ['active', 'won', 'lost'].includes(String(value.status))
    && (value.completed_at == null
      || (typeof value.completed_at === 'string' && Number.isFinite(Date.parse(value.completed_at))))
    && Number.isFinite(value.bucket_phase)
    && typeof value.bucket_updated_at === 'string' && Number.isFinite(Date.parse(value.bucket_updated_at))
    && Number.isSafeInteger(value.shot_count) && Number(value.shot_count) >= 0
    && pegs.length >= 1 && pegs.length <= 88
    && pegs.every((peg) => isRecord(peg)
      && Number.isSafeInteger(peg.id) && Number(peg.id) > 0
      && Number.isFinite(peg.x) && Number(peg.x) >= 0 && Number(peg.x) <= 1000
      && Number.isFinite(peg.y) && Number(peg.y) >= 0 && Number(peg.y) <= 1500
      && ['blue', 'orange', 'green', 'purple', 'card', 'rainbow'].includes(String(peg.kind))
      && ['round', 'brick'].includes(String(peg.shape))
      && typeof peg.cleared === 'boolean')
    && pegs.filter((peg) => isRecord(peg) && peg.kind === 'orange').length === Number(value.orange_total)
    && pegs.filter((peg) => isRecord(peg) && peg.kind === 'orange' && !peg.cleared).length === Number(value.orange_remaining)
    && new Set(pegs.map((peg) => isRecord(peg) ? peg.id : null)).size === pegs.length
    && (value.card_target == null || (isRecord(value.card_target)
      && typeof value.card_target.catalogCardId === 'string'
      && typeof value.card_target.name === 'string'
      && typeof value.card_target.rarity === 'string'
      && typeof value.card_target.element === 'string'))
    && typeof value.card_claimed === 'boolean'
    && (value.receipt == null || (isRecord(value.receipt)
      && Number.isSafeInteger(value.receipt.coins) && Number(value.receipt.coins) >= 0
      && Number.isSafeInteger(value.receipt.account_xp) && Number(value.receipt.account_xp) >= 0
      && Number.isSafeInteger(value.receipt.streak_bonus) && Number(value.receipt.streak_bonus) >= 0
      && Number.isSafeInteger(value.receipt.streak) && Number(value.receipt.streak) >= 0))
    && typeof value.reward_settled === 'boolean'
    && typeof value.rainbow_reward_settled === 'boolean';
}

function isPeggleGameState(value: unknown): value is OfflineBeastPeggleGameState {
  if (!isRecord(value)) return false;
  return (value.level == null || isPeggleLevel(value.level))
    && Number.isSafeInteger(value.best_streak) && Number(value.best_streak) >= 0
    && Number.isSafeInteger(value.total_wins) && Number(value.total_wins) >= 0
    && (value.weekly_best_score == null
      || (Number.isSafeInteger(value.weekly_best_score) && Number(value.weekly_best_score) >= 0));
}

function newId(): string {
  if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') {
    throw new Error('Secure random numbers are unavailable on this device.');
  }
  return crypto.randomUUID();
}

export function OfflineBeastPegglePanel({
  provider,
  slot,
  progressRevision,
  onProgress,
}: {
  provider: SQLiteDataProvider;
  slot: OfflineSaveSlot;
  progressRevision: number;
  onProgress: () => void;
}) {
  const [game, setGame] = useState<OfflineBeastPeggleGameState>(OFFLINE_BEAST_PEGGLE_INITIAL_STATE);
  const [weeklyBoard, setWeeklyBoard] = useState<OfflineQuizWeeklyBoard | null>(null);
  const [selectedPowerup, setSelectedPowerup] = useState<BeastPegglePowerUp>('marker');
  const [angle, setAngle] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lastShotNote, setLastShotNote] = useState('');
  const [previewPath, setPreviewPath] = useState<Point[] | null>(null);
  const [shotPaths, setShotPaths] = useState<Point[][]>([]);
  const [shotHits, setShotHits] = useState<ShotHit[]>([]);
  const [celebration, setCelebration] = useState<'congratulations' | 'board-cleared' | null>(null);
  const [darkAim, setDarkAim] = useState(false);
  const gameRef = useRef(game);
  const weeklyBoardRef = useRef<OfflineQuizWeeklyBoard | null>(null);
  const busyRef = useRef(false);
  const rewardInFlightRef = useRef('');
  const failedRewardRef = useRef('');
  const failedPegRewardRef = useRef('');

  const updateGame = useCallback((next: OfflineBeastPeggleGameState) => {
    gameRef.current = next;
    setGame(next);
  }, []);

  const saveGame = useCallback(async (next: OfflineBeastPeggleGameState) => {
    await provider.saveGameState(slot.id, SAVE_KEY, SAVE_VERSION, next, 'automatic');
    updateGame(next);
  }, [provider, slot.id, updateGame]);

  const loadWeeklyBoard = useCallback(async () => {
    const saved = await provider.loadGameState<unknown>(slot.id, WEEKLY_KEY);
    if (saved !== null && (!isOfflineQuizWeeklyBoard(saved) || saved.boardKey !== 'beast_peggle')) {
      throw new Error('The local Peggle leaderboard is damaged. Restore a save backup before continuing.');
    }
    const next = advanceOfflineQuizWeeklyBoard(saved as OfflineQuizWeeklyBoard | null, new Date(), 'beast_peggle');
    if (next !== saved) await provider.saveGameState(slot.id, WEEKLY_KEY, 1, next, 'automatic');
    weeklyBoardRef.current = next;
    setWeeklyBoard(next);
    return next;
  }, [provider, slot.id]);

  const loadGame = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [saved, ] = await Promise.all([
        provider.loadGameState<unknown>(slot.id, SAVE_KEY),
        loadWeeklyBoard(),
      ]);
      if (saved !== null && !isPeggleGameState(saved)) {
        throw new Error('The local Peggle save is damaged. Restore a save backup before continuing.');
      }
      const next = saved == null ? OFFLINE_BEAST_PEGGLE_INITIAL_STATE : saved;
      updateGame(next);
      setPreviewPath(null);
      setShotPaths([]);
      setShotHits([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your local Peggle save could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [loadWeeklyBoard, provider, slot.id, updateGame]);

  useEffect(() => { void loadGame(); }, [loadGame, progressRevision]);

  const recordWeeklyScore = useCallback(async (score: number) => {
    const current = weeklyBoardRef.current
      ?? await advanceOfflineQuizWeeklyBoard(null, new Date(), 'beast_peggle');
    const advanced = advanceOfflineQuizWeeklyBoard(current, new Date(), 'beast_peggle');
    const next = recordOfflineQuizWeeklyScore(advanced, advanced.weekStart, score, new Date());
    await provider.saveGameState(slot.id, WEEKLY_KEY, 1, next, 'automatic');
    weeklyBoardRef.current = next;
    setWeeklyBoard(next);
    return next;
  }, [provider, slot.id]);

  const runExclusive = useCallback(async (action: () => Promise<void>) => {
    if (busyRef.current || loading) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local Peggle action could not be saved. Retry safely.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [loading]);

  const start = (action: OfflineBeastPeggleStartAction) => {
    void runExclusive(async () => {
      const previous = gameRef.current;
      const previousLevel = previous.level;
      if (previousLevel && previousLevel.status !== 'active' && !previousLevel.reward_settled) {
        throw new Error('Retry the saved level reward before starting another board.');
      }
      if (action === 'continue' && previousLevel?.status !== 'won') {
        throw new Error('Continue is available after clearing a board.');
      }
      if (action === 'play' && previousLevel) return;
      if (action === 'play_again' && previousLevel?.status === 'active') {
        throw new Error('Finish or start a new puzzle before playing again.');
      }
      if (action === 'new_puzzle' && previousLevel?.status === 'active'
        && !window.confirm('Start a new board? This ends the current run without its completion reward.')) {
        return;
      }
      const levelId = newId();
      const target = await provider.prepareOfflineBeastPeggleCardTarget(slot.id, levelId);
      const continuing = action === 'continue' && previousLevel;
      const runId = continuing ? previousLevel.run_id : newId();
      const streak = continuing ? previousLevel.streak : 0;
      const nextLevel = createOfflineBeastPeggleLevel({
        id: levelId,
        runId,
        seed: `connected-bricks-v3:${newId()}`,
        levelNumber: continuing ? previousLevel.level_number + 1 : 1,
        streak,
        runScore: continuing ? previousLevel.run_score : 0,
        powerup: selectedPowerup,
        cardTarget: target,
      });
      setAngle(0);
      setPreviewPath(null);
      setShotPaths([]);
      setShotHits([]);
      setCelebration(null);
      setLastShotNote(target ? `A ${target.rarity} card is hidden on this board.` : 'Clear orange pegs to finish the board.');
      await saveGame({ ...previous, level: nextLevel });
    });
  };

  const preview = () => {
    const level = gameRef.current.level;
    if (!level || !level.preview_ready || busyRef.current) return;
    try {
      const { shot } = resolveOfflineBeastPeggleShot(level, angle);
      setPreviewPath(shot.path);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The shot path could not be traced.');
    }
  };

  const processPendingPegRewards = useCallback(async (retry = false) => {
    const level = gameRef.current.level;
    if (!level || loading || busyRef.current || rewardInFlightRef.current === level.id
      || (!retry && failedPegRewardRef.current === level.id)) return;
    const hasClearedCardTarget = !!level.card_target && !level.card_claimed
      && level.pegs.some((peg) => peg.kind === 'card' && peg.cleared);
    const hasClearedRainbow = level.rainbow_reward == null
      && level.pegs.some((peg) => peg.kind === 'rainbow' && peg.cleared);
    if (!hasClearedCardTarget && !hasClearedRainbow) return;
    rewardInFlightRef.current = level.id;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      let nextLevel = level;
      const notes: string[] = [];
      if (hasClearedCardTarget && level.card_target) {
        const receipt = await provider.awardOfflineBeastPeggleCard(
          slot.id,
          level.id,
          level.card_target.catalogCardId,
        );
        nextLevel = { ...nextLevel, card_claimed: true };
        notes.push(receipt.card
          ? `Card peg reward saved: ${String(receipt.card.card.name ?? level.card_target.name)}.`
          : 'Card peg reached its copy limit or is already graded.');
      }
      if (hasClearedRainbow && nextLevel.rainbow_reward == null) {
        const reward = await provider.prepareOfflineBeastPeggleRainbowReward(slot.id, level.id);
        let finalReward = reward;
        let awardedName = reward.name;
        if (reward.kind === 'card' && reward.catalogCardId) {
          const cardReceipt = await provider.awardOfflineBeastPeggleCard(
            slot.id,
            level.id,
            reward.catalogCardId,
            'rainbow',
          );
          if (!cardReceipt.card) {
            await provider.applyCurrencyDelta({
              slotId: slot.id,
              currency: 'coins',
              delta: 1_000,
              reason: 'beast-peggle-rainbow-fallback',
              idempotencyKey: `offline-beast-peggle:${level.id}:rainbow-coins`,
            });
            finalReward = { kind: 'coins', name: '1,000 coins', coins: 1_000, catalogCardId: null };
            awardedName = '1,000 coins';
          } else {
            awardedName = String(cardReceipt.card.card.name ?? reward.name);
          }
        } else {
          await provider.applyCurrencyDelta({
            slotId: slot.id,
            currency: 'coins',
            delta: reward.coins,
            reason: 'beast-peggle-rainbow',
            idempotencyKey: `offline-beast-peggle:${level.id}:rainbow-coins`,
          });
        }
        nextLevel = {
          ...nextLevel,
          rainbow_reward: { ...finalReward, name: awardedName },
          rainbow_reward_settled: true,
        };
        notes.push(finalReward.kind === 'card'
          ? `Rainbow brick: ${awardedName} card.`
          : `Rainbow brick: +${finalReward.coins.toLocaleString()} coins.`);
      }
      await saveGame({ ...gameRef.current, level: nextLevel });
      failedPegRewardRef.current = '';
      if (notes.length) setLastShotNote(notes.join(' '));
      onProgress();
    } catch (cause) {
      failedPegRewardRef.current = level.id;
      setError(cause instanceof Error
        ? `${cause.message} The Peggle reward remains saved and can be retried.`
        : 'The Peggle reward remains saved and can be retried.');
    } finally {
      rewardInFlightRef.current = '';
      busyRef.current = false;
      setBusy(false);
    }
  }, [loading, onProgress, provider, saveGame, slot.id]);

  useEffect(() => {
    if (!busy) void processPendingPegRewards();
  }, [busy, processPendingPegRewards, game.level]);

  const settleCompletedLevel = useCallback(async (level: OfflineBeastPeggleLevel, retry = false) => {
    if (level.status === 'active' || level.reward_settled
      || rewardInFlightRef.current === `settle:${level.id}`
      || busyRef.current
      || (!retry && failedRewardRef.current === level.id)) return;
    rewardInFlightRef.current = `settle:${level.id}`;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const board = await recordWeeklyScore(level.score);
      const previousStreak = level.status === 'won' ? Math.max(0, level.streak - 1) : 0;
      const bonus = level.status === 'won' ? previousStreak * 10 : 0;
      const coins = level.status === 'won' ? 200 + bonus
        : level.orange_total - level.orange_remaining >= 3 ? 50 : 0;
      const accountXp = coins;
      let receipt: GameRewardReceipt | null = null;
      let dailyBonus: GameRewardReceipt | null = null;
      if (coins > 0 || accountXp > 0) {
        receipt = await provider.settleGameReward({
          slotId: slot.id,
          game: 'beast-peggle',
          requestId: `offline-beast-peggle:${level.id}:reward`,
          outcome: level.status === 'won' ? 'win' : 'loss',
          coins,
          accountXp,
          levelUpCoinsPerLevel: 100,
          countsAsMatch: false,
        });
      }
      if (level.status === 'won') {
        dailyBonus = await provider.settleGameReward({
          slotId: slot.id,
          game: 'beast-peggle',
          requestId: `offline-beast-peggle:daily-first:${gameDateKey(level.completed_at ?? level.bucket_updated_at)}`,
          outcome: 'win',
          coins: 100,
          accountXp: 100,
          levelUpCoinsPerLevel: 0,
          countsAsMatch: false,
        });
      }
      const current = gameRef.current;
      if (current.level?.id !== level.id) return;
      const settledLevel: OfflineBeastPeggleLevel = {
        ...current.level,
        reward_settled: true,
        receipt: receipt
          ? {
              coins: receipt.coins + (receipt.levelUpCoins ?? 0),
              account_xp: receipt.accountXp,
              streak_bonus: bonus,
              streak: level.streak,
            }
          : null,
      };
      const nextGame = {
        ...current,
        level: settledLevel,
        weekly_best_score: board.playerScore,
        best_streak: Math.max(current.best_streak, level.status === 'won' ? level.streak : current.best_streak),
      };
      const dailyCoins = dailyBonus && !dailyBonus.duplicate
        ? dailyBonus.coins + (dailyBonus.levelUpCoins ?? 0)
        : 0;
      const dailyXp = dailyBonus && !dailyBonus.duplicate ? dailyBonus.accountXp : 0;
      if (settledLevel.receipt && (dailyCoins > 0 || dailyXp > 0)) {
        settledLevel.receipt.coins += dailyCoins;
        settledLevel.receipt.account_xp += dailyXp;
      }
      await saveGame(nextGame);
      onProgress();
    } catch (cause) {
      failedRewardRef.current = level.id;
      setError(cause instanceof Error
        ? `${cause.message} The level reward remains available to retry.`
        : 'The level reward remains available to retry.');
    } finally {
      rewardInFlightRef.current = '';
      busyRef.current = false;
      setBusy(false);
    }
  }, [onProgress, provider, recordWeeklyScore, saveGame, slot.id]);

  useEffect(() => {
    const level = game.level;
    if (!level || level.status === 'active' || level.reward_settled || busy
      || failedRewardRef.current === level.id) return;
    void settleCompletedLevel(level);
  }, [busy, game.level, settleCompletedLevel]);

  const fire = () => {
    void runExclusive(async () => {
      const current = gameRef.current;
      const level = current.level;
      if (!level || level.status !== 'active' || level.powerup_choice_pending) return;
      const { level: nextLevel, shot } = resolveOfflineBeastPeggleShot(level, angle);
      const nextGame: OfflineBeastPeggleGameState = {
        ...current,
        level: nextLevel,
        best_streak: Math.max(current.best_streak, nextLevel.streak),
        total_wins: nextLevel.status === 'won' ? current.total_wins + 1 : current.total_wins,
      };
      await saveGame(nextGame);
      setPreviewPath(null);
      const finalOrange = [...shot.hits].reverse().find((hit) => hit.kind === 'orange');
      const slowRange = finalOrange
        ? {
            start: Math.max(0, finalOrange.path_distance - BEAST_PEGGLE_FINAL_HIT_SLOW_DISTANCE),
            end: finalOrange.path_distance,
          }
        : undefined;
      const paths = shot.paths.map((path) => [...path]);
      const hits = shot.hits.map((hit) => ({
        ...hit,
        delay: getPegHitRevealDelayMs(
          hit.path_distance,
          hit.path_index === finalOrange?.path_index ? slowRange : undefined,
        ),
      }));
      setShotPaths(paths);
      setShotHits(hits);
      const totalDuration = paths.reduce((longest, path, index) => {
        const pathSlowRange = finalOrange?.path_index === index ? slowRange : undefined;
        return Math.max(longest, getPathDurationMs(path, pathSlowRange));
      }, 0);
      const reducedMotion = shouldReduceMotion();
      await new Promise((resolve) => window.setTimeout(
        resolve,
        reducedMotion ? 20 : Math.max(450, Math.ceil(totalDuration + 160)),
      ));
      setShotPaths([]);
      setShotHits([]);
      const notes = [
        shot.bucket_caught ? 'Bucket caught the ball.' : '',
        shot.extra_ball_awarded ? 'Bonus ball earned.' : '',
        shot.saved_by_powerup ? 'Savior protected this ball.' : '',
        shot.powerup_choice_pending ? 'Choose what to do with the green-peg charge.' : '',
      ].filter(Boolean);
      setLastShotNote(notes.join(' ') || `${shot.hits.length} peg${shot.hits.length === 1 ? '' : 's'} hit.`);
      if (nextLevel.status === 'won') {
        setCelebration('congratulations');
        if (!reducedMotion) await new Promise((resolve) => window.setTimeout(resolve, 6_000));
        setCelebration(null);
      } else if (nextLevel.status === 'lost') {
        setCelebration(null);
      }
    });
  };

  const confirmPowerup = (skipShots: 0 | 1) => {
    void runExclusive(async () => {
      const current = gameRef.current;
      if (!current.level?.powerup_choice_pending) return;
      await saveGame({
        ...current,
        level: {
          ...current.level,
          powerup_type: selectedPowerup,
          powerup_skip_shots: skipShots,
          powerup_choice_pending: false,
        },
      });
    });
  };

  const toggleAimContrast = () => {
    const next = !darkAim;
    setDarkAim(next);
    void provider.saveGameState(slot.id, 'offline-beast-peggle-settings', 1, { darkAim: next }, 'automatic')
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Aim display preference could not be saved.'));
  };

  useEffect(() => {
    let active = true;
    void provider.loadGameState<unknown>(slot.id, 'offline-beast-peggle-settings').then((saved) => {
      if (active && isRecord(saved) && typeof saved.darkAim === 'boolean') setDarkAim(saved.darkAim);
    });
    return () => { active = false; };
  }, [provider, slot.id]);

  const viewState: ViewState = useMemo(() => {
    const level = game.level;
    const ranked = weeklyBoard ? rankOfflineQuizBoard(weeklyBoard) : [];
    return {
      level: level ? {
        ...level,
        card_target: level.card_target
          ? { name: level.card_target.name, rarity: level.card_target.rarity, element: level.card_target.element }
          : null,
      } : null,
      best_streak: game.best_streak,
      total_wins: game.total_wins,
      weekly_best_score: weeklyBoard?.playerScore || null,
      weekly_board: ranked.slice(0, 8).map((entry) => ({
        name: entry.name,
        score: entry.score,
        simulated: entry.simulated,
        position: entry.position,
      })),
    };
  }, [game, weeklyBoard]);

  const levelKey = game.level?.seed ?? 'beast-peggle-default';

  return (
    <section className="offline-beast-peggle-panel" aria-busy={loading || busy}>
      {loading ? <p className="offline-quiz-leaderboard-note" role="status">Loading local Peggle…</p> : (
        <>
          <OfflineBeastPeggleView
            state={viewState}
            scene={getBeastPeggleBackground(levelKey)}
            angle={angle}
            selectedPowerup={selectedPowerup}
            busy={busy}
            error={error}
            lastShotNote={lastShotNote}
            previewPath={previewPath}
            shotPaths={shotPaths}
            shotHits={shotHits}
            celebration={celebration}
            darkAim={darkAim}
            onAimChange={(next) => setAngle(Math.max(-1.2, Math.min(1.2, next)))}
            onFire={fire}
            onPreview={preview}
            onStart={start}
            onSelectPowerup={setSelectedPowerup}
            onConfirmPowerup={confirmPowerup}
            onToggleAimContrast={toggleAimContrast}
            onRetryRewards={() => {
              failedRewardRef.current = '';
              failedPegRewardRef.current = '';
              void (async () => {
                await processPendingPegRewards(true);
                const level = gameRef.current.level;
                if (level && level.status !== 'active') await settleCompletedLevel(level, true);
              })();
            }}
          />
          <OfflineGameWeeklyLeaderboard
            provider={provider}
            slotId={slot.id}
            game="beast_peggle"
            progressRevision={progressRevision}
            onProgress={onProgress}
          />
        </>
      )}
    </section>
  );
}
