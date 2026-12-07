import { useEffect, useRef, useState } from 'react';
import { useRaidBossMusic } from '@/lib/raid-music-state';
import { useGameVictory } from '@/components/game-audio';
import { Link, useSearch } from 'wouter';
import { ArrowLeft, ArrowRight, Check, Clock3, Crown, Heart, RefreshCw, Swords, Trophy } from 'lucide-react';
import { assignRaidPet, type RaidParticipant, type RaidPet } from '@/lib/raid-db';
import { errText, fmtLeft, newRequestId, petDamage, useNow, useRaidState } from '@/lib/raid-ui';
import { raidAssaultPetsFromTop } from '@/lib/raid-assault-data';
import { RaidArt } from '@/components/raid-art';
import { RaidAssaultScene } from '@/components/raid-assault-scene';
import type { ElementType } from '@/lib/beast-db';
import './raid.css';
import { CompletionBonus } from '@/components/completion-bonus';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';

type Notify = (text: string, tone?: 'error' | 'success') => void;

function formatRaidScheduleTime(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(value));
}

function Elements({ els, boost }: { els: ElementType[]; boost: ElementType | null }) {
  return <>{els.map((e) => <span key={e} className={`raid-el ${boost === e ? 'boosted' : ''}`}>{e}</span>)}</>;
}
function Row({ p, boost, meId, testId }: { p: RaidParticipant; boost: ElementType | null; meId?: string; testId: string }) {
  return <div className={`raid-row ${meId === p.user_id ? 'me' : ''}`} data-testid={testId}>
    <span className="raid-rank">{p.rank ?? ''}</span>
    <div className="raid-row-pet"><RaidArt path={p.pet.image_path} label={p.pet.name} small /><span className="raid-pet-level" data-testid={`text-raid-pet-level-${p.user_id}`}>Lv {p.pet.level}</span></div>
    <div style={{ minWidth: 0 }}><div className="t">{p.username}{meId === p.user_id ? ' (you)' : ''}</div><div className="s">{p.pet.name} · {p.pet.category} · <Elements els={p.pet.elements} boost={boost} /></div><div className="s">{p.qualified ? 'Qualified' : 'Awaiting first hourly hit'} · random 1–12× level per strike{p.pet.damage_multiplier === 1.5 ? ' · Mythical Animal +50%' : ''}</div></div>
    <div className="raid-dmg">{p.damage.toLocaleString()}<small>damage</small></div>
  </div>;
}

export function RaidPage({ refresh, notify }: { refresh: () => void; notify: Notify }) {
  const eventParam = new URLSearchParams(useSearch()).get('event');
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [eventParam]);
  const { state, error, loading, lastOk, offset, reload } = useRaidState(eventParam, page);
  useRaidBossMusic('weekly', state?.event?.id);
  const now = useNow(offset);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [assignErr, setAssignErr] = useState('');
  const reqRef = useRef<{ key: string; id: string } | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPick(null); setAssignErr(''); reqRef.current = null;
  }, [eventParam, state?.event?.id, state?.me?.pet.id]);
  useGameVictory(state?.event ? `raid:${state.event.id}` : undefined,
    state?.event?.status === 'settled' && !!state.me?.qualified,
    state?.event?.status === 'published' && !!state.me);

  if (loading && !state) return <div className="page-wrap raid" data-testid="page-raid"><div className="loading-shimmer" style={{ height: 260 }} /><div className="grid" style={{ marginTop: 14 }}><div className="loading-shimmer" /><div className="loading-shimmer" /></div></div>;
  if (error && !state) return <div className="page-wrap raid" data-testid="page-raid"><div className="notice error" role="alert" data-testid="error-raid"><strong>Could not reach the raid board</strong><br />{error}<div style={{ marginTop: 10 }}><button className="btn secondary" onClick={() => void reload()} data-testid="button-raid-retry"><RefreshCw size={15} />Retry</button></div></div></div>;
  if (!state) return null;
  const ev = state.event;
  const heading = <div className="page-heading"><div><div className="eyebrow">Global weekly event · Eastern time</div><h1>Raids</h1><p className="subhead">Send one Care Den-raised pet. It strikes every hour, online or not, without leaving your den.</p></div>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><span className={`raid-live ${error ? 'stale' : ''}`} data-testid="status-raid-live"><i />{error ? 'Reconnecting' : lastOk ? `Updated ${Math.max(0, Math.round((Date.now() - lastOk) / 1000))}s ago` : 'Live'}</span><button className="btn secondary" onClick={() => void reload()} data-testid="button-raid-refresh"><RefreshCw size={15} />Refresh</button></div></div>;
  const staleNote = error ? <div className="notice error" role="alert" data-testid="error-raid-stale" style={{ marginBottom: 12 }}>Live updates paused: {error}. Showing last loaded board. <button className="text-link eco-linkbtn" onClick={() => void reload()}>Retry now</button></div> : null;

  if (!ev) return <div className="page-wrap raid" data-testid="page-raid">{heading}{staleNote}
    <div className="empty-state" data-testid="empty-raid"><div className="empty-mark"><Swords size={23} /></div><h3>{state.upcoming ? 'The next boss is on its way' : 'No raid is scheduled'}</h3>
      <p>{state.upcoming ? `Opens ${formatRaidScheduleTime(state.upcoming.starts_at)} (in ${fmtLeft(new Date(state.upcoming.starts_at).getTime() - now)}), closes ${formatRaidScheduleTime(state.upcoming.ends_at)}.` : 'When the team publishes a weekly boss it will appear here. Meanwhile, raise a pet to Care Den level 2 so it is ready.'}</p>
      <Link href="/minigames/care" className="btn" data-testid="link-raid-care"><Heart size={15} />Open Care Den</Link></div>
    <Rules policyVersion={2} rewardsActive={state.weekly_rewards_active ?? true} registeredPlayers={state.registered_players ?? 0} rewardThreshold={state.weekly_reward_threshold ?? 100} /></div>;

  const start = new Date(ev.starts_at).getTime(), end = new Date(ev.ends_at).getTime();
  const phase: 'upcoming' | 'live' | 'closing' | 'settled' = ev.status === 'settled' ? 'settled' : now < start ? 'upcoming' : now >= end ? 'closing' : 'live';
  const rewardPolicyVersion = ev.reward_policy_version ?? (phase === 'settled' ? 1 : 2);
  const currentRewardPolicy = rewardPolicyVersion >= 2;
  const canAssign = (!eventParam || ev.id.toLowerCase() === eventParam.toLowerCase()) && phase === 'live' && ev.status === 'published';
  const me = state.me;
  const boost = ev.boosted_element;
  const nextTick = state.next_tick_at ? new Date(state.next_tick_at).getTime() : null;
  const weeklyRewardsActive = state.weekly_rewards_active ?? true;
  const registeredPlayers = state.registered_players ?? 0;
  const rewardThreshold = state.weekly_reward_threshold ?? 100;
  const totalPages = Math.max(1, Math.ceil(state.total_participants / state.page_size));
  const hasNext = (page + 1) * state.page_size < state.total_participants;
  const chosen = state.pets.find((p) => p.id === pick) ?? null;
  const assaultPets = raidAssaultPetsFromTop(state.top);

  const assign = async (pet: RaidPet) => {
    if (busy) return;
    const key = `${ev.id}:${pet.id}`;
    if (!reqRef.current || reqRef.current.key !== key) reqRef.current = { key, id: newRequestId() };
    setBusy(true); setAssignErr('');
    try {
      await assignRaidPet(ev.id, pet.id, reqRef.current.id);
      reqRef.current = null; setPick(null);
      notify(me ? `${pet.name} now carries your future hourly strikes. Past damage is kept.` : `${pet.name} enrolled. First hit lands at the next hourly tick.`, 'success');
      await reload(); refresh();
    } catch (e) { setAssignErr(`${errText(e)} Retrying reuses the same request, so it cannot apply twice.`); }
    finally { setBusy(false); }
  };

  return <div className="page-wrap raid" data-testid="page-raid">{heading}{staleNote}
    {eventParam && <Link href="/raid" className="btn ghost" style={{ marginBottom: 12 }} data-testid="link-raid-current"><ArrowLeft size={15} />Current raid</Link>}
    <section className="raid-stage" data-testid="section-raid-boss">
      <RaidAssaultScene
        bossName={ev.boss.name}
        bossImagePath={ev.boss.image_path}
        bossTestId="img-raid-boss"
        pets={assaultPets}
        animate={phase === 'live'}
        testId="visual-raid-assault"
      />
      <div style={{ position: 'relative', zIndex: 1 }}>
        <div className="eyebrow">{phase === 'settled' ? 'Archived results' : phase === 'upcoming' ? 'Opens soon' : phase === 'closing' ? 'Week closed, settling' : 'Live now'}</div>
        <h2 data-testid="text-raid-boss">{ev.boss.name}</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{boost ? <span className="raid-tag boost" data-testid="text-raid-boost">{boost} pets deal x2</span> : <span className="raid-tag" data-testid="text-raid-boost">No element boost</span>}{ev.syncing && <span className="raid-tag" data-testid="status-raid-syncing"><Clock3 size={12} />Catching up missed hours</span>}</div>
        <div className="raid-figures">
          <div className="raid-fig"><small>Total damage</small><b data-testid="text-raid-total">{ev.total_damage.toLocaleString()}</b></div>
          <div className="raid-fig"><small>Raiders</small><b data-testid="text-raid-count">{state.total_participants.toLocaleString()}</b></div>
          <div className="raid-fig"><small>{phase === 'upcoming' ? 'Opens in' : phase === 'settled' ? 'Settled' : 'Time left'}</small><b data-testid="text-raid-time">{phase === 'upcoming' ? fmtLeft(start - now) : phase === 'settled' ? new Date(ev.settled_at || ev.ends_at).toLocaleDateString(undefined, { timeZone: 'America/New_York' }) : fmtLeft(end - now)}</b></div>
        </div>
        <div className="row-sub" style={{ color: '#e9cfae' }} data-testid="text-raid-next-tick">{phase === 'live' && nextTick ? `Next hourly strike in ${fmtLeft(nextTick - now)} (${new Date(nextTick).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' })})` : `Last tick ${new Date(ev.last_tick_at).toLocaleString(undefined, { timeZone: 'America/New_York', timeZoneName: 'short' })}`}</div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14 }} data-testid="section-raid-prize"><RaidArt path={ev.prize.image_path} label={ev.prize.label} small testId="img-raid-prize" /><div><div className="eyebrow">Exclusive variant for every qualifier</div><b data-testid="text-raid-prize">{ev.prize.label}</b><div className="row-sub" style={{ color: '#e9cfae' }}>{ev.prize.standalone ? 'A standalone playable card with its own stats. Only from this raid.' : `A cosmetic look for ${ev.prize.parent_name ?? 'the selected parent card'}. Only from this raid.`}</div></div></div>
      </div>
    </section>
    {!currentRewardPolicy && !weeklyRewardsActive && <div className="notice" role="status" data-testid="notice-raid-weekly-locked">
      The top-100 placement bonus is locked at {registeredPlayers.toLocaleString()}/{rewardThreshold.toLocaleString()} registered players. The shared qualifier coin pool and event-exclusive variant are unchanged.
    </div>}

    <div className="raid-grid">
      <section className="raid-card" data-testid="section-raid-me">
        <h3>Your raider</h3>
        {me ? <Row p={me} boost={boost} meId={me.user_id} testId="row-raid-me" /> : <p className="row-sub" data-testid="text-raid-not-enrolled">{phase === 'settled' || phase === 'closing' ? 'You did not take part in this raid.' : 'Not enrolled yet. Pick a pet below.'}</p>}
        {me && canAssign && <button type="button" className="btn secondary" disabled={busy} style={{ marginTop: 12 }} data-testid="button-raid-swap-pet" onClick={() => {
          pickerRef.current?.scrollIntoView({ block: 'center' });
          pickerRef.current?.focus({ preventScroll: true });
        }}>Swap active pet</button>}
        {phase === 'settled' && me && <>
          <CompletionBonus source="raid" id={ev.id} />
          {me.qualified && <MinigameTreasureBonus game="weekly_raid" id={ev.id} />}
        </>}
        <div className={`raid-qual ${me?.qualified ? 'yes' : 'no'}`} data-testid="status-raid-qualification">{me?.qualified ? <Check size={18} /> : <Clock3 size={18} />}<div><b>{me?.qualified ? 'Qualified for weekly rewards' : 'Not qualified yet'}</b><div className="row-sub">{me?.qualified ? currentRewardPolicy
          ? 'You will share the coin pool and receive the exclusive variant. Finish in the top 10 for a custom-card voucher.'
          : `You will share the coin pool and receive the exclusive variant${weeklyRewardsActive ? ', plus a 5,000-coin bonus if you finish in the top 100' : '. The top-100 bonus is currently locked'}.`
          : me ? `Your first credited hourly strike qualifies you${nextTick && phase === 'live' ? `, expected in ${fmtLeft(nextTick - now)}` : ''}.` : 'Enroll, then land at least one hourly strike before the week closes.'}</div></div></div>
        {canAssign && <div ref={pickerRef} tabIndex={-1} style={{ marginTop: 16 }} data-testid="section-raid-picker">
          <div className="eyebrow">{me ? 'Switch pet (future hours only)' : 'Choose a pet'} · Animals or Fusions, Care Den level 2+</div>
          {me && <p className="row-sub">Your damage and reward qualification stay with you. The new pet takes over future hourly strikes; your Care Den pet is unchanged.</p>}
          {me && state.pets.length > 0 && !state.pets.some(p => p.id !== me.pet.id) && <p className="row-sub">Raise another Animal or Fusion to Care Den level 2 to swap pets.</p>}
          {state.pets.length === 0 ? <div className="empty-state" data-testid="empty-raid-pets" style={{ padding: 20 }}><h3>No eligible pets yet</h3><p>Claim a level-up to level 2 in the Care Den. Raiding never changes your companion.</p><Link href="/minigames/care" className="btn secondary" data-testid="link-raid-care-pets"><Heart size={15} />Care Den</Link></div>
            : <div className="raid-picks" role="radiogroup" aria-label="Eligible pets">{state.pets.map((p) => { const current = me?.pet.id === p.id; return <button key={p.id} type="button" role="radio" aria-checked={pick === p.id} disabled={busy || current} className={`raid-pick ${pick === p.id ? 'on' : ''} ${current ? 'current' : ''}`} onClick={() => { setPick(p.id); setAssignErr(''); }} data-testid={`button-raid-pet-${p.id}`}><RaidArt path={p.image_path} label={p.name} small /><div style={{ minWidth: 0 }}><b>{p.name}</b><span>Lv {p.level} · {petDamage(p, boost)}/hr</span><div><Elements els={p.elements} boost={boost} />{current && <span> current</span>}</div></div></button>; })}</div>}
          {chosen && <button className="btn" style={{ marginTop: 12, width: '100%' }} disabled={busy} onClick={() => void assign(chosen)} data-testid="button-raid-assign">{busy ? 'Saving...' : me ? `Switch to ${chosen.name}` : `Enroll ${chosen.name}`}<ArrowRight size={15} /></button>}
          {assignErr && <div className="notice error" role="alert" style={{ marginTop: 10 }} data-testid="error-raid-assign">{assignErr}</div>}
        </div>}
      </section>
      <section className="raid-card" data-testid="list-raid-top">
        <h3><Trophy size={16} /> Top contributors</h3>
        <p className="row-sub">{currentRewardPolicy
          ? 'The top 10 qualifiers by damage each receive one custom-card voucher.'
          : weeklyRewardsActive ? 'Top 100 qualifiers each receive 5,000 bonus coins.' : `The 5,000-coin top-100 bonus is locked below ${rewardThreshold} registered players.`}</p>
        {state.top.length ? state.top.map((p, i) => <Row key={p.user_id} p={{ ...p, rank: p.rank ?? i + 1 }} boost={boost} meId={me?.user_id} testId={`row-raid-top-${i}`} />) : <p className="row-sub" data-testid="empty-raid-top">No damage recorded yet.</p>}
      </section>
    </div>

    <section className="raid-card" data-testid="list-raid-participants" style={{ marginBottom: 16 }}>
      <h3><Crown size={16} /> All raiders</h3>
      <p className="row-sub">Every enrolled account and its current pet. Strikes land whether players are around or not.</p>
      {state.participants.length ? state.participants.map((p) => <Row key={p.user_id} p={p} boost={boost} meId={me?.user_id} testId={`row-raid-participant-${p.user_id}`} />) : <p className="row-sub" data-testid="empty-raid-participants">{page > 0 ? 'No raiders on this page.' : 'Nobody has enrolled yet. Be first.'}</p>}
      {(page > 0 || hasNext) && <div className="raid-pager"><button className="icon-btn" disabled={page === 0 || loading} onClick={() => setPage(page - 1)} aria-label="Previous raiders" data-testid="button-raid-prev"><ArrowLeft size={15} /></button><span className="row-sub" data-testid="text-raid-page">Page {page + 1} of {totalPages}</span><button className="icon-btn" disabled={!hasNext || loading} onClick={() => setPage(page + 1)} aria-label="Next raiders" data-testid="button-raid-next"><ArrowRight size={15} /></button></div>}
    </section>
    {state.upcoming && <div className="notice" data-testid="text-raid-upcoming" style={{ marginBottom: 16 }}>Next raid opens {formatRaidScheduleTime(state.upcoming.starts_at)}.</div>}
    <Rules policyVersion={rewardPolicyVersion} rewardsActive={weeklyRewardsActive} registeredPlayers={registeredPlayers} rewardThreshold={rewardThreshold} />
  </div>;
}

function Rules({ policyVersion, rewardsActive, registeredPlayers, rewardThreshold }: { policyVersion: number; rewardsActive: boolean; registeredPlayers: number; rewardThreshold: number }) {
  const currentPolicy = policyVersion >= 2;
  return <section className="raid-card raid-rules" data-testid="section-raid-rules"><h3>How the raid works</h3><ol>
    <li>Each hour (on the hour, server time) your assigned pet deals a random 1–12× its claimed Care Den level in damage.</li>
    <li>Mythical Animal cards deal 50% additional damage (1.5×) after the element boost.</li>
    <li>{currentPolicy
      ? 'At the event’s scheduled end, 10% of total damage becomes a coin pool, split evenly in whole coins among qualifiers. Leftover coins go one each by damage (highest first), then earlier enrollment, then account ID.'
      : 'At the event’s scheduled end, the total damage is split as whole coins evenly among qualifiers. Leftover coins go one each by damage (highest first), then earlier enrollment, then account ID.'}</li>
    <li>{currentPolicy
      ? 'The top 10 qualifiers by damage each receive one custom-card voucher. Every qualifier also gets the same event-exclusive variant through a private Inbox message.'
      : `${rewardsActive ? 'The top 100 qualifiers by damage each also receive 5,000 coins.' : `The top-100 placement bonus is locked because only ${registeredPlayers.toLocaleString()} of ${rewardThreshold.toLocaleString()} registered players are available.`} Every qualifier gets the same event-exclusive variant through a private inbox message.`}</li>
    <li>Each qualifier also receives one 5% treasure roll when the raid settles. This is separate from the guaranteed raid rewards.</li>
  </ol></section>;
}
