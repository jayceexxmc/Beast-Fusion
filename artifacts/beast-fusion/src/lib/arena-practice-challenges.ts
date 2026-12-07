import type { Challenge, ElementType } from './beast-db';
const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
/** Tutorial-only generation; rewarded matches get their schedule from SQL. */
export function practiceChallenges(ranked: boolean): Challenge[] {
  const schedule: Challenge[] = Array.from({ length: 6 }, () => {
    const elements = shuffle(ELEMENTS);
    const kind = Math.floor(Math.random() * 6);
    return { biome: elements[0], biomes: elements.slice(0, Math.random() < .5 ? 1 : 2), ranked,
      rank: kind === 0 ? 'Highest' : kind === 1 ? 'Lowest' : 'Range',
      ...(kind >= 2 ? { powers: shuffle(Array.from({ length: 11 }, (_, n) => n)).slice(0, 3).sort((a, b) => a - b) } : {}),
      ...(ranked ? { category: Math.random() < .5 ? 'Fusion' as const : 'Animal' as const } : {}) };
  });
  if (!schedule.some(c => c.rank === 'Range')) {
    Object.assign(schedule[Math.floor(Math.random() * 6)], {
      rank: 'Range', powers: shuffle(Array.from({ length: 11 }, (_, n) => n)).slice(0, 3).sort((a, b) => a - b),
    });
  }
  if (!schedule.some(c => c.biomes?.length === 2)) {
    const turn = schedule[Math.floor(Math.random() * 6)];
    turn.biomes = shuffle(ELEMENTS).slice(0, 2); turn.biome = turn.biomes[0];
  }
  return schedule;
}
