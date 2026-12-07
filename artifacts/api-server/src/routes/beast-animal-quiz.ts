import { Router } from 'express';
import { AnswerAnimalQuizBody, CompleteOfflineAnimalQuizBody, GetAnimalQuizStateResponse } from '@workspace/api-zod';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
import { isValidAnimalQuizBatchOffset } from '../lib/animal-quiz-question-batches';

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rates = new Map<string, { count: number; reset: number }>();

router.all('/beast/animal-quiz/:action', async (req, res): Promise<void> => {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await miniUser(req.get('authorization') || '');
    const action = String(req.params.action);
    const now = Date.now();
    const rate = rates.get(user);
    if (!rate || rate.reset <= now) rates.set(user, { count: 1, reset: now + 60_000 });
    else if (++rate.count > 120) throw new GameError('Too many quiz requests. Wait a moment.', 429);
    if (rates.size > 1000) for (const [key, entry] of rates) if (entry.reset < now) rates.delete(key);

    let rpc: string;
    let payload: Record<string, unknown> = { p_user: user };
    if (action === 'state' && req.method === 'GET') {
      rpc = 'bf_animal_quiz_state';
    } else {
      if (req.method !== 'POST') throw new GameError('Use POST for quiz actions', 405);
      switch (action) {
        case 'start': rpc = 'bf_animal_quiz_start'; break;
        case 'offline_prepare': rpc = 'bf_animal_quiz_offline_prepare'; break;
        case 'offline_extend': {
          const body = typeof req.body === 'object' && req.body !== null
            ? req.body as Record<string, unknown>
            : {};
          const sessionId = String(body.session_id ?? '');
          const questionCount = Number(body.question_count);
          if (!UUID.test(sessionId) || !isValidAnimalQuizBatchOffset(questionCount)) {
            throw new GameError('Send a valid saved question pack to load more animal questions');
          }
          rpc = 'bf_animal_quiz_offline_extend';
          payload = { p_user: user, p_session: sessionId, p_after_count: questionCount };
          break;
        }
        case 'offline_complete': {
          const parsed = CompleteOfflineAnimalQuizBody.safeParse(req.body);
          if (!parsed.success) throw new GameError('Send the prepared quiz session and its saved result');
          const body = parsed.data;
          rpc = 'bf_animal_quiz_offline_complete';
          payload = {
            p_user: user, p_session: body.session_id, p_request: body.request_id, p_answers: body.answers,
          };
          break;
        }
        case 'next': rpc = 'bf_animal_quiz_advance'; break;
        case 'pause': rpc = 'bf_animal_quiz_pause'; break;
        case 'resume': rpc = 'bf_animal_quiz_resume'; break;
        case 'leave': rpc = 'bf_animal_quiz_leave'; break;
        case 'answer': {
          const parsed = AnswerAnimalQuizBody.safeParse(req.body);
          if (!parsed.success) throw new GameError('Send a valid question and one of its displayed choices');
          if (!UUID.test(parsed.data.question_id) || (parsed.data.choice_id !== null && !UUID.test(parsed.data.choice_id))) {
            throw new GameError('Invalid quiz question or choice');
          }
          rpc = 'bf_animal_quiz_answer';
          payload = { p_user: user, p_question: parsed.data.question_id, p_choice: parsed.data.choice_id };
          break;
        }
        default: throw new GameError('Unknown Animal Art Quiz action', 404);
      }
    }
    const result = await miniRpc<unknown>(rpc, payload);
    if (action === 'offline_prepare' || action === 'offline_extend') { res.json(result); return; }
    res.json(GetAnimalQuizStateResponse.parse(result));
  } catch (error) {
    if (String(req.params.action) === 'offline_extend' && error instanceof GameError) {
      req.log.warn({
        status: error.status,
        stage: error.diagnostic?.rpc ? 'database_rpc' : 'request_validation',
        rpc: error.diagnostic?.rpc,
        code: error.diagnostic?.code,
      }, 'Animal Art Quiz question extension rejected');
    }
    if (!(error instanceof GameError)) req.log.warn(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      'Animal Art Quiz request failed',
    );
    res.status(error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message : 'The Animal Art Quiz is temporarily unavailable. Retry to restore your run.',
    });
  }
});

export default router;
