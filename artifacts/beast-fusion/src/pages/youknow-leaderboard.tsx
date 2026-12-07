import { gameCalendarDate, addCalendarDays } from '@/lib/game-time';
import { playerErrorMessage } from '@/lib/player-message';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearch } from 'wouter';
import { ArrowLeft, Clock3, Coins, Crown, Gift, Inbox as InboxIcon, RefreshCw, Sparkles, Trophy, User } from 'lucide-react';
import { loadYouKnowWeekly, type YouKnowWeeklyReward, type YouKnowWeeklyState } from '@/lib/youknow-weekly-db';
import { PlayerAvatar, usePlayerAvatars } from '@/components/player-avatar';
import { leaderboardProfileHref } from '@/lib/leaderboard-profiles';
import './youknow-leaderboard.css';

const POLL_MS = 30_000;
const errText = playerErrorMessage;
const n = (v: number) => Math.round(v).toLocaleString();
const dayFmt = (iso: string) => gameCalendarDate(iso);
const rangeLabel = (start: string, end?: string) => {
  const endDate = end ? new Date(new Date(end).getTime() - 1).toISOString() : addCalendarDays(start.slice(0, 10), 6);
  return `${dayFmt(start)} – ${dayFmt(endDate)} Eastern`;
};
const rewardText = (r: YouKnowWeeklyReward | null | undefined) => r ? `${n(r.coins)} coins + ${r.mythics} Mythic${r.mythics === 1 ? '' : 's'}` : 'No prize';
function countdown(ms: number) {
  if (ms <= 0) return 'closing now';
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}
function ago(ms: number) { const s = Math.max(0, Math.floor(ms / 1000)); return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`; }

export function YouKnowLeaderboardPage() {
  const search = useSearch();
  const [week, setWeek] = useState<string | undefined>(() => new URLSearchParams(search).get('week') || undefined);
  const [data, setData] = useState<YouKnowWeeklyState | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(Date.now());
  const inflight = useRef(false);
  const gen = useRef(0);
  const avatarDirectory = usePlayerAvatars(data?.leaderboard.map((entry) => entry.user_id) ?? [], data?.week_start, undefined, 'youknow');

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    const g = gen.current;
    try {
      const s = await loadYouKnowWeekly(week);
      if (g !== gen.current) return;
      setData(s); setError(''); setFetchedAt(Date.now());
      setSkew(new Date(s.server_time).getTime() - Date.now());
    } catch (e) { if (g === gen.current) setError(errText(e)); }
    finally { inflight.current = false; if (g === gen.current) setLoading(false); }
  }, [week]);

  useEffect(() => {
    gen.current += 1; inflight.current = false; setLoading(true);
    void load();
    let timer: number | undefined;
    const start = () => { if (timer == null) timer = window.setInterval(() => void load(), POLL_MS); };
    const stop = () => { if (timer != null) { window.clearInterval(timer); timer = undefined; } };
    const vis = () => { if (document.visibilityState === 'visible') { void load(); start(); } else stop(); };
    const focus = () => { if (document.visibilityState === 'visible') void load(); };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', focus);
    return () => { stop(); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', focus); gen.current += 1; };
  }, [load]);

  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);

  const weeks = useMemo(() => data?.weeks ?? [], [data?.weeks]);
  const isCurrent = !!data && !data.settled && (!week || week === data.week_start);
  const own = data?.own;
  const ownInTop = own?.position != null && own.position <= 100;
  const rewardsLocked = data?.weekly_rewards_active === false;
  const consolation = data?.consolation_prize;
  const registeredPlayers = data?.registered_players ?? 0;
  const rewardThreshold = data?.weekly_reward_threshold ?? 100;
  const remaining = data ? new Date(data.week_end).getTime() - (now + skew) : 0;
  const settlementRemaining = data ? new Date(data.week_end).getTime() + 60 * 60 * 1000 - (now + skew) : 0;
  const reconciling = !!data && !data.settled && remaining <= 0;
  const stale = fetchedAt > 0 && now - fetchedAt > POLL_MS * 2;
  const standingsAge = data
    ? Math.max(0, now + skew - new Date(data.standings_updated_at || data.server_time).getTime())
    : 0;
  const top3 = data?.leaderboard.slice(0, 3) ?? [];

  return <div className="page-wrap ykl" data-testid="page-youknow-leaderboard">
    <div className="ykl-head">
      <Link href="/minigames" className="icon-btn" aria-label="Back to minigames"><ArrowLeft size={16} /></Link>
      <div className="row-main"><div className="eyebrow">YouKnow · weekly standings</div><h1>Coins won, <span>ranked.</span></h1>
        <p className="subhead">Every winning YouKnow payout this week counts, with your stakes multiplier included. Standings refresh hourly; completed games and their rewards are recorded immediately.</p></div>
    </div>

    <div className="ykl-bar">
      <label className="field ykl-week"><span>Week</span>
        <select className="select" value={week ?? ''} onChange={(e) => setWeek(e.target.value || undefined)} data-testid="select-youknow-week">
          <option value="">Current week</option>
          {weeks.map((w) => <option key={w.week_start} value={w.week_start}>{rangeLabel(w.week_start)}{w.settled ? ' · settled' : ' · open'}</option>)}
        </select>
      </label>
      <div className={`ykl-fresh ${stale || error ? 'warn' : ''}`} role="status" aria-live="polite" data-testid="text-youknow-freshness">
        <span className="ykl-dot" aria-hidden />
        {loading && !data ? 'Loading…' : error ? 'Refresh failed' : isCurrent ? `Hourly standings · refreshed ${ago(standingsAge)}` : `Standings refreshed ${ago(standingsAge)}`}
        <button className="btn ghost ykl-refresh" onClick={() => void load()} aria-label="Refresh leaderboard" data-testid="button-youknow-refresh"><RefreshCw size={14} /></button>
      </div>
    </div>

    {error && <div className="notice error" role="alert" data-testid="error-youknow-weekly">Leaderboard could not load: {error} <button className="text-link eco-linkbtn" onClick={() => void load()}>Retry</button></div>}

    {loading && !data ? <div className="ykl-skel" aria-busy="true"><div className="loading-shimmer" /><div className="loading-shimmer" /><div className="loading-shimmer" /></div> : data && <>
      <section className={`ykl-week-card ${data.settled ? 'settled' : 'open'}`} data-testid="panel-youknow-week">
        <div><div className="eyebrow">{data.settled ? 'Settled week' : 'Open week'}</div>
          <h2>{rangeLabel(data.week_start, data.week_end)}</h2>
          <p className="row-sub">Weeks run Monday midnight Eastern to the end of Sunday Eastern. Results reconcile for one hour before weekly prizes are sent.</p></div>
         <div className="ykl-clock"><Clock3 size={16} />{data.settled ? rewardsLocked ? 'Rewards locked at settlement' : 'Prizes sent to Inbox' : reconciling ? `Reconciling · ${countdown(settlementRemaining)}` : countdown(remaining)}</div>
      </section>
      {rewardsLocked && <div className="notice" role="status" data-testid="notice-youknow-weekly-locked">
        Weekly placement rewards are locked at {n(registeredPlayers)}/{n(rewardThreshold)} registered players. If this board settles while locked, each player with a completed YouKnow game receives 2,000 coins in their Inbox.
      </div>}

      <section className="ykl-own" data-testid="panel-youknow-own">
        <div className="ykl-own-rank"><span className="eyebrow">Your place</span><strong data-testid="text-youknow-own-position">{own?.position != null ? `#${n(own.position)}` : '--'}</strong></div>
        <div className="ykl-own-stats">
          <div><span className="eyebrow">Coins won</span><b data-testid="text-youknow-own-coins">{n(own?.won_coins ?? 0)}</b></div>
          <div><span className="eyebrow">Wins</span><b>{n(own?.wins ?? 0)}</b></div>
          <div><span className="eyebrow">{rewardsLocked ? 'Consolation' : data.settled ? 'Prize' : 'Projected prize'}</span><b>{rewardsLocked ? own?.position != null || consolation ? '2,000 coins' : 'Completed play earns 2,000 coins' : ownInTop ? rewardText(own?.reward) : 'Outside top 100'}</b></div>
        </div>
        <p className="row-sub ykl-own-note">
          {rewardsLocked
            ? data.settled ? consolation ? consolation.claimed ? 'Your 2,000-coin consolation reward has been claimed.' : 'Your 2,000-coin consolation reward is waiting in your Inbox.' : 'No completed YouKnow game was recorded for your account this week.' : 'If the board settles while rewards are locked, completing a YouKnow game earns a 2,000-coin consolation reward.'
            : own?.position == null ? 'Win a YouKnow game this week to appear on the board.'
              : !ownInTop ? `You are ${n(own.position - 100)} place${own.position - 100 === 1 ? '' : 's'} outside the prize zone.`
                : data.settled ? (own?.prize ? (own.prize.claimed ? 'Your prize has been claimed.' : 'Your prize is waiting in your Inbox.') : 'Your prize is being delivered to your Inbox.')
                  : 'Upcoming prize. Final after the week closes and the one-hour reconciliation finishes.'}
          {(rewardsLocked ? consolation : own?.prize) && <> <Link href="/inbox" className="text-link" data-testid="link-youknow-inbox">{(rewardsLocked ? consolation : own?.prize)?.claimed ? 'View in Inbox' : 'Claim in Inbox'}</Link></>}
        </p>
      </section>

      {top3.length > 0 && <div className="ykl-podium">{top3.map((e) => { const avatar = avatarDirectory.get(e.user_id); return <Link href={leaderboardProfileHref(e.user_id, 'youknow', data.week_start)} key={e.user_id} className={`ykl-pod p${e.position} leaderboard-profile-link`} aria-label={`View ${e.username}'s profile`}><span className="ykl-pod-rank">{e.position === 1 ? <Crown size={18} /> : `#${e.position}`}</span><PlayerAvatar name={e.username} imageUrl={avatar?.avatar_url} borderKey={avatar?.avatar_border} hatKey={avatar?.avatar_hat} size={38} decorative previewable /><strong title={e.username}>{e.username}</strong><span className="mono">{n(e.won_coins)} coins</span></Link>; })}</div>}

      {data.leaderboard.length === 0 ? <div className="empty-state" data-testid="empty-youknow-weekly"><div className="empty-mark"><Trophy size={23} /></div><h3>No winners yet</h3><p>{isCurrent ? 'The board is wide open. Win a YouKnow game to claim the top spot.' : 'Nobody won a YouKnow game this week.'}</p><Link href="/minigames" className="btn">Play YouKnow</Link></div>
        : <section className="panel ykl-table" data-testid="list-youknow-leaderboard">
          <div className="ykl-row ykl-th"><span>#</span><span>Player</span><span>Coins won</span><span className="ykl-hide-sm">Wins</span><span>{data.settled ? 'Prize' : 'Upcoming prize'}</span></div>
          {data.leaderboard.map((e) => {
            const me = own?.position === e.position && own.won_coins === e.won_coins;
            const avatar = avatarDirectory.get(e.user_id);
            return <div key={e.user_id} className={`ykl-row ${me ? 'me' : ''} ${e.position <= 10 ? 'top' : ''}`} data-testid={`row-youknow-${e.position}`}>
              <span className="ykl-pos mono">{e.position}</span>
              <Link href={leaderboardProfileHref(e.user_id, 'youknow', data.week_start)} className="ykl-name ykl-name-avatar leaderboard-profile-link" aria-label={`View ${e.username}'s profile`}><PlayerAvatar name={e.username} imageUrl={avatar?.avatar_url} borderKey={avatar?.avatar_border} hatKey={avatar?.avatar_hat} size={32} decorative previewable />{e.username}{me && <em> (you)</em>}</Link>
              <span className="mono">{n(e.won_coins)}</span>
              <span className="mono ykl-hide-sm">{n(e.wins)}</span>
              <span className="ykl-prize"><Coins size={12} />{n(e.reward.coins)} <Sparkles size={12} />{e.reward.mythics}</span>
            </div>;
          })}
          {own?.position != null && !ownInTop && <div className="ykl-row me ykl-outside" data-testid="row-youknow-own-outside"><span className="ykl-pos mono">{n(own.position)}</span><span className="ykl-name"><User size={13} /> You</span><span className="mono">{n(own.won_coins)}</span><span className="mono ykl-hide-sm">{n(own.wins)}</span><span className="row-sub">No prize</span></div>}
        </section>}

      <section className="ykl-rules" data-testid="panel-youknow-prizes">
        <div className="eyebrow"><Gift size={13} /> {rewardsLocked ? 'Weekly reward lock' : 'Prize ladder'}</div>
        {rewardsLocked ? <p className="row-sub">Placement prizes are locked below {n(rewardThreshold)} registered players. Any completed YouKnow game, including a loss or draw, earns 2,000 coins if the week settles while locked. Consolation gifts are delivered once to your <Link href="/inbox" className="text-link"><InboxIcon size={12} style={{ verticalAlign: -1 }} /> Inbox</Link> after settlement.</p> : <>
          <ul className="ykl-ladder">
            <li><b>Rank 1</b><span>20,000 coins + 3 Mythics</span></li>
            <li><b>Ranks 2–9</b><span>19,000 down to 12,000 coins, decreasing by 1,000 per placement, + 3 Mythics</span></li>
            <li><b>Rank 10</b><span>11,000 coins + 3 Mythics</span></li>
            <li><b>Ranks 11–100</b><span>10,000 coins + 1 Mythic</span></li>
          </ul>
          <p className="row-sub">Prizes are upcoming until the week settles, then delivered once to your <Link href="/inbox" className="text-link"><InboxIcon size={12} style={{ verticalAlign: -1 }} /> Inbox</Link>, which is the record of what you are actually owed. Each Mythic is drawn at claim time, uniformly at random, from the currently eligible Mythical animal pool (<b data-testid="text-youknow-pool-size">{n(data.mythic_pool_size)}</b> animal{data.mythic_pool_size === 1 ? '' : 's'} right now). Duplicates are possible. If no Mythic is eligible, the claim stays pending; there are no substitutions.</p>
        </>}
      </section>
    </>}
  </div>;
}
