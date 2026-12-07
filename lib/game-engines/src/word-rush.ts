import dictionaryWords from "an-array-of-english-words" with { type: "json" };

export type WordRushGridSize = 4 | 5 | 6;
export type WordRushEntry = { word: string; path: number[] };
export type WordRushRewardBreakdown = {
  wordCount: number;
  lengthCoins: number;
  wordBonusCoins: number;
  fiveWordBonusCoins: number;
  totalCoins: number;
};

export const WORD_RUSH_DURATIONS: Record<WordRushGridSize, number> = {
  4: 60,
  5: 90,
  6: 120,
};

export const WORD_RUSH_MIN_WORDS = 30;

const vowels = ["A", "E", "I", "O", "U"] as const;
const vowelWeights = [2, 5, 2, 2, 1] as const;
const consonants = [
  ["B", 2], ["C", 3], ["D", 4], ["F", 2], ["G", 2], ["H", 2], ["J", 1],
  ["K", 1], ["L", 4], ["M", 2], ["N", 5], ["P", 2], ["Q", 1], ["R", 5],
  ["S", 5], ["T", 6], ["V", 1], ["W", 2], ["X", 1], ["Y", 2], ["Z", 1],
] as const;

const weightedPick = <T,>(items: readonly (readonly [T, number])[], random: () => number): T => {
  const totalWeight = items.reduce((sum, [, weight]) => sum + weight, 0);
  const target = Math.min(totalWeight - 1, Math.max(0, Math.floor(random() * totalWeight)));
  let weightSoFar = 0;
  for (const [value, weight] of items) {
    weightSoFar += weight;
    if (target < weightSoFar) return value;
  }
  return items[items.length - 1]![0];
};

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

const FALLBACK_BOARDS: Record<WordRushGridSize, string> = {
  4: "TILFEELZQSAEPIOP",
  5: "EQLOFITAYPVZSUIEDSUFPEEEL",
  6: "FQZEEDTAPILCEMSTDXEGUYIASOFPEBILUMAV",
};
const MAX_BOARD_ATTEMPTS = 8;

function generateWordRushCandidate(size: WordRushGridSize, random: () => number): string[] {
  const count = size * size;
  const board = Array.from({ length: count }, () => random() < 0.34
    ? weightedPick(vowels.map((letter, index) => [letter, vowelWeights[index]!] as const), random)
    : weightedPick(consonants, random));
  const minimumVowels = Math.ceil(count * 0.28);
  const maximumVowels = Math.floor(count * 0.48);
  let vowelIndexes = board.flatMap((letter, index) => vowels.includes(letter as typeof vowels[number]) ? [index] : []);

  while (vowelIndexes.length < minimumVowels) {
    const consonantIndexes = board.flatMap((letter, index) => vowels.includes(letter as typeof vowels[number]) ? [] : [index]);
    const index = consonantIndexes[Math.min(consonantIndexes.length - 1, Math.floor(random() * consonantIndexes.length))]!;
    board[index] = weightedPick(vowels.map((letter, vowelIndex) => [letter, vowelWeights[vowelIndex]!] as const), random);
    vowelIndexes = board.flatMap((letter, vowelIndex) => vowels.includes(letter as typeof vowels[number]) ? [vowelIndex] : []);
  }
  while (vowelIndexes.length > maximumVowels) {
    const index = vowelIndexes[Math.min(vowelIndexes.length - 1, Math.floor(random() * vowelIndexes.length))]!;
    board[index] = weightedPick(consonants, random);
    vowelIndexes = board.flatMap((letter, vowelIndex) => vowels.includes(letter as typeof vowels[number]) ? [vowelIndex] : []);
  }

  return shuffle(board, random);
}

/** Generate a weighted board; every returned board has at least 30 connectable dictionary words. */
export function generateWordRushBoard(size: WordRushGridSize, random: () => number = Math.random): string[] {
  for (let attempt = 0; attempt < MAX_BOARD_ATTEMPTS; attempt += 1) {
    const board = generateWordRushCandidate(size, random);
    if (hasMinimumWordRushWords(board, size)) return board;
  }
  return FALLBACK_BOARDS[size].split("");
}

export function wordRushIndexesAreAdjacent(a: number, b: number, size: WordRushGridSize): boolean {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= size * size || b >= size * size || a === b) return false;
  const rowA = Math.floor(a / size), columnA = a % size;
  const rowB = Math.floor(b / size), columnB = b % size;
  return Math.abs(rowA - rowB) <= 1 && Math.abs(columnA - columnB) <= 1;
}

export function wordRushWordFromPath(board: readonly string[], size: WordRushGridSize, path: readonly number[]): string | null {
  if (board.length !== size * size || path.length < 3 || path.length > board.length) return null;
  if (path.some((index) => !Number.isInteger(index) || index < 0 || index >= board.length)) return null;
  if (new Set(path).size !== path.length) return null;
  for (let i = 1; i < path.length; i++) {
    if (!wordRushIndexesAreAdjacent(path[i - 1]!, path[i]!, size)) return null;
  }
  return path.map((index) => board[index]!).join("").toLowerCase();
}

const dictionary = new Set((dictionaryWords as string[]).filter((word) => /^[a-z]{3,36}$/.test(word)));
let dictionaryPrefixes: Set<string> | null = null;
const neighborCache = new Map<WordRushGridSize, number[][]>();

function getDictionaryPrefixes(): Set<string> {
  if (!dictionaryPrefixes) {
    const prefixes = new Set<string>();
    for (const word of dictionary) {
      for (let length = 1; length <= word.length; length += 1) prefixes.add(word.slice(0, length));
    }
    dictionaryPrefixes = prefixes;
  }
  return dictionaryPrefixes;
}

function neighborsForGrid(size: WordRushGridSize): number[][] {
  const cached = neighborCache.get(size);
  if (cached) return cached;
  const neighbors = Array.from({ length: size * size }, (_, index) => {
    const row = Math.floor(index / size), column = index % size;
    const result: number[] = [];
    for (let rowOffset = -1; rowOffset <= 1; rowOffset += 1) {
      for (let columnOffset = -1; columnOffset <= 1; columnOffset += 1) {
        if (!rowOffset && !columnOffset) continue;
        const nextRow = row + rowOffset, nextColumn = column + columnOffset;
        if (nextRow >= 0 && nextRow < size && nextColumn >= 0 && nextColumn < size) {
          result.push(nextRow * size + nextColumn);
        }
      }
    }
    return result;
  });
  neighborCache.set(size, neighbors);
  return neighbors;
}

/** Stop as soon as the minimum is found so board generation stays bounded. */
export function hasMinimumWordRushWords(
  board: readonly string[],
  size: WordRushGridSize,
  minimum = WORD_RUSH_MIN_WORDS,
): boolean {
  if (board.length !== size * size || board.some((letter) => !/^[A-Z]$/.test(letter))) return false;
  if (!Number.isInteger(minimum) || minimum < 0) return false;
  if (minimum === 0) return true;

  const prefixes = getDictionaryPrefixes();
  const letters = board.map((letter) => letter.toLowerCase());
  const neighbors = neighborsForGrid(size);
  const visited = new Uint8Array(board.length);
  const found = new Set<string>();

  const search = (index: number, prefix: string): boolean => {
    const word = prefix + letters[index]!;
    if (!prefixes.has(word)) return false;
    visited[index] = 1;
    if (word.length >= 3 && dictionary.has(word)) {
      found.add(word);
      if (found.size >= minimum) {
        visited[index] = 0;
        return true;
      }
    }
    for (const next of neighbors[index]!) {
      if (!visited[next] && search(next, word)) {
        visited[index] = 0;
        return true;
      }
    }
    visited[index] = 0;
    return false;
  };

  for (let index = 0; index < board.length; index += 1) {
    if (search(index, "")) return true;
  }
  return false;
}

/** Return every distinct dictionary word that can be formed on a board. */
export function findAllWordRushWords(
  board: readonly string[],
  size: WordRushGridSize,
): string[] {
  if (board.length !== size * size || board.some((letter) => !/^[A-Z]$/.test(letter))) return [];

  const prefixes = getDictionaryPrefixes();
  const letters = board.map((letter) => letter.toLowerCase());
  const neighbors = neighborsForGrid(size);
  const visited = new Uint8Array(board.length);
  const found = new Set<string>();

  const search = (index: number, prefix: string) => {
    const word = prefix + letters[index]!;
    if (!prefixes.has(word)) return;
    visited[index] = 1;
    if (word.length >= 3 && dictionary.has(word)) found.add(word);
    for (const next of neighbors[index]!) {
      if (!visited[next]) search(next, word);
    }
    visited[index] = 0;
  };

  for (let index = 0; index < board.length; index += 1) search(index, "");
  return [...found].sort();
}

export function isWordRushDictionaryWord(word: string): boolean {
  return dictionary.has(word.trim().toLowerCase());
}

export function validateWordRushEntry(board: readonly string[], size: WordRushGridSize, entry: WordRushEntry): boolean {
  if (!/^[a-z]{3,36}$/i.test(entry.word)) return false;
  const formed = wordRushWordFromPath(board, size, entry.path);
  return formed != null && formed === entry.word.toLowerCase() && isWordRushDictionaryWord(formed);
}

/** Blueprint coin curve, extended to longer words using the same formula. */
export function wordRushLengthCoins(length: number): number {
  if (!Number.isInteger(length) || length < 3) return 0;
  return 2 * Math.max(1, Math.round(1.25 * (1 + ((length - 3) * (length - 2)) / 2)));
}

/** Doubles the length-based, per-word, and complete five-word-set coin rewards. */
export function calculateWordRushReward(words: readonly string[]): WordRushRewardBreakdown {
  const lengthCoins = words.reduce((sum, word) => sum + wordRushLengthCoins(word.length), 0);
  const wordBonusCoins = words.length * 2;
  const fiveWordBonusCoins = Math.floor(words.length / 5) * 10;
  return {
    wordCount: words.length,
    lengthCoins,
    wordBonusCoins,
    fiveWordBonusCoins,
    totalCoins: lengthCoins + wordBonusCoins + fiveWordBonusCoins,
  };
}

export type WordRushVerifiedWord = {
  word: string;
  length_coins: number;
  word_bonus_coins: 2;
  coins: number;
};

/** Recheck all submitted paths on the reward service before building a receipt. */
export function verifyWordRushSubmission(
  board: readonly string[],
  size: WordRushGridSize,
  entries: readonly WordRushEntry[],
): { words: WordRushVerifiedWord[]; reward: WordRushRewardBreakdown } {
  const seen = new Set<string>();
  const words: WordRushVerifiedWord[] = [];
  for (const entry of entries) {
    const normalized = typeof entry.word === "string" ? entry.word.toLowerCase() : "";
    if (seen.has(normalized) || !validateWordRushEntry(board, size, entry)) continue;
    seen.add(normalized);
    const lengthCoins = wordRushLengthCoins(normalized.length);
    words.push({ word: normalized.toUpperCase(), length_coins: lengthCoins, word_bonus_coins: 2, coins: lengthCoins + 2 });
  }
  return { words, reward: calculateWordRushReward(words.map((entry) => entry.word)) };
}
