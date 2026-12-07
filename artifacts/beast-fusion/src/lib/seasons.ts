export type AmericanSeason = 'winter' | 'spring' | 'summer' | 'fall';

const EASTERN_MONTH_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'numeric',
  timeZone: 'America/New_York',
});

/** U.S. meteorological seasons with one consistent Eastern-time boundary. */
export function getAmericanSeason(timestamp: number | Date = Date.now()): AmericanSeason {
  const month = Number(EASTERN_MONTH_FORMAT.format(timestamp));
  if (month === 12 || month <= 2) return 'winter';
  if (month <= 5) return 'spring';
  if (month <= 8) return 'summer';
  return 'fall';
}

export function seasonLabel(season: AmericanSeason): string {
  return season.charAt(0).toUpperCase() + season.slice(1);
}
