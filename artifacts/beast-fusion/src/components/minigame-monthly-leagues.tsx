import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { Clock3, Inbox, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import { loadMonthlyMinigameLeagues, type MonthlyLeagueGame, type MonthlyLeagueState } from '@/lib/minigame-monthly-leagues-db';
import './minigame-monthly-leagues.css';

const LABEL: Record<MonthlyLeagueGame, string> = {
  youknow: 'YouKnow',
  blackjack: 'Blackjack',
  chess: 'Chess',
  checkers: 'Checkers',
  beastdoku: 'Beastdoku',
  connect_four: 'Connect Four',
  trophy_wars: 'Trophy Wars',
};
const fmt = (n: number) => Math.max(0, n).toLocaleString();
const monthName = (value: string) => new Date(`${value}T12:00:00Z`).toLocaleDateString(undefined, {
  month: 'long', year: 'numeric', timeZone: 'America/New_York',
});
const resetDate = (value: string) => new Date(value).toLocaleString(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'America/New_York',
});

export function MinigameMonthlyLeagues() {
  const [state, setState] = useState<MonthlyLeagueState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      setState(await loadMonthlyMinigameLeagues());
      setError('');
    } catch (e) {
      setError(playerErrorMessage(e, 'Monthly league details could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const start = () => {
      if (timer === undefined) timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    };
    const stop = () => {
      if (timer !== undefined) { window.clearInterval(timer); timer = undefined; }
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') { void load(); start(); } else stop();
    };
    void load();
    start();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', load);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  return <section className="mml-panel panel" data-testid="panel-monthly-minigame-leagues">
    <header className="mml-head">
      <div>
        <div className="eyebrow"><Trophy size={13} /> Separate monthly ranks</div>
        <h2>Minigame leagues</h2>
        <p className="row-sub">Each game has its own rank and earns a milestone reward every 20 wins (at 20, 40, 60, and 80). After Eternal, the variant, coin, and cosmetic reward repeats every 20 wins. Your rank and progress stay active through the final day of the month, then reset at midnight Eastern.</p>
      </div>
      {state && <span className="mml-reset"><Clock3 size={14} /> {monthName(state.month_start)} · resets {resetDate(state.month_end)} Eastern</span>}
    </header>
    {error && <div className="notice error mml-error" role="alert" data-testid="error-monthly-minigame-leagues">
      Monthly league progress is unavailable right now.
      <button type="button" className="text-link eco-linkbtn" onClick={() => { setLoading(true); void load(); }}>Retry</button>
    </div>}
    {loading && !state ? <div className="loading-shimmer mml-loading" aria-busy="true" /> : state && <>
      <div className="mml-grid">
        {state.games.map((track) => {
          const progress = track.wins % 20;
          return <article className="mml-track" key={track.game} data-testid={`monthly-league-${track.game}`}>
            <div className="mml-track-head">
              <div><div className="eyebrow">{LABEL[track.game]}</div><h3>{track.rank}</h3></div>
              <span className="mml-win-count">{fmt(track.wins)} wins</span>
            </div>
            <div className="mml-progress" role="progressbar" aria-label={`${LABEL[track.game]} progress to the next reward`} aria-valuemin={0} aria-valuemax={20} aria-valuenow={progress}>
              <span style={{ width: `${(progress / 20) * 100}%` }} />
            </div>
            <div className="mml-next">{fmt(track.wins_to_next)} wins to reward #{fmt(track.next_milestone)}</div>
            <div className="mml-reward"><Sparkles size={14} /><span>{track.next_reward}</span></div>
            {track.pending_rewards > 0 && <Link className="mml-pending" href="/inbox" data-testid={`link-monthly-league-inbox-${track.game}`}>
              <Inbox size={13} /> {fmt(track.pending_rewards)} reward{track.pending_rewards === 1 ? '' : 's'} in Inbox
            </Link>}
          </article>;
        })}
      </div>
      <div className="mml-ladder" aria-label="Monthly league rewards">
        <span><b>20</b> · Rare + 1 Mythic Crate</span>
        <span><b>40</b> · Epic + 2 Mythic Crates</span>
        <span><b>60</b> · Legendary + 3 Mythic Crates</span>
        <span><b>80</b> · Mythic + 4 Mythic Crates</span>
        <span><b>Every 20 after Eternal</b> · Variant + 1,000 coins + cosmetic</span>
      </div>
      <p className="mml-footnote">Milestone gifts arrive in your <Link href="/inbox" className="text-link">Inbox</Link>. Card duplicates are possible. If no eligible variant is available, the variant reward becomes a Variant Token.</p>
    </>}
    {!state && !loading && !error && <button type="button" className="btn secondary mml-refresh" onClick={() => { setLoading(true); void load(); }}><RefreshCw size={14} /> Refresh</button>}
  </section>;
}

type InlineLeagueContextValue = {
  state: MonthlyLeagueState | null;
  error: string;
  loading: boolean;
};
const InlineLeagueContext = createContext<InlineLeagueContextValue>({ state: null, error: '', loading: true });

export function MinigameMonthlyLeagueProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MonthlyLeagueState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      setState(await loadMonthlyMinigameLeagues());
      setError('');
    } catch (e) {
      setError(playerErrorMessage(e, 'Monthly league details could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let timer: number | undefined;
    const start = () => { if (timer === undefined) timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000); };
    const stop = () => { if (timer !== undefined) { window.clearInterval(timer); timer = undefined; } };
    const visibility = () => { if (document.visibilityState === 'visible') { void load(); start(); } else stop(); };
    void load();
    start();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('focus', load);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('focus', load);
    };
  }, [load]);
  return <InlineLeagueContext.Provider value={{ state, error, loading }}>{children}</InlineLeagueContext.Provider>;
}

export function MinigameMonthlyLeagueProgress({ game }: { game: MonthlyLeagueGame }) {
  const { state, error, loading } = useContext(InlineLeagueContext);
  const track = state?.games.find((item) => item.game === game);
  const label = LABEL[game];
  if (!track) return <span className="mml-inline" data-testid={`monthly-progress-${game}`} aria-live="polite">
    <span className="mml-inline-caption">{error ? 'Monthly progress unavailable' : loading ? 'Loading monthly progress…' : `${label} monthly progress`}</span>
    <span className="mml-inline-bar" role="progressbar" aria-label={`${label} monthly league progress`} aria-valuemin={0} aria-valuemax={20} aria-valuenow={0}><span style={{ width: 0 }} /></span>
  </span>;
  const progress = track.wins % 20;
  return <span className="mml-inline" data-testid={`monthly-progress-${game}`}>
    <span className="mml-inline-caption"><span>{track.rank} · {fmt(track.wins)} wins</span><span>{fmt(track.wins_to_next)} to next reward</span></span>
    <span className="mml-inline-bar" role="progressbar" aria-label={`${label} monthly league progress`} aria-valuemin={0} aria-valuemax={20} aria-valuenow={progress}><span style={{ width: `${(progress / 20) * 100}%` }} /></span>
  </span>;
}
