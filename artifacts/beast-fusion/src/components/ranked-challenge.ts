import type { Challenge } from '@/lib/beast-db';
export function challengeLabel(c: Challenge, points = 1): string {
  const power = c.rank === 'Range' ? `Power ${c.powers?.join(', ')}` : `${c.rank} power`;
  return c.ranked ? `${power} +${points} · ${c.category === 'Fusion' ? 'Fusion' : 'Non-fusion'} +${points} · Mythic +${points}` : power;
}
