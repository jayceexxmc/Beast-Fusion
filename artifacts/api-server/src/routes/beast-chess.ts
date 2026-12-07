import { Router } from 'express';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
import { chessCompute } from '../lib/chess-service';
import { addChessCaptures, botWouldForfeit, describeChessPosition } from '../lib/chess-engine';
import type { Color, Difficulty, Position, MoveInput } from '../lib/chess-engine';
import { Chess } from 'chess.js';
type State = { game: null | { id: string; version: number; difficulty: Difficulty; color: Color; finished_at: string | null; position: Position }; duplicate: boolean };
const router = Router(), UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rates = new Map<string, { count: number; reset: number }>();
const jobs = new Map<string, { request: string; promise: Promise<unknown> }>();
function uuid(x: unknown): string {
  if (typeof x !== 'string' || !UUID.test(x)) throw new GameError('Invalid Chess identifier');
  return x;
}
router.all('/beast/chess/:action', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const user = await miniUser(req.get('authorization') || '');
    const now = Date.now(), rate = rates.get(user);
    if (!rate || rate.reset <= now) rates.set(user, { count: 1, reset: now + 60000 });
    else if (++rate.count > 100) throw new GameError('Too many Chess requests. Wait a moment.', 429);
    if (rates.size > 1000) for (const [key, entry] of rates) if (entry.reset < now) rates.delete(key);
    const action = String(req.params.action);
    if (req.method === 'GET' && action === 'state') {
      // Reconnect waits for any in-flight authoritative move, including a disconnected caller's bot response.
      const pending = jobs.get(user); if (pending) await pending.promise.catch(() => undefined);
      const state = await miniRpc<State>('bf_chess_state', { p_user: user });
      if (state.game) state.game.position = addChessCaptures(state.game.position);
      res.json(state); return;
    }
    if (req.method !== 'POST') throw new GameError('Use POST for Chess actions', 405);
    const body = req.body as Record<string, unknown>;
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new GameError('Invalid Chess request');
    const request = uuid(body.request_id);
    const pending = jobs.get(user);
    if (pending) {
      if (pending.request !== request) throw new GameError('Conflict: A Chess move is already being processed. Reconnect to restore your game.');
      res.json(await pending.promise); return;
    }
    const work = async () => {
      if (action === 'start') {
        if (body.difficulty !== 'easy' && body.difficulty !== 'normal' && body.difficulty !== 'hard') throw new GameError('Choose Easy, Normal or Hard');
        if (body.color !== 'w' && body.color !== 'b') throw new GameError('Choose White or Black');
        const existing = await miniRpc<State>('bf_chess_state', { p_user: user });
        if (existing.game && !existing.game.finished_at) return existing;
        const position = await chessCompute({ action: 'start', difficulty: body.difficulty, color: body.color });
        return miniRpc('bf_chess_start', { p_user: user, p_request: request, p_difficulty: body.difficulty, p_color: body.color, p_position: position });
      }
      if (action === 'offline-complete') {
        const id = uuid(body.game_id);
        const current = await miniRpc<State>('bf_chess_state', { p_user: user, p_id: id, p_request: request });
        if (current.duplicate || current.game?.finished_at) return current;
        const g = current.game;
        if (!g) throw new GameError('No prepared Chess game was found', 404);
        if (!Array.isArray(body.moves) || body.moves.length > 3000 || body.moves.some((move) => typeof move !== 'string' || move.length > 20)) {
          throw new GameError('Invalid Chess move history');
        }
        const moves = body.moves as string[];
        if (moves.length < g.position.moves.length ||
          g.position.moves.some((move, index) => moves[index] !== move)) {
          throw new GameError('This Chess history does not match the prepared game');
        }
        const chess = new Chess();
        let forfeited = false;
        for (let index = 0; index < moves.length; index += 1) {
          const san = moves[index]!;
          if (chess.isGameOver()) throw new GameError('The Chess history continues after the game ended');
          const mover = chess.turn();
          try { chess.move(san); } catch { throw new GameError('The Chess history contains an illegal move'); }
          if (mover === g.color && botWouldForfeit(chess, g.color)) {
            if (index !== moves.length - 1) throw new GameError('The Chess history continues after the bot resigned');
            forfeited = true;
          }
        }
        const resigned = body.resign === true;
        const position: Position = {
          ...describeChessPosition(chess, g.color, resigned),
          ...(forfeited && !resigned ? {
            outcome: 'win' as const,
            reason: 'The den bot resigned because it was materially behind.',
            legal_moves: [],
          } : {}),
        };
        if (position.outcome === 'playing') throw new GameError('Finish or resign the Chess game before syncing it');
        return miniRpc('bf_chess_commit', {
          p_user: user, p_id: id, p_request: request, p_version: g.version, p_position: position,
        });
      }
      if (action !== 'move' && action !== 'resign') throw new GameError('Unknown Chess action', 404);
      const id = uuid(body.game_id);
      if (!Number.isInteger(body.version) || (body.version as number) < 1 || (body.version as number) > 2147483647) throw new GameError('Invalid Chess version');
      const current = await miniRpc<State>('bf_chess_state', { p_user: user, p_id: id, p_request: request });
      if (current.duplicate || current.game?.finished_at) return current;
      const g = current.game!; if (body.version !== g.version) throw new GameError('Conflict: Your Chess game changed. Reconnect to restore it.');
      let move: MoveInput | undefined;
      if (action === 'move') {
        const m = body.move as Record<string, unknown>;
        if (!m || typeof m !== 'object' || typeof m.from !== 'string' || typeof m.to !== 'string' ||
          !/^[a-h][1-8]$/.test(m.from) || !/^[a-h][1-8]$/.test(m.to) ||
          (m.promotion != null && !['q','r','b','n'].includes(String(m.promotion)))) throw new GameError('Select a valid Chess move');
        move = { from: m.from, to: m.to, ...(m.promotion ? { promotion: String(m.promotion) } : {}) };
        const legal = g.position.legal_moves.some(x => x.from === move!.from && x.to === move!.to && (x.promotion || '') === (move!.promotion || ''));
        if (!legal) throw new GameError('That move is not legal. Select a highlighted square.');
      }
      const position = await chessCompute({ action, difficulty: g.difficulty, color: g.color, position: g.position, move });
      return miniRpc('bf_chess_commit', { p_user: user, p_id: id, p_request: request, p_version: g.version, p_position: position });
    };
    const promise = work(); jobs.set(user, { request, promise });
    try { res.json(await promise); } finally { if (jobs.get(user)?.promise === promise) jobs.delete(user); }
  } catch (error) {
    const conflict = error instanceof GameError && error.message.startsWith('Conflict:');
    if (!(error instanceof GameError)) req.log.warn({ message: error instanceof Error ? error.message : 'Unknown error' }, 'Chess request failed');
    res.status(conflict ? 409 : error instanceof GameError ? error.status : 503).json({
      error: error instanceof GameError ? error.message.replace(/^Conflict: /, '') : 'Chess is temporarily unavailable. Reconnect to restore your saved game.',
    });
  }
});
export default router;
