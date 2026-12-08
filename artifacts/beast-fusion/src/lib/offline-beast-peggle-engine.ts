import {
  advanceBeastPeggleBucketPhase,
  createBeastPeggleBoard,
  simulateBeastPeggleShot,
  BEAST_PEGGLE_STARTING_BALLS,
  BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES,
  type BeastPegglePeg,
  type BeastPegglePowerUp,
  type BeastPeggleShot,
} from '../../../../artifacts/api-server/src/lib/beast-peggle-engine';
import type {
  OfflineBeastPeggleCardTarget,
} from './data-providers/contracts';

export type OfflineBeastPeggleLevel = {
  id: string;
  run_id: string;
  seed: string;
  level_number: number;
  streak: number;
  run_score: number;
  score: number;
  balls_remaining: number;
  max_balls: number;
  orange_remaining: number;
  orange_total: number;
  powerup_type: BeastPegglePowerUp;
  powerup_charges: number;
  powerup_skip_shots: 0 | 1;
  powerup_choice_pending: boolean;
  savior_saves_remaining: number;
  preview_ready: boolean;
  status: 'active' | 'won' | 'lost';
  completed_at: string | null;
  bucket_phase: number;
  bucket_updated_at: string;
  shot_count: number;
  pegs: BeastPegglePeg[];
  card_target: OfflineBeastPeggleCardTarget | null;
  card_claimed: boolean;
  rainbow_reward: unknown | null;
  receipt: null | { coins: number; account_xp: number; streak_bonus: number; streak: number };
  reward_settled: boolean;
  rainbow_reward_settled: boolean;
};

export type OfflineBeastPeggleGameState = {
  level: OfflineBeastPeggleLevel | null;
  best_streak: number;
  total_wins: number;
  weekly_best_score: number | null;
};

export type OfflineBeastPeggleStartAction = 'play' | 'play_again' | 'new_puzzle' | 'continue';

export const OFFLINE_BEAST_PEGGLE_INITIAL_STATE: OfflineBeastPeggleGameState = {
  level: null,
  best_streak: 0,
  total_wins: 0,
  weekly_best_score: null,
};

export function createOfflineBeastPeggleLevel(input: {
  id: string;
  runId: string;
  seed: string;
  levelNumber: number;
  streak: number;
  runScore: number;
  powerup: BeastPegglePowerUp;
  cardTarget: OfflineBeastPeggleCardTarget | null;
  now?: string;
}): OfflineBeastPeggleLevel {
  const orangeTotal = Math.min(
    BEAST_PEGGLE_MAX_ORANGE_OBJECTIVES,
    25 + Math.floor(input.streak / 5),
  );
  const pegs = createBeastPeggleBoard(input.seed, !!input.cardTarget, orangeTotal);
  return {
    id: input.id,
    run_id: input.runId,
    seed: input.seed,
    level_number: input.levelNumber,
    streak: input.streak,
    run_score: input.runScore,
    score: 0,
    balls_remaining: BEAST_PEGGLE_STARTING_BALLS,
    max_balls: BEAST_PEGGLE_STARTING_BALLS,
    orange_remaining: orangeTotal,
    orange_total: orangeTotal,
    powerup_type: input.powerup,
    powerup_charges: 0,
    powerup_skip_shots: 0,
    powerup_choice_pending: false,
    savior_saves_remaining: 0,
    preview_ready: false,
    status: 'active',
    completed_at: null,
    bucket_phase: 0,
    bucket_updated_at: input.now ?? new Date().toISOString(),
    shot_count: 0,
    pegs,
    card_target: input.cardTarget,
    card_claimed: false,
    rainbow_reward: null,
    receipt: null,
    reward_settled: false,
    rainbow_reward_settled: false,
  };
}

export function resolveOfflineBeastPeggleShot(
  level: OfflineBeastPeggleLevel,
  angle: number,
  now = new Date().toISOString(),
): { level: OfflineBeastPeggleLevel; shot: BeastPeggleShot } {
  if (level.status !== 'active' || level.balls_remaining < 1 || level.powerup_choice_pending) {
    throw new Error('This local Peggle level cannot launch a shot right now.');
  }
  if (!Number.isFinite(angle) || angle < -1.2 || angle > 1.2) {
    throw new Error('Choose a valid launch angle.');
  }
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new Error('The local shot time is invalid.');
  const bucketPhase = advanceBeastPeggleBucketPhase(level.bucket_phase, level.bucket_updated_at, nowMs);
  const shot = simulateBeastPeggleShot({
    pegs: level.pegs,
    angle,
    ballsRemaining: level.balls_remaining,
    bucketPhase,
    previewReady: level.preview_ready,
    powerup: level.powerup_type,
    powerupCharges: level.powerup_charges,
    powerupSkipShots: level.powerup_skip_shots,
    saviorSavesRemaining: level.savior_saves_remaining,
    acidifierSeed: `${level.seed}:${level.shot_count}`,
  });
  const clearedPegIds = new Set(shot.cleared_peg_ids);
  const nextStreak = shot.status === 'won'
    ? level.streak + 1
    : shot.status === 'lost' ? 0 : level.streak;
  return {
    shot,
    level: {
      ...level,
      pegs: level.pegs.map((peg) => clearedPegIds.has(peg.id) ? { ...peg, cleared: true } : peg),
      score: level.score + shot.score_delta,
      run_score: level.run_score + shot.score_delta,
      balls_remaining: shot.balls_remaining,
      orange_remaining: shot.orange_remaining,
      powerup_charges: shot.powerup_charges,
      powerup_skip_shots: shot.powerup_skip_shots as 0 | 1,
      powerup_choice_pending: shot.powerup_choice_pending,
      savior_saves_remaining: shot.savior_saves_remaining,
      preview_ready: shot.preview_ready,
      status: shot.status,
      completed_at: shot.status === 'active' ? null : now,
      bucket_phase: shot.bucket_phase,
      bucket_updated_at: now,
      shot_count: level.shot_count + 1,
      streak: nextStreak,
      card_claimed: level.card_claimed,
      reward_settled: shot.status === 'active' ? level.reward_settled : false,
      rainbow_reward_settled: level.rainbow_reward_settled,
      receipt: shot.status === 'active' ? level.receipt : null,
    },
  };
}
