import type { AnimalQuizOfflineAnswer, AnimalQuizOfflineQuestion, AnimalQuizOfflineResult, AnimalQuizOfflineSummary } from './animal-art-quiz-db';

export type OfflineQuizPayload = {
  questions: AnimalQuizOfflineQuestion[];
  answers: AnimalQuizOfflineAnswer[];
  index: number;
  answerSummary?: AnimalQuizOfflineSummary;
  pausedQuestionMs?: number;
  completion_request?: string;
  reusedPack?: boolean;
};

export function offlineQuizQuestion(payload: OfflineQuizPayload, index = payload.index): AnimalQuizOfflineQuestion {
  if (!payload.questions.length || !Number.isSafeInteger(index) || index < 0) throw new Error('The saved quiz question pack is unavailable.');
  return payload.questions[index % payload.questions.length];
}

function offlineQuizSummary(payload: OfflineQuizPayload): AnimalQuizOfflineSummary {
  return payload.answerSummary ?? {
    version: 2,
    answered_count: payload.answers.length,
    wrong_answers: payload.answers.flatMap((answer, index) => {
      const question = offlineQuizQuestion(payload, index);
      if (answer.question_id !== question.id) throw new Error('Saved quiz answers are out of order.');
      return answer.choice_id === question.correct_id ? [] : [{ ...answer, turn: index + 1 }];
    }),
  };
}

export function offlineQuizProgress(payload: OfflineQuizPayload): { wrongAnswers: number; correctStreak: number } {
  const summary = offlineQuizSummary(payload);
  const wrongTurns = new Set(summary.wrong_answers.map((answer) => answer.turn));
  let wrongAnswers = 0;
  let correctStreak = 0;
  for (let turn = 1; turn <= summary.answered_count; turn += 1) {
    if (wrongTurns.has(turn)) {
      wrongAnswers = Math.min(3, wrongAnswers + 1);
      correctStreak = 0;
    } else {
      correctStreak += 1;
      if (correctStreak === 7) {
        wrongAnswers = Math.max(0, wrongAnswers - 1);
        correctStreak = 0;
      }
    }
  }
  return { wrongAnswers, correctStreak };
}

export function recordOfflineQuizAnswer(payload: OfflineQuizPayload, choice: string | null): OfflineQuizPayload {
  const previous = offlineQuizSummary(payload);
  if (previous.answered_count !== payload.index || offlineQuizProgress(payload).wrongAnswers >= 3) throw new Error('This question has already been answered.');
  const question = offlineQuizQuestion(payload);
  if (choice !== null && !question.options.some(option => option.id === choice)) throw new Error('Choose one of the displayed animals.');
  return { ...payload, answers: [], answerSummary: {
    version: 2, answered_count: previous.answered_count + 1,
    wrong_answers: choice === question.correct_id ? previous.wrong_answers
      : [...previous.wrong_answers, { turn: previous.answered_count + 1, question_id: question.id, choice_id: choice }],
  } };
}
export function offlineQuizResult(payload: OfflineQuizPayload): AnimalQuizOfflineResult {
  // Already-finished older runs retain their original settlement protocol.
  return payload.answerSummary ?? payload.answers;
}
