import type { AnimalQuizOfflineQuestion } from './animal-art-quiz-db';
import type { OfflineMinigameRewardReceipt } from './data-providers/contracts';
import type { OfflineAnimalCatalogEntry } from './data-providers/offline-animal-catalog';
import {
  offlineQuizProgress,
  recordOfflineQuizAnswer,
  type OfflineQuizPayload,
} from './offline-quiz-progress';
import { offlineEasternWeekStart } from './offline-weekly-leaderboard';

export const OFFLINE_ANIMAL_QUIZ_PACK_SIZE = 50;
export const OFFLINE_ANIMAL_QUIZ_OPTIONS = 4;
export const OFFLINE_ANIMAL_QUIZ_QUESTION_SECONDS = 15;

export type OfflineAnimalQuizFeedback = {
  questionId: string;
  selectedId: string | null;
  correctId: string;
  correctName: string;
  wasCorrect: boolean;
  timedOut: boolean;
  heartRestored: boolean;
  reward: number;
  receipt: OfflineMinigameRewardReceipt | null;
};

export type OfflineAnimalQuizRun = {
  version: 1;
  id: string;
  weekStart?: string;
  payload: OfflineQuizPayload;
  status: 'playing' | 'revealing' | 'ended';
  score: number;
  bestScore: number;
  wrongAnswers: number;
  correctStreak: number;
  deadlineAt: string | null;
  totalCoins: number;
  totalXp: number;
  feedback: OfflineAnimalQuizFeedback | null;
};

function randomIndex(length: number, random: () => number): number {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error('The local quiz random source returned an invalid value.');
  }
  return Math.floor(value * length);
}

function shuffle<T>(values: T[], random: () => number): T[] {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const target = randomIndex(index + 1, random);
    [values[index], values[target]] = [values[target]!, values[index]!];
  }
  return values;
}

function toQuestion(
  correct: OfflineAnimalCatalogEntry,
  choices: OfflineAnimalCatalogEntry[],
  questionId: string,
  random: () => number,
): AnimalQuizOfflineQuestion {
  const options = shuffle([correct, ...choices], random).map((animal) => ({
    id: animal.id,
    name: animal.name,
  }));
  return {
    id: questionId,
    options,
    correct_id: correct.id,
    correct_name: correct.name,
    art_path: null,
    art_seed: correct.art_seed,
    element: correct.element,
    species: correct.species,
    deadline_at: null,
  };
}

export function createOfflineAnimalQuizPack(
  catalog: readonly OfflineAnimalCatalogEntry[],
  runId: string,
  random: () => number = Math.random,
): OfflineQuizPayload {
  const validAnimals = new Map<string, OfflineAnimalCatalogEntry>();
  const usedIds = new Set<string>();
  const usedNames = new Set<string>();
  for (const animal of catalog) {
    const id = animal.id.trim();
    const name = animal.name.trim();
    if (!id || !name || usedIds.has(id) || usedNames.has(name.toLocaleLowerCase())) continue;
    validAnimals.set(id, { ...animal, id, name });
    usedIds.add(id);
    usedNames.add(name.toLocaleLowerCase());
  }
  const animals = [...validAnimals.values()];
  if (animals.length < OFFLINE_ANIMAL_QUIZ_PACK_SIZE + OFFLINE_ANIMAL_QUIZ_OPTIONS - 1) {
    throw new Error('The bundled animal catalog is too small to prepare a quiz run.');
  }
  if (!runId.trim()) throw new Error('A local quiz run needs an ID.');

  const selected = shuffle([...animals], random).slice(0, OFFLINE_ANIMAL_QUIZ_PACK_SIZE);
  const animalsById = new Map(animals.map((animal) => [animal.id, animal]));
  const questions = selected.map((correct, index) => {
    const distractors = new Set<string>();
    while (distractors.size < OFFLINE_ANIMAL_QUIZ_OPTIONS - 1) {
      const candidate = animals[randomIndex(animals.length, random)]!;
      if (candidate.id !== correct.id) distractors.add(candidate.id);
    }
    const choices = [...distractors].map((id) => animalsById.get(id)!);
    return toQuestion(correct, choices, `offline-animal-quiz:${runId}:${index}`, random);
  });

  return { questions, answers: [], index: 0 };
}

export function createOfflineAnimalQuizRun(
  id: string,
  payload: OfflineQuizPayload,
  bestScore = 0,
  startedAt = Date.now(),
): OfflineAnimalQuizRun {
  if (!id.trim() || !Number.isSafeInteger(bestScore) || bestScore < 0 || !Number.isFinite(startedAt)) {
    throw new Error('The local quiz run setup is invalid.');
  }
  return {
    version: 1,
    id,
    weekStart: offlineEasternWeekStart(startedAt),
    payload,
    status: 'playing',
    score: 0,
    bestScore,
    wrongAnswers: 0,
    correctStreak: 0,
    deadlineAt: new Date(startedAt + OFFLINE_ANIMAL_QUIZ_QUESTION_SECONDS * 1_000).toISOString(),
    totalCoins: 0,
    totalXp: 0,
    feedback: null,
  };
}

export function answerOfflineAnimalQuiz(
  run: OfflineAnimalQuizRun,
  choiceId: string | null,
  answeredAt = Date.now(),
): OfflineAnimalQuizRun {
  if (run.status !== 'playing' || !Number.isFinite(answeredAt)) {
    throw new Error('This local quiz question is no longer open.');
  }
  const question = run.payload.questions[run.payload.index % run.payload.questions.length];
  if (!question) throw new Error('The saved local quiz question is unavailable.');
  const selectedId = run.deadlineAt && answeredAt >= Date.parse(run.deadlineAt) ? null : choiceId;
  const wasCorrect = selectedId !== null && selectedId === question.correct_id;
  const score = run.score + Number(wasCorrect);
  const progress = offlineQuizProgress(run.payload);
  let wrongAnswers = progress.wrongAnswers + Number(!wasCorrect);
  let correctStreak = wasCorrect ? progress.correctStreak + 1 : 0;
  let heartRestored = false;
  if (correctStreak >= 7) {
    correctStreak = 0;
    if (wrongAnswers > 0) {
      wrongAnswers -= 1;
      heartRestored = true;
    }
  }
  const bonus = wasCorrect && score % 10 === 0 ? 10 : 0;
  const reward = wasCorrect ? 2 + score + bonus : 0;
  const payload = recordOfflineQuizAnswer(run.payload, selectedId);
  payload.index = run.payload.index + 1;
  return {
    ...run,
    payload,
    status: wrongAnswers >= 3 ? 'ended' : 'revealing',
    score,
    bestScore: Math.max(run.bestScore, score),
    wrongAnswers,
    correctStreak,
    deadlineAt: null,
    feedback: {
      questionId: question.id,
      selectedId,
      correctId: question.correct_id,
      correctName: question.correct_name,
      wasCorrect,
      timedOut: selectedId === null,
      heartRestored,
      reward,
      receipt: null,
    },
  };
}

export function attachOfflineAnimalQuizReward(
  run: OfflineAnimalQuizRun,
  receipt: OfflineMinigameRewardReceipt,
): OfflineAnimalQuizRun {
  const feedback = run.feedback;
  if (run.status === 'playing' || !feedback || feedback.reward <= 0 || feedback.receipt
    || receipt.accountXp !== feedback.reward || receipt.coins < feedback.reward) {
    throw new Error('The local quiz reward receipt does not match its saved answer.');
  }
  return {
    ...run,
    totalCoins: run.totalCoins + receipt.coins,
    totalXp: run.totalXp + receipt.accountXp,
    feedback: { ...feedback, receipt },
  };
}

export function startOfflineAnimalQuizNextQuestion(
  run: OfflineAnimalQuizRun,
  startedAt = Date.now(),
): OfflineAnimalQuizRun {
  if (run.status !== 'revealing' || !run.feedback || !Number.isFinite(startedAt)
    || (run.feedback.reward > 0 && !run.feedback.receipt)) {
    throw new Error('The saved answer must be settled before the next question.');
  }
  return {
    ...run,
    status: 'playing',
    deadlineAt: new Date(startedAt + OFFLINE_ANIMAL_QUIZ_QUESTION_SECONDS * 1_000).toISOString(),
    feedback: null,
  };
}
