import { CalendarCheck2, RotateCw } from 'lucide-react';
import type { BibleHubVisitStreak } from '@/lib/bible-db';

export function BibleVisitStreak({ streak, loading, error, onRetry }: {
  streak: BibleHubVisitStreak | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const value = loading ? 'Updating…'
    : error ? 'Unavailable'
      : streak ? `${streak.current_streak} ${streak.current_streak === 1 ? 'day' : 'days'}`
        : '—';

  return <div className="bible-visit-streak" data-testid="bible-hub-visit-streak"
    aria-label="Bible Hub daily visit streak" aria-live="polite" title="Opening the Bible Hub counts once per Eastern calendar day">
    <CalendarCheck2 size={17} aria-hidden="true" />
    <span className="bible-visit-streak-copy">
      <strong>{value}</strong>
      <small>{error ? "Today's visit wasn't recorded" : 'Bible Hub visit streak'}</small>
    </span>
    {error && <button type="button" className="bible-visit-streak-retry" onClick={onRetry}
      aria-label="Retry recording today's Bible Hub visit" title={error}>
      <RotateCw size={14} aria-hidden="true" /> Retry
    </button>}
  </div>;
}
