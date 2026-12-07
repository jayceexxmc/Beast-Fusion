import { requireDb } from './beast-db';
export type ModeRecord = { mode: string; played: number; wins: number; losses: number; draws: number };
export type MinigameRecords = {
  youknow: { played: number; wins: number; losses: number; draws: number; modes: ModeRecord[] };
  blackjack: { played: number; wins: number; losses: number; draws: number };
  chess: { played: number; wins: number; losses: number; draws: number; modes: ModeRecord[] };
  checkers?: { played: number; wins: number; losses: number; draws: number; modes: ModeRecord[] };
  beastdoku: { cleared: number; easiest?: number; easy: number; normal: number };
};
export async function minigameRecords(): Promise<MinigameRecords> {
  const { data, error } = await requireDb().auth.getSession();
  if (error || !data.session) throw new Error('Sign in to view your minigame records.');
  const response = await fetch(`${import.meta.env.BASE_URL}api/beast/minigame-records`, {
    headers: { Authorization: `Bearer ${data.session.access_token}` }, signal: AbortSignal.timeout(20000),
  });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) throw new Error(value?.error || 'Your minigame records could not be loaded. Retry when your connection returns.');
  return value as MinigameRecords;
}
