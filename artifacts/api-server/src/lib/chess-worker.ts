import { parentPort, workerData } from 'node:worker_threads';
import { advanceChess, startChess } from './chess-engine';
try {
  const d = workerData;
  parentPort?.postMessage({ position: d.action === 'start' ? startChess(d.difficulty, d.color) :
    advanceChess(d.position, d.difficulty, d.color, d.move, d.action === 'resign') });
} catch (error) { parentPort?.postMessage({ error: error instanceof Error ? error.message : 'Chess engine failed' }); }
