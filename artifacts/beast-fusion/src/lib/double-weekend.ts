const GAME_TIME_ZONE = 'America/New_York';

export function isDoubleWeekendActive(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: GAME_TIME_ZONE,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  const weekday = value('weekday');
  const hour = Number(value('hour'));
  return weekday === 'Sat' || weekday === 'Sun' || (weekday === 'Fri' && hour >= 15);
}
