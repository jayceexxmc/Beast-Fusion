import { useEffect, useState } from 'react';

const STORAGE_KEY = 'bf-crate-booster-pack-v1';
const AUTO_REVEAL_STORAGE_KEY = 'bf-crate-auto-show-cards-v1';
const SUMMARY_TOP_STORAGE_KEY = 'bf-crate-summary-top-v1';
const SKIP_ALL_REVEALS_STORAGE_KEY = 'bf-crate-skip-all-reveals-v1';
const CHANGE_EVENT = 'bf-crate-booster-pack-preference-change';

export function readDefaultOnPreference(value: string | null) {
  return value !== 'false';
}

export function readDefaultBottomPreference(value: string | null) {
  return value === 'true';
}

export function readDefaultSkipAllPreference(value: string | null) {
  return value !== 'false';
}

export function readCratePackPreference() {
  try {
    return typeof window === 'undefined' || readDefaultOnPreference(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return true;
  }
}

export function readCrateAutoRevealPreference() {
  try {
    return typeof window === 'undefined' || readDefaultOnPreference(window.localStorage.getItem(AUTO_REVEAL_STORAGE_KEY));
  } catch {
    return true;
  }
}

export function setCratePackPreference(enabled: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // The event still keeps currently open app surfaces in sync.
  }
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: enabled }));
}

export function setCrateAutoRevealPreference(enabled: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_REVEAL_STORAGE_KEY, String(enabled));
  } catch {
    // Keep the preference for the current dialog even if storage is unavailable.
  }
}

export function readCrateSummaryAtTopPreference() {
  try {
    return typeof window !== 'undefined' && readDefaultBottomPreference(window.localStorage.getItem(SUMMARY_TOP_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function setCrateSummaryAtTopPreference(enabled: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SUMMARY_TOP_STORAGE_KEY, String(enabled));
  } catch {
    // The position still changes for the current opening if storage is unavailable.
  }
}

export function readCrateSkipAllRevealsPreference() {
  try {
    return typeof window === 'undefined' || readDefaultSkipAllPreference(window.localStorage.getItem(SKIP_ALL_REVEALS_STORAGE_KEY));
  } catch {
    return true;
  }
}

export function setCrateSkipAllRevealsPreference(enabled: boolean) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SKIP_ALL_REVEALS_STORAGE_KEY, String(enabled));
  } catch {
    // The current shop choice still works if browser storage is unavailable.
  }
}

export function useCratePackPreference() {
  const [enabled, setEnabled] = useState(readCratePackPreference);

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : undefined;
      setEnabled(typeof detail === 'boolean' ? detail : readCratePackPreference());
    };
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return enabled;
}

export function crateDisplayName(name: string, usePacks: boolean, hasCards: boolean) {
  if (!hasCards) return name;
  const suffix = usePacks ? 'Pack' : 'Crate';
  const base = name.trim().replace(/\s+(?:crate|pack)$/i, '').trim();
  return base ? `${base} ${suffix}` : name;
}
