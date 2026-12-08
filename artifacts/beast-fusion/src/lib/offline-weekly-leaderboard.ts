import { addCalendarDays, gameDateKey, GAME_TIME_ZONE } from './game-time';

export const OFFLINE_QUIZ_BOARD_BOT_COUNT = 100;
export const OFFLINE_QUIZ_BOARD_MAX_SCORE = 10_000;
const OFFLINE_QUIZ_BOT_MAX_SCORE = 50;
export const OFFLINE_WEEKLY_BOARD_MAX_SCORE = 1_000_000_000;
const OFFLINE_BLACKJACK_BOT_MAX_SCORE = 50_000;
const OFFLINE_PEGGLE_BOT_MAX_SCORE = 50_000;
const OFFLINE_PEGGLE_PLAYER_MAX_SCORE = 1_000_000;
export const OFFLINE_QUIZ_BOARD_VERSION = 1;
export type OfflineWeeklyBoardKey =
  | 'animalquiz'
  | 'blackjack'
  | 'beast_peggle'
  | 'beastdoku_easiest' | 'beastdoku_easy' | 'beastdoku_normal'
  | 'chess_easy' | 'chess_normal' | 'chess_hard'
  | 'checkers_easy' | 'checkers_normal' | 'checkers_hard'
  | 'connect_four_easy' | 'connect_four_normal' | 'connect_four_hard';

const WEEKLY_BOARD_KEYS = new Set<OfflineWeeklyBoardKey>([
  'animalquiz',
  'blackjack',
  'beast_peggle',
  'beastdoku_easiest', 'beastdoku_easy', 'beastdoku_normal',
  'chess_easy', 'chess_normal', 'chess_hard',
  'checkers_easy', 'checkers_normal', 'checkers_hard',
  'connect_four_easy', 'connect_four_normal', 'connect_four_hard',
]);

export type OfflineQuizBoardBot = {
  id: string;
  name: string;
  score: number;
  updatedSlot: number;
};

export type OfflineQuizBoardEntry = {
  id: string;
  name: string;
  score: number;
  position: number;
  simulated: boolean;
};

export type OfflineQuizBoardHistory = {
  weekStart: string;
  score: number;
  position: number | null;
  settledAt: string;
  claimed: boolean;
  receipt: Record<string, unknown> | null;
};

export type OfflineQuizWeeklyBoard = {
  version: typeof OFFLINE_QUIZ_BOARD_VERSION;
  boardKey?: OfflineWeeklyBoardKey;
  weekStart: string;
  playerScore: number;
  playerUpdatedSlot: number;
  bots: OfflineQuizBoardBot[];
  lastSimulatedSlot: number;
  updatedAt: string;
  history: OfflineQuizBoardHistory[];
};

const FIRST_NAMES = [
  'Avery', 'Bailey', 'Casey', 'Drew', 'Emery', 'Finley', 'Harper', 'Jules',
  'Kai', 'Logan', 'Morgan', 'Parker', 'Quinn', 'Riley', 'Rowan', 'Sage',
  'Taylor', 'Val', 'Winter', 'Zion',
];
const LAST_NAMES = [
  'Archer', 'Brook', 'Cedar', 'Dawn', 'Ellis', 'Frost', 'Grove', 'Hollow',
  'Ives', 'Juniper', 'Kestrel', 'Lake', 'Marlow', 'North', 'Oak', 'Pine',
  'Reed', 'Stone', 'Vale', 'Wren',
];

function hash32(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomFor(key: string): () => number {
  let state = hash32(key) || 0x9e3779b9;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function easternHour(value: Date | number): number {
  const hour = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: GAME_TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value)));
  if (!Number.isSafeInteger(hour) || hour < 0 || hour > 23) {
    throw new Error('The local leaderboard could not read Eastern time.');
  }
  return hour;
}

export function offlineEasternWeekStart(value: Date | number = Date.now()): string {
  const today = gameDateKey(value);
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addCalendarDays(today, -((day + 6) % 7));
}

function easternLocalTimestamp(dateKey: string, hour: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day || !Number.isSafeInteger(hour) || hour < 0 || hour > 23) {
    throw new Error('The local leaderboard settlement time is invalid.');
  }
  const wanted = Date.UTC(year, month - 1, day, hour, 0, 0);
  let candidate = wanted;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: GAME_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = formatter.formatToParts(new Date(candidate));
    const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
    const localAsUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
    const difference = wanted - localAsUtc;
    if (difference === 0) break;
    candidate += difference;
  }
  return new Date(candidate).toISOString();
}

export function offlineQuizBoardSlot(value: Date | number, weekStart: string): number {
  const dateKey = gameDateKey(value);
  const today = Date.parse(`${dateKey}T12:00:00Z`);
  const monday = Date.parse(`${weekStart}T12:00:00Z`);
  const dayOffset = Math.round((today - monday) / 86_400_000);
  if (!Number.isSafeInteger(dayOffset) || dayOffset < 0 || dayOffset > 6) return dayOffset < 0 ? -1 : 167;
  return dayOffset * 24 + easternHour(value);
}

function createBots(weekStart: string, boardKey: OfflineWeeklyBoardKey): OfflineQuizBoardBot[] {
  return Array.from({ length: OFFLINE_QUIZ_BOARD_BOT_COUNT }, (_, index) => {
    const id = `sim-${String(index + 1).padStart(3, '0')}`;
    const random = randomFor(`${weekStart}:${boardKey}:${id}:initial`);
    const firstName = FIRST_NAMES[Math.floor(random() * FIRST_NAMES.length)]!;
    const lastName = LAST_NAMES[Math.floor(random() * LAST_NAMES.length)]!;
    return {
      id,
      name: `${firstName} ${lastName}`,
      score: Math.floor(random() * (
        boardKey === 'blackjack' ? 3_000 : boardKey === 'beast_peggle'
          ? OFFLINE_PEGGLE_BOT_MAX_SCORE + 1
          : boardKey === 'animalquiz' ? 12 : 3
      )),
      updatedSlot: -1,
    };
  });
}

export function createOfflineQuizWeeklyBoard(
  weekStart = offlineEasternWeekStart(),
  now: Date | number = Date.now(),
  boardKey: OfflineWeeklyBoardKey = 'animalquiz',
): OfflineQuizWeeklyBoard {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || !WEEKLY_BOARD_KEYS.has(boardKey)) {
    throw new Error('The local leaderboard week is invalid.');
  }
  return {
    version: OFFLINE_QUIZ_BOARD_VERSION,
    boardKey,
    weekStart,
    playerScore: 0,
    playerUpdatedSlot: -1,
    bots: createBots(weekStart, boardKey),
    lastSimulatedSlot: -1,
    updatedAt: new Date(now).toISOString(),
    history: [],
  };
}

export function isOfflineQuizWeeklyBoard(value: unknown): value is OfflineQuizWeeklyBoard {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const board = value as Record<string, unknown>;
  if (board.version !== OFFLINE_QUIZ_BOARD_VERSION
    || (board.boardKey != null && (typeof board.boardKey !== 'string'
      || !WEEKLY_BOARD_KEYS.has(board.boardKey as OfflineWeeklyBoardKey)))
    || typeof board.weekStart !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(board.weekStart)
    || !Number.isSafeInteger(board.playerScore) || Number(board.playerScore) < 0
    || Number(board.playerScore) > OFFLINE_WEEKLY_BOARD_MAX_SCORE
    || !Number.isSafeInteger(board.playerUpdatedSlot) || !Number.isSafeInteger(board.lastSimulatedSlot)
    || typeof board.updatedAt !== 'string' || !Number.isFinite(Date.parse(board.updatedAt))
    || !Array.isArray(board.bots) || board.bots.length !== OFFLINE_QUIZ_BOARD_BOT_COUNT
    || !Array.isArray(board.history) || board.history.length > 16) return false;

  const botIds = new Set<string>();
  for (const bot of board.bots) {
    if (!bot || typeof bot !== 'object' || Array.isArray(bot)) return false;
    const row = bot as Record<string, unknown>;
    if (typeof row.id !== 'string' || botIds.has(row.id)
      || typeof row.name !== 'string' || !row.name.trim()
      || !Number.isSafeInteger(row.score) || Number(row.score) < 0
       || Number(row.score) > (board.boardKey === 'blackjack'
         ? OFFLINE_BLACKJACK_BOT_MAX_SCORE
         : board.boardKey === 'beast_peggle'
           ? OFFLINE_PEGGLE_BOT_MAX_SCORE
           : OFFLINE_QUIZ_BOARD_MAX_SCORE)
      || !Number.isSafeInteger(row.updatedSlot)) return false;
    botIds.add(row.id);
  }
  for (const history of board.history) {
    if (!history || typeof history !== 'object' || Array.isArray(history)) return false;
    const row = history as Record<string, unknown>;
    if (typeof row.weekStart !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.weekStart)
      || !Number.isSafeInteger(row.score) || Number(row.score) < 0
      || Number(row.score) > OFFLINE_WEEKLY_BOARD_MAX_SCORE
      || (row.position != null && (!Number.isSafeInteger(row.position) || Number(row.position) < 1))
      || typeof row.settledAt !== 'string' || !Number.isFinite(Date.parse(row.settledAt))
      || typeof row.claimed !== 'boolean'
      || (row.receipt != null && (typeof row.receipt !== 'object' || Array.isArray(row.receipt)))) return false;
  }
  return true;
}

function candidateScore(boardKey: OfflineWeeklyBoardKey, weekStart: string, botId: string, slot: number): number {
  const random = randomFor(`${boardKey}:${weekStart}:${botId}:${slot}`);
  const maxScore = boardKey === 'blackjack'
    ? OFFLINE_BLACKJACK_BOT_MAX_SCORE
    : boardKey === 'beast_peggle'
      ? OFFLINE_PEGGLE_BOT_MAX_SCORE
      : OFFLINE_QUIZ_BOT_MAX_SCORE;
  return Math.floor(((random() + random()) / 2) * (maxScore + 1));
}

function advanceBotScores(board: OfflineQuizWeeklyBoard, targetSlot: number): OfflineQuizWeeklyBoard {
  const lastSlot = Math.max(-1, Math.min(167, targetSlot));
  if (lastSlot <= board.lastSimulatedSlot) return board;
  const bots = board.bots.map((bot) => ({ ...bot }));
  for (let slot = board.lastSimulatedSlot + 1; slot <= lastSlot; slot += 1) {
    for (let index = 0; index < bots.length; index += 1) {
      if ((slot + index) % 24 !== 0) continue;
      const bot = bots[index]!;
      const score = candidateScore(board.boardKey ?? 'animalquiz', board.weekStart, bot.id, slot);
      if (score > bot.score) {
        bot.score = score;
        bot.updatedSlot = slot;
      }
    }
  }
  return { ...board, bots, lastSimulatedSlot: lastSlot };
}

export function rankOfflineQuizBoard(board: OfflineQuizWeeklyBoard): OfflineQuizBoardEntry[] {
  const entries: (Omit<OfflineQuizBoardEntry, 'position'> & { updatedSlot: number })[] = board.bots.map((bot) => ({
    id: bot.id,
    name: bot.name,
    score: bot.score,
    updatedSlot: bot.updatedSlot,
    simulated: true,
  }));
  if (board.playerScore > 0) {
    entries.push({
      id: 'local-player',
      name: 'You',
      score: board.playerScore,
      updatedSlot: board.playerUpdatedSlot,
      simulated: false,
    });
  }
  return entries
    .sort((left, right) => right.score - left.score
      || left.updatedSlot - right.updatedSlot
      || left.id.localeCompare(right.id))
    .map(({ updatedSlot: _updatedSlot, ...entry }, index) => ({ ...entry, position: index + 1 }));
}

export function offlineQuizBoardReward(position: number, score: number): {
  coins: number;
  mythics: number;
  blessedCrates: number;
  unownedCards: number;
} | null {
  if (!Number.isSafeInteger(position) || position < 1 || !Number.isSafeInteger(score) || score <= 0) return null;
  if (position <= 10) return { coins: 21_000 - position * 1_000, mythics: 3, blessedCrates: 1, unownedCards: 0 };
  if (position <= 100) return { coins: 10_000, mythics: 1, blessedCrates: 0, unownedCards: 0 };
  return { coins: 5_000, mythics: 0, blessedCrates: 0, unownedCards: 1 };
}

export function offlineWeeklyGameBoardReward(
  position: number,
  score: number,
  boardKey: OfflineWeeklyBoardKey,
): { coins: number; mythics: number; blessedCrates: number; unownedCards: number } | null {
  if (boardKey === 'beast_peggle') return null;
  const reward = offlineQuizBoardReward(position, score);
  if (!reward || boardKey === 'animalquiz') return reward;
  return { ...reward, blessedCrates: 0 };
}

function settlementTime(weekStart: string): string {
  return easternLocalTimestamp(addCalendarDays(weekStart, 7), 1);
}

function finalizeWeek(board: OfflineQuizWeeklyBoard): OfflineQuizBoardHistory {
  const finalBoard = advanceBotScores(board, 167);
  const player = rankOfflineQuizBoard(finalBoard).find((entry) => !entry.simulated);
  return {
    weekStart: board.weekStart,
    score: board.playerScore,
    position: player?.position ?? null,
    settledAt: settlementTime(board.weekStart),
    claimed: false,
    receipt: null,
  };
}

export function advanceOfflineQuizWeeklyBoard(
  board: OfflineQuizWeeklyBoard | null,
  now: Date | number = Date.now(),
  requestedBoardKey?: OfflineWeeklyBoardKey,
): OfflineQuizWeeklyBoard {
  const boardKey = requestedBoardKey ?? board?.boardKey ?? 'animalquiz';
  if (!WEEKLY_BOARD_KEYS.has(boardKey)) throw new Error('The local leaderboard key is invalid.');
  if (board?.boardKey && board.boardKey !== boardKey) {
    throw new Error('The saved local leaderboard belongs to a different board.');
  }
  const currentWeek = offlineEasternWeekStart(now);
  const currentSlot = offlineQuizBoardSlot(now, currentWeek);
  let next: OfflineQuizWeeklyBoard;
  if (!board) {
    next = createOfflineQuizWeeklyBoard(currentWeek, now, boardKey);
  } else if (!isOfflineQuizWeeklyBoard(board)) {
    throw new Error('The saved local weekly leaderboard is damaged.');
  } else if (board.weekStart === currentWeek) {
    const advanced = advanceBotScores(board, currentSlot);
    if (advanced === board && board.boardKey === boardKey) return board;
    next = { ...advanced, boardKey };
  } else if (board.weekStart < currentWeek) {
    const completed = finalizeWeek(board);
    next = {
      ...createOfflineQuizWeeklyBoard(currentWeek, now, boardKey),
      history: [...board.history, completed].slice(-16),
    };
    next = advanceBotScores(next, currentSlot);
  } else {
    // A device clock moved backwards; do not rewrite settled local history.
    next = board;
  }

  next = {
    ...next,
    updatedAt: new Date(now).toISOString(),
  };
  return next;
}

export function recordOfflineWeeklyBoardWin(
  board: OfflineQuizWeeklyBoard,
  now: Date | number = Date.now(),
): OfflineQuizWeeklyBoard {
  return recordOfflineWeeklyBoardScore(board, 1, now);
}

export function recordOfflineWeeklyBoardScore(
  board: OfflineQuizWeeklyBoard,
  scoreDelta: number,
  now: Date | number = Date.now(),
): OfflineQuizWeeklyBoard {
  if (!Number.isSafeInteger(scoreDelta) || scoreDelta < 1
    || board.playerScore + scoreDelta > OFFLINE_WEEKLY_BOARD_MAX_SCORE) {
    throw new Error('The local weekly score exceeds its safe limit.');
  }
  return {
    ...board,
    playerScore: board.playerScore + scoreDelta,
    playerUpdatedSlot: offlineQuizBoardSlot(now, board.weekStart),
    updatedAt: new Date(now).toISOString(),
  };
}

export function recordOfflineQuizWeeklyScore(
  board: OfflineQuizWeeklyBoard,
  runWeekStart: string | undefined,
  score: number,
  now: Date | number = Date.now(),
): OfflineQuizWeeklyBoard {
  if (runWeekStart !== board.weekStart) return board;
  const maxScore = board.boardKey === 'beast_peggle' ? OFFLINE_PEGGLE_PLAYER_MAX_SCORE : OFFLINE_QUIZ_BOARD_MAX_SCORE;
  if (!Number.isSafeInteger(score) || score < 0 || score > maxScore) {
    throw new Error('The local quiz score is invalid.');
  }
  if (score <= board.playerScore) return board;
  return {
    ...board,
    playerScore: score,
    playerUpdatedSlot: offlineQuizBoardSlot(now, board.weekStart),
    updatedAt: new Date(now).toISOString(),
  };
}

export function markOfflineQuizBoardRewardClaimed(
  board: OfflineQuizWeeklyBoard,
  weekStart: string,
  receipt: Record<string, unknown>,
): OfflineQuizWeeklyBoard {
  let found = false;
  const history = board.history.map((entry) => {
    if (entry.weekStart !== weekStart) return entry;
    found = true;
    if (entry.claimed) return entry;
    return { ...entry, claimed: true, receipt };
  });
  if (!found) throw new Error('That weekly quiz result is not saved in this local profile.');
  return { ...board, history };
}

