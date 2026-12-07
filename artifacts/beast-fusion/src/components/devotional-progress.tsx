import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { DEVOTIONAL_PROGRESS_EVENT, devotionalProfile, devotionalProgress, devotionalSharing, type DevotionalProgressState } from '@/lib/devotionals-db';
import './devotionals.css';

export function DevotionalProgress({ userId, onRead }: { userId: string; onRead?: (id: string) => void }) {
  const [page, setPage] = useState(0), [state, setState] = useState<DevotionalProgressState | null>(null);
  const [busy, setBusy] = useState(false), [sharing, setSharing] = useState(false), [error, setError] = useState('');
  const generation = useRef(0);
  const load = useCallback(async () => {
    const request = ++generation.current; setBusy(true);
    try { const next = await devotionalProgress(page); if (request === generation.current) { setState(next); setError(''); } }
    catch (e) { if (request === generation.current) setError(playerErrorMessage(e, 'Could not load devotional history.')); }
    finally { if (request === generation.current) setBusy(false); }
  }, [page, userId]);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    window.addEventListener(DEVOTIONAL_PROGRESS_EVENT, refresh); document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 300_000);
    return () => { generation.current++; window.clearInterval(timer); window.removeEventListener(DEVOTIONAL_PROGRESS_EVENT, refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);
  async function share(enabled: boolean) {
    if (sharing) return; setSharing(true); setError('');
    try {
      const next = await devotionalSharing(enabled); setState(current => current ? { ...current, show_public: next.show_public } : current);
      window.dispatchEvent(new Event(DEVOTIONAL_PROGRESS_EVENT));
    } catch (e) { setError(playerErrorMessage(e, 'Could not change profile sharing.')); }
    finally { setSharing(false); }
  }
  return <section className="devotional-progress-card" data-testid="devotional-progress">
    <div className="devotional-toolbar"><h2>Devotionals read</h2>{!onRead && <Link className="btn secondary" href="/bible">Bible Hub</Link>}</div>
    {error && <div role="alert"><p>{error}</p><button className="btn secondary" onClick={() => void load()}>Retry history</button></div>}
    {!state ? <p role="status">{busy ? 'Loading your reading history…' : 'Reading history is unavailable.'}</p> : <>
      <p><strong className="devotional-count" data-testid="devotional-completed-count">{state.completed_count.toLocaleString()}</strong> completed</p>
      <p>Each new devotional: <strong>{state.next_reward.toLocaleString()} coins + {state.next_reward.toLocaleString()} account XP.</strong></p>
      <p className="devotional-privacy">Every different devotional pays a fixed 1,000 coins and 1,000 Account XP once. Rereads do not pay again. Generated devotionals count as distinct completions; admins receive the same reward for every generated devotional they complete. Their text is temporary and is not saved for rereading. These bonuses are separate from timed reading rewards.</p>
      <label className="devotional-sharing"><input type="checkbox" checked={state.show_public} disabled={sharing || busy}
        onChange={e => void share(e.target.checked)} data-testid="devotional-sharing" />Show my completed count on my public profile</label>
      <p className="devotional-privacy">Your detailed reading history stays private. Profile sharing is off unless you enable it.</p>
      <details><summary>View completed devotionals ({state.completed_count})</summary>
        {!state.entries.length ? <p>No completions yet. Read to the bottom of a published devotional to complete it.</p> : <ol className="devotional-history">
          {state.entries.map(entry => <li key={entry.devotional_id}><strong>{entry.title}</strong>
            <span>#{entry.ordinal} · {new Date(entry.completed_at).toLocaleDateString('en-US', { timeZone: 'America/New_York' })} Eastern · {entry.coins.toLocaleString()} coins + {entry.account_xp.toLocaleString()} XP</span>
            {onRead && entry.available && <button className="btn secondary" onClick={() => onRead(entry.devotional_id)}>Read again</button>}
          </li>)}
        </ol>}
        {state.completed_count > 20 && <div className="devotional-toolbar">
          <button className="btn secondary" disabled={page === 0 || busy} onClick={() => setPage(p => p - 1)}>Previous history</button>
          <span>Page {page + 1}</span><button className="btn secondary" disabled={(page + 1) * 20 >= state.completed_count || busy} onClick={() => setPage(p => p + 1)}>Next history</button>
        </div>}
      </details>
    </>}
  </section>;
}

export function DevotionalProfileCount({ profileId }: { profileId: string }) {
  const [count, setCount] = useState<number | null>(null), [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => { void devotionalProfile(profileId).then(next => {
      if (alive) { setCount(next.completed_count); setError(''); }
    }).catch(() => { if (alive) setError('Devotional count is temporarily unavailable.'); }); };
    load();
    const focus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', focus);
    const timer = window.setInterval(focus, 300_000);
    return () => { alive = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', focus); };
  }, [profileId, retry]);
  if (error) return <p role="status">{error} <button className="btn secondary" onClick={() => setRetry(n => n + 1)}>Retry</button></p>;
  return count === null ? null : <section className="devotional-progress-card" data-testid="profile-devotional-count">
    <h2>Devotionals read</h2><strong className="devotional-count">{count.toLocaleString()}</strong> completed
  </section>;
}
