import { Router } from 'express';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
import { advanceCheckers, completeOfflineCheckers, startCheckers, type Color, type Difficulty, type Position } from '../lib/checkers-engine';
type State = { game: null | { id: string; version: number; difficulty: Difficulty; color: Color; finished_at: string | null; position: Position }; duplicate: boolean };
const router = Router(), UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const jobs = new Map<string, { request: string; promise: Promise<unknown> }>();
const rates = new Map<string, { count: number; reset: number }>();
function uuid(x: unknown) {
  if (typeof x !== 'string' || !UUID.test(x)) throw new GameError('Invalid Checkers identifier');
  return x;
}
router.all('/beast/checkers/:action', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await miniUser(req.get('authorization') || '');
    const now = Date.now(), rate = rates.get(user);
    if (!rate || rate.reset <= now) rates.set(user, { count: 1, reset: now + 60000 });
    else if (++rate.count > 100) throw new GameError('Too many Checkers requests. Wait a moment.', 429);
    if (rates.size > 1000) for (const [k, r] of rates) if (r.reset < now) rates.delete(k);
    const action = String(req.params.action);
    if (req.method === 'GET' && action === 'state') {
      await jobs.get(user)?.promise.catch(() => undefined);
      res.json(await miniRpc('bf_checkers_state', { p_user: user })); return;
    }
    if (req.method !== 'POST') throw new GameError('Use POST for Checkers actions', 405);
    const body = req.body as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GameError('Invalid Checkers request');
    const request = uuid(body.request_id), pending = jobs.get(user);
    if (pending) {
      if (pending.request !== request) throw new GameError('Conflict: A move is being processed. Reconnect to restore it.');
      res.json(await pending.promise); return;
    }
    const work = async () => {
      if (action === 'start') {
        if (!['easy', 'normal', 'hard'].includes(String(body.difficulty)) || !['r', 'b'].includes(String(body.color))) throw new GameError('Choose a valid difficulty and side.');
        const existing = await miniRpc<State>('bf_checkers_state', { p_user: user });
        if (existing.game && !existing.game.finished_at) return existing;
        const position = startCheckers(body.difficulty as Difficulty, body.color as Color);
        return miniRpc('bf_checkers_start', { p_user: user, p_request: request, p_difficulty: body.difficulty, p_color: body.color, p_position: position });
      }
      if (action === 'offline-complete') {
        const id = uuid(body.game_id);
        const state = await miniRpc<State>('bf_checkers_state', { p_user: user, p_id: id, p_request: request });
        if (state.duplicate || state.game?.finished_at) return state;
        const game = state.game;
        if (!game) throw new GameError('No prepared Checkers game was found', 404);
        if (!Array.isArray(body.moves) || body.moves.length > 600 || body.moves.some((move) =>
          !move || typeof move !== 'object' || Array.isArray(move) ||
          ((move as Record<string, unknown>).color !== 'r' && (move as Record<string, unknown>).color !== 'b') ||
          !Array.isArray((move as Record<string, unknown>).path) ||
          ((move as Record<string, unknown>).path as unknown[]).length < 2 ||
          ((move as Record<string, unknown>).path as unknown[]).length > 13 ||
          ((move as Record<string, unknown>).path as unknown[]).some((square) => !Number.isInteger(square) || Number(square) < 0 || Number(square) > 63))) {
          throw new GameError('Invalid Checkers move history');
        }
        let position: Position;
        try {
          position = completeOfflineCheckers(
            game.position,
            body.moves as Position['moves'],
            game.difficulty,
            game.color,
            body.resign === true,
          );
        } catch (error) {
          throw new GameError(error instanceof Error ? error.message : 'Invalid Checkers game history');
        }
        return miniRpc('bf_checkers_commit', {
          p_user: user, p_id: id, p_request: request, p_version: game.version, p_position: position,
        });
      }
      if (action !== 'move' && action !== 'resign') throw new GameError('Unknown Checkers action', 404);
      const id = uuid(body.game_id);
      if (!Number.isInteger(body.version) || Number(body.version) < 1 || Number(body.version) >= 2147483647) throw new GameError('Invalid game version');
      const state = await miniRpc<State>('bf_checkers_state', { p_user: user, p_id: id, p_request: request });
      if (state.duplicate || state.game?.finished_at) return state;
      const g = state.game!;
      if (body.version !== g.version) throw new GameError('Conflict: Your saved game changed. Reconnect to restore it.');
      let position: Position;
      if (action === 'resign') position = { ...g.position, outcome: 'resigned', reason: 'You resigned. No rewards are earned.', legal_moves: [] };
      else {
        if (!Array.isArray(body.path) || body.path.length < 2 || body.path.length > 13 || body.path.some(n => !Number.isInteger(n) || n < 0 || n > 63)) throw new GameError('Select a valid move.');
        try { position = advanceCheckers(g.position, body.path, g.difficulty, g.color); }
        catch (e) { throw new GameError(e instanceof Error ? e.message : 'Invalid move'); }
      }
      return miniRpc('bf_checkers_commit', { p_user: user, p_id: id, p_request: request, p_version: g.version, p_position: position });
    };
    const promise = work(); jobs.set(user, { request, promise });
    try { res.json(await promise); } finally { if (jobs.get(user)?.promise === promise) jobs.delete(user); }
  } catch (e) {
    const conflict = e instanceof GameError && e.message.startsWith('Conflict:');
    if (!(e instanceof GameError)) req.log.warn({ message: e instanceof Error ? e.message : 'Unknown error' }, 'Checkers request failed');
    res.status(conflict ? 409 : e instanceof GameError ? e.status : 503).json({
      error: e instanceof GameError ? e.message.replace(/^Conflict: /, '') : 'Checkers is temporarily unavailable. Reconnect to restore your saved game.',
    });
  }
});
export default router;
