/** Pure helpers for the presentation-only coin count-up. */
export const COIN_TALLY_MS = 1700;
export const SLOT_TALLY_START_MS = 220;
export const SLOT_FIRST_LOCK_MS = 850;
export const SLOT_LOCK_STAGGER_MS = 430;
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
/** Whether a value should animate: positive safe integers only. */
export const shouldTally = (target: number) => Number.isSafeInteger(target) && target > 0;
/** Displayed value at elapsed ms. Monotonic, integer, never exceeds target, exact at end. */
export function tallyValueAt(target: number, elapsed: number, duration = COIN_TALLY_MS): number {
  if (!shouldTally(target)) return target;
  if (!Number.isFinite(duration) || !(duration > 0) || elapsed >= duration) return target;
  if (!(elapsed > 0)) return 0;
  return Math.min(target, Math.floor(target * easeOutCubic(elapsed / duration)));
}
/** Slot digits spin together, then stop right-to-left, one place at a time. */
export function slotDigitPhaseAt(elapsed: number, placeFromRight: number): 'idle' | 'rolling' | 'locked' {
  if (elapsed < SLOT_TALLY_START_MS) return 'idle';
  return elapsed < SLOT_FIRST_LOCK_MS + Math.max(0, placeFromRight) * SLOT_LOCK_STAGGER_MS ? 'rolling' : 'locked';
}
export function slotTallyDuration(target: number): number {
  if (!shouldTally(target)) return 0;
  return SLOT_FIRST_LOCK_MS + (String(target).length - 1) * SLOT_LOCK_STAGGER_MS;
}
/** Remember start times by receipt key so remounts (fullscreen portals, polling) never restart a tally. */
const starts = new Map<string, number>();
export function tallyStart(key: string, now: number): number {
  const s = starts.get(key);
  if (s != null) return s;
  if (starts.size >= 200) starts.delete(starts.keys().next().value!);
  starts.set(key, now);
  return now;
}
export function _resetTallyStarts() { starts.clear(); }
