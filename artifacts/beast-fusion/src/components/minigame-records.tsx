import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { RefreshCw } from 'lucide-react';
import { minigameRecords, type MinigameRecords, type ModeRecord } from '../lib/minigame-records';
import './minigame-records.css';

const modeOf = (modes: ModeRecord[], m: string) => modes.find((x) => x.mode === m);

function Modes({ game, modes, keys }: { game: string; modes: ModeRecord[]; keys: [string, string][] }) {
  return <ul className="mgr-modes">
    {keys.map(([k, label]) => {
      const r = modeOf(modes, k);
      return <li key={k}><span>{label}</span>
        <b data-testid={`text-minigame-wins-${game}-${k}`}>{r?.wins ?? 0}</b>
        <small>of {r?.played ?? 0}</small></li>;
    })}
  </ul>;
}

export function MinigameRecordsPanel() {
  const [data, setData] = useState<MinigameRecords | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    setLoading(true); setErr('');
    try { const v = await minigameRecords(); if (n === seq.current) setData(v); }
    catch (e) { if (n === seq.current) setErr(playerErrorMessage(e, 'Your minigame records could not be loaded.')); }
    finally { if (n === seq.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return <section className="mgr" data-testid="panel-minigame-records" aria-label="Lifetime minigame records" aria-busy={loading}>
    <header className="mgr-head">
      <div><div className="eyebrow">Lifetime ledger</div><h2>Your wins, game by game</h2></div>
      <button className="btn secondary mgr-refresh" onClick={() => void load()} disabled={loading} data-testid="button-minigame-records-refresh">
        <RefreshCw size={14} className={loading ? 'mgr-spin' : ''} />{loading ? 'Loading' : 'Refresh'}
      </button>
    </header>
    {err && <div className="notice error mgr-err" role="alert">{err}
      <button className="btn secondary" onClick={() => void load()} disabled={loading}>Retry</button></div>}
    {!data && loading && <div className="mgr-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="mgr-card mgr-skel" />)}</div>}
    {data && <div className={`mgr-grid ${loading ? 'stale' : ''}`}>
      <article className="mgr-card c-yk">
        <div className="mgr-label">YouKnow</div>
        <div className="mgr-big"><b data-testid="text-minigame-wins-youknow">{data.youknow.wins}</b><span>wins</span></div>
        <p className="mgr-line">{data.youknow.played} played · {data.youknow.losses} lost{data.youknow.draws ? ` · ${data.youknow.draws} drawn` : ''}</p>
        <Modes game="youknow" modes={data.youknow.modes} keys={[['solo', 'Solo'], ['teams', 'Teams'], ['royale', 'Royale']]} />
      </article>
      <article className="mgr-card c-bj">
        <div className="mgr-label">Blackjack</div>
        <div className="mgr-big"><b data-testid="text-minigame-wins-blackjack">{data.blackjack.wins}</b><span>wins</span></div>
        <p className="mgr-line">{data.blackjack.played} hands · {data.blackjack.losses} lost · {data.blackjack.draws} pushed</p>
      </article>
      <article className="mgr-card c-ch">
        <div className="mgr-label">Chess</div>
        <div className="mgr-big"><b data-testid="text-minigame-wins-chess">{data.chess.wins}</b><span>wins</span></div>
        <p className="mgr-line">{data.chess.played} played · {data.chess.losses} lost · {data.chess.draws} drawn</p>
        <Modes game="chess" modes={data.chess.modes} keys={[['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]} />
      </article>
      {data.checkers && <article className="mgr-card c-ck">
        <div className="mgr-label">Checkers</div>
        <div className="mgr-big"><b data-testid="text-minigame-wins-checkers">{data.checkers.wins}</b><span>wins</span></div>
        <p className="mgr-line">{data.checkers.played} played · {data.checkers.losses} lost · {data.checkers.draws} drawn</p>
        <Modes game="checkers" modes={data.checkers.modes} keys={[['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]} />
      </article>}
      <article className="mgr-card c-bd">
        <div className="mgr-label">Beastdoku</div>
        <div className="mgr-big"><b>{data.beastdoku.cleared}</b><span>levels cleared</span></div>
        <p className="mgr-line">Solo puzzles, counted as clears</p>
        <ul className={`mgr-modes ${data.beastdoku.easiest === undefined ? 'two' : ''}`}>
          {data.beastdoku.easiest !== undefined && <li><span>Easy</span><b data-testid="text-minigame-cleared-beastdoku-easiest">{data.beastdoku.easiest}</b><small>cleared</small></li>}
          <li><span>Normal</span><b data-testid="text-minigame-cleared-beastdoku-easy">{data.beastdoku.easy}</b><small>cleared</small></li>
          <li><span>Hard</span><b data-testid="text-minigame-cleared-beastdoku-normal">{data.beastdoku.normal}</b><small>cleared</small></li>
        </ul>
      </article>
    </div>}
  </section>;
}
