import { claimModeMusic } from './music-state';
import type { RaidMusicScope } from './arena-music';
import { useEffect } from 'react';

const owners = new Map<symbol, RaidMusicScope | null>();
const listeners = new Set<() => void>();
export const raidMusicActive = () => owners.size > 0;
export const activeRaidMusicScope = () => [...owners.values()].filter((scope): scope is RaidMusicScope => scope !== null).at(-1) ?? null;
export function useRaidBossMusic(kind: RaidMusicScope['kind'], id?: string) {
  useEffect(() => id ? claimRaidMusic({ kind, id }) : undefined, [kind, id]);
}
export function subscribeRaidMusic(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** Mounted raid navigation owns playback; its persistent player lives in the shell. */
export function claimRaidMusic(scope: RaidMusicScope | null = null) {
  const key = Symbol('raid-music');
  const release = claimModeMusic(); // Pause browsing before starting the raid track.
  owners.set(key, scope); listeners.forEach(listener => listener());
  return () => {
    if (!owners.delete(key)) return;
    listeners.forEach(listener => listener()); // Pause raid before browsing resumes.
    release();
  };
}
