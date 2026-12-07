import { gameCalendarDate, addCalendarDays } from '@/lib/game-time';
import { playerErrorMessage } from '@/lib/player-message';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArrowLeft, Clock3, Coins, Crown, Gift, Inbox, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import { PlayerAvatar, usePlayerAvatars } from '@/components/player-avatar';
import { leaderboardProfileHref } from '@/lib/leaderboard-profiles';
import {
  isWeeklyMinigame,
  loadMinigameWeekly,
  weeklyBoardInfo,
  weeklyBoardKey,
  weeklyBoardOptions,
  weeklyBoardHref,
  WEEKLY_MINIGAMES,
  type MinigameWeeklyState,
  type WeeklyMinigame,
} from '@/lib/minigame-weekly-db';
import './youknow-leaderboard.css';
import './minigame-leaderboard.css';

const POLL_MS = 30_000;
const n = (v: number) => Math.round(v).toLocaleString();
const score = (game: WeeklyMinigame, row: { score?: number; won_coins?: number; wins?: number }) =>
  row.score ?? (game === 'blackjack' ? row.won_coins ?? 0 : row.wins ?? 0);
const day = (iso: string) => gameCalendarDate(iso);
const range = (start: string, end?: string) => `${day(start)} – ${day(end ? new Date(new Date(end).getTime() - 1).toISOString() : addCalendarDays(start.slice(0, 10), 6))} Eastern`;
const reward = (r: { coins: number; mythics: number; blessed_crates?: number; unowned_cards?: number } | null | undefined) => {
  if (!r) return 'No prize';
  const parts = [`${n(r.coins)} coins`];
  if (r.mythics > 0) parts.push(`${r.mythics} Mythic${r.mythics === 1 ? '' : 's'}`);
  if (r.unowned_cards) parts.push(`${r.unowned_cards} random unowned card${r.unowned_cards === 1 ? '' : 's'}`);
  if (r.blessed_crates) parts.push(`${r.blessed_crates} Blessed Crate${r.blessed_crates === 1 ? '' : 's'}`);
  return parts.join(' + ');
};
function remaining(ms: number) {
  if (ms <= 0) return 'Closing now';
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  return d ? `${d}d ${h}h left` : h ? `${h}h ${m}m left` : `${m}m left`;
}

export function MinigameLeaderboardPage({ game }: { game: string }) {
  if (!isWeeklyMinigame(game)) return <div className="page-wrap"><h1>Leaderboard not found</h1><Link href="/minigames" className="btn">Back to minigames</Link></div>;
  const routeInfo = weeklyBoardInfo(game)!;
  return <WeeklyBoard key={`${routeInfo.baseGame}-${routeInfo.selection ?? 'default'}`} game={routeInfo.baseGame} routeSelection={game === routeInfo.baseGame ? undefined : routeInfo.selection} />;
}

function WeeklyBoard({ game, routeSelection }: { game: WeeklyMinigame; routeSelection?: string | null }) {
  const search = useSearch();
  const searchParams = new URLSearchParams(search);
  const options = weeklyBoardOptions(game);
  const requestedSelection = searchParams.get('difficulty') ?? routeSelection;
  const selectedDifficulty = options.find(option => option.value === requestedSelection)?.value ?? options[0]?.value;
  const boardKey = weeklyBoardKey(game, selectedDifficulty);
  const m = weeklyBoardInfo(boardKey)!;
  const [week, setWeek] = useState<string | undefined>(() => searchParams.get('week') || undefined);
  const [data, setData] = useState<MinigameWeeklyState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(Date.now());
  const generation = useRef(0);
  const inflight = useRef<number | null>(null);
  const avatars = usePlayerAvatars(data?.leaderboard.map(e => e.user_id) ?? [], data?.week_start, undefined,
    game === 'connect_four' ? undefined : game);
  const load = useCallback(async () => {
    const g = generation.current;
    if (inflight.current === g) return;
    inflight.current = g;
    try {
      const s = await loadMinigameWeekly(boardKey, week);
      if (g !== generation.current) return;
      setData(s); setError(''); setFetchedAt(Date.now()); setSkew(new Date(s.server_time).getTime() - Date.now());
    } catch (e) { if (g === generation.current) setError(playerErrorMessage(e, 'The minigame leaderboard could not be loaded.')); }
    finally { if (inflight.current === g) inflight.current = null; if (g === generation.current) setLoading(false); }
  }, [boardKey, week]);
  useEffect(() => {
    generation.current++; setData(null); setLoading(true); setError(''); void load();
    let timer: number | undefined;
    const stop = () => { if (timer !== undefined) { window.clearInterval(timer); timer = undefined; } };
    const start = () => { if (timer === undefined) timer = window.setInterval(() => void load(), POLL_MS); };
    const wake = () => { if (document.visibilityState === 'visible') { void load(); start(); } else stop(); };
    const focus = () => { if (document.visibilityState === 'visible') void load(); };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', wake); window.addEventListener('focus', focus);
    return () => { stop(); generation.current++; document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', focus); };
  }, [load]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  const own = data?.own, inTop = own?.position != null && own.position <= 100;
  const rewardsLocked = data?.weekly_rewards_active === false;
  const consolation = data?.consolation_prize;
  const registeredPlayers = data?.registered_players ?? 0;
  const rewardThreshold = data?.weekly_reward_threshold ?? 100;
  const stale = fetchedAt > 0 && now - fetchedAt > POLL_MS * 2;
  const standingsAge = data
    ? Math.max(0, now + skew - new Date(data.standings_updated_at || data.server_time).getTime())
    : 0;
  const timeToClose = data ? new Date(data.week_end).getTime() - now - skew : 0;
  const timeToSettlement = timeToClose + 60 * 60 * 1000;
  const reconciling = !!data && !data.settled && timeToClose <= 0;
  return <div className="page-wrap ykl mgl" data-testid={`page-weekly-${boardKey}`}>
    <div className="ykl-head"><Link href="/minigames" className="icon-btn" aria-label="Back to minigames"><ArrowLeft size={16} /></Link>
      <div className="row-main"><div className="eyebrow">{m.name} · weekly standings</div><h1>{m.metric}, <span>ranked.</span></h1><p className="subhead">{m.rule} Standings refresh hourly; completed games and rewards are recorded immediately.</p></div></div>
    <nav className="mgl-tabs" aria-label="Minigame weekly leaderboards">
      <Link href="/minigames/youknow-leaderboard" className="btn secondary">YouKnow</Link>
      {(Object.keys(WEEKLY_MINIGAMES) as WeeklyMinigame[]).map(g => <Link key={g} href={weeklyBoardHref(g)} className={`btn ${game === g ? '' : 'secondary'}`} aria-current={game === g ? 'page' : undefined} data-testid={`tab-weekly-${g}`}>{WEEKLY_MINIGAMES[g].name}</Link>)}
    </nav>
    {options.length > 0 && <nav className="mgl-tabs" aria-label={`${WEEKLY_MINIGAMES[game].name} difficulty leaderboards`}>
      {options.map(option => <Link key={option.value} href={weeklyBoardHref(game, option.value, week)} className={`btn ${selectedDifficulty === option.value ? '' : 'secondary'}`} aria-current={selectedDifficulty === option.value ? 'page' : undefined} data-testid={`tab-weekly-${game}-${option.value}`}>{option.label}</Link>)}
    </nav>}
    <div className="ykl-bar"><label className="field ykl-week"><span>Week</span><select className="select" value={week ?? ''} onChange={e => setWeek(e.target.value || undefined)} data-testid="select-minigame-week">
      <option value="">Current week</option>{data?.weeks.map(w => <option key={w.week_start} value={w.week_start}>{range(w.week_start)} · {w.settled ? 'settled' : 'open'}</option>)}
    </select></label>
      <div className={`ykl-fresh ${stale || error ? 'warn' : ''}`} role="status" aria-live="polite"><span className="ykl-dot" aria-hidden />
        {loading && !data ? 'Loading…' : error ? 'Refresh failed' : `${data?.settled ? 'Settled' : 'Hourly standings'} · refreshed ${Math.max(0, Math.floor(standingsAge / 1000))}s ago`}
        <button className="btn ghost ykl-refresh" onClick={() => void load()} aria-label="Refresh leaderboard" data-testid="button-minigame-weekly-refresh"><RefreshCw size={14} /></button></div>
    </div>
    {error && <div className="notice error" role="alert" data-testid="error-minigame-weekly">Leaderboard could not load: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}
    {loading && !data ? <div className="ykl-skel" aria-busy="true"><div className="loading-shimmer" /><div className="loading-shimmer" /></div> : data && <>
      <section className={`ykl-week-card ${data.settled ? 'settled' : 'open'}`}>
        <div><div className="eyebrow">{data.settled ? 'Settled week' : 'Open week'}</div><h2>{range(data.week_start, data.week_end)}</h2><p className="row-sub">Monday midnight Eastern through Sunday Eastern. Results reconcile for one hour before prizes are sent.</p></div>
        <div className="ykl-clock"><Clock3 size={16} />{data.settled ? rewardsLocked ? 'Rewards locked at settlement' : 'Prizes sent to Inbox' : reconciling ? `Reconciling · ${remaining(timeToSettlement)}` : remaining(timeToClose)}</div>
      </section>
      {rewardsLocked && <div className="notice" role="status" data-testid="notice-minigame-weekly-locked">
        Weekly placement rewards are locked at {n(registeredPlayers)}/{n(rewardThreshold)} registered players. If this board settles while locked, each player with a completed game on this board receives 2,000 coins in their Inbox.
      </div>}
      <section className="ykl-own" data-testid="panel-minigame-weekly-own">
        <div className="ykl-own-rank"><span className="eyebrow">Your place</span><strong data-testid="text-minigame-weekly-position">{own?.position != null ? `#${n(own.position)}` : '--'}</strong></div>
        <div className="ykl-own-stats"><div><span className="eyebrow">{m.metric}</span><b data-testid="text-minigame-weekly-score">{n(own ? score(game, own) : 0)}</b></div><div><span className="eyebrow">{rewardsLocked ? 'Consolation' : data.settled ? 'Prize' : 'Projected prize'}</span><b>{rewardsLocked ? '2,000 coins for completed play' : own?.position != null ? reward(own.reward) : 'No prize yet'}</b></div></div>
        <p className="row-sub ykl-own-note">{rewardsLocked
          ? data.settled ? consolation ? consolation.claimed ? 'Your 2,000-coin consolation reward has been claimed.' : 'Your 2,000-coin consolation reward is waiting in your Inbox.' : 'No completed game on this board was recorded for your account this week.' : 'If this board settles while rewards are locked, completed play earns a 2,000-coin consolation reward.'
          : own?.position == null ? m.archivedCombined ? 'This archive only shows weeks before results were separated by difficulty. New wins count on a difficulty board.' : `${m.verb} this week to appear on the board.` : own.position > 100 ? data.settled ? own.prize?.claimed ? 'Your outside-top-100 reward has been claimed.' : 'Your 5,000 Coins and random unowned card reward are waiting in your Inbox.' : `You are ${n(own.position - 100)} places outside the top 100. This is your projected reward if standings hold.` : data.settled ? own.prize?.claimed ? 'Your prize has been claimed.' : 'Your prize is waiting in your Inbox.' : 'Projected prize. Final only after the week closes and settles.'}
          {(rewardsLocked ? consolation : own?.prize) && <> <Link href="/inbox" className="text-link" data-testid="link-minigame-weekly-inbox">{(rewardsLocked ? consolation : own?.prize)?.claimed ? 'View in Inbox' : 'Claim in Inbox'}</Link></>}</p>
      </section>
      {data.leaderboard.length > 0 && <div className="ykl-podium">{data.leaderboard.slice(0, 3).map(e => { const a = avatars.get(e.user_id); return <Link href={leaderboardProfileHref(e.user_id, game as Parameters<typeof leaderboardProfileHref>[1], data.week_start)} key={e.user_id} className={`ykl-pod p${e.position} leaderboard-profile-link`} aria-label={`View ${e.username}'s profile`}><span className="ykl-pod-rank">{e.position === 1 ? <Crown size={18} /> : `#${e.position}`}</span><PlayerAvatar name={e.username} imageUrl={a?.avatar_url} borderKey={a?.avatar_border} hatKey={a?.avatar_hat} size={38} decorative previewable /><strong title={e.username}>{e.username}</strong><span className="mono">{n(score(game, e))} {m.metric.toLowerCase()}</span></Link>; })}</div>}
      {data.leaderboard.length === 0 ? <div className="empty-state" data-testid="empty-minigame-weekly"><div className="empty-mark"><Trophy size={23} /></div><h3>No {m.metric.toLowerCase()} yet</h3><p>{m.archivedCombined ? 'Older combined results are available when you choose a settled week.' : `${m.verb} to start this week’s standings.`}</p><Link href={m.playPath} className="btn">Play {WEEKLY_MINIGAMES[game].name}</Link></div> :
        <section className="panel ykl-table" data-testid="list-minigame-weekly"><div className="ykl-row ykl-th"><span>#</span><span>Player</span><span>{m.metric}</span><span>{data.settled ? 'Prize' : 'Projected prize'}</span></div>
          {data.leaderboard.map(e => { const a = avatars.get(e.user_id); return <div key={e.user_id} className={`ykl-row ${own?.position === e.position ? 'me' : ''} ${e.position <= 10 ? 'top' : ''}`} data-testid={`row-minigame-weekly-${e.position}`}>
            <span className="ykl-pos mono">{e.position}</span><Link href={leaderboardProfileHref(e.user_id, game as Parameters<typeof leaderboardProfileHref>[1], data.week_start)} className="ykl-name ykl-name-avatar leaderboard-profile-link" aria-label={`View ${e.username}'s profile`}><PlayerAvatar name={e.username} imageUrl={a?.avatar_url} borderKey={a?.avatar_border} hatKey={a?.avatar_hat} size={32} decorative previewable />{e.username}{own?.position === e.position && <em> (you)</em>}</Link><span className="mono">{n(score(game, e))}</span><span className="ykl-prize"><Coins size={12} />{n(e.reward.coins)} <Sparkles size={12} />{e.reward.mythics}{e.reward.blessed_crates ? ' + Blessed Crate' : ''}</span>
          </div>; })}
          {own?.position != null && !inTop && <div className="ykl-row me ykl-outside"><span className="ykl-pos mono">{n(own.position)}</span><span>You</span><span className="mono">{n(score(game, own))}</span><span className="row-sub">{reward(own.reward)}</span></div>}
        </section>}
      <section className="ykl-rules" data-testid="panel-minigame-weekly-prizes"><div className="eyebrow"><Gift size={13} /> {rewardsLocked ? 'Weekly reward lock' : 'Prize ladder · this board'}</div>
        {rewardsLocked ? <p className="row-sub">Placement prizes are locked below {n(rewardThreshold)} registered players. Completed games on this board—including losses and draws—earn 2,000 coins if the week settles while locked. The consolation gift is sent once to your <Link href="/inbox" className="text-link"><Inbox size={12} /> Inbox</Link> after settlement. {options.length > 0 ? 'Each difficulty has its own board.' : 'This minigame has its own weekly board.'}</p> : <>
          <ul className="ykl-ladder"><li><b>Rank 1</b><span>20,000 coins + 3 Mythics{game === 'animalquiz' ? ' + 1 Blessed Crate' : ''}</span></li><li><b>Ranks 2–10</b><span>19,000 down to 11,000 coins, decreasing by 1,000 per placement, + 3 Mythics{game === 'animalquiz' ? ' + 1 Blessed Crate' : ''}</span></li><li><b>Ranks 11–100</b><span>10,000 coins + 1 Mythic</span></li></ul>
          <p className="row-sub">Players with a recorded score outside the top 100 receive 5,000 coins and one random eligible card they do not own.</p>
          <p className="row-sub">{options.length > 0 ? 'Each difficulty has a separate top 100 and full prize pool. You can win and claim prizes on multiple boards.' : 'This minigame has its own top 100 and weekly prize pool. You can win and claim prizes on multiple boards.'} {game === 'blackjack' ? 'Equal coin totals are ordered by the earlier final winning payout, then a stable player identifier.' : game === 'animalquiz' ? 'Ties are broken by the earliest time the best streak was reached, then a stable player identifier.' : 'Ties are broken by the earliest time the final score was reached, then a stable player identifier.'}</p>
          <p className="row-sub">After Sunday ends in Eastern time, prizes are delivered once to your <Link href="/inbox" className="text-link"><Inbox size={12} /> Inbox</Link>. Top-100 Mythics are chosen uniformly from eligible Mythical animals when claimed ({n(data.mythic_pool_size)} eligible now). Players outside the top 100 receive a random active, non-exclusive animal card they do not own. If the required card pool is empty, the entire claim remains pending; coins are not partially claimed.</p>
        </>}
      </section>
    </>}
  </div>;
}
