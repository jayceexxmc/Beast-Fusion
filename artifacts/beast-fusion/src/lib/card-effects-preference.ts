const STORAGE_KEY = 'beast-fusion-card-effects';
const CHANGE_EVENT = 'beast-card-effects-change';

function applyPreference(enabled: boolean) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.cardEffects = enabled ? 'on' : 'off';
  }
}

export function initializeCardEffectsPreference() {
  let enabled = true;
  try { enabled = localStorage.getItem(STORAGE_KEY) !== 'off'; } catch { /* Keep the default when storage is unavailable. */ }
  applyPreference(enabled);
  // Retire the old device-local style selection without changing effects on/off.
  try { localStorage.removeItem('beast-fusion-new-rarity-effects'); } catch { /* Storage may be unavailable. */ }
  if (typeof document !== 'undefined') document.documentElement.removeAttribute('data-rarity-effects-style');
}

export function cardEffectsEnabled() {
  return typeof document === 'undefined' || document.documentElement.dataset.cardEffects !== 'off';
}

export function saveCardEffectsPreference(enabled: boolean) {
  applyPreference(enabled);
  try { localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off'); } catch { /* The session preference still works. */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeCardEffectsPreference(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    applyPreference(event.key !== STORAGE_KEY || event.newValue !== 'off');
    notify();
  };
  window.addEventListener(CHANGE_EVENT, notify);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, notify);
    window.removeEventListener('storage', onStorage);
  };
}
