import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Coins, Gem, Gift, LockKeyhole, Medal, RefreshCw, Sparkles } from 'lucide-react';
import { buyFakimalPack, FAKIMAL_ROGUELITE_PACK_RP_REQUIRED, loadFakimalShop, type FakimalCurrency, type FakimalPayment, type FakimalPurchase, type FakimalShopState } from '@/lib/fakimal-shop-db';
import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import { playerErrorMessage } from '@/lib/player-message';
import { SpecimenCard } from '@/components/specimen-card';
import { RewardCardAbilityName, RewardCardPreview } from '@/components/reward-card-preview';
import { FakimalPullLabel } from '@/components/fakimal-pull-label';
import { FakimalJackpotCelebration } from '@/components/fakimal-jackpot-celebration';
import { CosmeticSwatch } from '@/components/cosmetics';
import { CardArtworkMedia } from '@/components/card-artwork-media';
import { cardImageUrl } from '@/lib/beast-db';
import { claimFakimalJackpotCelebration } from '@/lib/fakimal-jackpot-event';
import { playFakimalJackpotFanfare } from '@/lib/fakimal-jackpot-audio';
import { unlockGameAudio } from '@/lib/game-audio';
import { tradingMarketVariantArtworkPath } from '@/lib/trading-market-art';
import type { CosmeticKind } from '@/lib/cosmetics-db';
import { fakimalOddsLabel, FAKIMAL_RESET_DENOMINATOR } from '@/lib/fakimal-odds';
import './fakimal-pack-shop.css';

type Pending = { requestId: string; currency: FakimalPayment };
const POLL_MS = 30_000;
const CURRENCY_LABEL: Record<FakimalPayment, string> = { coins: 'coins', medals: 'Decathlon medals', gems: 'Trophy Wars gems', rp: 'RP', free: 'free daily pack' };
const CURRENCY_ICON: Record<FakimalCurrency, typeof Coins> = { coins: Coins, medals: Medal, gems: Gem, rp: Sparkles };
const COSMETIC_KINDS: readonly CosmeticKind[] = ['border', 'sticker', 'name_color', 'name_outline', 'footer_color', 'particle'];

function isCosmeticKind(value: string): value is CosmeticKind {
  return COSMETIC_KINDS.includes(value as CosmeticKind);
}

function VariantRewardArtwork({ path, label }: { path: string | null; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const artworkPath = tradingMarketVariantArtworkPath(path);

  useEffect(() => {
    let live = true;
    setSrc(null);
    setFailed(false);
    if (!artworkPath) {
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    void cardImageUrl(artworkPath)
      .then((url) => { if (live) setSrc(url); })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [artworkPath]);

  return <div className="fakimal-result-variant-art" data-testid="img-fakimal-variant-reward">
    {src && !failed
      ? <CardArtworkMedia src={src} path={artworkPath} alt={`${label} variant artwork`} loading="eager" onError={() => { setSrc(null); setFailed(true); }} />
      : <span>{loading ? 'Loading artwork…' : failed ? 'Artwork unavailable' : 'No artwork saved'}</span>}
  </div>;
}

function newRequestId() {
  return crypto.randomUUID();
}
function readPending(key: string): Pending | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Pending>;
    if (typeof parsed.requestId === 'string' && ['coins', 'medals', 'gems', 'rp', 'free'].includes(String(parsed.currency))) return parsed as Pending;
  } catch { /* ignore corrupt entry */ }
  return null;
}
function fakimalAbilityName(abilityId?: string | null) {
  if (!abilityId) return null;
  return ALL_COMPLEX_ABILITIES.find((ability) => ability.id === abilityId)?.name
    ?? abilityId.replaceAll('_', ' ');
}

export function FakimalPackShop({ userId, mode, onPurchased, isGuest = false }: {
  userId: string;
  mode: 'main' | 'roguelite';
  onPurchased: () => void | Promise<void>;
  isGuest?: boolean;
}) {
  const storageKey = `beast-fusion:fakimal-pending:${userId}:${mode}`;
  const [snap, setSnap] = useState<FakimalShopState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [buyError, setBuyError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(() => readPending(storageKey));
  const [purchase, setPurchase] = useState<FakimalPurchase | null>(null);
  const [autoOpenReward, setAutoOpenReward] = useState(false);
  const [celebrationEventKey, setCelebrationEventKey] = useState<string | null>(null);
  const endJackpotCelebration = useCallback(() => setCelebrationEventKey(null), []);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);
  const loadingRef = useRef(false);
  const generation = useRef(0);
  const onPurchasedRef = useRef(onPurchased);
  onPurchasedRef.current = onPurchased;

  const load = useCallback(async (quiet = false) => {
    if (loadingRef.current || busyRef.current) return;
    loadingRef.current = true;
    const gen = generation.current;
    if (!quiet) setLoading(true);
    try {
      const next = await loadFakimalShop();
      if (gen !== generation.current) return;
      setSnap(next);
      setLoadError('');
      setPurchase(next.last_purchase);
    } catch (error) {
      if (gen === generation.current) setLoadError(playerErrorMessage(error));
    } finally {
      if (gen === generation.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  // Reset everything user-scoped when the account or mode changes.
  useEffect(() => {
    generation.current++;
    loadingRef.current = false;
    busyRef.current = false;
    setBusy(false);
    setSnap(null);
    setPurchase(null);
    setAutoOpenReward(false);
    setCelebrationEventKey(null);
    setLoadError('');
    setBuyError('');
    setPending(readPending(storageKey));
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      generation.current++;
    };
  }, [storageKey, load]);

  useEffect(() => {
    if (!autoOpenReward) return;
    const frame = window.requestAnimationFrame(() => {
      const behavior: ScrollBehavior = document.documentElement.dataset.motionEffects === 'reduced' ? 'auto' : 'smooth';
      resultRef.current?.scrollIntoView({ behavior, block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [autoOpenReward, purchase?.created_at]);

  useEffect(() => {
    if (!celebrationEventKey) return;
    return playFakimalJackpotFanfare();
  }, [celebrationEventKey]);

  const buy = async (currency: FakimalPayment) => {
    if (busyRef.current) return;
    if (pending && pending.currency !== currency) {
      setBuyError(`Retry your unconfirmed ${CURRENCY_LABEL[pending.currency]} purchase first so it cannot be charged twice.`);
      return;
    }
    const request: Pending = pending ?? { requestId: newRequestId(), currency };
    try { localStorage.setItem(storageKey, JSON.stringify(request)); } catch {
      setBuyError('Your browser could not save the purchase receipt. Allow site storage before buying so an interrupted purchase can be recovered safely.');
      return;
    }
    setPending(request);
    // Unlock during the actual purchase gesture, before the network response.
    unlockGameAudio();
    busyRef.current = true;
    generation.current++;
    loadingRef.current = false;
    setBusy(true);
    setBuyError('');
    const gen = generation.current;
    try {
      const result = await buyFakimalPack(request.requestId, request.currency);
      try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
      if (gen !== generation.current) return;
      setPending(null);
      setSnap(result.state);
      setPurchase(result.purchase);
      const rewardKind = result.purchase.reward?.kind ?? 'fakimal';
      const hasCardReward = ['fakimal', 'animal'].includes(rewardKind) && Boolean(result.purchase.card?.id);
      setAutoOpenReward(hasCardReward);
      if (rewardKind === 'fakimal' && result.purchase.jackpot
        && claimFakimalJackpotCelebration(userId, result.purchase.request_id)) {
        if (!document.hidden) setCelebrationEventKey(`${userId}:${result.purchase.request_id}`);
      }
      try { await onPurchasedRef.current(); } catch {
        if (gen === generation.current) setBuyError('Your reward was saved, but the rest of the page could not refresh. Reopen Collection to see it.');
      }
    } catch (error) {
      if (gen === generation.current) {
        if (error && typeof error === 'object' && 'purchaseRejected' in error && error.purchaseRejected) {
          try { localStorage.removeItem(storageKey); } catch { /* the same rejected request remains safe to retry */ }
          setPending(null);
          setBuyError(`${playerErrorMessage(error)} This purchase was not charged.`);
        } else {
          setBuyError(`${playerErrorMessage(error)} Your request is saved; retry it safely without being charged twice.`);
        }
      }
    } finally {
      if (gen === generation.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const currencies: FakimalCurrency[] = mode === 'main' ? ['coins', 'medals', 'gems'] : ['rp'];
  const step = mode === 'main' ? 50 : 100;
  const denom = snap?.denominator ?? null;
  const soldOut = mode === 'roguelite' && snap?.regular_available === 0;
  const noUniques = snap?.unique_available === 0;
  const unownedRegularAvailable = snap?.unowned_regular_available ?? 0;
  const allRegularCollected = mode === 'main' && snap !== null && unownedRegularAvailable === 0;
  const rpProgress = snap?.roguelite_progress;
  const packsReady = rpProgress?.packs_ready ?? 0;
  const purchaseRewardKind = purchase?.reward?.kind ?? 'fakimal';
  const purchaseCard = purchase && ['fakimal', 'animal'].includes(purchaseRewardKind) ? purchase.card : null;
  const purchaseAbilityName = purchaseCard ? fakimalAbilityName(purchaseCard.complex_ability_id) : null;

  return <section className={`fakimal-shop fakimal-shop--${mode}`} aria-labelledby={`fakimal-title-${mode}`} data-testid={`panel-fakimal-shop-${mode}`}>
    <header className="fakimal-shop-head">
      <div>
        <div className="fakimal-shop-kicker">{mode === 'main' ? 'Fakimals' : 'Waystation special'}</div>
        <h2 id={`fakimal-title-${mode}`}>Fakimal Pack</h2>
        <p>{mode === 'main'
          ? 'Paid and free Shop packs give you a random eligible non-1/1 Fakimal you do not own while any remain. After you collect them all, packs switch to the other rewards. Your personal 1/1 odds still apply to Fakimal rewards.'
          : 'The 500 RP Rogue Run progress claim still always awards a Fakimal.'}</p>
      </div>
      <div className="fakimal-odds" data-testid={`value-fakimal-odds-${mode}`} aria-live="polite">
        <small>{mode === 'roguelite' ? '1/1 odds on guaranteed Fakimal' : '1/1 odds when Fakimal is pulled'}</small>
        <strong>{noUniques ? '0% · none left' : denom ? fakimalOddsLabel(denom) : '—'}</strong>
        {denom === 7 && !noUniques && <small>Guaranteed 1/1</small>}
        {noUniques && denom && <small>Saved odds: {fakimalOddsLabel(denom)}</small>}
      </div>
    </header>

    {loading && !snap && <div className="fakimal-skeleton" aria-label="Loading Fakimal pack offer" data-testid={`state-fakimal-loading-${mode}`} />}
    {loadError && <div className="fakimal-note is-error" role="alert" data-testid={`state-fakimal-error-${mode}`}>
      <AlertTriangle size={15} aria-hidden="true" /><span>{loadError}</span>
      <button type="button" className="fakimal-btn secondary" onClick={() => void load()} data-testid={`button-fakimal-reload-${mode}`}><RefreshCw size={13} aria-hidden="true" /> Try again</button>
    </div>}

    {snap && <>
      <ul className="fakimal-rules" data-testid={`text-fakimal-rules-${mode}`}>
          {mode === 'main'
            ? <li>Paid and free Shop packs guarantee a random eligible non-1/1 Fakimal you do not own while any remain. After your pool is empty, packs use the other rewards: unowned Variants, unowned Rare-or-better animals, or 500 account XP plus a cosmetic.</li>
            : <li>The 500 RP progress claim continues to guarantee a Fakimal. It does not spend RP when claimed.</li>}
          <li>Only a Fakimal reward rolls your personal 1/1 odds. Other outcomes do not change those odds; ordinary pack purchases can improve them.</li>
        {mode === 'main'
          ? <li>When a Fakimal reward misses its 1/1 roll, the next odds improve by {step}. Each ordinary pack, including a Wild pack, lowers the bottom number by 10.</li>
          : <li>Every 500 Rogue Points earned across runs unlocks a guaranteed Fakimal claim. It costs no RP; if its 1/1 roll misses, the next odds improve by 100.</li>}
        <li>The 1/1 roll applies only to Fakimal rewards; other rewards never consume or reset it.</li>
        <li>Your chance starts at {fakimalOddsLabel(FAKIMAL_RESET_DENOMINATOR)} and improves to 7/7—a guaranteed 1/1 while unclaimed designs remain.</li>
        <li>Winning a 1/1 resets your next odds to {fakimalOddsLabel(FAKIMAL_RESET_DENOMINATOR)}. Each 1/1 design is awarded once, ever, to one player.</li>
        <li>{snap.unique_available.toLocaleString()} 1/1 design{snap.unique_available === 1 ? '' : 's'} still unclaimed.</li>
      </ul>
      {mode === 'main' && unownedRegularAvailable > 0 && <p className="fakimal-note" role="status" data-testid={`text-fakimal-unowned-count-${mode}`}>
        {unownedRegularAvailable.toLocaleString()} eligible non-1/1 Fakimal{unownedRegularAvailable === 1 ? '' : 's'} left to collect.
      </p>}
      {allRegularCollected && <p className="fakimal-note" role="status" data-testid={`text-fakimal-regular-exhausted-${mode}`}>
        You have collected every eligible non-1/1 Fakimal. Main Shop packs now use the other rewards.
      </p>}
      {noUniques && <p className="fakimal-note" data-testid={`text-fakimal-no-uniques-${mode}`}>
        {mode === 'main'
          ? allRegularCollected
            ? 'Every 1/1 design and eligible non-1/1 Fakimal has been claimed. Main Shop packs use the other rewards.'
            : 'Every 1/1 design has been claimed. Main Shop packs still give you unowned eligible non-1/1 Fakimals while any remain.'
          : 'Every 1/1 design has been claimed. The 500 RP claim can still award a regular Fakimal.'}
      </p>}
      {soldOut && <p className="fakimal-note is-error" role="status" data-testid={`text-fakimal-unavailable-${mode}`}>
        <LockKeyhole size={14} aria-hidden="true" /> No eligible ordinary Fakimal remains in the catalog, so the 500 RP progress claim is paused.
      </p>}
      {isGuest && <p className="fakimal-note" data-testid={`text-fakimal-guest-${mode}`}>Packs and odds stay with this guest account when you register.</p>}

      {mode === 'roguelite' && rpProgress && <div className="fakimal-rp-progress" data-testid="panel-fakimal-rp-progress">
        <div className="fakimal-rp-progress-heading">
          <strong>Rogue Run progress</strong>
          <span>{rpProgress.total_rp_earned.toLocaleString()} RP earned across runs</span>
        </div>
        <progress max={FAKIMAL_ROGUELITE_PACK_RP_REQUIRED} value={rpProgress.rp_toward_pack}
          aria-label="Rogue Run progress toward a Fakimal pack"
          aria-valuetext={`${rpProgress.rp_toward_pack} of ${FAKIMAL_ROGUELITE_PACK_RP_REQUIRED.toLocaleString()} Rogue Points`} data-testid="progress-fakimal-rogue-rp" />
        <div className="fakimal-rp-progress-footer">
          <span>{rpProgress.rp_toward_pack.toLocaleString()} / {FAKIMAL_ROGUELITE_PACK_RP_REQUIRED.toLocaleString()} RP toward next pack</span>
          <strong data-testid="value-fakimal-packs-ready">{packsReady} ready</strong>
        </div>
        <button type="button" className="fakimal-btn" disabled={busy || (!pending && soldOut) || (!!pending && pending.currency !== 'rp') || (!pending && packsReady < 1)}
          onClick={() => void buy('rp')} data-testid="button-fakimal-buy-roguelite-rp">
          <Sparkles size={15} aria-hidden="true" />
          {busy && pending?.currency === 'rp' ? 'Opening…'
            : pending?.currency === 'rp' ? 'Retry claim'
            : packsReady > 0 ? 'Claim guaranteed Fakimal'
                : `Earn ${(FAKIMAL_ROGUELITE_PACK_RP_REQUIRED - rpProgress.rp_toward_pack).toLocaleString()} more RP`}
        </button>
      </div>}

      {mode === 'main' && <div className="fakimal-rp-progress" data-testid="panel-fakimal-daily-free">
        <strong>Free daily Fakimal pack</strong>
        <p>One free pack every 24 hours. It follows the same unowned-Fakimal guarantee as paid Shop packs, then uses the other rewards after you collect them all. No currency is spent.</p>
        <button type="button" className="fakimal-btn"
          disabled={busy || (!!pending && pending.currency !== 'free') || (!pending && (soldOut || !snap.daily_free.available))}
          onClick={() => void buy('free')} data-testid="button-fakimal-daily-free">
          <Gift size={15} aria-hidden="true" />
          {busy && pending?.currency === 'free' ? 'Opening…' : pending?.currency === 'free' ? 'Retry free claim' : snap.daily_free.available ? 'Claim free Fakimal pack' : 'Daily pack claimed'}
        </button>
        {!snap.daily_free.available && snap.daily_free.ready_at && <small data-testid="text-fakimal-daily-ready">
          Next free pack: {new Date(snap.daily_free.ready_at).toLocaleString()}
        </small>}
      </div>}

      {mode === 'main' && <div className="fakimal-buy-row">
        {currencies.map(currency => {
          const Icon = CURRENCY_ICON[currency];
          const cost = snap.prices[currency];
          const have = snap.balances[currency];
          const isPending = pending?.currency === currency;
          const short = have < cost;
          const blocked = busy || (!isPending && soldOut)
            || (!!pending && !isPending) || (short && !isPending);
          return <div className="fakimal-price" key={currency}>
            <button type="button" className="fakimal-btn" disabled={blocked} onClick={() => void buy(currency)}
              aria-describedby={`fakimal-bal-${mode}-${currency}`} data-testid={`button-fakimal-buy-${mode}-${currency}`}>
              <Icon size={15} aria-hidden="true" />
              {busy && isPending ? 'Opening…' : isPending ? 'Retry purchase' : `${cost.toLocaleString()} ${CURRENCY_LABEL[currency]}`}
            </button>
            <small id={`fakimal-bal-${mode}-${currency}`} data-testid={`value-fakimal-balance-${mode}-${currency}`}>
              You have {have.toLocaleString()}{short && !isPending ? ` · need ${(cost - have).toLocaleString()} more` : ''}
            </small>
          </div>;
        })}
      </div>}
      {pending && !busy && <p className="fakimal-note" role="status" data-testid={`text-fakimal-pending-${mode}`}>An earlier {CURRENCY_LABEL[pending.currency]} purchase was not confirmed. Retry it; the same request is reused so you are never charged twice.</p>}
    </>}
    {buyError && <p className="fakimal-note is-error" role="alert" data-testid={`text-fakimal-buy-error-${mode}`}>{buyError}</p>}

    {purchase && <div ref={resultRef} className={`fakimal-result${purchase.jackpot ? ' is-jackpot' : ''}`} data-testid={`panel-fakimal-result-${mode}`}>
      <div className="fakimal-result-copy">
        <small>Last pack reward · {new Date(purchase.created_at).toLocaleString()}</small>
        {purchaseRewardKind === 'fakimal' && purchase.card && <FakimalPullLabel copies={purchase.card.copies}
          testId={`label-fakimal-pull-${mode}`} />}
        <strong>{purchaseRewardKind === 'fakimal'
          ? purchase.jackpot ? 'You pulled a 1/1. It is yours alone.' : 'Fakimal added to your collection'
          : purchaseRewardKind === 'animal'
            ? `${purchase.card?.rarity ?? 'Rare'} animal added to your collection`
            : purchaseRewardKind === 'variant'
              ? `${purchase.reward?.kind === 'variant' ? purchase.reward.variant.label : 'Variant'} added to your collection`
              : `500 account XP and ${purchase.reward?.kind === 'xp_cosmetic' ? purchase.reward.cosmetic.name : 'a cosmetic'} added`}</strong>
        <span>{purchaseRewardKind === 'fakimal'
          ? purchase.currency === 'rp'
            ? `The 500 RP progress claim guarantees a Fakimal and costs no RP. 1/1 roll: ${fakimalOddsLabel(purchase.denominator, purchase.numerator)}. Next odds: ${fakimalOddsLabel(purchase.next_denominator, purchase.numerator)}.`
            : purchase.currency === 'free'
              ? `Free daily pack; no currency was spent. This pack's Fakimal chance is 10%. 1/1 roll: ${fakimalOddsLabel(purchase.denominator, purchase.numerator)}.`
              : `10% Fakimal outcome from a ${purchase.cost.toLocaleString()} ${CURRENCY_LABEL[purchase.currency]} pack. 1/1 roll: ${fakimalOddsLabel(purchase.denominator, purchase.numerator)}.`
          : purchaseRewardKind === 'variant'
            ? purchase.reward?.kind === 'variant' && purchase.reward.variant.parent_name
              ? `${purchase.reward.variant.label} variant for ${purchase.reward.variant.parent_name}.`
              : 'An eligible unowned Variant was added.'
            : purchaseRewardKind === 'animal'
              ? `A new ${purchase.card?.rarity ?? 'Rare-or-better'} animal was added.`
              : 'This pack awarded 500 account XP and one random eligible cosmetic.'}</span>
      </div>
      {purchaseCard
        ? <RewardCardPreview item={purchaseCard} cardAbilityName={purchaseAbilityName ?? undefined}
            autoOpen={autoOpenReward} showFinishStamp={purchaseRewardKind === 'fakimal'}
            previewLabel={purchaseRewardKind === 'fakimal'
              ? <FakimalPullLabel copies={purchaseCard.copies} testId={`label-fakimal-pull-preview-${mode}`} />
              : undefined}
            onDialogOpenChange={(open) => {
              if (open) return;
              setAutoOpenReward(false);
              window.requestAnimationFrame(() => {
                const behavior: ScrollBehavior = document.documentElement.dataset.motionEffects === 'reduced' ? 'auto' : 'smooth';
                resultRef.current?.scrollIntoView({ behavior, block: 'center' });
              });
            }} className="reward-card-preview-trigger--stacked" testId={`button-fakimal-card-preview-${mode}`}>
            <SpecimenCard
              item={purchaseCard}
              showFinishStamp={purchaseRewardKind === 'fakimal'}
              details={purchaseAbilityName ? <RewardCardAbilityName name={purchaseAbilityName} /> : undefined}
              status={purchaseRewardKind === 'fakimal'
                ? purchase.jackpot ? '1/1 · only copy' : 'Added to collection'
                : 'New animal · added to collection'}
              testId={`card-fakimal-result-${mode}`}
            />
          </RewardCardPreview>
        : <div className="fakimal-result-reward" data-testid={`panel-fakimal-extra-reward-${mode}`}>
            {purchaseRewardKind === 'variant' && purchase.reward?.kind === 'variant'
              ? <>
                  <VariantRewardArtwork path={purchase.reward.variant.image_path} label={purchase.reward.variant.label} />
                  <strong>{purchase.reward.variant.label}</strong>
                  <span>{purchase.reward.variant.parent_name ?? 'Standalone'} variant card</span>
                </>
              : purchaseRewardKind === 'xp_cosmetic' && purchase.reward?.kind === 'xp_cosmetic'
                ? <>
                    <div className="fakimal-result-reward-art">
                      {isCosmeticKind(purchase.reward.cosmetic.kind)
                        ? <CosmeticSwatch
                            kind={purchase.reward.cosmetic.kind}
                            styleKey={purchase.reward.cosmetic.key}
                            label={purchase.reward.cosmetic.name}
                          />
                        : <span className="fakimal-result-reward-icon" aria-hidden="true">{purchase.reward.cosmetic.symbol}</span>}
                    </div>
                    <strong>{purchase.reward.cosmetic.name}</strong>
                    <span>{purchase.reward.account_xp} account XP · {purchase.reward.cosmetic.kind.replace('_', ' ')}</span>
                  </>
                : <><strong>Pack reward</strong><span>Reward saved to your collection</span></>}
          </div>}
    </div>}
    {celebrationEventKey && <FakimalJackpotCelebration key={celebrationEventKey}
      eventKey={celebrationEventKey} onComplete={endJackpotCelebration} />}
  </section>;
}
