import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { gameSoundsEnabled, subscribeGameSounds, setGameSoundsEnabled, unlockGameAudio, playGameSound } from '@/lib/game-audio';
import { soundRevision, type SoundEvent } from '@/lib/game-sound-events';
import { musicEnabled, setMusicEnabled, subscribeMusic } from '@/lib/music-state';
export function useGameMusic() { return [useSyncExternalStore(subscribeMusic, musicEnabled, () => true), setMusicEnabled] as const; }
export function useGameSounds() { return useSyncExternalStore(subscribeGameSounds, gameSoundsEnabled, () => true); }
export function GameSoundToggle() {
  const enabled = useGameSounds(), [error, setError] = useState('');
  useEffect(() => {
    const unlock = () => { if (gameSoundsEnabled()) unlockGameAudio(); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  return <span className="game-audio-controls" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
    <button type="button" className="btn secondary" aria-pressed={enabled} title="Game sound effects, victory fanfares and losing themes. Saved on this device; music is separate." onClick={() => {
      if (!enabled && !unlockGameAudio()) { setError('Audio is unavailable in this browser.'); return; }
      setError(''); setGameSoundsEnabled(!enabled);
    }}>Sounds {enabled ? 'on' : 'off'}</button>
    {error && <small role="status">{error}</small>}
  </span>;
}
export function useSoundEvents<T>(key: string | undefined, snapshot: T | null | undefined, detect: (before: T, after: T) => SoundEvent[]) {
  const previous = useRef<{ key: string; value: T } | null>(null);
  const consumed = useRef(new Set<string>());
  useEffect(() => {
    if (!key || !snapshot) return;
    if (!previous.current || previous.current.key !== key) {
      previous.current = { key, value: snapshot }; consumed.current.clear(); return;
    }
    if (soundRevision(snapshot) < soundRevision(previous.current.value)) return;
    for (const event of detect(previous.current.value, snapshot)) {
      if (consumed.current.has(event.id)) continue;
      consumed.current.add(event.id); playGameSound(event.sound, event.delay);
    }
    previous.current.value = snapshot;
    if (consumed.current.size > 1000) consumed.current = new Set([...consumed.current].slice(-500));
  }, [key, snapshot, detect]);
}
function rememberedResults(storageKey: string): string[] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string').slice(-200) : [];
  } catch { return []; }
}
const resultSounds = {
  victory: { activeGames: new Set<string>(), sounded: new Set(rememberedResults('bf:sounded-victories')), storageKey: 'bf:sounded-victories' },
  defeat: { activeGames: new Set<string>(), sounded: new Set(rememberedResults('bf:sounded-defeats')), storageKey: 'bf:sounded-defeats' },
};
/** Sound actual transitions, not historical results opened after a reload. */
function useGameResult(sound: 'victory' | 'defeat', key: string | undefined, finished: boolean, active: boolean) {
  useEffect(() => {
    if (!key) return;
    const { activeGames, sounded, storageKey } = resultSounds[sound];
    if (active && !finished) {
      activeGames.add(key);
      if (activeGames.size > 500) activeGames.delete(activeGames.values().next().value!);
    }
    if (!finished || !activeGames.has(key) || sounded.has(key)) return;
    activeGames.delete(key); sounded.add(key); playGameSound(sound, .3);
    if (sounded.size > 200) sounded.delete(sounded.values().next().value!);
    try { sessionStorage.setItem(storageKey, JSON.stringify([...sounded])); } catch { /* In-memory deduplication remains active. */ }
  }, [sound, key, finished, active]);
}
export function useGameVictory(key: string | undefined, won: boolean, active: boolean) {
  useGameResult('victory', key, won, active);
}
export function useGameDefeat(key: string | undefined, lost: boolean, active: boolean) {
  useGameResult('defeat', key, lost, active);
}
