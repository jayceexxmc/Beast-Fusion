import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { Link } from 'wouter';
import { ArrowLeft, ArrowRight, Coins, Gift, Lock, RefreshCw, Ticket, CircleHelp, Sparkles } from 'lucide-react';
import { levelRewardState, collectLevelRewards, type LevelRewardReceipt, type LevelRarity, type LevelRewardsState } from '@/lib/level-rewards';
import { orderMilestonesForClaim } from '@/lib/reward-list-order';
import { ArenaCard } from '@/pages/online';
import { PlayerAvatar } from '@/components/player-avatar';
import './levels.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;
const RARITY: Record<LevelRarity | 'uncommon', string> = { uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythical: 'Mythical' };
const ORDER: LevelRarity[] = ['rare', 'epic', 'legendary', 'mythical'];
const pct = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 3 })}%`;
const label = (m: LevelRewardReceipt) => m.kind === 'voucher' ? 'Custom-card voucher' : m.kind === 'avatar' ? 'Avatar style' : `${m.rarity ? RARITY[m.rarity] : 'Card'} card`;

export function LevelsPage({ refresh, notify }: { refresh: () => void; notify: Notify }) {
  const [s, setS] = useState<LevelRewardsState | null>(null);
  const [cycle, setCycle] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [collecting, setCollecting] = useState(false);
  const [receipt, setReceipt] = useState<LevelRewardReceipt[]>([]);
  const busy = useRef(false);
  const req = useRef(0);
  const refreshRef = useRef(refresh); refreshRef.current = refresh;

  const load = useCallback(async (c?: number) => {
    const id = ++req.current;
    setLoading(true);
    try { const d = await levelRewardState(c); if (id === req.current) { setS(d); setError(''); } }
    catch (e) { if (id === req.current) setError(errText(e)); }
    finally { if (id === req.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(cycle); }, [load, cycle]);

  const collect = async () => {
    if (busy.current) return;
    busy.current = true; setCollecting(true);
    try {
      const result = await collectLevelRewards();
      const d = result.state;
      if (cycle === undefined || cycle === d.cycle) setS(d); else void load(cycle);
      const got = result.just_awarded;
      if (got.length) { setReceipt(got); notify(`${got.length} level reward${got.length === 1 ? '' : 's'} collected.`, 'success'); refreshRef.current(); }
      else notify(d.pending_count ? 'Rewards are still pending; no eligible card or avatar style is available yet.' : 'Nothing new to collect.', d.pending_count ? 'error' : 'success');
    } catch (e) { notify(errText(e), 'error'); }
    finally { busy.current = false; setCollecting(false); }
  };

  if (loading && !s) return <div className="page-wrap"><div className="loading-shimmer" style={{ height: 180 }} /><div className="lv-track">{Array.from({ length: 5 }, (_, i) => <div key={i} className="loading-shimmer" style={{ height: 120 }} />)}</div></div>;
  if (!s) return <div className="page-wrap"><div className="notice error" role="alert" data-testid="error-levels"><strong>Level rewards unavailable</strong><br />{error || 'Rewards could not be loaded. Please try again.'}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => void load(cycle)} data-testid="button-retry-levels"><RefreshCw size={15} /> Try again</button></div></div></div>;

  const progress = s.xp_required > 0 ? Math.min(1, s.xp_in_level / s.xp_required) : 0;
  const currentCycle = Math.floor(Math.max(0, s.level - 1) / 50) + 1;
  const viewing = s.cycle;
  const vouchers = s.milestones.filter((m) => m.kind === 'voucher' && m.status === 'awarded');
  const orderedMilestones = orderMilestonesForClaim(s.milestones);
  const orderedAvatarMilestones = orderMilestonesForClaim(s.avatar_milestones);

  return <div className="page-wrap lv-page">
    <Link href="/profile" className="text-link" data-testid="link-levels-back"><ArrowLeft size={13} /> Explorer record</Link>
    <section className="lv-hero">
      <div className="lv-hero-copy">
        <div className="eyebrow">Account level · lifetime XP</div>
        <h1>Level <span data-testid="text-level">{s.level}</span></h1>
        <p className="subhead">Level 2 pays 100 coins, level 3 pays 200, level 4 pays 300, and each later level pays 100 more. Your next level-up pays {s.per_level_coins.toLocaleString()} coins. Each 5-level milestone unlocks an avatar style. Every 50-level cycle gives Rare at 10, Epic at 20, Legendary at 30, Mythical at 40, and a custom-card voucher at 50.</p>
      </div>
      <div className="lv-meter">
        <div className="lv-meter-row"><b>{s.lifetime_xp.toLocaleString()}</b><span>lifetime XP</span></div>
        <div className="lv-bar" role="progressbar" aria-valuemin={0} aria-valuemax={s.xp_required} aria-valuenow={s.xp_in_level}><i style={{ transform: `scaleX(${progress})` }} /></div>
        <div className="row-sub">{s.xp_in_level.toLocaleString()} / {s.xp_required.toLocaleString()} XP · {s.xp_to_next.toLocaleString()} to level {s.level + 1}</div>
        <div className="lv-chips"><span className="pill" data-testid="text-next-level-coins"><Coins size={13} /> {s.per_level_coins.toLocaleString()} coins next level · +100 each time</span><span className="pill">{s.awarded_total} milestone{s.awarded_total === 1 ? '' : 's'} awarded</span></div>
      </div>
    </section>

    {error && <div className="notice error" role="alert">Last refresh failed: {error} <button className="text-link eco-linkbtn" onClick={() => void load(cycle)}>Retry</button></div>}

    {s.pending_count > 0 && <section className="lv-pending-panel" role="status" data-testid="panel-level-pending">
      <Gift size={22} />
      <div className="row-main"><div className="row-title">{s.pending_count} reward{s.pending_count === 1 ? '' : 's'} waiting</div><div className="row-sub">Earned milestones stay pending until the server can deliver them. If no eligible species or unowned avatar style exists, the reward is kept safely for later.</div></div>
      <button className="btn" onClick={() => void collect()} disabled={collecting} data-testid="button-collect-levels">{collecting ? 'Collecting...' : 'Collect rewards'}</button>
    </section>}

    {receipt.length > 0 && <section className="panel lv-receipt" aria-live="polite" data-testid="panel-level-receipt">
      <div className="section-head" style={{ marginTop: 0 }}><h2>Just collected</h2><button className="text-link eco-linkbtn" onClick={() => setReceipt([])}>Dismiss</button></div>
      <div className="lv-receipt-grid">{receipt.map((m) => <Reward key={`${m.kind}-${m.level}`} m={m} />)}</div>
    </section>}

    <div className="lv-cycle-nav">
      <button className="btn secondary" disabled={viewing <= 1 || loading} onClick={() => setCycle(viewing - 1)} data-testid="button-cycle-prev"><ArrowLeft size={15} /> Previous</button>
      <div className="lv-cycle-label"><div className="eyebrow">Cycle {viewing}{viewing === currentCycle ? ' · current' : viewing < currentCycle ? ' · past' : ' · future'}</div><strong>Levels {s.cycle_start}–{s.cycle_end}</strong></div>
      <button className="btn secondary" disabled={loading} onClick={() => setCycle(viewing + 1)} data-testid="button-cycle-next">Next <ArrowRight size={15} /></button>
    </div>
    {viewing !== currentCycle && <p className="row-sub" style={{ textAlign: 'center' }}><button className="text-link eco-linkbtn" onClick={() => setCycle(undefined)}>Back to current cycle</button></p>}

    <ol className={`lv-track ${loading ? 'lv-dim' : ''}`} data-testid="list-milestones">
      {orderedMilestones.map((m) => <li key={m.level} className={`lv-node lv-${m.status} ${m.rarity ? `lv-r-${m.rarity}` : 'lv-r-voucher'}`} data-testid={`milestone-${m.level}`}>
        <div className="lv-node-head"><span className="lv-num">{m.level}</span><span className={`lv-status`}>{m.status === 'awarded' ? 'Awarded' : m.status === 'pending' ? 'Pending' : <><Lock size={11} /> Locked</>}</span></div>
        <div className="row-title">{label(m)}</div>
        {m.status === 'awarded' ? <Reward m={m} compact /> : <div className="row-sub">{m.status === 'pending' ? 'Earned. Waiting for collection.' : `Reach level ${m.level}.`}</div>}
      </li>)}
    </ol>

    <section className="panel lv-avatar-section" data-testid="section-avatar-milestones">
      <div className="section-head" style={{ marginTop: 0 }}><h2>Avatar style rewards</h2><Sparkles size={19} /></div>
      <p className="row-sub">Every 5 levels, unlock one random border or hat you do not already own. Past earned levels are included. {s.avatar_available_count ? `Each of your ${s.avatar_available_count} currently unowned styles has an equal 1-in-${s.avatar_available_count} chance (${(100 / s.avatar_available_count).toLocaleString(undefined, { maximumFractionDigits: 2 })}% each).` : 'You own every current style, so this reward stays pending until a new style is added.'} Choose unlocked styles in Settings; rewards never change your equipped look automatically.</p>
      <ol className={`lv-avatar-track ${loading ? 'lv-dim' : ''}`} data-testid="list-avatar-milestones">
        {orderedAvatarMilestones.map((m) => <li key={m.level} className={`lv-avatar-node lv-${m.status}`} data-testid={`avatar-milestone-${m.level}`}>
          <div className="lv-node-head"><span className="lv-num">{m.level}</span><span className="lv-status">{m.status === 'awarded' ? 'Unlocked' : m.status === 'pending' ? 'Pending' : <><Lock size={11} /> Locked</>}</span></div>
          <div className="row-title">{m.status === 'awarded' ? (m.cosmetic_name ?? 'Avatar style') : 'Random avatar style'}</div>
          {m.status === 'awarded' ? <Reward m={m} compact /> : <div className="row-sub">{m.status === 'pending' ? 'Earned. Waiting for an unowned style.' : `Reach level ${m.level}.`}</div>}
        </li>)}
      </ol>
    </section>

    <div className="lv-grid">
      <section className="panel">
        <div className="section-head" style={{ marginTop: 0 }}><h2>Card drop odds</h2><CircleHelp size={18} /></div>
        <p className="row-sub">Each card milestone guarantees its tier. The server picks uniformly from eligible species you do not own yet. If you own them all, it picks uniformly from eligible owned species instead. Rarity tier is cosmetic to the reward; it never changes an animal's Power.</p>
        <table className="rk-table lv-odds" data-testid="table-level-odds"><thead><tr><th>Tier</th><th>Eligible</th><th>Unowned</th><th>Pool</th><th>Each card</th></tr></thead><tbody>
          {ORDER.map((r) => { const o = s.odds?.[r]; return <tr key={r}><td>{RARITY[r]}</td><td>{o?.eligible_count ?? '-'}</td><td>{o?.new_count ?? '-'}</td><td>{o ? `${o.pool_count}${o.duplicate_fallback ? ' owned' : ' new'}` : '-'}</td><td>{o && o.pool_count ? pct(o.per_card_percent) : 'pending'}</td></tr>; })}
        </tbody></table>
        <p className="row-sub">An empty pool keeps the reward pending. <Link href="/odds" className="text-link">All game odds</Link></p>
      </section>
      <section className="soft-panel">
        <div className="eyebrow">Level 50, 100, 150...</div>
        <h2 style={{ margin: '6px 0' }}>Custom-card voucher</h2>
        <p className="row-sub">Design your own PG card through the Simple Mode custom-card workflow. Every proposal goes through normal admin review.</p>
        {vouchers.map((v) => <div key={v.level} className="row-sub">Level {v.level} voucher · {v.voucher_status ?? 'issued'}</div>)}
        <Link href="/ranked#custom-card" className="btn" style={{ marginTop: 10 }} data-testid="link-level-voucher"><Ticket size={15} /> Open custom-card proposals</Link>
        <p className="row-sub" style={{ marginTop: 12 }}>Past card and voucher milestones are backfilled; level-up coins are not paid again for levels already reached.</p>
      </section>
    </div>
  </div>;
}

function Reward({ m, compact }: { m: LevelRewardReceipt; compact?: boolean }) {
  const when = m.awarded_at ? new Date(m.awarded_at).toLocaleDateString() : null;
  if (m.kind === 'avatar') return <div className="lv-avatar-reward"><PlayerAvatar name="Avatar style" borderKey={m.cosmetic_type === 'border' ? m.cosmetic_key : null} hatKey={m.cosmetic_type === 'hat' ? m.cosmetic_key : null} size={compact ? 38 : 52} decorative /><div><div className="row-title">{m.cosmetic_name ?? 'Avatar style unlocked'}</div><div className="row-sub">{m.cosmetic_type === 'border' ? 'Avatar border' : 'Avatar hat'}{when ? ` · ${when}` : ''}</div></div></div>;
  if (m.kind === 'voucher') return <div className="lv-voucher"><Ticket size={compact ? 16 : 22} /><div><div className="row-title">Voucher · level {m.level}</div><div className="row-sub">{m.voucher_status ?? 'issued'}{when ? ` · ${when}` : ''}</div>{!compact && <Link href="/ranked#custom-card" className="text-link">Create card</Link>}</div></div>;
  if (!m.card) return <div className="row-sub">Awarded{when ? ` ${when}` : ''}</div>;
  return <div className="lv-card">
    <ArenaCard card={m.card} testId={`card-level-${m.level}`} />
    <div className="row-sub">{m.preferred_new ? 'New species' : m.preferred_new === false ? 'Duplicate fallback' : ''}{when ? ` · ${when}` : ''}</div>
  </div>;
}
