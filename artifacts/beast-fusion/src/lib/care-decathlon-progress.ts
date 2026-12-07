import type { CareDecathlonEvent, CareDecathlonRacer } from './care-db';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function decathlonExpiryRefreshKey(
  event: Pick<CareDecathlonEvent, 'id' | 'status' | 'ends_at'>,
  nowMs: number,
): string | null {
  if (event.status !== 'running') return null;
  const endMs = Date.parse(event.ends_at);
  if (!Number.isFinite(endMs) || endMs > nowMs) return null;
  return `${event.id}:${event.ends_at}`;
}

/**
 * Interpolates a racer along the one-hour course using the event clock.
 * Current standings create a small lead/lag while all racers reach the finish
 * when the timer expires. Finished events retain their server-set placements.
 */
export function decathlonRacerProgress(
  event: Pick<CareDecathlonEvent, 'status' | 'starts_at' | 'ends_at'>,
  racer: Pick<CareDecathlonRacer, 'place' | 'progress_pct'>,
  index: number,
  racerCount: number,
  nowMs: number,
): number {
  const storedProgress = Number.isFinite(racer.progress_pct)
    ? clamp(racer.progress_pct, 0, 100)
    : 0;
  if (event.status !== 'running') return storedProgress;

  const startMs = Date.parse(event.starts_at);
  const endMs = Date.parse(event.ends_at);
  const durationMs = endMs - startMs;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || durationMs <= 0) {
    return storedProgress;
  }

  const elapsed = clamp((nowMs - startMs) / durationMs, 0, 1);
  const count = Math.max(1, Math.floor(racerCount));
  if (count === 1) return elapsed * 100;

  const fallbackPlace = index + 1;
  const place = clamp(
    Number.isFinite(racer.place) ? racer.place ?? fallbackPlace : fallbackPlace,
    1,
    count,
  );
  const rankPosition = (((count + 1) / 2) - place) / ((count - 1) / 2);
  const placementGap = 4 * Math.sin(Math.PI * elapsed);
  return clamp(elapsed * 100 + rankPosition * placementGap, 0, 100);
}
