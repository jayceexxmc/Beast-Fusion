import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateWordRushReward,
  findAllWordRushWords,
  generateWordRushBoard,
  hasMinimumWordRushWords,
  isWordRushDictionaryWord,
  validateWordRushEntry,
  wordRushIndexesAreAdjacent,
  wordRushLengthCoins,
  wordRushWordFromPath,
  verifyWordRushSubmission,
  WORD_RUSH_DURATIONS,
} from "@workspace/game-engines/word-rush";

test("each grid size generates a full board with a playable vowel ratio", () => {
  for (const size of [4, 5, 6] as const) {
    const board = generateWordRushBoard(size, () => 0.5);
    const vowels = board.filter((letter) => "AEIOU".includes(letter)).length;
    assert.equal(board.length, size * size);
    assert.ok(board.every((letter) => /^[A-Z]$/.test(letter)));
    assert.ok(vowels >= Math.ceil(board.length * 0.28));
    assert.ok(vowels <= Math.floor(board.length * 0.48));
    assert.equal(hasMinimumWordRushWords(board, size), true);
  }
});

test("all new Word Rush rounds are 30 seconds shorter", () => {
  assert.deepEqual(WORD_RUSH_DURATIONS, { 4: 60, 5: 90, 6: 120 });
});

test("randomized boards for every grid size always contain at least 30 connectable words", () => {
  for (const size of [4, 5, 6] as const) {
    for (let seed = 1; seed <= 8; seed += 1) {
      let value = seed;
      const random = () => ((value = (value * 1664525 + 1013904223) >>> 0) / 0x1_0000_0000);
      const board = generateWordRushBoard(size, random);
      assert.equal(hasMinimumWordRushWords(board, size), true, `${size}x${size} board from seed ${seed}`);
    }
  }
});

test("word paths require unique neighboring cells and match their letters", () => {
  const board = ["C", "A", "T", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X"];
  assert.equal(wordRushIndexesAreAdjacent(0, 1, 4), true);
  assert.equal(wordRushIndexesAreAdjacent(0, 5, 4), true);
  assert.equal(wordRushIndexesAreAdjacent(0, 6, 4), false);
  assert.equal(wordRushWordFromPath(board, 4, [0, 1, 2]), "cat");
  assert.equal(wordRushWordFromPath(board, 4, [0, 1, 0]), null);
  assert.equal(validateWordRushEntry(board, 4, { word: "cat", path: [0, 1, 2] }), true);
  assert.equal(validateWordRushEntry(board, 4, { word: "car", path: [0, 1, 2] }), false);
});

test("the word list accepts ordinary words and rejects unsupported entries", () => {
  assert.equal(isWordRushDictionaryWord("cat"), true);
  assert.equal(isWordRushDictionaryWord("qzxqzx"), false);
  assert.equal(isWordRushDictionaryWord("CAT"), true);
});

test("all findable words are returned uniquely and only from valid dictionary paths", () => {
  const board = ["C", "A", "T", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X"];
  const words = findAllWordRushWords(board, 4);
  assert.ok(words.includes("cat"));
  assert.equal(new Set(words).size, words.length);
  assert.ok(words.every((word) => isWordRushDictionaryWord(word)));
  assert.deepEqual(words, [...words].sort());
  assert.deepEqual(findAllWordRushWords(["C", "A"], 4), []);
});

test("6×6 generated boards can contain more than 1,000 findable words", () => {
  let seed = 481;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 0x1_0000_0000);
  const board = generateWordRushBoard(6, random);
  assert.ok(findAllWordRushWords(board, 6).length > 1000);
});

test("length rewards follow the blueprint and stack with the requested bonuses", () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map(wordRushLengthCoins), [2, 6, 10, 18, 28, 40, 56, 72]);
  const reward = calculateWordRushReward(["cat", "tree", "river", "stone", "animal"]);
  assert.deepEqual(reward, {
    wordCount: 5,
    lengthCoins: 46,
    wordBonusCoins: 10,
    fiveWordBonusCoins: 10,
    totalCoins: 66,
  });
});

test("server verification drops invalid paths and duplicate word submissions", () => {
  const board = ["C", "A", "T", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X", "X"];
  const verified = verifyWordRushSubmission(board, 4, [
    { word: "cat", path: [0, 1, 2] },
    { word: "cat", path: [0, 1, 2] },
    { word: "car", path: [0, 1, 2] },
    { word: "qzx", path: [0, 1, 2] },
  ]);
  assert.deepEqual(verified.words, [{ word: "CAT", length_coins: 2, word_bonus_coins: 2, coins: 4 }]);
  assert.equal(verified.reward.totalCoins, 4);
});
