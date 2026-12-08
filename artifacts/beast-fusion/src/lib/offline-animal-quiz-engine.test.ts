import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerOfflineAnimalQuiz,
  attachOfflineAnimalQuizReward,
  createOfflineAnimalQuizRun,
  createOfflineAnimalQuizPack,
  OFFLINE_ANIMAL_QUIZ_OPTIONS,
  OFFLINE_ANIMAL_QUIZ_PACK_SIZE,
  startOfflineAnimalQuizNextQuestion,
} from './offline-animal-quiz-engine';
import { offlineQuizQuestion } from './offline-quiz-progress';
import type { OfflineAnimalCatalogEntry } from './data-providers/offline-animal-catalog';

function catalog(count: number): OfflineAnimalCatalogEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `animal-${index}`,
    name: `Animal ${index}`,
    element: (['Air', 'Water', 'Earth'] as const)[index % 3],
    power: index % 11,
    rarity: 'common',
    species: `Species ${index}`,
    art_seed: index,
  }));
}

function seededRandom() {
  let state = 53_591;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return (state - 1) / 2_147_483_646;
  };
}

test('offline Animal Art Quiz packs have 50 unique questions with four shuffled choices', () => {
  const animals = catalog(100);
  const pack = createOfflineAnimalQuizPack(animals, 'local-run-1', seededRandom());
  assert.equal(pack.questions.length, OFFLINE_ANIMAL_QUIZ_PACK_SIZE);
  assert.equal(pack.index, 0);
  assert.deepEqual(pack.answers, []);
  assert.equal(new Set(pack.questions.map((question) => question.species)).size, 50);

  for (const question of pack.questions) {
    assert.equal(question.options.length, OFFLINE_ANIMAL_QUIZ_OPTIONS);
    assert.equal(new Set(question.options.map((choice) => choice.id)).size, OFFLINE_ANIMAL_QUIZ_OPTIONS);
    assert.ok(question.options.some((choice) => choice.id === question.correct_id && choice.name === question.correct_name));
    assert.ok(question.art_path === null);
    assert.ok(Number.isSafeInteger(question.art_seed));
  }
});

test('offline Animal Art Quiz rejects incomplete catalogs and invalid random sources', () => {
  assert.throws(() => createOfflineAnimalQuizPack(catalog(50), 'too-small'), /too small/i);
  assert.throws(() => createOfflineAnimalQuizPack(catalog(60), 'invalid-random', () => 1), /random source/i);
});

test('new local Animal Art Quiz runs keep their Eastern leaderboard week', () => {
  const payload = createOfflineAnimalQuizPack(catalog(100), 'weekly-run', seededRandom());
  const run = createOfflineAnimalQuizRun('weekly-run', payload, 0, Date.parse('2026-12-07T16:00:00.000Z'));
  assert.equal(run.weekStart, '2026-12-07');
});

test('offline quiz times out at the deadline, ends after three misses, and restores a heart after seven correct', () => {
  const pack = createOfflineAnimalQuizPack(catalog(100), 'progress-run', seededRandom());
  let run = createOfflineAnimalQuizRun('progress-run', pack, 4, 0);
  let question = offlineQuizQuestion(run.payload);
  const wrongChoice = question.options.find((option) => option.id !== question.correct_id)!;
  run = answerOfflineAnimalQuiz(run, wrongChoice.id, 1_000);
  assert.equal(run.score, 0);
  assert.equal(run.wrongAnswers, 1);
  assert.equal(run.feedback?.reward, 0);

  run = startOfflineAnimalQuizNextQuestion(run, 2_000);
  for (let answerIndex = 0; answerIndex < 7; answerIndex += 1) {
    question = offlineQuizQuestion(run.payload);
    const correct = answerOfflineAnimalQuiz(run, question.correct_id, Date.parse(run.deadlineAt!) - 1);
    assert.equal(correct.feedback?.wasCorrect, true);
    if (correct.feedback!.reward > 0) {
      run = attachOfflineAnimalQuizReward(correct, {
        balance: correct.feedback!.reward,
        totalXp: correct.feedback!.reward,
        level: 1,
        coins: correct.feedback!.reward,
        accountXp: correct.feedback!.reward,
        levelUpCoins: 0,
        duplicate: false,
      });
    } else {
      run = correct;
    }
    if (answerIndex < 6) run = startOfflineAnimalQuizNextQuestion(run, 20_000 + answerIndex * 20_000);
  }
  assert.equal(run.score, 7);
  assert.equal(run.wrongAnswers, 0);
  assert.equal(run.correctStreak, 0);
  assert.equal(run.feedback?.heartRestored, true);

  let timedRun = createOfflineAnimalQuizRun(
    'timeout-run',
    createOfflineAnimalQuizPack(catalog(100), 'timeout-run', seededRandom()),
    0,
    0,
  );
  timedRun = answerOfflineAnimalQuiz(timedRun, timedRun.payload.questions[0]!.correct_id, 15_000);
  assert.equal(timedRun.feedback?.timedOut, true);
  assert.equal(timedRun.wrongAnswers, 1);

  let losingRun = createOfflineAnimalQuizRun(
    'three-misses',
    createOfflineAnimalQuizPack(catalog(100), 'three-misses', seededRandom()),
    0,
    0,
  );
  for (let miss = 0; miss < 3; miss += 1) {
    const currentQuestion = offlineQuizQuestion(losingRun.payload);
    const incorrect = currentQuestion.options.find((option) => option.id !== currentQuestion.correct_id)!;
    losingRun = answerOfflineAnimalQuiz(losingRun, incorrect.id, Date.parse(losingRun.deadlineAt!) - 1);
    if (miss < 2) losingRun = startOfflineAnimalQuizNextQuestion(losingRun, 20_000 + miss * 20_000);
  }
  assert.equal(losingRun.status, 'ended');
  assert.equal(losingRun.wrongAnswers, 3);
});
