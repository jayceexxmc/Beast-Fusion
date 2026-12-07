import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { coinHistoryDescription, loadCoinHistory, type CoinHistoryFilter } from '@/lib/coin-history';
import type { CoinEvent } from '@/lib/economy-db';
import { playerErrorMessage } from '@/lib/player-message';
import './coin-history.css';

export function CoinHistory({ userId, refreshToken }: { userId: string; refreshToken?: string }) {
  const [filter, setFilter] = useState<CoinHistoryFilter>('earned');
  const [rows, setRows] = useState<CoinEvent[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(0);
  const rowsRef = useRef(rows); rowsRef.current = rows;
  const fetchPage = async (append = false) => {
    const generation = ++request.current;
    const current = rowsRef.current;
    setBusy(true); setError('');
    try {
      const page = await loadCoinHistory(userId, filter, append ? current.at(-1) : undefined);
      if (generation !== request.current) return;
      setRows(old => append ? [...old, ...page.events.filter(row => !old.some(item => item.id === row.id))] : page.events);
      setMore(page.hasMore);
    } catch (cause) {
      if (generation === request.current) setError(playerErrorMessage(cause, 'Coin history could not be loaded.'));
    } finally { if (generation === request.current) setBusy(false); }
  };
  useEffect(() => {
    setRows([]); rowsRef.current = []; setMore(false);
    void fetchPage();
    return () => { ++request.current; };
    // Reload only on a source/filter/account change, not after each page append.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, userId, refreshToken]);
  return <section className="panel coin-history" id="coin-history" aria-labelledby="coin-history-title" data-testid="section-coin-history">
    <div className="section-head" style={{ marginTop: 0 }}>
      <h2 id="coin-history-title">Coin history</h2>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => void fetchPage()} data-testid="button-coin-history-refresh"><RefreshCw size={15} />Refresh</button>
    </div>
    <p className="row-sub">See where your coins came from and how much each reward paid. This is your own recorded history, newest first.</p>
    <div className="coin-history-filters" aria-label="Coin history filters">
      {(['earned', 'spent', 'all'] as const).map(value => <button key={value} type="button" className={`btn ${filter === value ? '' : 'secondary'}`}
        aria-pressed={filter === value} onClick={() => setFilter(value)} data-testid={`button-coin-history-${value}`}>{value === 'earned' ? 'Coins earned' : value === 'spent' ? 'Coins spent' : 'All activity'}</button>)}
    </div>
    {error && <div className="notice error" role="alert">{error} <button type="button" className="text-link" disabled={busy} onClick={() => void fetchPage(rows.length > 0 && more)} data-testid="button-coin-history-retry">Retry</button></div>}
    <div aria-busy={busy} aria-live="polite">
      {rows.map(row => <div className="eco-row" key={row.id} data-testid={`row-coin-history-${row.id}`}>
        <span className={`eco-amt ${row.amount < 0 ? 'neg' : ''}`}>{row.amount > 0 ? '+' : ''}{row.amount.toLocaleString()}</span>
        <div className="row-main"><div className="row-title">{coinHistoryDescription(row)}</div>
          <time className="row-sub" dateTime={row.created_at}>{new Date(row.created_at).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })} Eastern</time></div>
      </div>)}
      {busy && <p className="row-sub" role="status">Loading coin history…</p>}
      {!busy && !error && rows.length === 0 && <p className="row-sub" data-testid="text-coin-history-empty">No recorded {filter === 'earned' ? 'coin rewards' : filter === 'spent' ? 'coin spending' : 'coin changes'} yet.</p>}
    </div>
    {more && <button type="button" className="btn secondary" disabled={busy} onClick={() => void fetchPage(true)} data-testid="button-coin-history-more">Load older entries</button>}
    <p className="row-sub">Only recorded transactions appear here. Previously unrecorded rewards cannot be reconstructed from your balance.</p>
  </section>;
}
