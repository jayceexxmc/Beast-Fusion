const celebrated = new Set<string>();

/** Consume even muted events, so unmuting or retrying cannot replay a jackpot. */
export function claimFakimalJackpotCelebration(
  userId: string,
  requestId: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
) {
  const key = `beast-fusion:fakimal-celebrated:${userId}:${requestId}`;
  if (celebrated.has(key)) return false;
  try {
    const saved = storage === undefined ? window.sessionStorage : storage;
    if (saved?.getItem(key)) {
      celebrated.add(key);
      return false;
    }
    saved?.setItem(key, '1');
  } catch { /* In-memory deduplication still works when storage is unavailable. */ }
  celebrated.add(key);
  return true;
}
