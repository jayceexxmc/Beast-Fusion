const STORAGE_KEY = 'bf-simple-mode-fast-reveal-v1';

export function readDefaultSimpleModeFastRevealPreference(saved: string | null) {
  return saved !== 'false';
}

export function readSimpleModeFastRevealPreference() {
  try {
    return typeof window === 'undefined'
      || readDefaultSimpleModeFastRevealPreference(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return true;
  }
}

export function setSimpleModeFastRevealPreference(enabled: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // Keep the current match toggle usable when browser storage is unavailable.
  }
}
