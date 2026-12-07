import type { BackgroundTarget, GameBackground } from './game-backgrounds-db';
function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** Stable cosmetic choice for a room or arena turn; independent of pool order. */
export function selectGameBackground(pool: GameBackground[], target: BackgroundTarget, matchId: string): GameBackground | null {
  const choices = pool.filter((b) => b.target === target);
  return choices.sort((a, b) => hash(`${matchId}:${b.id}`) - hash(`${matchId}:${a.id}`) || a.id.localeCompare(b.id))[0] ?? null;
}
