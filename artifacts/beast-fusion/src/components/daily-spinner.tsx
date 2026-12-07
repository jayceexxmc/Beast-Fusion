import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { shouldReduceMotion } from '@/lib/motion-preference';
import { Clock3, Coins, Gift, RotateCw, Sparkles } from 'lucide-react';
import { SpecimenCard } from '@/components/specimen-card';
import { CosmeticSwatch } from '@/components/cosmetics';
import type { CosmeticKind } from '@/lib/cosmetics-db';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { claimDailySpinner, loadDailySpinner, loadDailySpinnerVariantCard, type DailySpinnerCard, type DailySpinnerReceipt, type DailySpinnerState } from '@/lib/daily-spinner-db';
import { dailySpinnerCardAbility } from '@/lib/daily-spinner-ability';
import { dailySpinnerCardOwnershipMessage } from '@/lib/daily-spinner-reward-status';
import './daily-spinner.css';

const SPIN_MS = 4300;
const prizes = [
  { key: 'common', label: 'Common', wheelLabel: 'Com.', symbol: '●', color: '#765236', weight: 625 },
  { key: 'uncommon', label: 'Uncommon', wheelLabel: 'Unc.', symbol: '●', color: '#3f7b55', weight: 625 },
  { key: 'rare', label: 'Rare', wheelLabel: 'Rare', symbol: '▲', color: '#25628d', weight: 1250 },
  { key: 'epic', label: 'Epic', wheelLabel: 'Epic', symbol: '◆', color: '#684090', weight: 1250 },
  { key: 'legendary', label: 'Legendary', wheelLabel: 'Legendary', symbol: '★', color: '#987018', weight: 1250 },
  { key: 'mythic', label: 'Mythic', wheelLabel: 'Mythic', symbol: '✦', color: '#462d78', weight: 1250 },
  { key: 'variant', label: 'Variant', wheelLabel: 'Variant', symbol: '✧', color: '#247354', weight: 1250 },
  { key: 'cosmetic', label: 'Random cosmetic', wheelLabel: 'Cosmetic', symbol: '✦', color: '#a13e72', weight: 1250 },
  { key: 'coins_5000', label: '5,000 coins', wheelLabel: '5K', symbol: '$', color: '#387243', weight: 850 },
  { key: 'coins_10000', label: '10,000 coins', wheelLabel: '10K', symbol: '$', color: '#b98b27', weight: 400 },
] as const;
const totalPrizeWeight = prizes.reduce((total, prize) => total + prize.weight, 0);
let accumulatedPrizeWeight = 0;
const labelPositions = prizes.map((prize) => {
  const angle = (-22.5 + (accumulatedPrizeWeight + prize.weight / 2) * 360 / totalPrizeWeight) * Math.PI / 180;
  accumulatedPrizeWeight += prize.weight;
  const radius = 34;
  return {
    left: `${50 + Math.sin(angle) * radius}%`,
    top: `${50 - Math.cos(angle) * radius}%`,
  };
});
let accumulatedGradientWeight = 0;
const wheelGradient = `conic-gradient(from -22.5deg, ${prizes.map((prize) => {
  const start = accumulatedGradientWeight * 360 / totalPrizeWeight;
  accumulatedGradientWeight += prize.weight;
  const end = accumulatedGradientWeight * 360 / totalPrizeWeight;
  return `${prize.color} ${start}deg ${end}deg`;
}).join(', ')})`;
const requestStorageKey = (userId: string) => `beast-daily-spinner:${userId}`;
const animationPreferenceKey = (userId: string) => `beast-daily-spinner-skip-animation:${userId}`;
const cosmeticKindLabels: Record<CosmeticKind, string> = {
  border: 'Card border',
  sticker: 'Sticker',
  name_color: 'Card name color',
  name_outline: 'Name outline',
  footer_color: 'Card footer',
  particle: 'Particle effect',
};

function countdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

function rewardHeading(receipt: DailySpinnerReceipt) {
  const reward = receipt.reward;
  if (reward.kind === 'card') return `${reward.rarity === 'mythical' ? 'Mythic' : reward.rarity[0].toUpperCase() + reward.rarity.slice(1)} card`;
  if (reward.kind === 'coins') return `${reward.quantity.toLocaleString()} coins`;
  if (reward.kind === 'cosmetic') return reward.item.name;
  if (reward.kind === 'variant') return `${reward.variant.label} · ${reward.variant.parent_name} variant`;
  return 'Variant Token';
}

function SpinnerCardAbilityDetails({ ability }: { ability: NonNullable<ReturnType<typeof dailySpinnerCardAbility>> }) {
  return <div className="daily-spinner__card-ability" data-testid="daily-spinner-card-ability">
    <span>Card ability</span>
    <strong>{ability.name}</strong>
    <p>{ability.description}</p>
  </div>;
}

export function DailySpinner({ userId, onClaimed, notify }: {
  userId: string;
  onClaimed: () => void;
  notify: (text: string, tone?: 'error' | 'success') => void;
}) {
  const [state, setState] = useState<DailySpinnerState | null>(null);
  const [receipt, setReceipt] = useState<DailySpinnerReceipt | null>(null);
  const [variantCard, setVariantCard] = useState<DailySpinnerCard | null>(null);
  const [variantCardLoading, setVariantCardLoading] = useState(false);
  const [variantCardError, setVariantCardError] = useState('');
  const [variantCardRetry, setVariantCardRetry] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [skipAnimation, setSkipAnimation] = useState(false);
  const [revealed, setRevealed] = useState(true);
  const [rotation, setRotation] = useState(0);
  const [serverOffset, setServerOffset] = useState(0);
  const [clock, setClock] = useState(Date.now());
  const animationTimer = useRef<number | null>(null);
  const spinOwner = useRef<string | null>(null);
  const finishSpin = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const activeUser = useRef(userId);
  activeUser.current = userId;

  const reload = useCallback(async () => {
    try {
      const next = await loadDailySpinner();
      if (!alive.current || activeUser.current !== userId) return;
      setState(next);
      setServerOffset(Date.parse(next.server_time) - Date.now());
      if (next.last_claim) setReceipt(next.last_claim);
      setError('');
    } catch (e) {
      if (alive.current && activeUser.current === userId) setError(playerErrorMessage(e, 'The spinner could not be loaded.'));
    } finally {
      if (alive.current && activeUser.current === userId) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    alive.current = true;
    setState(null);
    setReceipt(null);
    setError('');
    setLoading(true);
    setBusy(false);
    if (animationTimer.current != null) window.clearTimeout(animationTimer.current);
    animationTimer.current = null;
    spinOwner.current = null;
    finishSpin.current = null;
    try {
      setSkipAnimation(window.localStorage.getItem(animationPreferenceKey(userId)) === 'true');
    } catch {
      setSkipAnimation(false);
    }
    void reload();
    const refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5 * 60_000);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    const clockTimer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      alive.current = false;
      window.clearInterval(refreshTimer);
      window.clearInterval(clockTimer);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      if (animationTimer.current != null) window.clearTimeout(animationTimer.current);
      spinOwner.current = null;
      finishSpin.current = null;
    };
  }, [reload, userId]);

  useEffect(() => {
    const reward = receipt?.reward;
    if (!revealed || !reward || reward.kind !== 'variant') {
      setVariantCard(null);
      setVariantCardLoading(false);
      setVariantCardError('');
      return;
    }
    let active = true;
    setVariantCard(null);
    setVariantCardLoading(true);
    setVariantCardError('');
    void loadDailySpinnerVariantCard(userId, reward.variant)
      .then((card) => { if (active) setVariantCard(card); })
      .catch((error) => { if (active) setVariantCardError(playerErrorMessage(error, 'The variant card could not be loaded.')); })
      .finally(() => { if (active) setVariantCardLoading(false); });
    return () => { active = false; };
  }, [receipt, revealed, userId, variantCardRetry]);

  const nextAt = state?.next_at ? Date.parse(state.next_at) : null;
  const remaining = nextAt == null ? 0 : Math.max(0, nextAt - (clock + serverOffset));
  const cooldownElapsed = nextAt == null || remaining === 0;
  const canSpin = Boolean(state?.eligible && cooldownElapsed && !busy && !loading);
  const cardReward = receipt?.reward.kind === 'card' ? receipt.reward.card : null;
  const cardAbility = cardReward ? dailySpinnerCardAbility(cardReward.complex_ability_id) : null;
  const variantAbility = variantCard ? dailySpinnerCardAbility(variantCard.complex_ability_id) : null;

  function updateSkipAnimation(value: boolean) {
    setSkipAnimation(value);
    try {
      if (value) window.localStorage.setItem(animationPreferenceKey(userId), 'true');
      else window.localStorage.removeItem(animationPreferenceKey(userId));
    } catch {
      // The setting still applies for this session if browser storage is unavailable.
    }
  }

  async function spin() {
    if (!canSpin) return;
    const owner = userId;
    setBusy(true);
    setRevealed(false);
    setReceipt(null);
    setError('');
    spinOwner.current = null;
    finishSpin.current = null;
    try {
      const storageKey = requestStorageKey(userId);
      let requestId = '';
      try { requestId = window.sessionStorage.getItem(storageKey) || ''; } catch { /* private mode may disable storage */ }
      if (!requestId) {
        requestId = crypto.randomUUID();
        try { window.sessionStorage.setItem(storageKey, requestId); } catch { /* server cooldown still prevents a duplicate */ }
      }
      const result = await claimDailySpinner(requestId);
      if (activeUser.current !== owner) return;
      try { window.sessionStorage.removeItem(storageKey); } catch { /* no-op */ }
      setReceipt(result);
      setState((current) => current ? { ...current, available: false, next_at: result.next_at, last_claim: result } : current);
      const outcomeIndex = prizes.findIndex((prize) => prize.key === result.reward.category);
      const outcome = prizes[outcomeIndex < 0 ? 0 : outcomeIndex];
      const weightBefore = prizes.slice(0, outcomeIndex < 0 ? 0 : outcomeIndex).reduce((total, prize) => total + prize.weight, 0);
      const centerAngle = -22.5 + (weightBefore + outcome.weight / 2) * 360 / totalPrizeWeight;
      const normalizedCenter = ((centerAngle % 360) + 360) % 360;
      const landingDegrees = (360 - normalizedCenter) % 360;
      const nextRotation = ((current: number) => {
        const currentDegrees = ((current % 360) + 360) % 360;
        const delta = (landingDegrees - currentDegrees + 360) % 360;
        return current + 6 * 360 + delta;
      });
      const targetRotation = nextRotation(rotation);
      onClaimed();
      if (skipAnimation || shouldReduceMotion()) {
        setRotation(targetRotation);
        setRevealed(true);
        setBusy(false);
        notify(`Daily Spinner: ${rewardHeading(result)}!`, 'success');
        return;
      }
      spinOwner.current = owner;
      const completeSpin = () => {
        if (!alive.current || activeUser.current !== owner || spinOwner.current !== owner) return;
        spinOwner.current = null;
        finishSpin.current = null;
        if (animationTimer.current != null) window.clearTimeout(animationTimer.current);
        animationTimer.current = null;
        setRevealed(true);
        setBusy(false);
        notify(`Daily Spinner: ${rewardHeading(result)}!`, 'success');
      };
      finishSpin.current = completeSpin;
      animationTimer.current = window.setTimeout(completeSpin, SPIN_MS + 1000);
      // Let the browser paint the wheel's current angle before applying its new one.
      // This avoids a batched transform update that can skip the CSS transition.
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        if (alive.current && activeUser.current === owner && spinOwner.current === owner) {
          setRotation(targetRotation);
        }
      }));
    } catch (e) {
      if (activeUser.current !== owner) return;
      setBusy(false);
      setRevealed(true);
      spinOwner.current = null;
      finishSpin.current = null;
      if (animationTimer.current != null) window.clearTimeout(animationTimer.current);
      animationTimer.current = null;
      setError(playerErrorMessage(e, 'The spin did not complete.'));
      void reload();
    }
  }

  return <section className="panel daily-spinner" aria-labelledby="daily-spinner-title" data-testid="daily-spinner">
    <div className="daily-spinner__copy">
      <div className="eyebrow">Home · every 12 hours</div>
      <label className="daily-spinner__skip-toggle">
        <input
          type="checkbox"
          checked={skipAnimation}
          disabled={busy}
          onChange={(event) => updateSkipAnimation(event.currentTarget.checked)}
          data-testid="toggle-skip-daily-spinner-animation"
        />
        <span>Skip spin animation next time</span>
      </label>
      <h2 id="daily-spinner-title"><Sparkles size={20} /> Daily Spinner</h2>
      <p>Common and Uncommon cards each have a <strong>6.25% chance</strong>. Rare, Epic, Legendary, Mythic, Variant, and random cosmetics each have a 12.5% chance; 5,000 coins has an 8.5% chance and 10,000 coins has a 4% chance.</p>
      <div className="daily-spinner__odds" aria-label="Daily Spinner rewards and odds">
        {prizes.map((prize) => <span key={prize.key} style={{ '--prize-color': prize.color } as React.CSSProperties}>
          <b aria-hidden="true">{prize.symbol}</b>{prize.label}<small>{Number((prize.weight / 100).toFixed(2))}%</small>
        </span>)}
      </div>
      {state?.variant_fallback && <p className="daily-spinner__fineprint">{state.variant_fallback}</p>}
      {error && <>
        <p className="daily-spinner__error" role="alert">{error}</p>
        <button
          type="button"
          className="btn daily-spinner__retry"
          onClick={() => {
            setError('');
            setLoading(true);
            void reload();
          }}
          disabled={loading}
        >
          <RotateCw size={15} aria-hidden="true" />
          {loading ? 'Retrying…' : 'Retry loading'}
        </button>
      </>}
      {!state?.eligible && state?.unavailable_reason && <p className="daily-spinner__error" role="status">{state.unavailable_reason}</p>}
      {state?.eligible && remaining > 0 && <p className="daily-spinner__cooldown"><Clock3 size={14} /> Available again in {countdown(remaining)}</p>}
    </div>

    <div className="daily-spinner__visual">
      <div className="daily-spinner__pointer" aria-hidden="true" />
      <div
        className={`daily-spinner__wheel${busy && !skipAnimation ? ' is-spinning' : ''}${skipAnimation ? ' is-skip-animation' : ''}`}
        style={{ transform: `rotate(${rotation}deg)`, background: wheelGradient }}
        aria-label="Wheel with ten prize sections sized to match their published odds"
        role="img"
        data-testid="daily-spinner-wheel"
        onTransitionEnd={(event) => {
          if (event.propertyName === 'transform') finishSpin.current?.();
        }}
      >
        {prizes.map((prize, index) => <span key={prize.key} className="daily-spinner__slice-label" style={{
          left: labelPositions[index].left,
          top: labelPositions[index].top,
        }}>
          <b aria-hidden="true">{prize.symbol}</b>{prize.wheelLabel}
        </span>)}
        <span className="daily-spinner__hub" aria-hidden="true">BF</span>
      </div>
      <button className="btn daily-spinner__button" onClick={() => void spin()} disabled={!canSpin} data-testid="button-daily-spinner">
        <Gift size={17} />
        {loading ? 'Loading spinner…' : busy ? 'Spinning…' : remaining > 0 ? `Ready in ${countdown(remaining)}` : !state?.eligible ? 'Temporarily unavailable' : 'Spin now'}
      </button>
      {busy && <p className="daily-spinner__spin-status" role="status" aria-live="polite">The wheel is spinning…</p>}
      {receipt && revealed && <div className="daily-spinner__result is-visible" aria-live="polite" data-testid="daily-spinner-result">
        {receipt.reward.kind === 'card' ? <>
          <p className="daily-spinner__result-title">You won: {rewardHeading(receipt)}</p>
          <RewardCardPreview
            item={receipt.reward.card}
            className="reward-card-preview-trigger--stacked daily-spinner__card-preview"
            showComplexAbilityFooter={Boolean(cardAbility)}
            cardAbilityName={cardAbility?.name}
            testId="button-spinner-card-preview"
          >
            <SpecimenCard item={receipt.reward.card} status={`${receipt.reward.card.shared_name || receipt.reward.card.name} · Power ${receipt.reward.card.power}`} testId="daily-spinner-card" />
          </RewardCardPreview>
          <p className="daily-spinner__result-note" data-testid="daily-spinner-card-ownership">
            {dailySpinnerCardOwnershipMessage(receipt.reward.is_new)}
          </p>
          {cardAbility && <SpinnerCardAbilityDetails ability={cardAbility} />}
        </> : receipt.reward.kind === 'coins' ? <>
          <p className="daily-spinner__result-title">You won: {rewardHeading(receipt)}</p>
          <div className="daily-spinner__coin-reward"><Coins size={32} aria-hidden="true" /><strong>+{receipt.reward.quantity.toLocaleString()} coins</strong></div>
          <p className="daily-spinner__result-note">The coins were added to your wallet.</p>
        </> : receipt.reward.kind === 'cosmetic' ? <>
          <p className="daily-spinner__result-title">You won: {rewardHeading(receipt)}</p>
          <div className="daily-spinner__cosmetic-reward" data-testid="daily-spinner-cosmetic-reward">
            <CosmeticSwatch kind={receipt.reward.item.kind} styleKey={receipt.reward.item.key} label={receipt.reward.item.name} />
            <strong>{receipt.reward.item.name}</strong>
            <small>{cosmeticKindLabels[receipt.reward.item.kind]}</small>
          </div>
          <p className="daily-spinner__result-note">The cosmetic was added to your inventory.</p>
        </> : receipt.reward.kind === 'variant' ? <>
          <p className="daily-spinner__result-title">You won a new Variant!</p>
          <p className="daily-spinner__result-note" data-testid="daily-spinner-variant-ownership">This variant was added to your collection as a new card.</p>
          {variantCard ? <div className="daily-spinner__variant-card" data-testid="daily-spinner-variant-card">
            <RewardCardPreview
              item={variantCard}
              className="reward-card-preview-trigger--stacked"
              showComplexAbilityFooter={Boolean(variantAbility)}
              cardAbilityName={variantAbility?.name}
              testId="button-spinner-variant-preview"
            >
              <SpecimenCard
                item={variantCard}
                status={`Variant · ${receipt.reward.variant.label}`}
                testId="card-spinner-variant"
              />
            </RewardCardPreview>
            {variantAbility && <SpinnerCardAbilityDetails ability={variantAbility} />}
          </div> : variantCardLoading
            ? <p className="daily-spinner__result-note" role="status">Loading your variant card…</p>
            : <div className="daily-spinner__variant-error" role="alert">
              <p>{variantCardError || `${receipt.reward.variant.label} · ${receipt.reward.variant.parent_name}`}</p>
              <button type="button" className="btn secondary" onClick={() => setVariantCardRetry((attempt) => attempt + 1)}>Retry card preview</button>
            </div>}
        </> : <>
          <p className="daily-spinner__result-title">You won a Variant Token</p>
          <p className="daily-spinner__result-note">No eligible unowned variant remained, so one token was added to your inventory.</p>
        </>}
      </div>}
    </div>
  </section>;
}
