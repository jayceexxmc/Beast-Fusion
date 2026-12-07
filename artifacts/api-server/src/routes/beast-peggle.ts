import { Router } from "express";
import {
  GetBeastPeggleStateResponse,
  PostBeastPegglePowerupBody,
  PostBeastPegglePreviewBody,
  PostBeastPeggleStartBody,
  PostBeastPeggleShotBody,
  PostBeastPeggleShotResponse,
} from "@workspace/api-zod";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";
import {
  BEAST_PEGGLE_BALL_CAP,
  BEAST_PEGGLE_STARTING_BALLS,
  advanceBeastPeggleBucketPhase,
  createBeastPeggleBoard,
  simulateBeastPeggleShot,
  type BeastPegglePowerUp,
} from "../lib/beast-peggle-engine";

type RawCard = {
  id?: string;
  card_id?: string;
  name?: string;
  rarity?: string;
  element?: string;
  image_path?: string | null;
  art_seed?: number | null;
};

type RawReward = {
  catalog_card?: RawCard | null;
  catalog_card_claim?: unknown;
} | null;

type RawRainbowReward = {
  kind?: "card" | "cosmetic" | "coins";
  name?: string;
  coins?: number;
  card?: RawCard | RawReward | null;
  cosmetic?: { key?: string; kind?: string; name?: string; symbol?: string } | null;
} | null;

type RawLevel = {
  id: string;
  run_id: string;
  level_number: number;
  streak: number;
  run_score: number;
  score: number;
  balls_remaining: number;
  orange_remaining: number;
  orange_total: number;
  powerup_type: BeastPegglePowerUp;
  powerup_charges: number;
  powerup_skip_shots: number;
  powerup_choice_pending: boolean;
  savior_saves_remaining: number;
  preview_ready: boolean;
  status: "active" | "won" | "lost" | "resigned";
  version: number;
  bucket_phase: number;
  bucket_phase_at: string;
  seed: string;
  cleared_peg_ids: number[];
  card_reward: RawReward;
  card_claimed: boolean;
  rainbow_reward?: RawRainbowReward;
  receipt: { coins: number; account_xp: number; streak_bonus: number; streak: number } | null;
  started_at: string;
};

type RawState = {
  level: RawLevel | null;
  best_streak: number;
  total_wins: number;
  weekly_start: string;
  weekly_best_score: number | null;
  weekly_board_as_of: string | null;
  weekly_board: { rank: number; username: string; score: number }[];
  weekly_registered_players: number;
  weekly_rewards_active: boolean;
  weekly_reward_threshold: number;
  weekly_reward_position: number | null;
  weekly_reward: { coins: number; mythics: number; unowned_cards: number } | null;
  weekly_rewards_settled: boolean;
  weekly_reward_claimed: boolean;
};

type RawShotResponse = {
  state: RawState;
  shot: Record<string, unknown> & { card_awarded?: RawCard | RawReward };
};

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rates = new Map<string, { count: number; reset: number }>();

function currentBucketPhase(level: Pick<RawLevel, "bucket_phase" | "bucket_phase_at" | "started_at">, now = Date.now()): number {
  return advanceBeastPeggleBucketPhase(level.bucket_phase, level.bucket_phase_at || level.started_at, now);
}

function uuid(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new GameError("Invalid game identifier");
  return value;
}

function requestId(value: unknown): string {
  if (typeof value !== "string" || value.length < 8 || value.length > 100) {
    throw new GameError("Invalid request identifier");
  }
  return value;
}

function publicCard(value: RawCard | RawReward | null | undefined) {
  if (!value) return null;
  const record = value as RawReward;
  const card = record && "catalog_card" in record ? record.catalog_card : value as RawCard;
  if (!card) return null;
  const cardId = card.id ?? card.card_id;
  if (!cardId || !card.name || !card.rarity || !card.element) return null;
  return {
    card_id: cardId,
    name: card.name,
    rarity: card.rarity,
    element: card.element,
    image_path: card.image_path ?? null,
    art_seed: card.art_seed ?? null,
  };
}

function publicRainbowReward(value: RawRainbowReward) {
  if (!value || !value.kind || !value.name) return null;
  return {
    kind: value.kind,
    name: value.name,
    coins: value.coins ?? 0,
    card: publicCard(value.card),
    cosmetic: value.cosmetic?.key && value.cosmetic.kind && value.cosmetic.name
      ? {
          key: value.cosmetic.key,
          kind: value.cosmetic.kind,
          name: value.cosmetic.name,
          symbol: value.cosmetic.symbol ?? "",
        }
      : null,
  };
}

function toPublicState(raw: RawState) {
  const level = raw.level;
  const state = {
    ...raw,
    // Shot RPCs return the game state before weekly rewards are joined. Keep
    // that response valid so a successful shot can still reach its animation.
    weekly_registered_players: raw.weekly_registered_players ?? 0,
    weekly_rewards_active: raw.weekly_rewards_active ?? false,
    weekly_reward_threshold: raw.weekly_reward_threshold ?? 100,
    weekly_reward_position: raw.weekly_reward_position ?? null,
    weekly_reward: raw.weekly_reward ?? null,
    weekly_rewards_settled: raw.weekly_rewards_settled ?? false,
    weekly_reward_claimed: raw.weekly_reward_claimed ?? false,
    level: level ? {
      id: level.id,
      run_id: level.run_id,
      level_number: level.level_number,
      streak: level.streak,
      run_score: level.run_score,
      score: level.score,
      balls_remaining: level.balls_remaining,
      max_balls: BEAST_PEGGLE_BALL_CAP,
      orange_remaining: level.orange_remaining,
      orange_total: level.orange_total,
      powerup_type: level.powerup_type,
      powerup_charges: level.powerup_charges,
      powerup_skip_shots: level.powerup_skip_shots,
      powerup_choice_pending: level.powerup_choice_pending,
      savior_saves_remaining: level.savior_saves_remaining,
      preview_ready: level.preview_ready,
      status: level.status,
      version: level.version,
      bucket_phase: currentBucketPhase(level),
      pegs: createBeastPeggleBoard(level.seed, Boolean(level.card_reward?.catalog_card), level.orange_total).map((peg) => ({
        ...peg,
        cleared: level.cleared_peg_ids.includes(peg.id),
      })),
      card_target: level.card_claimed ? null : publicCard(level.card_reward),
       rainbow_reward: publicRainbowReward(level.rainbow_reward ?? null),
      receipt: level.receipt ?? null,
      started_at: level.started_at,
    } : null,
  };
  return GetBeastPeggleStateResponse.parse(state);
}

function toPublicShotResponse(raw: RawShotResponse) {
  const shot = {
    ...raw.shot,
    card_awarded: publicCard(raw.shot.card_awarded),
    rainbow_reward: publicRainbowReward(raw.shot.rainbow_reward as RawRainbowReward),
    reward: raw.shot.reward ?? null,
  };
  return PostBeastPeggleShotResponse.parse({ state: toPublicState(raw.state), shot });
}

function rateLimit(user: string): void {
  const now = Date.now();
  const entry = rates.get(user);
  if (!entry || entry.reset <= now) rates.set(user, { count: 1, reset: now + 60_000 });
  else if (++entry.count > 120) throw new GameError("Too many game requests. Wait a moment.", 429);
  if (rates.size > 1000) {
    for (const [key, current] of rates) if (current.reset < now) rates.delete(key);
  }
}

async function loadState(user: string): Promise<RawState> {
  return miniRpc<RawState>("bf_peggle_state_with_rewards", { p_user: user });
}

function activeLevel(state: RawState, id: string, version: number): RawLevel {
  const level = state.level;
  if (!level || level.id !== id) throw new GameError("This level is no longer active", 409);
  if (level.status !== "active") throw new GameError("This level has already ended", 409);
  if (level.version !== version) throw new GameError("Conflict: The level changed on another device", 409);
  return level;
}

router.all("/beast/peggle/:action", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  const action = String(req.params.action);
  try {
    const user = await miniUser(req.get("authorization") || "");
    rateLimit(user);

    if (req.method === "GET" && action === "state") {
      res.json(toPublicState(await loadState(user)));
      return;
    }
    if (req.method !== "POST") throw new GameError("Use POST for game actions", 405);
    if (!req.body || Array.isArray(req.body) || typeof req.body !== "object") {
      throw new GameError("Invalid game request");
    }
    const body = req.body as Record<string, unknown>;

    if (action === "start") {
      const parsed = PostBeastPeggleStartBody.safeParse(body);
      if (!parsed.success) throw new GameError(parsed.error.message);
      const raw = await miniRpc<RawState>("bf_peggle_start", {
        p_user: user,
        p_request: parsed.data.request_id,
        p_action: parsed.data.action,
        p_seed: `connected-bricks-v3:${crypto.randomUUID()}`,
        p_powerup: parsed.data.powerup ?? "marker",
      });
      res.json(toPublicState(raw));
      return;
    }

    if (action === "preview") {
      const parsed = PostBeastPegglePreviewBody.safeParse(body);
      if (!parsed.success) throw new GameError(parsed.error.message);
      const state = await loadState(user);
      const level = activeLevel(state, parsed.data.level_id, parsed.data.version);
      if (!level.preview_ready) throw new GameError("Hit a green peg to reveal an aim path");
      const board = createBeastPeggleBoard(level.seed, Boolean(level.card_reward?.catalog_card), level.orange_total)
        .map((peg) => ({ ...peg, cleared: level.cleared_peg_ids.includes(peg.id) }));
      const preview = simulateBeastPeggleShot({
        pegs: board,
        angle: parsed.data.angle,
        ballsRemaining: level.balls_remaining,
        bucketPhase: currentBucketPhase(level),
        previewReady: true,
        powerup: level.powerup_type,
        powerupCharges: 1,
      });
      res.json({ path: preview.path });
      return;
    }

    if (action === "powerup") {
      const parsed = PostBeastPegglePowerupBody.safeParse(body);
      if (!parsed.success) throw new GameError(parsed.error.message);
      const input = parsed.data;
      const state = await loadState(user);
      const level = activeLevel(state, input.level_id, input.version);
      if (!level.powerup_choice_pending || level.powerup_charges < 1) {
        throw new GameError("There is no new power-up charge to confirm", 409);
      }
      const next = await miniRpc<RawState>("bf_peggle_configure_powerup", {
        p_user: user,
        p_level_id: input.level_id,
        p_version: input.version,
        p_powerup: input.powerup_type,
        p_skip_shots: input.skip_shots,
      });
      res.json(toPublicState(next));
      return;
    }

    if (action === "shot") {
      const parsed = PostBeastPeggleShotBody.safeParse(body);
      if (!parsed.success) throw new GameError(parsed.error.message);
      const input = parsed.data;
      const saved = await miniRpc<RawShotResponse | null>("bf_peggle_shot_lookup", {
        p_user: user,
        p_level_id: input.level_id,
        p_request: input.request_id,
      });
      if (saved) {
        res.json(toPublicShotResponse(saved));
        return;
      }

      const state = await loadState(user);
      const level = activeLevel(state, input.level_id, input.version);
      if (level.powerup_choice_pending) {
        throw new GameError("Confirm your new power-up before launching", 409);
      }
      const board = createBeastPeggleBoard(level.seed, Boolean(level.card_reward?.catalog_card), level.orange_total)
        .map((peg) => ({ ...peg, cleared: level.cleared_peg_ids.includes(peg.id) }));
      const phaseAtShotStart = currentBucketPhase(level);
      const shot = simulateBeastPeggleShot({
        pegs: board,
        angle: input.angle,
        ballsRemaining: level.balls_remaining,
        bucketPhase: phaseAtShotStart,
        previewReady: level.preview_ready,
        powerup: level.powerup_type,
        powerupCharges: level.powerup_charges,
        powerupSkipShots: level.powerup_skip_shots,
        saviorSavesRemaining: level.savior_saves_remaining,
        acidifierSeed: `${level.seed}:${input.request_id}`,
      });
      const raw = await miniRpc<RawShotResponse>("bf_peggle_apply_shot", {
        p_user: user,
        p_level_id: input.level_id,
        p_request: input.request_id,
        p_version: input.version,
        p_angle: input.angle,
        // Keep the launch phase as the anchor; wall-clock time advances it while clients animate the shot.
        p_result: { ...shot, bucket_phase: phaseAtShotStart },
      });
      res.json(toPublicShotResponse(raw));
      return;
    }

    throw new GameError("Unknown Beast Peggle action", 404);
  } catch (error) {
    const conflict = error instanceof GameError && (error.status === 409 || error.message.startsWith("Conflict:"));
    if (error instanceof GameError && action === "shot") {
      req.log.warn({
        status: error.status,
        message: error.message,
        rpc: error.diagnostic?.rpc,
        code: error.diagnostic?.code,
        detail: error.diagnostic?.message,
      }, "Beast Peggle shot was rejected");
    }
    if (!(error instanceof GameError)) {
      req.log.warn({ message: error instanceof Error ? error.message : "Unknown error" }, "Beast Peggle request failed");
    }
    res.status(conflict ? 409 : error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError
        ? error.message.replace(/^Conflict: /, "")
        : "Beast Peggle is temporarily unavailable. Retry to restore your saved game.",
    });
  }
});

export default router;
