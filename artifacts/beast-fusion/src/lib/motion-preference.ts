export type MotionPreference = 'full' | 'reduced';

const STORAGE_KEY = 'beast-fusion-motion-preference';

export function savedMotionPreference(): MotionPreference {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'reduced' ? 'reduced' : 'full';
  } catch {
    return 'full';
  }
}

export function applyMotionPreference(preference: MotionPreference) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.motionEffects = preference;
  }
}

export function initializeMotionPreference() {
  const preference = savedMotionPreference();
  applyMotionPreference(preference);
  return preference;
}

export function shouldReduceMotion() {
  return typeof document !== 'undefined'
    && document.documentElement.dataset.motionEffects === 'reduced';
}

export function saveMotionPreference(preference: MotionPreference) {
  applyMotionPreference(preference);
  try {
    localStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Keep the current-session preference if browser storage is unavailable.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('beast-motion-preference-change'));
  }
}

export function motionPreferenceStorageKey() {
  return STORAGE_KEY;
}
