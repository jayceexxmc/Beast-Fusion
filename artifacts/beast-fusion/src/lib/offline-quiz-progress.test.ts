import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnimalQuizOfflineQuestion } from './animal-art-quiz-db';
import { offlineQuizQuestion, offlineQuizResult, recordOfflineQuizAnswer, type OfflineQuizPayload } from './offline-quiz-progress';

function question(index: number): AnimalQuizOfflineQuestion {
  const options = Array.from({ length: 4 }, (_, choice) => ({
    id: `choice-${index}-${choice}`,
    name: `Animal ${index}-${choice}`,
  }));
  return {
    id: `question-${index}`,
    options,
    correct_id: options[0]!.id,
    correct_name: options[0]!.name,
    art_path: null,
    art_seed: index,
    element: 'Air',
    species: `Species ${index}`,
    deadline_at: null,
  };
}

test('continues from the beginning of a saved pack after fresh questions fail', () => {
  const questions = Array.from({ length: 50 }, (_, index) => question(index));
  const payload: OfflineQuizPayload = {
    questions,
    answers: [],
    index: 50,
    reusedPack: true,
    answerSummary: {
      version: 2,
      answered_count: 50,
      wrong_answers: [{ turn: 9, question_id: questions[8]!.id, choice_id: questions[8]!.options[1]!.id }],
    },
  };

  assert.equal(offlineQuizQuestion(payload).id, questions[0]!.id);
  const continued = recordOfflineQuizAnswer(payload, questions[0]!.correct_id);
  const result = offlineQuizResult(continued);
  assert.equal(result instanceof Array, false);
  if (result instanceof Array) return;
  assert.equal(result.answered_count, 51);
  assert.deepEqual(result.wrong_answers, [
    { turn: 9, question_id: questions[8]!.id, choice_id: questions[8]!.options[1]!.id },
  ]);
});
