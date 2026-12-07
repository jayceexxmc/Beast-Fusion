import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { Crown, Gift, RefreshCw, Shield, Sparkles, Swords, Ticket, Users } from 'lucide-react';
import { loadRanked, rankedAction, loadRankedAdmin, rankedCustomArtUrl, reviewRankedCustom, type RankedState, type RankedCustomRequest } from '@/lib/ranked-db';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import type { CrateOpening } from '@/lib/economy-db';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { CrateBatchProgress } from '@/components/crate-batch-progress';
import { PlayerAvatar, usePlayerAvatars } from '@/components/player-avatar';
import { leaderboardProfileHref } from '@/lib/leaderboard-profiles';
import { CustomCardVoucherSection } from '@/components/custom-card-voucher-section';
import type { VariantCardLookup } from '@/lib/daily-spinner-db';
import { VariantAwardPreview } from '@/components/variant-award-preview';
import { RankedName } from '@/components/ranked-name';
import { COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import './ranked.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;
const LEAGUES = ['Rookie', 'Novice', 'Pro', 'Master', 'Eternal'];
const POLL_MS = 30000;

function describe(r: unknown): string {
  if (!r || typeof r !== 'object') return String(r ?? '');
  const o = r as Record<string, unknown>;
  const label = [o.parent_name, o.label, o.name].filter((x) => typeof x === 'string').join(' · ');
  return label || JSON.stringify(o);
}

function RankedCustomArt({ path, alt, cropX = 50, cropY = 50 }: { path?: string | null; alt: string; cropX?: number; cropY?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setSrc(null);
    if (path) void rankedCustomArtUrl(path).then((url) => { if (active) setSrc(url); }).catch(() => { if (active) setSrc(null); });
    return () => { active = false; };
  }, [path]);
  return src
    ? <CardArtworkMedia className="rk-custom-art-preview" src={src} path={path} alt={alt} loading="lazy" style={{ objectPosition: `${cropX}% ${cropY}%` }} />
    : <div className="rk-custom-art-placeholder">No artwork</div>;
}

export function RankedPage({ notify, refresh }: { notify: Notify; refresh?: () => void }) {
  const [s, setS] = useState<RankedState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [openings, setOpenings] = useState<CrateOpening[]>([]);
  const [summary, setSummary] = useState<string[]>([]);
  const [variantReward, setVariantReward] = useState<VariantCardLookup | null>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const busyRef = useRef(busy); busyRef.current = busy;
  const loadInFlight = useRef(false);
  const loadRequest = useRef(0);
  const avatarDirectory = usePlayerAvatars(s?.leaderboard.map((entry) => entry.user_id) ?? [], undefined, undefined, 'ranked');

  const load = useCallback(async () => {
    if (busyRef.current || loadInFlight.current) return;
    loadInFlight.current = true;
    const request = ++loadRequest.current;
    try {
      const d = await loadRanked();
      if (request === loadRequest.current) { setS(d); setError(''); setFetchedAt(new Date()); }
    } catch (e) { if (request === loadRequest.current) setError(errText(e)); }
    finally {
      loadInFlight.current = false;
      if (request === loadRequest.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const refreshWhenVisible = () => { if (!document.hidden) void load(); };
    const t = window.setInterval(refreshWhenVisible, POLL_MS);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      loadRequest.current++;
    };
  }, [load]);

  const act = async (action: Parameters<typeof rankedAction>[0], payload: Record<string, unknown> = {}, ok = 'Saved.') => {
    setBusy(action);
    try {
      const res = await rankedAction(action, payload);
      loadRequest.current++;
      setS(res.state); setFetchedAt(new Date());
      const lines: string[] = [];
      if (res.openings?.length) { setOpenings(res.openings); lines.push(`${res.openings.length} pack${res.openings.length === 1 ? '' : 's'} opened: ${res.openings.reduce((n, o) => n + o.cards.length, 0)} cards.`); }
      const r = res.reward;
      setVariantReward(r?.variant ?? null);
      if (r?.variant) lines.push(`${action === 'redeem_animated_variant' ? 'Animated variant unlocked' : 'Variant unlocked'}: ${describe(r.variant)}`);
      if (r?.variant_token) lines.push('No undiscovered variant remained, so a variant token was stored for later.');
      if (r?.fusion) lines.push(`Triple-element Mythic fusion: ${describe(r.fusion)}`);
      if (r?.effect) lines.push(`Username effect unlocked: ${r.effect}`);
      if (lines.length) setSummary(lines);
      notify(lines[0] || ok, 'success');
      refresh?.();
    } catch (e) { notify(errText(e), 'error'); } finally { setBusy(null); }
  };

  if (loading && !s) return <div className="page-wrap"><div className="loading-shimmer" /><div className="rk-grid"><div className="loading-shimmer" /><div className="loading-shimmer" /></div></div>;
  if (!s) return <div className="page-wrap"><div className="notice error" role="alert" data-testid="error-ranked"><strong>Simple Mode standings unavailable</strong><br />{error || 'The standings service did not respond.'}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => { setLoading(true); void load(); }} data-testid="button-retry-ranked"><RefreshCw size={15} /> Try again</button></div></div></div>;

  const pct = s.next_reward_at > 0 ? Math.min(1, s.progress / 20) : 1;
  const weeklyGateKnown = typeof s.weekly_rewards_active === 'boolean';
  const weeklyRewardsActive = s.weekly_rewards_active ?? true;
  const registeredPlayers = s.registered_players ?? 0;
  const weeklyRewardThreshold = s.weekly_reward_threshold ?? 100;
  return <div className="page-wrap">
    <section className="rk-hero">
      <div>
        <div className="eyebrow" style={{ color: '#b8cbbb' }} data-testid="text-ranked-week">Simple Mode · {s.week_start} – {s.week_end} Eastern</div>
        <h1>Every win <span>counts forever.</span></h1>
        <p>League progress is permanent and updates immediately. Weekly top-100 standings refresh hourly; in-match rewards are saved as they happen.</p>
        <div className="rk-cta">
          <Link href="/simple-mode" className="btn secondary" data-testid="link-ranked-solo"><Swords size={15} /> Play Simple Mode</Link>
          <Link href="/arena-tutorial?ranked=1" className="btn secondary" data-testid="link-ranked-tutorial">Simple Mode tutorial</Link>
          <Link href="/online?ranked=1" className="btn secondary" data-testid="link-ranked-online"><Users size={15} /> Simple Mode online</Link>
        </div>
      </div>
      <div className="rk-league" data-testid="panel-league">
        <div className="eyebrow" style={{ color: '#b8cbbb' }}>Current league</div>
        <strong data-testid="text-league">{s.league}</strong>
         <div className="row-sub" style={{ color: '#cfd9cc' }}>{s.wins.toLocaleString()} Simple Mode wins total · {s.own_week_wins} this week</div>
        <div className="rk-bar" role="progressbar" aria-label="Progress to next reward" aria-valuemin={0} aria-valuemax={20} aria-valuenow={s.progress}><i style={{ transform: `scaleX(${pct})` }} /></div>
        <div className="row-sub" style={{ color: '#cfd9cc' }} data-testid="text-next-reward">{s.wins_to_reward} win{s.wins_to_reward === 1 ? '' : 's'} to next reward at {s.next_reward_at}{s.next_league ? ` · next league: ${s.next_league}` : ''}</div>
        <div className="rk-ladder" aria-label="League ladder">{LEAGUES.map((l) => <span key={l} className={l === s.league ? 'on' : ''}>{l}</span>)}</div>
      </div>
    </section>
    {error && <div className="notice error" role="alert">Last refresh failed: {error}</div>}
      <p className="row-sub">Simple Mode profile refreshed {fetchedAt?.toLocaleTimeString() ?? '-'} · weekly standings last refreshed {s.leaderboard_updated_at ? new Date(s.leaderboard_updated_at).toLocaleTimeString() : 'not yet'} · profile refreshes every 30s <button className="text-link eco-linkbtn" onClick={() => void load()} data-testid="button-refresh-ranked">Refresh now</button></p>

    <section className="panel" style={{ marginTop: 12 }}>
      <div className="section-head" style={{ marginTop: 0 }}><h2>Stored rewards</h2><Gift size={18} /></div>
      <div className="rk-inv">
        <div className="rk-item"><span className="eyebrow">Mythic+ Pack</span><b data-testid="text-inv-mythic">{s.inventory.mythic_plus}</b><span className="row-sub">23% base Mythical weight.</span><button className="btn" disabled={!s.inventory.mythic_plus || !!busy} onClick={() => void act('open_mythic_plus')} data-testid="button-open-mythic">{busy === 'open_mythic_plus' ? 'Opening...' : 'Open one'}</button></div>
        <div className="rk-item"><span className="eyebrow">Unique crate</span><b data-testid="text-inv-unique">{s.inventory.unique_crates}</b><span className="row-sub">Guaranteed undiscovered variant (or future token) and triple-element Mythic fusion. No username effect.</span><button className="btn" disabled={!s.inventory.unique_crates || !!busy} onClick={() => void act('open_unique')} data-testid="button-open-unique">{busy === 'open_unique' ? 'Opening...' : 'Open one'}</button></div>
        <div className="rk-item"><span className="eyebrow">Variant tokens</span><b data-testid="text-inv-tokens">{s.inventory.variant_tokens}</b><span className="row-sub">Standard variants cost 1 token. Animated variants cost 10 tokens and must be unowned.</span><button className="btn secondary" disabled={s.inventory.variant_tokens < 1 || !!busy} onClick={() => void act('redeem_variant_token')} data-testid="button-redeem-token"><Ticket size={15} />{busy === 'redeem_variant_token' ? 'Redeeming...' : 'Redeem standard · 1 token'}</button><button className="btn secondary" disabled={s.inventory.variant_tokens < 10 || !!busy} onClick={() => void act('redeem_animated_variant')} data-testid="button-redeem-animated-token"><Sparkles size={15} />{busy === 'redeem_animated_variant' ? 'Redeeming...' : 'Redeem animated · 10 tokens'}</button></div>
      </div>
      {(busy === 'open_mythic_plus' || busy === 'open_unique') && <CrateBatchProgress busy progress={{ completed: 0, total: 1, failed: false }} />}
      {s.mythic_plus_offer?.odds?.length ? <p className="row-sub" style={{ marginTop: 10 }}>Mythic+ odds: {s.mythic_plus_offer.odds.map((o) => `${o.rarity} ${o.percentage.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`).join(' · ')}</p> : null}
      {summary.length > 0 && <div className="rk-summary" role="status" aria-live="polite" data-testid="text-ranked-summary">
        <strong>Last reward</strong>{summary.map((l, i) => <div key={i}>{l}</div>)}
        {variantReward && <VariantAwardPreview variant={variantReward} testId="ranked-variant-award-preview" />}
      </div>}
    </section>

    <div className="rk-grid">
      <section className="panel">
        <div className="section-head" style={{ marginTop: 0 }}><h2>Top 100 · this week</h2><Crown size={18} /></div>
        {s.leaderboard.length ? <div className="rk-scroll"><table className="rk-table" data-testid="table-leaderboard"><thead><tr><th>#</th><th>Explorer</th><th>Wins</th></tr></thead><tbody>
          {s.leaderboard.map((e) => { const avatar = avatarDirectory.get(e.user_id); return <tr key={e.user_id}><td>{e.position}</td><td><Link href={leaderboardProfileHref(e.user_id, 'ranked')} className="rk-player-cell leaderboard-profile-link" aria-label={`View ${e.username}'s profile`}><PlayerAvatar name={e.username} imageUrl={avatar?.avatar_url} borderKey={avatar?.avatar_border} hatKey={avatar?.avatar_hat} size={34} decorative previewable /><RankedName name={e.username} effect={e.username_effect} temporaryEffect={e.temporary_username_effect} temporaryUntil={e.temporary_username_effect_until} /></Link></td><td>{e.wins}</td></tr>; })}
        </tbody></table></div> : <p className="row-sub">No Simple Mode wins yet this week. The first win takes the top spot.</p>}
      </section>
      <section className="panel">
        <div className="section-head" style={{ marginTop: 0 }}><h2>Weekly payouts</h2></div>
        {!weeklyRewardsActive ? <div className="rk-weekly-gate" role="status" data-testid="panel-weekly-rewards-locked">
          <Shield size={20} aria-hidden="true" />
          <div>
            <strong>Weekly prizes are locked</strong>
            <div className="row-sub">{registeredPlayers.toLocaleString()} of {weeklyRewardThreshold.toLocaleString()} registered players. Weekly rewards unlock at {weeklyRewardThreshold.toLocaleString()} players. Standings and permanent league rewards remain active.</div>
            <div className="rk-weekly-gate-bar" role="progressbar" aria-label="Registered players until weekly rewards unlock" aria-valuemin={0} aria-valuemax={weeklyRewardThreshold} aria-valuenow={Math.min(registeredPlayers, weeklyRewardThreshold)}><i style={{ width: `${Math.min(100, registeredPlayers / Math.max(weeklyRewardThreshold, 1) * 100)}%` }} /></div>
          </div>
        </div> : <>
          {weeklyGateKnown && <p className="rk-weekly-active" role="status" data-testid="text-weekly-rewards-active">Weekly prizes active · {registeredPlayers.toLocaleString()} registered players</p>}
          <table className="rk-table" data-testid="table-payouts"><thead><tr><th>Place</th><th>Coins</th><th><FusionCellIcon size={14} /> Cells</th><th>Mythic+</th><th>Unique</th></tr></thead><tbody>
            {s.weekly_rewards.map((r) => <tr key={r.from}><td>{r.from === r.to ? r.from : `${r.from}-${r.to}`}</td><td>{r.coins.toLocaleString()}</td><td><FusionCellIcon size={14} /> {r.fusion_cells}</td><td>{r.mythic_plus}</td><td>{r.unique_crates || '-'}</td></tr>)}
          </tbody></table>
          <p className="row-sub" data-testid="text-weekly-payout-rule">Weeks run Monday–Sunday in Eastern time. Standings get a one-hour reconciliation window after the week closes. Next payout: {s.payout_at ? new Date(s.payout_at).toLocaleString(undefined, { timeZone: 'America/New_York', timeZoneName: 'short' }) : '—'}. Top 100 also receive a special weekly triple-element Mythic variant; ordinary variants stay cosmetic.</p>
          <p className="row-sub">First place alone gets one guaranteed random unowned permanent username effect. Each remaining effect has a 1/N chance, where N is the number you do not own. If every available effect is already owned, first place receives an extra triple-element variant instead. Coins, Fusion Cells, Mythic+ crates and the custom-card prize are unchanged.</p>
        </>}
      </section>
    </div>

    <div className="rk-grid">
      <section className="soft-panel rk-rules">
        <div className="eyebrow">How Simple Mode scoring works</div>
        <ul>
          <li>Each round picks Highest, Lowest, or three distinct random Power numbers from 0–10, such as 0, 4, 5. Every qualifying card scores +1.</li>
          <li>Every six-turn schedule includes a three-number objective and a dual-element turn. Bot decks are random, never tailored to objectives. Rookie bots play randomly; Novice, Pro, Master and Eternal bots make progressively smarter choices from their existing hands, using only the current objectives. Online rooms use the highest human league.</li>
          <li>Matching elements each add +1. A dual-element card matching both objectives earns +2.</li>
          <li>Matching Fusion or Non-fusion category adds +1.</li>
          <li>Every Mythic adds +1.</li>
          <li>Decks hold 12 cards, with at most 4 triple-element cards.</li>
         <li>Rank up through Rookie, Novice, Pro, Master, and Eternal every 20 lifetime Simple Mode wins.</li>
         <li>Earn a Mythic+ reward every 20 lifetime Simple Mode wins, including after Eternal.</li>
        </ul>
      </section>
      <section className="panel">
        <div className="section-head" style={{ marginTop: 0 }}><h2>Username effects</h2><Sparkles size={18} /></div>
        {s.effects.length ? <div className="rk-effects">{s.effects.map((f) => <div key={f.key} className="rk-effect"><div><div className="row-title">{f.name}</div><div className="row-sub">Preview: <RankedName name="Your name" effect={f.key} /></div></div>
          {f.owned ? <button className="btn secondary" aria-pressed={f.equipped} disabled={!!busy} onClick={() => void act('set_effect', { key: f.equipped ? null : f.key }, f.equipped ? 'Effect removed.' : 'Effect equipped.')} data-testid={`button-effect-${f.key}`}>{f.equipped ? 'Unequip' : 'Equip'}</button> : <span className="pill">Locked</span>}</div>)}</div>
          : <p className="row-sub">Finish first on the weekly leaderboard to earn a permanent animated effect. Unique crates do not award effects.</p>}
      </section>
    </div>

    <CustomCardVoucherSection requests={s.custom_requests} onState={(next) => { loadRequest.current++; setS(next); setFetchedAt(new Date()); }} notify={notify} refresh={refresh} />

    {openings.length > 0 && <CrateOpeningDialog key={openings.map((o) => o.id).join('|')} openings={openings} initialMode="tap" names={{ mythic_plus: 'Mythic+ Pack' }} allowPackMode onClose={() => setOpenings([])} />}
  </div>;
}

export function RankedAdminPanel({ notify }: { notify: Notify }) {
  const [rows, setRows] = useState<RankedCustomRequest[] | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const loadInFlight = useRef(false);
  const load = useCallback(async () => {
    if (loadInFlight.current || document.hidden) return;
    loadInFlight.current = true;
    try { setRows(await loadRankedAdmin()); setError(''); }
    catch (e) { setError(errText(e)); }
    finally { loadInFlight.current = false; }
  }, []);
  useEffect(() => {
    void load();
    const refreshWhenVisible = () => { if (!document.hidden) void load(); };
    const t = window.setInterval(refreshWhenVisible, POLL_MS);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [load]);
  const review = async (id: string, approve: boolean) => {
    setBusy(id);
    try { await reviewRankedCustom(id, approve, notes[id] ?? ''); notify(approve ? 'Custom card approved.' : 'Proposal rejected.', 'success'); await load(); }
    catch (e) { notify(errText(e), 'error'); } finally { setBusy(null); }
  };
  const pending = (rows ?? []).filter((r) => r.status === 'pending');
  return <section className="panel" data-testid="panel-ranked-admin">
    <div className="section-head" style={{ marginTop: 0 }}><h2>Ranked custom cards</h2><Shield size={18} /></div>
    {error ? <div className="notice error" role="alert">{error}<div style={{ marginTop: 8 }}><button className="btn secondary" onClick={() => void load()}><RefreshCw size={15} /> Retry</button></div></div>
      : !rows ? <div className="loading-shimmer" style={{ height: 64 }} />
      : !pending.length ? <p className="row-sub">No pending proposals.</p>
      : pending.map((r) => {
        const ability = COMPLEX_ABILITIES.find((item) => item.id === r.complex_ability_id);
        return <div key={r.id} className="rk-item" style={{ marginBottom: 10 }}>
          <div className="row-title">{r.name} · {r.element} · power {r.power}</div>
          <div className="row-sub">{r.username ?? r.user_id} · {r.month} · {r.is_public ? 'Public rewards and crates' : 'Exclusive to creator'}</div>
          <RankedCustomArt path={r.image_path} alt={`${r.name || 'Custom card'} proposal artwork`} cropX={r.crop_x ?? 50} cropY={r.crop_y ?? 50} />
          <p style={{ margin: 0 }}>{r.description}</p>
          {r.complex_ability_id && <div className="row-sub"><strong>Complex Mode · {r.complex_ability_id === 'none' ? 'No ability' : ability?.name ?? r.complex_ability_id}</strong>{r.complex_ability_id === 'none' ? ' — This card has no Complex Mode ability.' : ability?.description ? ` — ${ability.description}` : ''}</div>}
          <label className="field"><span>Note to player</span><input className="input" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} data-testid={`input-ranked-note-${r.id}`} /></label>
          <div style={{ display: 'flex', gap: 8 }}><button className="btn" disabled={busy === r.id} onClick={() => void review(r.id, true)} data-testid={`button-ranked-approve-${r.id}`}>Approve</button><button className="btn ghost" disabled={busy === r.id} onClick={() => void review(r.id, false)} data-testid={`button-ranked-reject-${r.id}`}>Reject</button></div>
        </div>;
      })}
  </section>;
}
