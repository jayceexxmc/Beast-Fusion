import { Router } from "express";
import {
  AdvanceWordRushBoardBody,
  AdvanceWordRushBoardResponse,
  FinishWordRushRoundBody,
  FinishWordRushRoundResponse,
  RefreshWordRushBoardBody,
  RefreshWordRushBoardResponse,
  StartWordRushRoundBody,
  StartWordRushRoundResponse,
} from "@workspace/api-zod";
import {
  calculateWordRushReward,
  findAllWordRushWords,
  generateWordRushBoard,
  verifyWordRushSubmission,
  type WordRushGridSize,
  type WordRushVerifiedWord,
} from "@workspace/game-engines/word-rush";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";

type StoredRound = {
  round_id: string;
  user_id: string;
  grid_size: WordRushGridSize;
  board: string[];
  duration_seconds: number;
  started_at: string;
  settled_at: string | null;
  result: unknown | null;
  cleared_board_count?: number;
  cleared_words?: WordRushVerifiedWord[];
  last_advance_request_id?: string | null;
  last_advance_result?: unknown | null;
  manual_refresh_used?: boolean;
  last_manual_refresh_request_id?: string | null;
  last_manual_refresh_result?: unknown | null;
};

const router = Router();
const requests = new Map<string, { count: number; expires_at: number }>();

function rateLimit(user: string) {
  const now = Date.now();
  const current = requests.get(user);
  if (!current || current.expires_at <= now) requests.set(user, { count: 1, expires_at: now + 60_000 });
  else if (++current.count > 30) throw new GameError("Too many Word Rush requests. Wait a moment.", 429);
  if (requests.size > 1000) {
    for (const [id, rate] of requests) if (rate.expires_at < now) requests.delete(id);
  }
}

router.post("/beast/word-rush/start", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const user = await miniUser(req.get("authorization") || "");
    rateLimit(user);
    const parsed = StartWordRushRoundBody.safeParse(req.body);
    if (!parsed.success || parsed.data.grid_size !== 6) throw new GameError("Word Rush uses a 6×6 grid.");
    const size: WordRushGridSize = 6;
    const round = await miniRpc<unknown>("bf_word_rush_start", {
      p_user: user,
      p_request: parsed.data.request_id,
      p_grid_size: size,
      p_board: generateWordRushBoard(size),
    });
    res.json(StartWordRushRoundResponse.parse(round));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : "Unknown error" },
      "Word Rush start failed",
    );
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : "Word Rush is temporarily unavailable. Please retry.",
    });
  }
});

router.post("/beast/word-rush/advance", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const user = await miniUser(req.get("authorization") || "");
    rateLimit(user);
    const parsed = AdvanceWordRushBoardBody.safeParse(req.body);
    if (!parsed.success) throw new GameError("The cleared board submission is invalid.");
    const input = parsed.data;
    const round = await miniRpc<StoredRound>("bf_word_rush_get", { p_user: user, p_round: input.round_id });
    if (round.last_advance_request_id === input.request_id && round.last_advance_result) {
      res.json(AdvanceWordRushBoardResponse.parse(round.last_advance_result));
      return;
    }
    if (round.result) throw new GameError("The Word Rush round has already ended.", 409);
    if (round.grid_size !== 6) throw new GameError("Only 6×6 boards can be replaced.", 409);
    const endTime = Date.parse(round.started_at) + round.duration_seconds * 1000;
    if (!Number.isFinite(endTime) || Date.now() >= endTime) {
      throw new GameError("The round timer has ended.", 409);
    }

    const verified = verifyWordRushSubmission(round.board, 6, input.words);
    const possibleWords = findAllWordRushWords(round.board, 6);
    const foundWords = new Set(verified.words.map((word) => word.word.toLowerCase()));
    if (!possibleWords.length || possibleWords.some((word) => !foundWords.has(word))) {
      throw new GameError("Find every possible word on this board before getting a new one.", 409);
    }

    const alreadyCounted = new Set((round.cleared_words ?? []).map((word) => word.word.toLowerCase()));
    const newlyCountedWords = verified.words.filter((word) => !alreadyCounted.has(word.word.toLowerCase()));
    const nextBoard = generateWordRushBoard(6);
    const advanced = await miniRpc<unknown>("bf_word_rush_advance", {
      p_user: user,
      p_round: input.round_id,
      p_request: input.request_id,
      p_words: newlyCountedWords,
      p_board: nextBoard,
    });
    res.json(AdvanceWordRushBoardResponse.parse(advanced));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : "Unknown error" },
      "Word Rush board advance failed",
    );
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : "A new Word Rush board could not be loaded. Retry to keep your cleared board.",
    });
  }
});

router.post("/beast/word-rush/refresh", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const user = await miniUser(req.get("authorization") || "");
    rateLimit(user);
    const parsed = RefreshWordRushBoardBody.safeParse(req.body);
    if (!parsed.success) throw new GameError("The refresh request is invalid.");
    const input = parsed.data;
    const round = await miniRpc<StoredRound>("bf_word_rush_get", { p_user: user, p_round: input.round_id });
    if (round.last_manual_refresh_request_id === input.request_id && round.last_manual_refresh_result) {
      res.json(RefreshWordRushBoardResponse.parse(round.last_manual_refresh_result));
      return;
    }
    if (round.manual_refresh_used) throw new GameError("You already used the one-time board refresh for this round.", 409);
    if (round.result) throw new GameError("The Word Rush round has already ended.", 409);
    if (round.grid_size !== 6) throw new GameError("Only 6×6 boards can be refreshed.", 409);
    const endTime = Date.parse(round.started_at) + round.duration_seconds * 1000;
    if (!Number.isFinite(endTime) || Date.now() >= endTime) {
      throw new GameError("The round timer has ended.", 409);
    }

    const verified = verifyWordRushSubmission(round.board, 6, input.words);
    const alreadyCounted = new Set((round.cleared_words ?? []).map((word) => word.word.toLowerCase()));
    const newlyCountedWords = verified.words.filter((word) => !alreadyCounted.has(word.word.toLowerCase()));
    const nextBoard = generateWordRushBoard(6);
    const refreshed = await miniRpc<unknown>("bf_word_rush_refresh", {
      p_user: user,
      p_round: input.round_id,
      p_request: input.request_id,
      p_words: newlyCountedWords,
      p_board: nextBoard,
    });
    res.json(RefreshWordRushBoardResponse.parse(refreshed));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : "Unknown error" },
      "Word Rush board refresh failed",
    );
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : "A fresh board could not be loaded. Retry to keep your round.",
    });
  }
});

router.post("/beast/word-rush/finish", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    const user = await miniUser(req.get("authorization") || "");
    rateLimit(user);
    const parsed = FinishWordRushRoundBody.safeParse(req.body);
    if (!parsed.success) throw new GameError("The saved round or word list is invalid.");
    const input = parsed.data;
    const round = await miniRpc<StoredRound>("bf_word_rush_get", { p_user: user, p_round: input.round_id });
    if (round.settled_at && round.result) {
      const storedResult = typeof round.result === "object" && !Array.isArray(round.result)
        ? round.result as Record<string, unknown>
        : {};
      res.json(FinishWordRushRoundResponse.parse({ full_board_bonus_coins: 0, ...storedResult }));
      return;
    }

    const endTime = Date.parse(round.started_at) + round.duration_seconds * 1000;
    if (!Number.isFinite(endTime)) throw new GameError("The round timer could not be verified.", 503);
    if (Date.now() < endTime) throw new GameError("The round timer is still running.", 409);

    const verified = verifyWordRushSubmission(round.board, round.grid_size, input.words);
    const clearedWords = round.cleared_words ?? [];
    const alreadyCounted = new Set(clearedWords.map((word) => word.word.toLowerCase()));
    const currentWords = verified.words.filter((word) => !alreadyCounted.has(word.word.toLowerCase()));
    const allWords = [...clearedWords, ...currentWords];
    const reward = calculateWordRushReward(allWords.map((word) => word.word));
    const possibleWords = round.grid_size === 6 ? findAllWordRushWords(round.board, 6) : [];
    const foundWords = new Set(verified.words.map((word) => word.word.toLowerCase()));
    const currentBoardCleared = possibleWords.length > 0 && possibleWords.every((word) => foundWords.has(word));
    const fullBoardBonus = (round.cleared_board_count ?? 0) > 0 || currentBoardCleared ? 1000 : 0;
    const receipt = {
      round_id: round.round_id,
      word_count: reward.wordCount,
      length_coins: reward.lengthCoins,
      word_bonus_coins: reward.wordBonusCoins,
      five_word_bonus_coins: reward.fiveWordBonusCoins,
      full_board_bonus_coins: fullBoardBonus,
      current_board_cleared: currentBoardCleared,
      coins: reward.totalCoins + fullBoardBonus,
      words: currentWords,
    };
    const result = await miniRpc<unknown>("bf_word_rush_settle", {
      p_user: user,
      p_round: round.round_id,
      p_request: input.request_id,
      p_result: receipt,
    });
    res.json(FinishWordRushRoundResponse.parse(result));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : "Unknown error" },
      "Word Rush settlement failed",
    );
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : "The round could not be settled yet. Retry to keep your words and reward.",
    });
  }
});

export default router;
