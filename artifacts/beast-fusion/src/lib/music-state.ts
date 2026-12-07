const listeners = new Set<() => void>();
function savedMusic() {
  try { return (localStorage.getItem('bf:game-music') ?? localStorage.getItem('bf:arena-music')) !== 'false'; }
  catch { return true; }
}
let enabled = savedMusic();
const volumeListeners = new Set<() => void>();
function savedVolume() {
  try {
    const saved = localStorage.getItem('bf:music-volume');
    const value = saved === null || saved.trim() === '' ? 1 : Number(saved);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  } catch { return 1; }
}
let volume = savedVolume();
/** Relative to the existing soundtrack mix, so new devices keep their current loudness. */
export const musicVolume = () => volume;
export function subscribeMusicVolume(listener: () => void) { volumeListeners.add(listener); return () => { volumeListeners.delete(listener); }; }
export function setMusicVolume(value: number) {
  if (!Number.isFinite(value)) return;
  volume = Math.min(1, Math.max(0, value));
  try { localStorage.setItem('bf:music-volume', String(volume)); } catch { /* In-memory preference remains usable. */ }
  volumeListeners.forEach(listener => listener());
}
export const musicEnabled = () => enabled;
export function subscribeMusic(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function setMusicEnabled(value: boolean) {
  enabled = value;
  try { localStorage.setItem('bf:game-music', String(value)); localStorage.setItem('bf:arena-music', String(value)); } catch { /* In-memory preference remains usable. */ }
  listeners.forEach(listener => listener());
}
const owners = new Set<symbol>(), ownerListeners = new Set<() => void>();
export const hasModeMusic = () => owners.size > 0;
export function subscribeModeMusic(listener: () => void) { ownerListeners.add(listener); return () => { ownerListeners.delete(listener); }; }
/** Each soundtrack-owning mode claims music while mounted, not merely by URL. */
export function claimModeMusic() {
  const key = Symbol('mode-music'); owners.add(key); ownerListeners.forEach(listener => listener());
  return () => { owners.delete(key); ownerListeners.forEach(listener => listener()); };
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  if (event.key === 'bf:music-volume' || event.key === null) {
    volume = savedVolume(); volumeListeners.forEach(listener => listener());
  }
  if (event.key === 'bf:game-music' || event.key === 'bf:arena-music' || event.key === null) {
    enabled = savedMusic(); listeners.forEach(listener => listener());
  }
});
