import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { ChevronDown, Clock3, Eye, EyeOff, Medal, Trophy } from 'lucide-react';
import { bibleLeaderboardOptIn, bibleLeaderboardState, type BibleLeaderboardState } from '@/lib/bible-db';
import './bible-hub-records.css';

type Placement = 'settings' | 'leaderboards';

function formatReadingTime(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remaining = minutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${remaining}m`;
  return `${minutes} min`;
}

function refreshedLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'not yet refreshed' : date.toLocaleString();
}

function Board({
  title,
  icon,
  entries,
  refreshedAt,
  renderValue,
  testId,
}: {
  title: string;
  icon: ReactNode;
  entries: { rank: number; username: string; value: number }[];
  refreshedAt: string;
  renderValue: (value: number) => string;
  testId: string;
}) {
  return <section className="bible-record-board" aria-label={title} data-testid={testId}>
    <div className="bible-record-board-title">{icon}<h3>{title}</h3></div>
    {entries.length ? <ol className="bible-record-list">
      {entries.map(entry => <li key={`${entry.rank}-${entry.username}`} data-testid={`${testId}-row-${entry.rank}`}>
        <span className="bible-record-rank">{entry.rank}</span>
        <span className="bible-record-name">{entry.username}</span>
        <strong>{renderValue(entry.value)}</strong>
      </li>)}
    </ol> : <p className="bible-progress-note">No opted-in reading records yet.</p>}
    <p className="bible-record-updated">Updated {refreshedLabel(refreshedAt)}</p>
  </section>;
}

export function BibleHubRecords({ placement }: { placement: Placement }) {
  const [records, setRecords] = useState<BibleLeaderboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRecords(await bibleLeaderboardState());
    } catch (e) {
      setError(playerErrorMessage(e, 'Bible Hub records could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const changeVisibility = async () => {
    if (!records || saving) return;
    const enabled = !records.personal.show_on_leaderboards;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await bibleLeaderboardOptIn(enabled);
      const fresh = await bibleLeaderboardState();
      setRecords(fresh);
      setNotice(enabled
        ? 'Opt-in saved. Your name may appear after the next 12-hour leaderboard refresh.'
        : 'Opt-out saved. Your name is removed from the displayed boards immediately.');
    } catch (e) {
      setError(playerErrorMessage(e, 'Your leaderboard privacy setting could not be saved.'));
    } finally {
      setSaving(false);
    }
  };

  const content = loading && !records ? <p className="bible-progress-note" role="status">Loading Bible Hub records…</p> : error && !records
      ? <div className="bible-status error" role="alert">{error}<button type="button" className="btn secondary" onClick={() => void load()} data-testid="button-retry-bible-records">Retry</button></div>
      : records && placement === 'settings' ? <>
        <div className="bible-record-metrics">
          <div><span>Current streak</span><strong data-testid="text-bible-current-streak">{records.personal.current_streak} days</strong></div>
          <div><span>Personal best</span><strong data-testid="text-bible-best-streak">{records.personal.best_streak} days</strong></div>
          <div><span>Recorded reading time</span><strong data-testid="text-bible-total-reading-time">{formatReadingTime(records.personal.reading_seconds)}</strong></div>
        </div>
        <p className="bible-progress-note">A streak day counts after one eligible minute in the Bible Hub. Reading time is tracked while a passage is loaded, the page is visible, and you remain active.</p>
        <p className="bible-progress-note">Previous completed 10-minute reward claims are included in recorded time. Older lifetime best streaks were not stored and cannot be recovered.</p>
        <div className="bible-record-privacy">
          <div><strong>Show my name on Bible Hub leaderboards</strong><span>Off by default. Only your username, best streak, and reading time are shared; no history or verses are shown.</span></div>
          <button type="button" className={`btn ${records.personal.show_on_leaderboards ? 'secondary' : 'ghost'}`}
            disabled={saving} aria-pressed={records.personal.show_on_leaderboards}
            onClick={() => void changeVisibility()} data-testid="button-bible-leaderboard-privacy">
            {records.personal.show_on_leaderboards ? <><EyeOff size={15} />{saving ? 'Saving…' : 'Keep private'}</> : <><Eye size={15} />{saving ? 'Saving…' : 'Opt in'}</>}
          </button>
        </div>
        {notice && <p className="bible-progress-note" role="status" data-testid="status-bible-leaderboard-privacy">{notice}</p>}
        {error && <p className="bible-status error" role="alert">{error}</p>}
      </> : records ? <>
        <p className="bible-progress-note">Non-rewarding Top 7 boards. Refreshes at most every 12 hours. Names appear only with player opt-in.</p>
        <div className="bible-record-boards">
          <Board title="Highest streak" icon={<Medal size={16} />} entries={records.leaderboards.best_streak.entries.map(entry => ({ ...entry, value: entry.days }))}
            refreshedAt={records.leaderboards.best_streak.updated_at} renderValue={value => `${value} days`} testId="list-bible-best-streak" />
          <Board title="Most reading time" icon={<Clock3 size={16} />} entries={records.leaderboards.reading_time.entries.map(entry => ({ ...entry, value: entry.seconds }))}
            refreshedAt={records.leaderboards.reading_time.updated_at} renderValue={formatReadingTime} testId="list-bible-reading-time" />
        </div>
        <p className="bible-progress-note">Reading time is server-tracked eligible time in this hub; activity checks discourage idling but cannot prove someone read the passage.</p>
      </> : null;

  if (placement === 'leaderboards') {
    return <details className="bible-card bible-hub-records is-leaderboards bible-record-disclosure"
      aria-label="Bible Hub leaderboards" data-testid="panel-bible-hub-records-leaderboards">
      <summary className="bible-record-disclosure-summary" data-testid="summary-bible-hub-leaderboards">
        <div className="bible-record-disclosure-heading">
          <Trophy size={18} />
          <h2>Reading leaderboards</h2>
          <span className="bible-record-disclosure-hint">Top 7 · non-rewarding · names shown by opt-in</span>
          <span className="bible-record-disclosure-instruction">Click for more information</span>
        </div>
        <ChevronDown className="bible-record-disclosure-chevron" size={18} aria-hidden="true" />
      </summary>
      <div className="bible-record-disclosure-content">{content}</div>
    </details>;
  }

  return <section className="bible-card bible-hub-records is-settings"
    aria-label="Bible Hub personal records" data-testid="panel-bible-hub-records-settings">
    <div className="bible-card-heading"><Medal size={18} /><h2>Bible Hub records</h2></div>
    {content}
  </section>;
}
