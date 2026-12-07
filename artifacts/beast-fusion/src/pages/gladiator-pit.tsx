import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { createPortal } from 'react-dom';
import { ArrowLeft, BadgeDollarSign, Check, Clock3, Coins, RefreshCw, Shield, Sparkles, Swords, Trophy } from 'lucide-react';
import { RaidArt } from '@/components/raid-art';
import { MinigameTreasureBonus } from '@/components/minigame-treasure-bonus';
import { requireDb } from '@/lib/beast-db';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { errText, fmtLeft, useNow } from '@/lib/raid-ui';
import { gladiatorAction, gladiatorState, type GladiatorFighter, type GladiatorHistory, type GladiatorState } from '@/lib/gladiator-pit-db';
import { chooseGladiatorVisualAttacker, gladiatorVisualAttackHits, gladiatorVisualRecoveryMs, GLADIATOR_LUNGE_MS } from '@/lib/gladiator-pit-animation';
import { reconcileGladiatorSelection } from '@/lib/gladiator-pit-selection';
import { isDoubleWeekendActive } from '@/lib/double-weekend';
import './gladiator-pit.css';

const MAX_WAGER = 5000;
const POLL_MS = 15000;
type Notify = (text: string, tone?: 'error' | 'success') => void;
type AttackAnimation = { attackerIdentity: string; defenderIdentity: string; hits: number };

function easternDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}
function profitFor(wager: number, profitMilli: number) {
  return Math.floor(wager * profitMilli / 1000);
}
function oddsText(value: number) {
  return `${(value / 1000).toFixed(2)}×`;
}
function winChanceText(value: number) {
  return `${(value / 100).toFixed(2)}%`;
}

function LossWarning({ wager, profitAtRisk, legacy = false }: { wager: number; profitAtRisk: number; legacy?: boolean }) {
  const totalLoss = wager + profitAtRisk;
  return <p className="gp-loss-warning" role="note" data-testid="text-gladiator-loss-warning">
    <strong>Loss warning:</strong> If your pick loses, you lose {totalLoss.toLocaleString()} coins total
    {profitAtRisk > 0 ? ` (${wager.toLocaleString()} wager + ${profitAtRisk.toLocaleString()} potential profit)` : ` (${wager.toLocaleString()} wager)`}.
    {legacy ? ' This bet was placed before the full-risk rule; only its wager is at risk.' : ' The full amount is reserved when you place the bet. Cancel before the fight begins to receive it back.'}
  </p>;
}

function publicFighterArt(path: string | null) {
  if (!path) return null;
  return /^(shared|discovery):/.test(path) ? path : `shared:${path}`;
}

function FighterCard({ fighter, wager, selected, onSelect, disabled, side, attack }: {
  fighter: GladiatorFighter; wager: number; selected: boolean; onSelect: () => void; disabled: boolean;
  side: 'left' | 'right'; attack: AttackAnimation | null;
}) {
  const profit = profitFor(wager, fighter.profit_multiplier_milli);
  const isAttacking = attack?.attackerIdentity === fighter.identity;
  const isDefending = attack?.defenderIdentity === fighter.identity;
  return <button className={`gp-fighter${selected ? ' chosen' : ''}${isAttacking ? ' is-attacking' : ''}`} type="button" aria-pressed={selected}
    onClick={onSelect} disabled={disabled} data-testid={`button-gladiator-fighter-${fighter.identity}`}>
    <span className={`gp-fighter-art${isAttacking ? ' is-attacking' : ''}${isDefending ? ' is-defending' : ''}`}
      data-side={side} data-hits={isAttacking ? attack.hits : undefined}>
      <RaidArt path={publicFighterArt(fighter.image_path)} label={fighter.name} />
    </span>
    <span className="gp-fighter-details">
      <strong>{fighter.name}</strong>
      <span>{fighter.rarity} · {fighter.element || 'No element'} · Power {fighter.power}</span>
      <span className="gp-odds">{winChanceText(fighter.win_chance_bps)} win chance</span>
      <span className="gp-profit">+{oddsText(fighter.profit_multiplier_milli)} profit</span>
      <span className="gp-payout">Win: +{profit.toLocaleString()} coins net</span>
      <span className="gp-loss-amount">Lose: −{(wager + profit).toLocaleString()} coins total</span>
    </span>
    <span className="gp-radio" aria-hidden="true">{selected ? <Check size={15} strokeWidth={3} /> : null}</span>
  </button>;
}

function HistoryCard({ bet }: { bet: GladiatorHistory }) {
  const winner = bet.winner_identity === bet.fighter_a.identity ? bet.fighter_a : bet.winner_identity === bet.fighter_b.identity ? bet.fighter_b : null;
  const chosen = bet.fighter_identity === bet.fighter_a.identity ? bet.fighter_a : bet.fighter_b;
  return <article className={`gp-history-item ${bet.status}`}>
    <div className="gp-history-top"><span>{easternDate(bet.hour_start)}</span><b className={`gp-badge ${bet.status}`}>{bet.status}</b></div>
    <div className="gp-history-fight">
      <RaidArt path={publicFighterArt(chosen.image_path)} label={chosen.name} small />
      <div><strong>You backed {chosen.name}</strong><span>Bet {bet.wager.toLocaleString()} coins</span></div>
      {winner && <div className="gp-history-winner"><Trophy size={14} /><span>{winner.name}</span></div>}
    </div>
    {bet.status === 'won' && <p className="gp-history-reward">+{bet.profit.toLocaleString()} net profit · +{bet.account_xp} account XP · wager and risk reserve returned · automatically settled</p>}
    {bet.status === 'lost' && <p className="gp-history-reward">{bet.coin_shields_used ? `Coin Shields ×${bet.coin_shields_used} were spent and protected the full ${(bet.wager + (bet.profit_at_risk ?? 0)).toLocaleString()}-coin loss.` : `Lost ${(bet.wager + (bet.profit_at_risk ?? 0)).toLocaleString()} coins total.`} Automatically settled when the fight ended · +{bet.account_xp} account XP.</p>}
    {bet.status === 'won' && (bet.coin_shields_used ?? 0) > 0 && <p className="gp-history-reward">Coin Shields ×{bet.coin_shields_used} spent on this bet, including the win.</p>}
    {bet.status === 'cancelled' && <p className="gp-history-reward">Wager and risk reserve refunded before the fight.</p>}
    {bet.status === 'won' && <p className="gp-history-reward">Total paid: +{(bet.wager + bet.profit + (bet.profit_at_risk ?? 0)).toLocaleString()} coins.</p>}
  </article>;
}

export function GladiatorPitPage({ refresh, notify }: { refresh: () => void; notify: Notify }) {
  const weekendMultiplier = isDoubleWeekendActive() ? 2 : 1;
  const [state, setState] = useState<GladiatorState | null>(null);
  const [attackAnimation, setAttackAnimation] = useState<AttackAnimation | null>(null);
  const [motionReduced, setMotionReduced] = useState(shouldReduceMotion);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedIdentity, setSelectedIdentity] = useState('');
  const [wagerInput, setWagerInput] = useState('1000');
  const [busy, setBusy] = useState(false);
  const recentHistory = useMemo(() => [...(state?.history ?? [])]
    .sort((a, b) => Date.parse(b.hour_start) - Date.parse(a.hour_start) || Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 3), [state?.history]);
  const [betConfirmation, setBetConfirmation] = useState<{
    fightId: string;
    fighterIdentity: string;
    fighterName: string;
    wager: number;
    profit: number;
    lossTotal: number;
  } | null>(null);
  const [confirmationPosition, setConfirmationPosition] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const placeBetButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationDialogRef = useRef<HTMLElement>(null);
  const requestRef = useRef<{ key: string; id: string } | null>(null);
  const generation = useRef(0);
  const selectedFightId = useRef<string | null>(null);
  const selectedFighterIdentity = useRef('');
  const serverOffset = useMemo(() => state?.server_time ? Date.parse(state.server_time) - Date.now() : 0, [state?.server_time]);
  const now = useNow(serverOffset);
  const secondsLeft = state?.fight ? Math.max(0, new Date(state.fight.hour_end).getTime() - now) : 0;
  const fightIsOpen = state?.fight?.status === 'open' && secondsLeft > 0;
  const wager = Math.max(1, Math.min(MAX_WAGER, Math.floor(Number(wagerInput) || 1)));
  const negativeBalance = (state?.balance ?? 0) < 0;
  const selectedFighter = state?.fight?.fighters.find(item => item.identity === selectedIdentity);
  const selectedProfit = selectedFighter ? profitFor(wager, selectedFighter.profit_multiplier_milli) : 0;
  const fighterA = state?.fight?.fighters[0];
  const fighterB = state?.fight?.fighters[1];

  useEffect(() => {
    const updateMotionPreference = () => setMotionReduced(shouldReduceMotion());
    window.addEventListener('beast-motion-preference-change', updateMotionPreference);
    return () => window.removeEventListener('beast-motion-preference-change', updateMotionPreference);
  }, []);

  useEffect(() => {
    if (!fightIsOpen || motionReduced || !fighterA || !fighterB) {
      setAttackAnimation(null);
      return;
    }

    let cancelled = false;
    let attackTimer: number | undefined;
    let recoveryTimer: number | undefined;
    const fighters = [fighterA, fighterB];
    setAttackAnimation(null);

    const scheduleAttack = (delay: number) => {
      attackTimer = window.setTimeout(() => {
        if (cancelled) return;
        const attacker = chooseGladiatorVisualAttacker(fighters);
        const defender = fighters.find(fighter => fighter.identity !== attacker?.identity);
        if (!attacker || !defender) return;
        const hits = gladiatorVisualAttackHits(attacker.win_chance_bps);
        setAttackAnimation({ attackerIdentity: attacker.identity, defenderIdentity: defender.identity, hits });
        recoveryTimer = window.setTimeout(() => {
          if (cancelled) return;
          setAttackAnimation(null);
          scheduleAttack(gladiatorVisualRecoveryMs(attacker.win_chance_bps));
        }, hits * GLADIATOR_LUNGE_MS);
      }, delay);
    };

    scheduleAttack(850 + Math.random() * 650);
    return () => {
      cancelled = true;
      if (attackTimer !== undefined) window.clearTimeout(attackTimer);
      if (recoveryTimer !== undefined) window.clearTimeout(recoveryTimer);
    };
  }, [
    fightIsOpen,
    motionReduced,
    state?.fight?.id,
    fighterA?.identity,
    fighterA?.win_chance_bps,
    fighterB?.identity,
    fighterB?.win_chance_bps,
  ]);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);

  useLayoutEffect(() => {
    if (!betConfirmation) {
      setConfirmationPosition(null);
      return;
    }

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let placementFrame = 0;
    let focusFrame = 0;
    const placeDialog = () => {
      const anchor = placeBetButtonRef.current?.getBoundingClientRect();
      const dialog = confirmationDialogRef.current;
      if (!anchor || !dialog) return;

      const visualViewport = window.visualViewport;
      const viewportLeft = visualViewport?.offsetLeft ?? 0;
      const viewportTop = visualViewport?.offsetTop ?? 0;
      const viewportWidth = visualViewport?.width ?? window.innerWidth;
      const viewportHeight = visualViewport?.height ?? window.innerHeight;
      const nav = document.querySelector<HTMLElement>('.mobile-nav');
      const navTop = nav && getComputedStyle(nav).display !== 'none'
        ? nav.getBoundingClientRect().top - 12
        : viewportTop + viewportHeight - 12;
      const topLimit = viewportTop + 12;
      const bottomLimit = Math.max(topLimit + 160, navTop);
      const width = Math.min(520, viewportWidth - 24);
      const height = dialog.offsetHeight;
      const left = Math.max(viewportLeft + 12, Math.min(
        anchor.left + anchor.width / 2 - width / 2,
        viewportLeft + viewportWidth - width - 12,
      ));
      const topAbove = anchor.top - height - 10;
      let top = topAbove >= topLimit ? topAbove : anchor.bottom + 10;
      top = Math.max(topLimit, Math.min(top, bottomLimit - height));
      const maxHeight = Math.max(160, bottomLimit - topLimit);

      setConfirmationPosition(previous =>
        previous?.top === top && previous.left === left && previous.width === width && previous.maxHeight === maxHeight
          ? previous
          : { top, left, width, maxHeight });
    };

    const schedulePlacement = () => {
      cancelAnimationFrame(placementFrame);
      placementFrame = requestAnimationFrame(placeDialog);
    };
    schedulePlacement();
    const resizeObserver = confirmationDialogRef.current ? new ResizeObserver(schedulePlacement) : null;
    if (confirmationDialogRef.current) resizeObserver?.observe(confirmationDialogRef.current);
    window.addEventListener('resize', schedulePlacement);
    window.addEventListener('scroll', schedulePlacement, true);
    window.visualViewport?.addEventListener('resize', schedulePlacement);
    window.visualViewport?.addEventListener('scroll', schedulePlacement);
    focusFrame = requestAnimationFrame(() => confirmationDialogRef.current?.focus({ preventScroll: true }));

    return () => {
      cancelAnimationFrame(placementFrame);
      cancelAnimationFrame(focusFrame);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', schedulePlacement);
      window.removeEventListener('scroll', schedulePlacement, true);
      window.visualViewport?.removeEventListener('resize', schedulePlacement);
      window.visualViewport?.removeEventListener('scroll', schedulePlacement);
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
      else if (placeBetButtonRef.current?.isConnected) placeBetButtonRef.current.focus({ preventScroll: true });
    };
  }, [betConfirmation]);

  const load = useCallback(async (quiet = false) => {
    const request = ++generation.current;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const next = await gladiatorState();
      if (request !== generation.current) return;
      setState(next);
      const selection = reconcileGladiatorSelection({
        previousFightId: selectedFightId.current,
        previousFighterIdentity: selectedFighterIdentity.current,
        nextFightId: next.fight?.id ?? null,
        fighterIdentities: next.fight?.fighters.map(fighter => fighter.identity) ?? [],
        betFighterIdentity: next.bet?.fighter_identity,
      });
      selectedFightId.current = selection.fightId;
      selectedFighterIdentity.current = selection.fighterIdentity;
      setSelectedIdentity(selection.fighterIdentity);
      setError('');
    } catch (cause) {
      if (request === generation.current) setError(errText(cause));
    } finally {
      if (request === generation.current) { setLoading(false); setRefreshing(false); }
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, POLL_MS);
    const visible = () => { if (document.visibilityState === 'visible') void load(true); };
    const authListener = requireDb().auth.onAuthStateChange(() => {
      setState(null);
      selectedFightId.current = null;
      selectedFighterIdentity.current = '';
      setSelectedIdentity('');
      generation.current++;
      void load();
    });
    window.addEventListener('focus', visible);
    window.addEventListener('online', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', visible);
      window.removeEventListener('online', visible);
      document.removeEventListener('visibilitychange', visible);
      void authListener.data.subscription.unsubscribe();
    };
  }, [load]);

  const perform = async (action: 'bet' | 'cancel' | 'claim', payload: Record<string, unknown>, message: string) => {
    const key = JSON.stringify([action, payload]);
    if (!requestRef.current || requestRef.current.key !== key) requestRef.current = { key, id: crypto.randomUUID() };
    const requestId = requestRef.current.id;
    setBusy(true);
    setError('');
    try {
      await gladiatorAction(action, payload, requestId);
      requestRef.current = null;
      notify(message, 'success');
      await load(true);
      refresh();
    } catch (cause) {
      setError(`${errText(cause)} Retrying the same action will safely reuse its request.`);
    } finally { setBusy(false); }
  };

  const placeBet = () => {
    if (!state?.fight || !selectedIdentity) return;
    if (negativeBalance) {
      setError('Your coin balance is below zero. Bring it back to zero or higher before placing a new bet.');
      return;
    }
    if (!Number.isInteger(Number(wagerInput)) || Number(wagerInput) < 1 || Number(wagerInput) > MAX_WAGER) {
      setError('Enter a whole-number bet from 1 to 5,000 coins.');
      return;
    }
    const fighter = state.fight.fighters.find(item => item.identity === selectedIdentity);
    if (!fighter) return;
    const estimatedProfit = profitFor(wager, fighter.profit_multiplier_milli);
    const totalRisk = wager + estimatedProfit;
    setError('');
    setBetConfirmation({
      fightId: state.fight.id,
      fighterIdentity: selectedIdentity,
      fighterName: fighter.name,
      wager,
      profit: estimatedProfit,
      lossTotal: totalRisk,
    });
  };
  const selectFighter = (identity: string) => {
    selectedFighterIdentity.current = identity;
    setSelectedIdentity(identity);
  };
  const confirmPlaceBet = () => {
    if (!betConfirmation) return;
    if (negativeBalance) {
      setBetConfirmation(null);
      setError('Your coin balance is below zero. Bring it back to zero or higher before placing a new bet.');
      return;
    }
    if (!state?.fight || state.fight.id !== betConfirmation.fightId || state.fight.status !== 'open' || secondsLeft <= 0) {
      setBetConfirmation(null);
      setError('This fight has ended or changed. Refresh the Pit and place a new bet on the current fight.');
      return;
    }
    setBetConfirmation(null);
    void perform('bet', {
      fighter_identity: betConfirmation.fighterIdentity,
      wager: betConfirmation.wager,
    }, 'Your Gladiator Pit bet is placed.');
  };
  const cancelBet = () => {
    if (!state?.bet || state.bet.status !== 'open') return;
    const refundMessage = (state.bet.coin_shields_used ?? 0) > 0
      ? 'Your wager, risk reserve and Coin Shields from this existing bet were refunded.'
      : 'Your wager and risk reserve were refunded.';
    void perform('cancel', { bet_id: state.bet.id }, refundMessage);
  };
  useEffect(() => {
    const betId = new URLSearchParams(window.location.search).get('bet');
    if (!betId || !state?.history.some(bet => bet.id === betId && (bet.status === 'won' || bet.status === 'lost'))) return;
    document.getElementById(`gladiator-bet-${betId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [state?.history]);

  return <main className="page-wrap gp-page" data-testid="page-gladiator-pit">
    <div className="gp-header">
      <Link href="/minigames" className="btn secondary gp-back"><ArrowLeft size={16} />Minigames</Link>
      <div className="gp-kicker">A new fight every hour · America/New_York</div>
      <h1>Gladiator <span>Pit</span></h1>
      <p>Choose which random animal will win. Each fighter has public odds; a longer-shot win earns more profit.</p>
      <div className="gp-wallet"><Coins size={18} /><span>Your balance</span><strong className={(state?.balance ?? 0) < 0 ? 'negative' : ''}>{(state?.balance ?? 0).toLocaleString()}</strong><small>coins</small></div>
    </div>

    {error && <div className="notice error gp-error" role="alert" data-testid="error-gladiator-pit">{error}</div>}
    {negativeBalance && <div className="notice gp-error" role="status" data-testid="notice-negative-wager-balance">Your balance is below zero. You can cancel an open bet or restore coins, but cannot place another bet until it is at least zero.</div>}
    {loading && !state ? <div className="loading-shimmer" style={{ height: 240 }} aria-busy="true" />
      : !state?.fight ? <section className="gp-panel"><h2>Fight not available</h2><p>{error || 'The Gladiator Pit needs two active animals with public artwork. Try refreshing shortly.'}</p></section>
        : <>
          <section className="gp-panel gp-match" data-testid="section-gladiator-fight">
            <div className="gp-match-head">
              <div><div className="gp-eyebrow">Hourly animal fight</div><h2>{state.fight.status === 'settled' ? 'Fight settled' : 'Choose your fighter'}</h2>
                <p>{easternDate(state.fight.hour_start)} — {easternDate(state.fight.hour_end)}</p></div>
              <button className="btn secondary gp-refresh" type="button" onClick={() => void load(true)} disabled={refreshing} data-testid="button-gladiator-refresh"><RefreshCw size={15} />{refreshing ? 'Refreshing' : 'Refresh'}</button>
            </div>
            {state.fight.status === 'open'
              ? <div className="gp-countdown"><Clock3 size={17} />Fight starts in <b>{fmtLeft(secondsLeft)}</b></div>
              : <div className="gp-countdown settled"><Trophy size={17} />Winner: <b>{state.fight.fighters.find(f => f.identity === state.fight?.winner_identity)?.name ?? 'Animal'}</b></div>}

            <p className="gp-selection-feedback" role="status">
              {state.bet
                ? `Your fighter is locked: ${state.fight.fighters.find(fighter => fighter.identity === state.bet?.fighter_identity)?.name ?? 'bet placed'}.`
                : !fightIsOpen
                  ? 'This fight is closed. Choose a fighter in the next fight.'
                  : selectedFighter
                    ? `${selectedFighter.name} selected. Tap the other fighter to switch your pick.`
                    : 'Tap a fighter to select it before placing your bet.'}
            </p>
            <div className="gp-fighters" role="group" aria-label="Choose an animal to bet on">
              {state.fight.fighters.map((fighter, index) => <FighterCard key={fighter.identity} fighter={fighter} wager={wager}
                selected={selectedIdentity === fighter.identity} disabled={!!state.bet || state.fight?.status !== 'open' || secondsLeft <= 0}
                side={index === 0 ? 'left' : 'right'} attack={fightIsOpen && !motionReduced ? attackAnimation : null}
                onSelect={() => selectFighter(fighter.identity)} />)}
            </div>

            {state.bet ? <div className={`gp-bet-result ${state.bet.status}`} data-testid="panel-gladiator-current-bet">
              <div className="gp-bet-title"><BadgeDollarSign size={19} /><strong>Your bet: {state.bet.status}</strong></div>
              <p>{state.bet.wager.toLocaleString()} coins on {state.fight.fighters.find(f => f.identity === state.bet?.fighter_identity)?.name ?? 'your fighter'}.
                {state.bet.status === 'open' ? ` Potential profit: ${profitFor(state.bet.wager, state.bet.profit_multiplier_milli).toLocaleString()} coins.` : ''}
              </p>
              {state.bet.status === 'open' && (state.bet.coin_shields_used ?? 0) > 0 && <p className="gp-history-reward"><Shield size={15} /> Coin Shields ×{state.bet.coin_shields_used} spent when you placed this bet. They are refunded if you cancel before the fight.</p>}
              {state.bet.status === 'won' && (state.bet.coin_shields_used ?? 0) > 0 && <p className="gp-history-reward"><Shield size={15} /> Coin Shields ×{state.bet.coin_shields_used} spent on this bet, including the win.</p>}
              {state.bet.status === 'open' && <LossWarning wager={state.bet.wager} profitAtRisk={state.bet.profit_at_risk ?? 0}
                legacy={(state.bet.profit_at_risk ?? 0) < profitFor(state.bet.wager, state.bet.profit_multiplier_milli)} />}
              {state.bet.status === 'open' && <button className="btn secondary gp-cancel" type="button" disabled={busy || secondsLeft <= 0} onClick={cancelBet} data-testid="button-gladiator-cancel">Cancel bet · refund {(state.bet.wager + (state.bet.profit_at_risk ?? 0)).toLocaleString()} coins{(state.bet.coin_shields_used ?? 0) > 0 ? ' + shields' : ''}</button>}
              {state.bet.status === 'won' && <p className="gp-outcome-win">Automatically settled: +{(state.bet.wager + state.bet.profit + (state.bet.profit_at_risk ?? 0)).toLocaleString()} coins · +{state.bet.account_xp} account XP{state.bet.account_xp > 250 ? ' · 2× Weekend Bonus' : ''}.</p>}
              {state.bet.status === 'lost' && <p className="gp-outcome-loss">{(state.bet.coin_shields_used ?? 0) > 0
                ? `Coin Shields ×${state.bet.coin_shields_used} were spent and protected the full ${(state.bet.wager + (state.bet.profit_at_risk ?? 0)).toLocaleString()}-coin loss.`
                : `You lost ${(state.bet.wager + (state.bet.profit_at_risk ?? 0)).toLocaleString()} coins total, including the wager and potential profit.`}
                {' '}The loss was applied automatically when the fight settled; +{state.bet.account_xp} account XP was awarded.</p>}
              {state.bet.status === 'won' || state.bet.status === 'lost'
                ? <MinigameTreasureBonus game="gladiator_pit" id={state.bet.id} refresh={refresh} />
                : null}
            </div> : state.fight.status === 'open' && <div className="gp-bet-form">
              {selectedFighter
                ? <LossWarning wager={wager} profitAtRisk={selectedProfit} />
                : <p className="gp-selection-prompt">Select a fighter above to see the bet’s full risk and payout.</p>}
              <label htmlFor="gladiator-wager">Wager (1–5,000 coins)</label>
              <div className="gp-wager-row"><div className="gp-wager-entry"><input id="gladiator-wager" type="number" min="1" max={MAX_WAGER} step="1" inputMode="numeric" value={wagerInput} onChange={event => setWagerInput(event.target.value)} data-testid="input-gladiator-wager" />
                <button type="button" className="btn secondary gp-max-bet" disabled={busy || secondsLeft <= 0 || negativeBalance || wager === MAX_WAGER}
                  onClick={() => setWagerInput(String(MAX_WAGER))} data-testid="button-gladiator-max-bet">Max Bet</button></div>
                <button ref={placeBetButtonRef} className="btn gp-place" type="button" disabled={busy || !selectedIdentity || secondsLeft <= 0 || negativeBalance} onClick={placeBet} data-testid="button-gladiator-place-bet">
                  <Swords size={16} />{busy ? 'Placing…' : 'Place bet'}
                </button></div>
              {selectedIdentity && <p className="gp-payout-preview">Win: +{(selectedProfit * weekendMultiplier).toLocaleString()} coins net after the reserve is released{weekendMultiplier === 2 ? ' with the active 2× Weekend Bonus' : ''}. Win rewards also include {250 * weekendMultiplier} account XP.</p>}
            </div>}
          </section>

          <section className="gp-panel gp-rules">
            <div className="gp-eyebrow"><Sparkles size={14} />Clear rules</div>
            <div className="gp-rule-grid">
              <p className="gp-loss-rule"><b>A losing bet costs the wager plus potential profit.</b> That full amount is reserved when you bet. A loss can take your balance below zero; new bets are blocked until it returns to zero or higher. Losses are applied automatically when the fight settles. Wins automatically return the reserve and pay profit and account XP; Inbox results are informational. Cancel before the fight to receive the full reserve.</p>
            </div>
          </section>

          <section className="gp-panel" data-testid="section-gladiator-history">
            <div className="gp-history-head"><div className="gp-eyebrow">Your bets</div><h2>Recent results · last 3</h2></div>
            {recentHistory.length ? <div className="gp-history-list">{recentHistory.map((bet: GladiatorHistory) => <div id={`gladiator-bet-${bet.id}`} key={bet.id}><HistoryCard bet={bet} /></div>)}</div>
              : <div className="gp-history-empty">No bets yet. Pick a fighter above when you’re ready.</div>}
          </section>
        </>}
        {betConfirmation && createPortal(<div className="gp-bet-confirm-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setBetConfirmation(null);
        }}>
          <section ref={confirmationDialogRef} className="dialog gp-bet-confirm-dialog" role="alertdialog" aria-modal="true"
            aria-labelledby="gp-bet-confirm-title" aria-describedby="gp-bet-confirm-copy"
            onKeyDown={(event) => { if (event.key === 'Escape') setBetConfirmation(null); }}
            style={confirmationPosition ? {
              top: `${confirmationPosition.top}px`,
              left: `${confirmationPosition.left}px`,
              width: `${confirmationPosition.width}px`,
              maxHeight: `${confirmationPosition.maxHeight}px`,
              visibility: 'visible',
            } : { visibility: 'hidden' }}
            tabIndex={-1}
            data-testid="dialog-gladiator-bet-confirm">
            <div className="dialog-head">
              <div><div className="gp-eyebrow">Final wager check</div><h2 id="gp-bet-confirm-title">Confirm your bet</h2></div>
              <button type="button" className="icon-btn" aria-label="Cancel bet confirmation" onClick={() => setBetConfirmation(null)}>×</button>
            </div>
            <p id="gp-bet-confirm-copy">
              Bet {betConfirmation.wager.toLocaleString()} coins on {betConfirmation.fighterName}. If the fighter wins,
              the reserve is returned and you earn {betConfirmation.profit.toLocaleString()} coins net.
            </p>
            <p className="gp-loss-rule"><b>If this bet loses, the full {betConfirmation.lossTotal.toLocaleString()}-coin risk is at stake</b> — the wager plus potential profit. A loss can take your balance below zero, which blocks new bets until your balance is at least zero.</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn secondary" onClick={() => setBetConfirmation(null)} data-testid="button-gladiator-bet-back">Go back</button>
              <button type="button" className="btn gp-place" disabled={busy || negativeBalance} onClick={confirmPlaceBet} data-testid="button-gladiator-bet-confirm">
                {busy ? 'Placing…' : 'Confirm bet'}
              </button>
            </div>
          </section>
        </div>, document.body)}
  </main>;
}
