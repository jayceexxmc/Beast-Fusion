/** Calendar time, not storage time. Keep timestamps absolute and durations elapsed. */
export const GAME_TIME_ZONE = 'America/New_York';
export const GAME_TIME_LABEL = 'Eastern';

export function gameDateKey(value: Date | string | number = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: GAME_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((p) => p.type === name)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Date-only keys are calendar dates, not UTC-midnight instants. */
export function gameCalendarDate(value: string | Date, options: Intl.DateTimeFormatOptions = {}) {
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', ...options, timeZone: GAME_TIME_ZONE }).format(date);
}

export function addCalendarDays(key: string, days: number) {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function nextEasternMonday(now = new Date()) {
  const today = gameDateKey(now), day = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addCalendarDays(today, (8 - day) % 7 || 7);
}
