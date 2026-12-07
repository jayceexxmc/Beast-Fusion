import { useCallback, useSyncExternalStore } from 'react';

export type YouKnowLayout = 'original' | 'avatar';
const KEY = 'bf.youknow.layout';
const EVT = 'bf-youknow-layout';

// In-memory fallback so the choice works even when storage is blocked or full.
let mem: YouKnowLayout | null = null;
const valid = (v: unknown): v is YouKnowLayout => v === 'avatar' || v === 'original';

function read(): YouKnowLayout {
  if (mem) return mem;
  try { const v = localStorage.getItem(KEY); if (valid(v)) return v; } catch { /* storage unavailable */ }
  return 'original';
}
function subscribe(cb: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null) { mem = null; cb(); } // storage cleared: back to default
    else if (e.key === KEY) { mem = valid(e.newValue) ? e.newValue : null; cb(); }
  };
  window.addEventListener(EVT, cb); window.addEventListener('storage', onStorage);
  return () => { window.removeEventListener(EVT, cb); window.removeEventListener('storage', onStorage); };
}

/** Device-local presentation preference only. Never touches game state. */
export function useYouKnowLayout(): [YouKnowLayout, (v: YouKnowLayout) => void] {
  const value = useSyncExternalStore(subscribe, read, () => 'original' as YouKnowLayout);
  const set = useCallback((v: YouKnowLayout) => {
    mem = v;
    try { localStorage.setItem(KEY, v); } catch { /* storage unavailable: keep in-memory choice */ }
    window.dispatchEvent(new Event(EVT));
  }, []);
  return [value, set];
}
