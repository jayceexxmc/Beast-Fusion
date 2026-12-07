import { Router } from 'express';
import { GetBeastdokuStateQueryParams } from '@workspace/api-zod';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
import { generateSudoku, validBoard } from '../lib/beastdoku-engine';

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rates = new Map<string, { count: number; reset: number }>();
function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new GameError('Invalid puzzle identifier');
  return value;
}
router.all('/beast/beastdoku/:action', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await miniUser(req.get('authorization') || '');
    const action = String(req.params.action);
    const now = Date.now(), rate = rates.get(user);
    if (!rate || rate.reset <= now) rates.set(user, { count: 1, reset: now + 60_000 });
    else if (++rate.count > 100) throw new GameError('Too many puzzle requests. Wait a moment.', 429);
    if (rates.size > 1000) for (const [key, entry] of rates) if (entry.reset < now) rates.delete(key);
    if (req.method === 'GET' && action === 'state') {
      const parsed = GetBeastdokuStateQueryParams.safeParse(req.query);
      if (!parsed.success) throw new GameError('Choose Easiest, Normal or Hard.');
      const difficulty = parsed.data.difficulty;
      if (difficulty) {
        res.json(await miniRpc('bf_beastdoku_state_for_difficulty', {
          p_user: user, p_difficulty: difficulty,
        })); return;
      }
      res.json(await miniRpc('bf_beastdoku_state', { p_user: user })); return;
    }
    if (req.method !== 'POST') throw new GameError('Use POST for puzzle actions', 405);
    const body = req.body as Record<string, unknown>;
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new GameError('Invalid puzzle request');
    if (action === 'start') {
      if (body.difficulty !== 'easiest' && body.difficulty !== 'easy' && body.difficulty !== 'normal') throw new GameError('Choose Easiest, Easy or Normal');
      const request = uuid(body.request_id), replace = body.replace_id == null ? null : uuid(body.replace_id);
      const generated = generateSudoku(body.difficulty);
      res.json(await miniRpc('bf_beastdoku_start_for_difficulty', {
        p_user: user, p_request: request, p_difficulty: body.difficulty,
        p_givens: generated.givens, p_solution: generated.solution, p_replace: replace,
      })); return;
    }
    if (action === 'hint') {
      res.json(await miniRpc('bf_beastdoku_hint', {
        p_user: user, p_id: uuid(body.puzzle_id), p_request: uuid(body.request_id),
      })); return;
    }
    if (action !== 'save' && action !== 'complete') throw new GameError('Unknown puzzle action', 404);
    const id = uuid(body.puzzle_id);
    if (!Number.isInteger(body.version) || (body.version as number) < 1 || (body.version as number) > 2147483647) throw new GameError('Invalid puzzle version');
    if (!validBoard(body.board)) throw new GameError('Enter a valid 6×6 or 9×9 Sudoku grid');
    res.json(await miniRpc(action === 'save' ? 'bf_beastdoku_save' : 'bf_beastdoku_complete', {
      p_user: user, p_id: id, p_version: body.version, p_board: body.board,
    }));
  } catch (error) {
    const conflict = error instanceof GameError && error.message.startsWith('Conflict:');
    if (!(error instanceof GameError)) req.log.warn({ message: error instanceof Error ? error.message : 'Unknown error' }, 'Beastdoku request failed');
    res.status(conflict ? 409 : error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message.replace(/^Conflict: /, '') : 'Beastdoku is temporarily unavailable. Retry to restore your saved puzzle.',
    });
  }
});
export default router;
