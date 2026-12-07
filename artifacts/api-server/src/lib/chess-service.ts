import { Worker } from 'node:worker_threads';
import { GameError } from './minigames-service';
import type { Position, Difficulty, Color, MoveInput } from './chess-engine';
type Job = { action: 'start' | 'move' | 'resign'; difficulty: Difficulty; color: Color; position?: Position; move?: MoveInput };
let running = 0;
const waiting: (() => void)[] = [];
export async function chessCompute(data: Job): Promise<Position> {
  if (running >= 2) {
    if (waiting.length >= 4) throw new GameError('Chess bots are busy. Please retry in a moment.', 429);
    await new Promise<void>(resolve => waiting.push(resolve));
  } else running++;
  try {
    return await new Promise<Position>((resolve, reject) => {
      const worker = new Worker(new URL('./chess-worker.mjs', import.meta.url), { workerData: data });
      let settled = false;
      const finish = (value?: Position, error?: Error) => {
        if (settled) return; settled = true; clearTimeout(timer);
        void worker.terminate(); if (error) reject(error); else resolve(value!);
      };
      const timer = setTimeout(() => finish(undefined, new GameError('The Chess bot timed out. Retry your move.', 503)), 6000);
      worker.once('message', result => finish(result.position, result.error ? new GameError(result.error) : undefined));
      worker.once('error', () => finish(undefined, new GameError('Chess engine could not start. Please retry.', 503)));
      worker.once('exit', () => { if (!settled) finish(undefined, new GameError('Chess engine stopped. Please retry.', 503)); });
    });
  } finally {
    const next = waiting.shift(); if (next) next(); else running--;
  }
}
