import { requireDb } from './beast-db';
import type { CoinEvent } from './economy-db';

export type CoinHistoryFilter = 'earned' | 'spent' | 'all';
export type CoinCursor = Pick<CoinEvent, 'created_at' | 'id'>;
export const COIN_HISTORY_PAGE_SIZE = 25;
export const COIN_SOURCE_LABELS: Record<string, string> = {
  match: 'Battle Arena', level: 'Account level-up', hourly: 'Hourly stipend',
  daily: 'Daily stipend', crate: 'Crates', minigame: 'Minigame', care: 'Care Den',
  admin: 'Admin / system gift', paid_store: 'Paid Shop', bible: 'Bible Hub',
  market: 'Market Hub', trade: 'Trading Market', supporter: 'Supporter', raffle: 'Weekly raffle',
};
const humanize = (value: string) => value.replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
export function coinHistoryDescription(event: CoinEvent): string {
  const details = event.details ?? {};
  const pieces = [COIN_SOURCE_LABELS[event.kind] ?? humanize(event.kind)];
  for (const key of ['game', 'source', 'activity', 'outcome', 'reason']) {
    if (typeof details[key] === 'string' && details[key]) pieces.push(humanize((details[key] as string).slice(0, 180)));
  }
  if (typeof details.level === 'number') pieces.push(`Level ${details.level}`);
  return [...new Set(pieces)].join(' · ');
}
export async function loadCoinHistory(userId: string, filter: CoinHistoryFilter, cursor?: CoinCursor) {
  // SELECT is protected by the existing auth.uid() = user_id RLS policy.
  let query = requireDb().from('bf_coin_events')
    .select('id,kind,amount,created_at,details')
    .eq('user_id', userId).order('created_at', { ascending: false }).order('id', { ascending: false });
  if (filter === 'earned') query = query.gt('amount', 0);
  if (filter === 'spent') query = query.lt('amount', 0);
  if (cursor) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.id)
      || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(cursor.created_at)
      || !Number.isFinite(Date.parse(cursor.created_at)))
      throw new Error('Invalid history cursor. Refresh your coin history.');
    // Preserve PostgreSQL microseconds; Date.toISOString() truncates to milliseconds
    // and would skip entries when several rewards share the same timestamp.
    const time = cursor.created_at;
    query = query.or(`created_at.lt.${time},and(created_at.eq.${time},id.lt.${cursor.id})`);
  }
  const { data, error } = await query.limit(COIN_HISTORY_PAGE_SIZE + 1);
  if (error) throw error;
  return { events: (data as CoinEvent[]).slice(0, COIN_HISTORY_PAGE_SIZE), hasMore: data.length > COIN_HISTORY_PAGE_SIZE };
}
