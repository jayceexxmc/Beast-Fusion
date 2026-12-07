import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { AlertTriangle, Check, Clock3, Heart, RefreshCw, Shield, Skull, Swords, Trophy } from 'lucide-react';
import { RaidArt } from '@/components/raid-art';
import { VariantAwardPreview } from '@/components/variant-award-preview';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { RaidCriticalCallout, useRaidCriticalCallout } from '@/components/raid-critical-callout';
import { errText, fmtLeft, useNow } from '@/lib/raid-ui';
import { isCurrentSoloRaidTapAttempt, SOLO_RAID_TAP_SYNC_TIMEOUT_MS, SoloRaidTapSyncTimeoutError, withSoloRaidTapTimeout, type SoloRaidTapBatch } from '@/lib/solo-raid-tap-sync';
import { setSoloRaidPresence, soloRaidAction, soloRaidState, soloRaidTap, type SoloRaidAction, type SoloRaidDen, type SoloRaidPetChoice, type SoloRaidState } from '@/lib/solo-raid-db';
import type { SoloRaidVariantEnemy } from '@/lib/solo-raid-db';
import './solo-raid-dens.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const MAX_LEVEL = 100000;
const POLL_MS = 12000;

function isMythicalAnimal(pet: { category?: string; rarity?: string | null }) {
  return pet.category === 'Animal' && ['mythical', 'mythic'].includes(String(pet.rarity ?? '').trim().toLowerCase());
}

function soloRaidDamageMultiplier(pet: { category?: string; rarity?: string | null; damage_multiplier?: number }) {
  return isMythicalAnimal(pet) ? 1.5 : pet.damage_multiplier ?? 1;
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function InjuryLabel({ injury }: { injury: { kind: string; food: number; recover_at: string } }) {
  return <span className="sd-injury"><AlertTriangle size={14} />{injury.kind === 'wounded' ? 'Severely wounded' : injury.kind} · {injury.food} food or wait until {formatDate(injury.recover_at)}</span>;
}

function DenHistory({ den, onClaim, busy }: { den: SoloRaidDen; onClaim: (den: SoloRaidDen) => void; busy: boolean }) {
  const left = Math.max(0, den.max_hp - den.total_damage);
  const needsClaim = den.status === 'defeated' && den.award && !den.award.claimed;
  const showEnemyArt = den.status !== 'defeated' || !den.award?.claimed;
  return <article className={`sd-history-card ${den.status}`} data-testid={`card-solo-raid-history-${den.id}`}>
    <div className="sd-history-heading">
      <div><div className="sd-eyebrow">{den.status === 'defeated' ? 'Den cleared' : 'Den ended'} · {formatDate(den.completed_at)}</div>
        <h3>{den.enemy_count} {den.enemy_count === 1 ? 'animal' : 'animals'} · Level {den.enemy_level}</h3></div>
      <span className={`sd-status ${den.status}`}>{den.status}</span>
    </div>
    {showEnemyArt
      ? <div className="sd-enemy-strip">{den.enemies.map((enemy, index) => <div className="sd-enemy-chip" key={`${enemy.identity}-${index}`}>
        <div className={`sd-enemy-art-wrap sd-enemy-chip-art ${den.status === 'defeated' ? 'defeated' : ''}`}>
          <RaidArt path={enemy.image_path} label={enemy.name} small />
        </div>
        <span>{enemy.name}</span>
      </div>)}</div>
      : <div className="sd-history-meta">Enemy art cleared after claiming rewards.</div>}
    <div className="sd-history-meta">{den.total_damage.toLocaleString()} / {den.max_hp.toLocaleString()} HP
      {den.status === 'defeated' && den.coin_percent != null ? ` · ${den.coin_percent}% base coin roll; 50% rate then team scaling` : ''}
    </div>
    {den.award && <div className="sd-reward-pills">
      <span>{den.award.coins.toLocaleString()} coins</span><span>{den.award.account_xp.toLocaleString()} account XP</span><span>{den.award.pet_xp.toLocaleString()} pet XP shared</span>
    </div>}
    {den.status === 'defeated' && den.award && <MinigameTreasureBonus game="solo_raid" id={den.id} />}
    {den.award?.receipt?.variants?.filter(variant => variant.newly_owned).map(variant => <div className="sd-variant-reward" key={variant.id}>
      <div><b>Standalone card earned</b><span>{variant.label}</span></div>
      <VariantAwardPreview variantId={variant.id} label={variant.label} testId={`solo-raid-variant-reward-${den.id}-${variant.id}`} />
    </div>)}
    {needsClaim && <button className="btn sd-claim" type="button" disabled={busy} onClick={() => onClaim(den)} data-testid={`button-solo-raid-claim-${den.id}`}>
      <Trophy size={16} />{busy ? 'Claiming…' : 'Claim rewards'}
    </button>}
    {den.award?.claimed && <div className="sd-claimed"><Check size={15} />Rewards claimed</div>}
    {den.status === 'abandoned' && <div className="sd-history-meta">This den ended without rewards.</div>}
    {left > 0 && den.status !== 'abandoned' && <div className="sd-history-meta">{left.toLocaleString()} HP remaining</div>}
  </article>;
}

export function SoloRaidDensPage({ refresh, notify }: { refresh: () => void; notify: Notify }) {
  const [, setLocation] = useLocation();
  const [state, setState] = useState<SoloRaidState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [levelInput, setLevelInput] = useState('10');
  const [enemyCount, setEnemyCount] = useState(1);
  const [selectedEnemyVariants, setSelectedEnemyVariants] = useState<string[]>([]);
  const [selectedPets, setSelectedPets] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { notice: criticalNotice, show: showCritical } = useRaidCriticalCallout();
  const hasCriticalBaseline = useRef(false);
  const lastHourlyCritical = useRef<string | null>(null);
  const [attackSequence, setAttackSequence] = useState(0);
  const tapQueue = useRef<{
    pending: number;
    inflight: SoloRaidTapBatch | null;
    timer: number | null;
    failed: boolean;
    error: string;
  }>({ pending: 0, inflight: null, timer: null, failed: false, error: '' });
  const keyboardTapActivation = useRef(false);
  const tapFlushRef = useRef<() => void>(() => undefined);
  const tapActionRef = useRef<() => void>(() => undefined);
  const [tapView, setTapView] = useState({ pending: 0, inflight: 0, error: '' });
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const presenceSession = useRef<string | null>(null);
  const generationRef = useRef(0);
  const serverOffset = useMemo(() => state?.server_time ? Date.parse(state.server_time) - Date.now() : 0, [state?.server_time]);
  const serverNow = useNow(serverOffset);

  useEffect(() => {
    setSelectedEnemyVariants(current => current.slice(0, enemyCount));
  }, [enemyCount]);

  const reload = useCallback(async (quiet = false) => {
    const current = ++generationRef.current;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const next = await soloRaidState();
      if (current !== generationRef.current) return;
      setState(next);
      setError('');
    } catch (cause) {
      if (current === generationRef.current) setError(errText(cause));
    } finally {
      if (current === generationRef.current) { setLoading(false); setRefreshing(false); }
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload(true);
    }, POLL_MS);
    const visible = () => { if (document.visibilityState === 'visible') void reload(true); };
    document.addEventListener('visibilitychange', visible);
    return () => { generationRef.current++; window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [reload]);
  useEffect(() => {
    if (!state) return;
    const event = state.latest_critical;
    const id = event?.id ?? null;
    if (!hasCriticalBaseline.current) {
      hasCriticalBaseline.current = true;
      lastHourlyCritical.current = id;
      return;
    }
    if (event && id !== lastHourlyCritical.current) {
      lastHourlyCritical.current = id;
      if (event.critical_hits > 0 && event.damage > 0) showCritical(event.damage);
    }
  }, [state?.latest_critical?.id, state?.latest_critical?.damage, state?.latest_critical?.critical_hits, showCritical]);
  useEffect(() => () => {
    const queue = tapQueue.current;
    if (queue.timer != null) window.clearTimeout(queue.timer);
  }, []);

  const perform = async (action: SoloRaidAction, payload: Record<string, unknown>, successMessage: string, silent = false) => {
    const key = JSON.stringify([action, payload]);
    if (!requestRef.current || requestRef.current.key !== key) requestRef.current = { key, id: crypto.randomUUID() };
    const requestId = requestRef.current.id;
    setBusy(true);
    setError('');
    try {
      await soloRaidAction(action, payload, requestId);
      requestRef.current = null;
      if (action === 'abandon') {
        const queue = tapQueue.current;
        if (queue.timer != null) window.clearTimeout(queue.timer);
        queue.pending = 0;
        queue.inflight = null;
        queue.failed = false;
        queue.error = '';
        queue.timer = null;
        setTapView({ pending: 0, inflight: 0, error: '' });
      }
      if (action === 'create') { setSelectedPets([]); setSelectedEnemyVariants([]); }
      if (!silent) notify(successMessage, 'success');
      await reload(true);
      if (action === 'claim') refresh();
    } catch (cause) {
      setError(`${errText(cause)} Retrying the same action will safely reuse its request.`);
    } finally {
      setBusy(false);
    }
  };

  const active = state?.active_den ?? null;
  useEffect(() => {
    if (active?.status !== 'active') return;
    const sessionId = presenceSession.current ?? (presenceSession.current = crypto.randomUUID());
    const updatePresence = () => {
      void setSoloRaidPresence(document.visibilityState === 'visible', active.id, sessionId).catch(() => undefined);
    };
    updatePresence();
    const timer = window.setInterval(updatePresence, 30_000);
    document.addEventListener('visibilitychange', updatePresence);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updatePresence);
      void setSoloRaidPresence(false, active.id, sessionId).catch(() => undefined);
    };
  }, [active?.id, active?.status]);
  const pendingClaims = (state?.history ?? []).filter(den => den.status === 'defeated' && den.award && !den.award.claimed);
  const pendingClaimIds = new Set(pendingClaims.map(den => den.id));
  const historyItems = (state?.history ?? []).filter(den => !pendingClaimIds.has(den.id));
  const level = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(levelInput) || 1)));
  const totalHp = enemyCount * level * 1000;
  const progressPercent = active ? Math.min(100, active.total_damage / Math.max(active.max_hp, 1) * 100) : 0;
  const countdown = active?.next_tick_at ? Math.max(0, new Date(active.next_tick_at).getTime() - serverNow) : 0;
  const left = active ? Math.max(0, active.max_hp - active.total_damage) : 0;
  const eligibleFighters = (active?.pets ?? []).filter(pet => pet.card_id && pet.status === 'active' && !pet.injury);
  let remainingDamage = active?.total_damage ?? 0;
  const enemyProgress = (active?.enemies ?? []).map(enemy => {
    const hp = Math.max(0, enemy.hp);
    const dealt = Math.min(hp, remainingDamage);
    remainingDamage -= dealt;
    const remainingHp = hp - dealt;
    return { enemy, remainingHp, healthPercent: hp > 0 ? remainingHp / hp : 0, defeated: remainingHp <= 0 };
  });
  const attackTargetProgress = enemyProgress.find(item => !item.defeated) ?? null;
  const attackTarget = attackTargetProgress?.enemy ?? null;
  const attackAnimationClass = attackSequence > 0 ? `is-attack-${attackSequence % 2 ? 'a' : 'b'}` : '';
  const damagePerTap = eligibleFighters.reduce(
    (total, pet) => total + pet.pet.level * soloRaidDamageMultiplier(pet.pet), 0,
  );
  const hasMythicalDamageBonus = eligibleFighters.some(pet => isMythicalAnimal(pet.pet));
  const tapsSyncing = tapView.pending + tapView.inflight > 0;

  useEffect(() => {
    const queue = tapQueue.current;
    if (queue.inflight?.denId === active?.id) return;
    if (queue.timer != null) window.clearTimeout(queue.timer);
    queue.pending = 0;
    queue.failed = false;
    queue.error = '';
    setTapView({ pending: 0, inflight: 0, error: '' });
  }, [active?.id]);

  const publishTapView = () => {
    const queue = tapQueue.current;
    setTapView({ pending: queue.pending, inflight: queue.inflight?.taps ?? 0, error: queue.error });
  };
  const flushManualTaps = async () => {
    const queue = tapQueue.current;
    if (queue.failed) return;
    if (!queue.inflight) {
      if (queue.pending <= 0 || !active) return;
      const taps = Math.min(20, queue.pending);
      queue.pending -= taps;
      queue.inflight = { requestId: crypto.randomUUID(), denId: active.id, taps, attempt: 0 };
    }
    const batch = queue.inflight;
    batch.attempt += 1;
    const attempt = batch.attempt;
    const isCurrentAttempt = () => isCurrentSoloRaidTapAttempt(queue.inflight, batch, attempt);
    queue.error = '';
    publishTapView();
    try {
      const result = await withSoloRaidTapTimeout(
        () => soloRaidTap({ den_id: batch.denId, taps: batch.taps }, batch.requestId),
        SOLO_RAID_TAP_SYNC_TIMEOUT_MS,
      );
      if (!isCurrentAttempt()) return;
      queue.inflight = null;
      queue.failed = false;
      queue.error = '';
      if ((result.critical_hits ?? 0) > 0 && result.damage > 0) showCritical(result.damage);
      if (result.status === 'defeated') {
        queue.pending = 0;
        notify('Solo Raid Den defeated. Claim your rewards below.', 'success');
      }
      publishTapView();
      await reload(true);
    } catch (cause) {
      if (!isCurrentAttempt()) return;
      queue.failed = true;
      queue.error = cause instanceof SoloRaidTapSyncTimeoutError
        ? 'Tap sync is taking longer than expected. Your taps are still queued; retry safely resends the same batch.'
        : `${errText(cause)} Retry will safely reuse this tap batch.`;
      publishTapView();
      return;
    } finally {
      if (isCurrentAttempt()) publishTapView();
    }
    if (queue.pending > 0 && queue.timer == null) {
      queue.timer = window.setTimeout(() => {
        queue.timer = null;
        tapFlushRef.current();
      }, 0);
    }
  };
  tapFlushRef.current = () => { void flushManualTaps(); };
  const queueManualTap = () => {
    if (!active || active.status !== 'active' || busy || damagePerTap <= 0) return;
    if (tapQueue.current.failed) return;
    setAttackSequence(sequence => sequence + 1);
    const queue = tapQueue.current;
    queue.pending += 1;
    publishTapView();
    if (!queue.failed && !queue.inflight && queue.timer == null) {
      queue.timer = window.setTimeout(() => {
        queue.timer = null;
        tapFlushRef.current();
      }, 500);
    }
  };
  tapActionRef.current = queueManualTap;
  const autoTapActive = Boolean(active?.status === 'active' && damagePerTap > 0);
  useEffect(() => {
    if (!autoTapActive) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') tapActionRef.current();
    }, 250);
    return () => window.clearInterval(timer);
  }, [active?.id, autoTapActive]);
  const retryManualTaps = () => {
    const queue = tapQueue.current;
    if (!queue.failed || !queue.inflight || queue.inflight.denId !== active?.id) return;
    queue.failed = false;
    queue.error = '';
    publishTapView();
    tapFlushRef.current();
  };

  const togglePet = (pet: SoloRaidPetChoice) => {
    if (!pet.eligible) return;
    setSelectedPets(current => current.includes(pet.card_id)
      ? current.filter(id => id !== pet.card_id)
      : current.length < 5 ? [...current, pet.card_id] : current);
  };
  const toggleEnemyVariant = (variant: SoloRaidVariantEnemy) => {
    if (variant.owned) return;
    setSelectedEnemyVariants(current => current.includes(variant.id)
      ? current.filter(id => id !== variant.id)
      : current.length < enemyCount ? [...current, variant.id] : current);
  };

  const startDen = () => {
    if (selectedPets.length < 1) return setError('Choose at least one available Care Den pet.');
    if (selectedEnemyVariants.length > enemyCount) return setError('Choose no more standalone variant enemies than the den enemy count.');
    void perform('create', { enemy_count: enemyCount, enemy_level: level, enemy_variant_ids: selectedEnemyVariants, card_ids: selectedPets }, 'Solo Raid Den started.');
  };

  const claim = (den: SoloRaidDen) => void perform('claim', { den_id: den.id }, 'Solo Raid Den rewards claimed.');
  const abandon = () => {
    if (!active || !window.confirm('Abandon this den? Its pets will stop fighting, and it will not award coins or XP.')) return;
    void perform('abandon', { den_id: active.id }, 'Solo Raid Den abandoned.');
  };
  const recover = (denId: string, cardId: string) => void perform('recover', { den_id: denId, card_id: cardId }, 'Pet recovered.');
  const openRaidRecovery = (roomId: string) => setLocation(`/raids?room=${roomId}`);

  return <div className="page-wrap solo-den" data-testid="page-solo-raid-dens">
    <div className="page-heading">
      <div><div className="sd-eyebrow">Raid mode · solo play</div><h1>Solo Raid <span>Dens</span></h1>
        <p className="subhead">Send a team of Care Den pets against randomly selected catalog animals or standalone raid variants. Keep this screen visible for 4 automatic strikes per second; you can still add manual strikes. No other players can join.</p></div>
      <div className="sd-heading-actions">
        <button className="btn secondary" type="button" onClick={() => void reload(true)} disabled={refreshing} aria-label="Refresh Solo Raid Dens" data-testid="button-solo-raid-refresh"><RefreshCw size={15} />{refreshing ? 'Refreshing…' : 'Refresh'}</button>
        <button className="btn ghost" type="button" onClick={() => setLocation('/raids')}><Swords size={15} />Room Raids</button>
      </div>
    </div>

    {error && <div className="notice error sd-alert" role="alert" data-testid="error-solo-raid">{error}</div>}
    <RaidCriticalCallout notice={criticalNotice} testId="text-solo-raid-critical" />
    {loading && !state ? <div className="loading-shimmer" style={{ height: 220 }} aria-busy="true" />
      : !state ? <div className="notice error" role="alert">Solo Raid Den information could not be loaded.</div>
        : <>
          {pendingClaims.length > 0 && <section className="sd-panel sd-pending-claims" data-testid="section-solo-raid-pending-claims">
            <div className="sd-eyebrow">Defeated den · rewards waiting</div>
            <h2>Claim your raid rewards</h2>
            <p>The defeated enemies stay here until you claim the rewards below.</p>
            <div className="sd-pending-claim-list">
              {pendingClaims.map(den => <DenHistory key={den.id} den={den} onClaim={claim} busy={busy} />)}
            </div>
          </section>}
          {active ? <section className="sd-panel sd-active" data-testid="section-solo-raid-active">
            <div className="sd-active-title">
              <div><div className="sd-eyebrow">Your active den</div><h2>{active.enemy_count} {active.enemy_count === 1 ? 'animal' : 'animals'} · Level {active.enemy_level}</h2>
                <p>Started {formatDate(active.created_at)}</p></div>
              <span className="sd-status active">In progress</span>
            </div>
            <div className="sd-hp-line"><span>{left.toLocaleString()} HP left</span><span>{active.max_hp.toLocaleString()} total HP</span></div>
            <div className="sd-health" role="progressbar" aria-label="Den health remaining" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100 - progressPercent)}>
              <i style={{ transform: `scaleX(${Math.max(0, 1 - progressPercent / 100)})` }} />
            </div>
            {attackTarget && eligibleFighters.length > 0 && <div className="sd-attack-stage"
              aria-label={`Your active pets attack ${attackTarget.name}`}
              data-testid="solo-raid-attack-animation">
              <div className="sd-attack-pets" aria-label="Active pets">
                {eligibleFighters.map((fighter, index) => <div
                  className={`sd-attack-pet ${attackAnimationClass}`}
                  style={{ animationDelay: `${Math.min(index, 4) * 8}ms` }}
                  key={`${active.id}-${fighter.slot_number}`}>
                  <RaidArt path={fighter.pet.image_path} label={fighter.pet.name} small />
                </div>)}
              </div>
              <div className={`sd-attack-impact ${attackAnimationClass}`} aria-hidden="true">
                <Swords size={22} />
              </div>
              <div className={`sd-attack-enemy ${attackAnimationClass}`}>
                <div className={`sd-enemy-art-wrap sd-attack-enemy-art ${attackTargetProgress!.healthPercent <= 0.1 ? 'low-health' : ''}`}
                  data-testid={`img-solo-raid-target-${attackTarget.identity}`}>
                  <RaidArt path={attackTarget.image_path} label={attackTarget.name} small />
                  {attackTargetProgress!.healthPercent <= 0.5 && <span className="sd-enemy-sweat" role="img" aria-label="Enemy is below half health">💦</span>}
                </div>
                <span>{attackTarget.name}</span>
              </div>
            </div>}
            <div className="sd-enemies" aria-label="Raid den enemies">
              {enemyProgress.map(({ enemy, remainingHp, healthPercent, defeated }) => <article className={`sd-enemy-card ${defeated ? 'defeated' : ''}`}
                key={`${enemy.identity}-${enemy.name}`}>
                <div className={`sd-enemy-art-wrap ${defeated ? 'defeated' : ''} ${!defeated && healthPercent <= 0.1 ? 'low-health' : ''}`}
                  data-testid={`img-solo-raid-enemy-${enemy.identity}`}>
                  <RaidArt path={enemy.image_path} label={enemy.name} />
                  {!defeated && healthPercent <= 0.5 && <span className="sd-enemy-sweat" role="img" aria-label="Enemy is below half health">💦</span>}
                </div>
                <div><b>{enemy.name}</b><span>{enemy.element ?? 'Animal'} · {remainingHp.toLocaleString()} / {enemy.hp.toLocaleString()} HP{defeated ? ' · Defeated' : ''}</span></div>
              </article>)}
            </div>
            <div className="sd-tap-preview" role="group" aria-label={`Base combined damage per tap: ${damagePerTap.toLocaleString()}`} data-testid="text-solo-raid-damage-preview">
              <span>Base combined damage per tap</span>
              <strong>+{damagePerTap.toLocaleString()}</strong>
              <small>{eligibleFighters.length ? `${eligibleFighters.length} active, uninjured pet${eligibleFighters.length === 1 ? '' : 's'} contribute${hasMythicalDamageBonus ? '; Mythical Animals add 50% damage.' : '.'}` : 'No active, uninjured pets can strike right now.'}</small>
              {damagePerTap > 0 && <small>Critical hits deal 2× damage. Each pet starts at 5% chance, plus 0.01 percentage point per trained Luck point.</small>}
              {damagePerTap > 0 && <small className="sd-auto-rate">
                Visible-screen auto-strikes: 4 taps/s × {damagePerTap.toLocaleString()} damage = {(damagePerTap * 4).toLocaleString()} damage/s ({(damagePerTap * 240).toLocaleString()}/min). Hiding or leaving this screen pauses them.
              </small>}
            </div>
            <button type="button" className="sd-manual-strike" disabled={busy || active.status !== 'active' || damagePerTap <= 0 || Boolean(tapView.error)}
              onClick={(event) => {
                if (event.detail === 0 && keyboardTapActivation.current) {
                  keyboardTapActivation.current = false;
                  return;
                }
                queueManualTap();
              }}
              aria-label={`Add one manual strike. ${damagePerTap.toLocaleString()} combined damage per tap from active, uninjured pets. Automatic strikes add 4 taps per second while this screen is visible.`}
              onKeyDown={(event) => {
                if (event.key !== ' ' && event.key !== 'Enter') return;
                event.preventDefault();
                keyboardTapActivation.current = true;
                queueManualTap();
              }}
              onKeyUp={(event) => {
                if (event.key !== ' ' && event.key !== 'Enter') return;
                event.preventDefault();
                window.setTimeout(() => { keyboardTapActivation.current = false; }, 0);
              }}
              aria-keyshortcuts="Space Enter"
              data-testid="button-solo-raid-manual-tap">
              <Swords size={22} aria-hidden="true" />
              <span><strong>{busy ? 'Please wait…' : 'Add a manual strike'}</strong>
                <small>{tapView.error ? 'Tap syncing paused. Retry the queued taps below to continue.' : damagePerTap > 0 ? `${damagePerTap.toLocaleString()} combined damage per tap · screen auto-strikes 4 times/sec while visible` : 'No active, uninjured pets can strike right now'}</small>
              </span>
            </button>
            {(tapView.pending > 0 || tapView.inflight > 0) && <div className="sd-tap-status" role="status" data-testid="text-solo-raid-tap-status">
              {tapView.pending > 0 && <span>{tapView.pending.toLocaleString()} taps waiting to sync</span>}
              {tapView.inflight > 0 && <span>Syncing {tapView.inflight} tap{tapView.inflight === 1 ? '' : 's'}</span>}
            </div>}
            {tapView.error && <div className="notice error sd-tap-error" role="alert">
              {tapView.error} <button className="text-link eco-linkbtn" type="button" onClick={retryManualTaps} data-testid="button-solo-raid-retry-tap">Retry taps</button>
            </div>}
            <div className="sd-tick"><Clock3 size={16} />Next passive strike in {fmtLeft(countdown)} · refreshed {formatDate(active.last_tick_at)}</div>
            <h3 className="sd-section-title"><Heart size={17} />Your fighting pets</h3>
            <div className="sd-team">
              {(active.pets ?? []).map(pet => <article className="sd-pet-card" key={`${active.id}-${pet.slot_number}`}>
                <RaidArt path={pet.pet.image_path} label={pet.pet.name} small />
                <div className="sd-pet-info"><b>{pet.pet.name}</b><span>Level {pet.pet.level} · {pet.damage.toLocaleString()} damage</span>
                  {isMythicalAnimal(pet.pet) && <span className="sd-mythic">Mythical Animal · +50% damage</span>}
                  {pet.injury && <InjuryLabel injury={pet.injury} />}
                  {pet.status === 'withdrawn' && <span className="sd-injury">No longer owned · removed from this team</span>}
                </div>
                {pet.injury && pet.card_id && <button className="btn secondary sd-recover" disabled={busy || tapsSyncing} onClick={() => recover(active.id, pet.card_id!)}>Recover · {pet.injury.food} food</button>}
              </article>)}
            </div>
            <div className="sd-active-footer"><span>This screen auto-strikes 4 times per second while visible; hiding it pauses those strikes. The separate hourly attacks continue, and injury chance applies to hourly strikes only.</span>
              <button className="btn danger" type="button" disabled={busy || (tapsSyncing && !tapView.error)} onClick={abandon} data-testid="button-solo-raid-abandon">Abandon den</button></div>
          </section> : <section className="sd-panel" data-testid="section-solo-raid-create">
            <div className="sd-eyebrow">Start a den</div><h2>Choose your challenge</h2>
            <p>Enemies are sampled from active catalog Animals with public art. Choose an enemy level and team size; you can replace random enemies with available standalone variants.</p>
            <div className="sd-form-grid">
              <label className="sd-field"><span>Number of enemies</span>
                <select value={enemyCount} onChange={event => setEnemyCount(Number(event.target.value))} data-testid="select-solo-raid-enemy-count">
                  {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value} {value === 1 ? 'animal' : 'animals'}</option>)}
                </select>
              </label>
              <label className="sd-field"><span>Enemy level (1–{MAX_LEVEL.toLocaleString()})</span>
                <input type="number" inputMode="numeric" min={1} max={MAX_LEVEL} step={1} value={levelInput}
                  onChange={event => setLevelInput(event.target.value)} onBlur={() => setLevelInput(String(level))}
                  data-testid="input-solo-raid-enemy-level" />
              </label>
            </div>
            <div className="sd-reward-preview" data-testid="text-solo-raid-reward-preview">
              <b><Shield size={17} />Before you generate a den</b>
              <p><strong>{enemyCount} × level {level} × 1,000 HP = {totalHp.toLocaleString()} total enemy HP.</strong></p>
              <p>Defeat rewards are half of the former one-pet amount for coins, account XP, and total pet XP. Each additional pet reduces the halved one-pet baseline by one-fifth, so teams of 1–5 receive 50%, 40%, 30%, 20%, or 10% of the former amount. Final values appear after the den is defeated.</p>
              <p>Each completed den also rolls once for a bonus treasure with a 5% chance.</p>
              <p>Total pet XP matches the coin reward and is split as evenly as possible among your selected pets.</p>
              <p>Your team automatically strikes 4 times per second while this screen is visible; hiding or leaving pauses those strikes. Each eligible pet also attacks separately once per hour with 10–100 taps × its level. Mythical Animals deal 50% extra damage. The usual 5% injury chance applies to hourly attacks.</p>
            </div>
            {(state.den_variants?.length ?? 0) > 0 && <div className="sd-variant-enemy-picker" data-testid="section-solo-raid-variant-enemies">
              <div className="sd-team-header"><div><h3><Skull size={17} />Standalone variant enemies</h3>
                <p>Choose up to {enemyCount}. If you defeat and claim one, it adds that unique card to your collection once.</p></div>
                <span>{selectedEnemyVariants.length}/{enemyCount}</span>
              </div>
              <div className="sd-pet-picker">
                {state.den_variants!.map(variant => {
                  const selected = selectedEnemyVariants.includes(variant.id);
                  return <button key={variant.id} className={`sd-choice ${selected ? 'selected' : ''} ${variant.owned ? 'disabled' : ''}`}
                    type="button" disabled={variant.owned || (!selected && selectedEnemyVariants.length >= enemyCount)}
                    aria-pressed={selected} onClick={() => toggleEnemyVariant(variant)}
                    data-testid={`button-solo-raid-variant-enemy-${variant.id}`}>
                    <RaidArt path={variant.image_path} label={variant.label} small />
                    <span className="sd-choice-copy"><b>{variant.label}</b><span>{variant.standalone_stats?.element ?? 'Standalone'} · {variant.standalone_stats?.rarity ?? 'Card'}</span>
                      <span>{variant.owned ? 'Already collected' : 'A unique card reward when claimed'}</span>
                    </span><span className="sd-check" aria-hidden="true">{selected ? <Check size={18} /> : '+'}</span>
                  </button>;
                })}
              </div>
            </div>}
            <div className="sd-team-header"><div><h3><Heart size={17} />Choose your pets</h3><p>Care Den pets level 2 or higher · select up to five · {selectedPets.length}/5 selected</p></div></div>
            {state.pets.length === 0 ? <div className="sd-empty"><Heart size={18} /><div><b>No eligible pets in Care Den slots</b><p>Assign pets to Care Den slots and raise them to level 2 first.</p><button className="btn secondary" type="button" onClick={() => setLocation('/minigames/care')}>Open Care Den</button></div></div>
              : <div className="sd-pet-picker">{state.pets.map(pet => {
                const selected = selectedPets.includes(pet.card_id);
                const reason = pet.busy_room ? 'Already fighting in a Room Raid'
                  : pet.busy_solo ? 'Already fighting in a Solo Raid Den'
                    : pet.care_injured_until ? 'Injured in the Care Den — heal there first'
                        : pet.solo_injury ? 'Recover this pet before starting another den'
                          : pet.room_injury ? 'Recover this pet in its Room Raid first'
                        : null;
                return <div className={`sd-choice ${selected ? 'selected' : ''} ${!pet.eligible ? 'disabled' : ''}`} key={pet.card_id}>
                  <button className="sd-choice-main" type="button" disabled={!pet.eligible || (!selected && selectedPets.length >= 5)}
                    aria-pressed={selected} onClick={() => togglePet(pet)} data-testid={`button-solo-raid-pet-${pet.card_id}`}>
                    <RaidArt path={pet.pet.image_path} label={pet.pet.name} small />
                    <span className="sd-choice-copy"><b>{pet.pet.name}</b><span>Level {pet.pet.level} · {pet.pet.elements.join(' / ') || 'No element'}</span>
                      <span>About {(pet.pet.level * 10 * soloRaidDamageMultiplier(pet.pet)).toLocaleString()}–{(pet.pet.level * 100 * soloRaidDamageMultiplier(pet.pet)).toLocaleString()} damage per hour{isMythicalAnimal(pet.pet) ? ' · +50%' : ''}</span>
                      {reason && <span className="sd-disabled-reason">{reason}</span>}
                    </span><span className="sd-check" aria-hidden="true">{selected ? <Check size={18} /> : '+'}</span>
                  </button>
                  {pet.solo_injury && <div className="sd-choice-injury"><InjuryLabel injury={pet.solo_injury} />
                    <button className="text-link eco-linkbtn" type="button" disabled={busy} onClick={() => recover(pet.solo_injury!.den_id, pet.card_id)}>Recover · {pet.solo_injury.food} food</button>
                  </div>}
                  {pet.room_injury && <div className="sd-choice-injury"><InjuryLabel injury={pet.room_injury} />
                    <button className="text-link eco-linkbtn" type="button" onClick={() => openRaidRecovery(pet.room_injury!.den_id)}>Open Room Raid to recover</button>
                  </div>}
                </div>;
              })}</div>}
            <button className="btn sd-start" type="button" disabled={busy || selectedPets.length === 0} onClick={startDen} data-testid="button-solo-raid-start">
              <Skull size={17} />{busy ? 'Generating den…' : 'Generate Solo Raid Den'}
            </button>
          </section>}

          <section className="sd-panel" data-testid="section-solo-raid-rules">
            <div className="sd-eyebrow">How Solo Raid Dens work</div><h2>One team. Hourly strikes.</h2>
            <div className="sd-rules-grid">
              <div><span>01</span><p>Choose 1–5 enemies and a level from 1 to 100,000. Each randomly selected public-art Animal has {level.toLocaleString()} × 1,000 HP.</p></div>
              <div><span>02</span><p>Send up to five of your Care Den pets. The team auto-strikes 4 times per second while this screen is visible; a manual tap adds another strike. Separate hourly attacks continue. Pets in another Raid or still injured cannot be selected.</p></div>
              <div><span>03</span><p>Defeat all enemy HP to earn coins, account XP, and total Pet XP. Each additional selected pet reduces all three rewards by 20% of the one-pet amount; total Pet XP is split as evenly as possible across your selected team.</p></div>
              <div><span>04</span><p>Each pet has a 5% hourly injury chance and can recover with food or time.</p></div>
            </div>
          </section>

          <section className="sd-panel" data-testid="section-solo-raid-history">
            <div className="sd-history-title"><div><div className="sd-eyebrow">Your dens</div><h2>Recent history</h2></div>
              {refreshing && <span className="sd-history-meta"><RefreshCw size={13} />Refreshing</span>}</div>
            {historyItems.length ? <div className="sd-history-list">{historyItems.map(den => <DenHistory key={den.id} den={den} onClaim={claim} busy={busy} />)}</div>
              : <div className="sd-empty"><Clock3 size={18} /><p>No completed or abandoned dens yet.</p></div>}
          </section>
        </>}
  </div>;
}
