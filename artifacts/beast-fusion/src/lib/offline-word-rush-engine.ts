import type { WordRushGridSize } from '@workspace/game-engines/word-rush';
import {
  calculateWordRushReward,
  generateWordRushBoard,
  WORD_RUSH_DURATIONS,
  findAllWordRushWords,
  isWordRushDictionaryWord,
  wordRushIndexesAreAdjacent,
} from '@workspace/game-engines/word-rush';

export type OfflineWordRushRound = {
  id: string;
  board: string[];
  startedAt: number;
  durationSeconds: number;
  foundWords: string[];
  currentBoardWords: string[];
  draftPath: number[];
  clearedBoardCount: number;
  manualRefreshUsed: boolean;
  finishedAt?: number;
  finalCoins?: number;
  rewardSettled: boolean;
  reward?: {
    balance: number;
    coins: number;
    duplicate: boolean;
  };
};

export type WordRushSubmitResult =
  | { ok: true; word: string; alreadyCounted: boolean; boardCleared: boolean; round: OfflineWordRushRound }
  | { ok: false; reason: 'too-short' | 'invalid-word' | 'already-on-board' };

export function createOfflineWordRushRound(
  id: string,
  startedAt = Date.now(),
  random: () => number = Math.random,
): OfflineWordRushRound {
  const size: WordRushGridSize = 6;
  return {
    id,
    board: generateWordRushBoard(size, random),
    startedAt,
    durationSeconds: WORD_RUSH_DURATIONS[size],
    foundWords: [],
    currentBoardWords: [],
    draftPath: [],
    clearedBoardCount: 0,
    manualRefreshUsed: false,
    rewardSettled: false,
  };
}

export function addOfflineWordRushTile(
  round: OfflineWordRushRound,
  index: number,
): OfflineWordRushRound {
  if (!Number.isInteger(index) || index < 0 || index >= round.board.length) return round;
  const existingAt = round.draftPath.indexOf(index);
  if (existingAt >= 0) {
    return existingAt === round.draftPath.length - 1
      ? round
      : { ...round, draftPath: round.draftPath.slice(0, existingAt + 1) };
  }
  const last = round.draftPath.at(-1);
  if (last !== undefined && !wordRushIndexesAreAdjacent(last, index, 6)) return round;
  return { ...round, draftPath: [...round.draftPath, index] };
}

export function offlineWordRushDraft(round: OfflineWordRushRound): string {
  return round.draftPath.map((index) => round.board[index] ?? '').join('').toLowerCase();
}

export function offlineWordRushBoardCleared(
  round: OfflineWordRushRound,
  possibleWords = findAllWordRushWords(round.board, 6),
): boolean {
  return possibleWords.length > 0 && possibleWords.every((word) => round.currentBoardWords.includes(word));
}

export function submitOfflineWordRushWord(
  round: OfflineWordRushRound,
  possibleWords = findAllWordRushWords(round.board, 6),
): WordRushSubmitResult {
  const word = offlineWordRushDraft(round);
  if (round.draftPath.length < 3) return { ok: false, reason: 'too-short' };
  if (!isWordRushDictionaryWord(word)) return { ok: false, reason: 'invalid-word' };
  if (round.currentBoardWords.includes(word)) return { ok: false, reason: 'already-on-board' };

  const alreadyCounted = round.foundWords.includes(word);
  const currentBoardWords = [...round.currentBoardWords, word];
  const boardCleared = offlineWordRushBoardCleared({ ...round, currentBoardWords }, possibleWords);
  return {
    ok: true,
    word,
    alreadyCounted,
    boardCleared,
    round: {
      ...round,
      foundWords: alreadyCounted ? round.foundWords : [...round.foundWords, word],
      currentBoardWords,
      draftPath: [],
    },
  };
}

export function clearOfflineWordRushBoard(
  round: OfflineWordRushRound,
  random: () => number = Math.random,
  possibleWords = findAllWordRushWords(round.board, 6),
): OfflineWordRushRound | null {
  if (!offlineWordRushBoardCleared(round, possibleWords)) return null;
  return {
    ...round,
    board: generateWordRushBoard(6, random),
    currentBoardWords: [],
    draftPath: [],
    clearedBoardCount: round.clearedBoardCount + 1,
  };
}

export function refreshOfflineWordRushBoard(
  round: OfflineWordRushRound,
  random: () => number = Math.random,
): OfflineWordRushRound | null {
  if (round.manualRefreshUsed) return null;
  return {
    ...round,
    board: generateWordRushBoard(6, random),
    currentBoardWords: [],
    draftPath: [],
    manualRefreshUsed: true,
  };
}

export function calculateOfflineWordRushCoins(
  round: OfflineWordRushRound,
  possibleWords = findAllWordRushWords(round.board, 6),
): number {
  const uniqueWords = [...new Set(round.foundWords)];
  return calculateWordRushReward(uniqueWords).totalCoins
    + (round.clearedBoardCount > 0 || offlineWordRushBoardCleared(round, possibleWords) ? 1000 : 0);
}

