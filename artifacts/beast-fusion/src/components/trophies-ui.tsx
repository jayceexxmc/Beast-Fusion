import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronDown, Coins, Crop, Gem, ImagePlus, LoaderCircle, Medal, Minus, Plus, RotateCcw, Send, Shield, Star, Trophy, X, Zap, ZapOff, ZoomIn } from 'lucide-react';
import type { CSSProperties } from 'react';
import { cardImageUrl } from '@/lib/beast-db';
import type { TrophyMachineCatalogCount, TrophyPrizePage } from '@/lib/trophies-db';
import { sortOwnedTrophies, type TrophyCollectionSort } from '@/lib/trophy-collection-sort';
import { QuickArtDialog } from '@/components/admin-quick-art';
import './trophies-ui.css';

export type Trophy = { id: string; name: string; image_path: string; image_url?: string; active: boolean; created_at: string; machine_id?: string | null; is_public?: boolean; owner_id?: string | null; invaluable?: boolean; monochrome?: boolean };
export type TrophyMachine = { id: string; name: string; roll_cost: number; image_path: string | null; image_url?: string; active: boolean; sort_order: number; created_at: string; updated_at?: string; free_spin_ready_at?: string | null };
export type OwnedTrophy = Trophy & { quantity: number; invaluable_quantity?: number; monochrome_quantity?: number; acquired_at?: string | null };
export type TrophyArtwork = Pick<Trophy, 'id' | 'name'> & {
  image_path?: string | null;
  image_url?: string;
  invaluable?: boolean;
  monochrome?: boolean;
};
export type TrophySpotlight = {
  day: string;
  week_start: string;
  status: 'available' | 'empty' | 'exhausted' | 'unavailable';
  active_count: number;
  trophy: Trophy | null;
};
export type TrophyPaymentCurrency = 'coins' | 'gems' | 'medals';
export type TrophyPurchase = {
  trophy: Trophy; machine?: Pick<TrophyMachine, 'id' | 'name' | 'roll_cost'>; duplicate: boolean; quantity: number;
  invaluable?: boolean; invaluable_quantity?: number; monochrome?: boolean; monochrome_quantity?: number;
  coins_remaining: number; free_spin?: boolean; already_applied: boolean;
  payment_currency?: TrophyPaymentCurrency; payment_amount?: number;
  gems_remaining?: number; medals_remaining?: number;
};
type TradeSelection = { id: string; quantity: number; invaluable_quantity?: number; monochrome_quantity?: number };

export const TROPHY_PRIZE_PAGE_SIZE = 9;
const TROPHY_REWARD_PALETTE_SIZE = 32;

function useTrophyImageUrl(path: string | null | undefined, existingUrl?: string) {
  const [imageUrl, setImageUrl] = useState<string | null>(existingUrl || null);
  useEffect(() => {
    let current = true;
    setImageUrl(existingUrl || null);
    if (existingUrl || !path) return () => { current = false; };
    const sharedPath = path.startsWith('shared:') ? path : `shared:${path}`;
    void cardImageUrl(sharedPath)
      .then(url => { if (current) setImageUrl(url); })
      .catch(() => { if (current) setImageUrl(null); });
    return () => { current = false; };
  }, [path, existingUrl]);
  return imageUrl;
}

function formatTrophyCooldown(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return hours
    ? `${hours}h ${String(minutes).padStart(2, '0')}m ${String(remainingSeconds).padStart(2, '0')}s`
    : `${minutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
}

export function sortTrophiesNewestFirst(trophies: Trophy[]) {
  return [...trophies].sort((a, b) => {
    const aCreated = Date.parse(a.created_at);
    const bCreated = Date.parse(b.created_at);
    const aTime = Number.isFinite(aCreated) ? aCreated : 0;
    const bTime = Number.isFinite(bCreated) ? bCreated : 0;
    return bTime - aTime || b.id.localeCompare(a.id);
  });
}

export function getTrophyPrizePageItems(trophies: Trophy[], page: number) {
  const pageCount = Math.max(1, Math.ceil(trophies.length / TROPHY_PRIZE_PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), pageCount - 1);
  return {
    page: safePage,
    pageCount,
    items: trophies.slice(safePage * TROPHY_PRIZE_PAGE_SIZE, (safePage + 1) * TROPHY_PRIZE_PAGE_SIZE),
  };
}

export function TrophyArt({ trophy, className = '', invaluable = trophy.invaluable ?? false, monochrome = trophy.monochrome ?? false, onImageError }: {
  trophy: TrophyArtwork; className?: string; invaluable?: boolean; monochrome?: boolean; onImageError?: () => void;
}) {
  const artRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  useEffect(() => {
    if (nearViewport) return;
    const element = artRef.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: '240px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [nearViewport]);
  const resolvedImage = useTrophyImageUrl(
    nearViewport ? trophy.image_path : null,
    nearViewport ? trophy.image_url : undefined,
  );
  const [failedImageUrl, setFailedImageUrl] = useState('');
  const image = resolvedImage && resolvedImage !== failedImageUrl ? resolvedImage : '';
  const finish = monochrome ? 'monochrome' : invaluable ? 'invaluable' : '';
  const finishInset = className.includes('trophy-preview-large') ? '13%' : '6%';
  return <div ref={artRef} className={`trophy-art ${className}${invaluable ? ' is-invaluable' : ''}${monochrome ? ' is-monochrome' : ''}`}
    style={image ? { '--trophy-image': `url(${JSON.stringify(image)})`, '--trophy-finish-inset': finishInset } as CSSProperties : undefined}
    data-testid={`trophy-art-${trophy.id}${finish ? `-${finish}` : ''}`}>
    {image
      ? <img src={image} alt={`${finish ? `${finish.charAt(0).toUpperCase()}${finish.slice(1)} ` : ''}${trophy.name} trophy`} loading="lazy"
          onError={() => { setFailedImageUrl(image); onImageError?.(); }} />
      : <Trophy size={34} aria-hidden="true" />}
    {invaluable && image && <span className="trophy-invaluable-finish" aria-hidden="true" />}
    {monochrome && image && <span className="trophy-monochrome-finish" aria-hidden="true" />}
  </div>;
}

function TrophyPreview({ trophy, className = '', invaluable = trophy.invaluable ?? false, monochrome = trophy.monochrome ?? false }: {
  trophy: TrophyArtwork; className?: string; invaluable?: boolean; monochrome?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const finish = monochrome ? 'Monochrome' : invaluable ? 'Invaluable' : 'Standard';
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      triggerRef.current?.focus();
    };
  }, [open]);
  return <>
    <button ref={triggerRef} type="button" className="trophy-preview-trigger"
      aria-label={`Enlarge ${trophy.name}, ${finish} trophy`} aria-haspopup="dialog" title="Tap to enlarge"
      aria-expanded={open} aria-controls={open ? `trophy-preview-${titleId}` : undefined}
      onClick={() => setOpen(true)}
      data-testid={`button-enlarge-trophy-${trophy.id}-${finish.toLowerCase()}`}>
      <TrophyArt trophy={trophy} className={className} invaluable={invaluable} monochrome={monochrome} />
      <span className="trophy-preview-hint" aria-hidden="true"><ZoomIn size={14} /></span>
    </button>
    {open && createPortal(<div className="trophy-preview-backdrop" role="presentation" onClick={() => setOpen(false)}>
      <section className="trophy-preview-dialog" role="dialog" aria-modal="true" aria-labelledby={`trophy-preview-title-${titleId}`}
        id={`trophy-preview-${titleId}`} onClick={event => event.stopPropagation()} data-testid={`dialog-trophy-preview-${trophy.id}`}>
        <button ref={closeRef} type="button" className="btn secondary trophy-preview-close" aria-label="Back to trophies"
          onClick={() => setOpen(false)}><ArrowLeft size={15} />Back</button>
        <TrophyArt trophy={trophy} className="trophy-preview-large" invaluable={invaluable} monochrome={monochrome} />
        <div><h3 id={`trophy-preview-title-${titleId}`}>{trophy.name}</h3><span>{finish} trophy</span></div>
      </section>
    </div>, document.body)}
  </>;
}

export function TrophyAwardReveal({
  trophy,
  invaluable = false,
  monochrome = false,
  duplicate = false,
  quantity = 1,
  freeSpin = false,
  paymentCurrency,
  paymentAmount,
  alreadyApplied = false,
  description = 'Added to your collection.',
  onDismiss,
  testId = 'result-trophy-award',
}: {
  trophy: TrophyArtwork;
  invaluable?: boolean;
  monochrome?: boolean;
  duplicate?: boolean;
  quantity?: number;
  freeSpin?: boolean;
  paymentCurrency?: TrophyPaymentCurrency;
  paymentAmount?: number;
  alreadyApplied?: boolean;
  description?: string;
  onDismiss?: () => void;
  testId?: string;
}) {
  const form = monochrome ? 'Monochrome' : invaluable ? 'Invaluable' : '';
  const sparkleForm = duplicate ? '' : monochrome ? 'monochrome' : invaluable ? 'invaluable' : 'standard';
  const [paletteIndex, setPaletteIndex] = useState(0);
  useEffect(() => {
    setPaletteIndex(Math.floor(Math.random() * TROPHY_REWARD_PALETTE_SIZE));
  }, [duplicate, invaluable, monochrome, quantity, trophy.id]);
  const hue = Math.round(paletteIndex * 360 / TROPHY_REWARD_PALETTE_SIZE);
  const artStyle = {
    '--trophy-result-bg': `radial-gradient(circle at 35% 28%,hsl(${hue} 56% 72%),hsl(${hue} 53% 56%) 58%,hsl(${hue} 49% 42%))`,
    '--trophy-result-ring': `hsl(${(hue + 28) % 360} 58% 82%)`,
    '--trophy-result-glow': `hsl(${hue} 78% 66% / .48)`,
  } as CSSProperties;
  const outerSparkles = useMemo(() => Array.from({ length: 72 }, (_, index) => ({
    left: `${index % 2 ? 77 + Math.random() * 20 : 3 + Math.random() * 20}%`,
    top: `${5 + Math.random() * 88}%`,
    '--spark-size': `${5 + Math.random() * 8}px`,
    '--spark-duration': `${2.2 + Math.random() * 3.8}s`,
    '--spark-delay': `${-Math.random() * 8}s`,
    '--spark-turn': `${25 + Math.random() * 90}deg`,
  } as CSSProperties)), [trophy.id, quantity, invaluable, monochrome]);
  const frontSparkles = useMemo(() => Array.from({ length: 28 }, (_, index) => {
    const angle = index * 137.5 * Math.PI / 180;
    const radius = 43 + (index % 4) * 1.7;
    return {
      left: `${50 + Math.cos(angle) * radius}%`,
      top: `${50 + Math.sin(angle) * radius}%`,
      '--spark-size': `${6 + (index % 4) * 1.5}px`,
      '--spark-duration': `${2.1 + (index % 5) * 0.42}s`,
      '--spark-delay': `${-((index % 9) * 0.37)}s`,
      '--spark-turn': `${35 + (index % 4) * 23}deg`,
    } as CSSProperties;
  }), [trophy.id, quantity, invaluable, monochrome]);

  return <div className="trophy-result-wrap" role="status" aria-live="polite" data-testid={testId}>
    {sparkleForm && <div className={`trophy-result-sparkles is-${sparkleForm}`} aria-hidden="true">
      {outerSparkles.map((style, index) => <i key={index} style={style} />)}
    </div>}
    <div className={`trophy-result ${duplicate ? 'is-duplicate' : 'is-new'}${sparkleForm ? ` has-${sparkleForm}` : ''}`}>
      <span className="trophy-result-label">{freeSpin ? 'FREE SPIN · ' : ''}{duplicate ? 'DUPLICATE' : 'NEW TROPHY'}{monochrome ? ' · MONOCHROME' : invaluable ? ' · INVALUABLE' : ''}</span>
      <div className="trophy-result-art-stage" style={artStyle}>
        <div className="trophy-result-rays" aria-hidden="true">
          {Array.from({ length: 64 }, (_, index) => <i key={index} style={{
            '--ray-angle': `${index * 5.625}deg`,
            '--ray-height': `${7 + ((index * 17) % 36) * 0.24}%`,
            '--ray-width': `${index % 8 === 0 ? 5 : index % 4 === 0 ? 4 : 3}px`,
            '--ray-delay': `${-(index / 64) * 1.8}s`,
          } as CSSProperties} />)}
        </div>
        <TrophyPreview trophy={trophy} className="trophy-result-art" invaluable={invaluable} monochrome={monochrome} />
        {sparkleForm && <div className={`trophy-result-front-sparkles is-${sparkleForm}`} aria-hidden="true" data-testid="trophy-result-foreground-sparkles">
          {frontSparkles.map((style, index) => <i key={index} style={style} />)}
        </div>}
      </div>
      <h3>{trophy.name}</h3>
      {invaluable && <span className="trophy-invaluable-label">Invaluable · glossy rainbow edition</span>}
      {monochrome && <span className="trophy-monochrome-label">Monochrome · sparkling black-and-white edition</span>}
      <p>{duplicate ? `You now own ${quantity} ${form ? `${form} ` : ''}${quantity === 1 ? 'copy.' : 'copies.'}` : description}</p>
      {freeSpin && <small className="trophy-receipt">Free spin · no coins spent</small>}
      {!freeSpin && paymentCurrency && paymentAmount !== undefined && paymentCurrency !== 'coins'
        && <small className="trophy-receipt">Paid {paymentAmount.toLocaleString()} {paymentCurrency}</small>}
      <span className={`trophy-stamp ${duplicate ? 'duplicate' : ''}`}>{duplicate ? <RotateCcw size={13} /> : <Check size={13} />}{duplicate ? 'Duplicate' : 'New'}</span>
      {onDismiss && <button className="icon-btn trophy-dismiss" type="button" onClick={onDismiss} aria-label="Dismiss trophy result" data-testid="button-dismiss-trophy-result"><X size={16} /></button>}
      {alreadyApplied && <small className="trophy-receipt">Earlier roll recovered · no second charge</small>}
    </div>
  </div>;
}

export function TrophyPrizeGrid({ trophies, owned }: { trophies: Trophy[]; owned: OwnedTrophy[] }) {
  const ownership = new Map(owned.map(trophy => [trophy.id, trophy]));
  return <div className="trophy-available-grid">{trophies.map(trophy => {
    const copies = ownership.get(trophy.id)?.quantity ?? 0;
    const rareCopies = ownership.get(trophy.id)?.invaluable_quantity ?? 0;
    const monochromeCopies = ownership.get(trophy.id)?.monochrome_quantity ?? 0;
    const standardCopies = copies - rareCopies - monochromeCopies;
    return <article className={`trophy-available-card${copies === 0 ? ' is-unowned' : ''}`} key={trophy.id} data-testid={`card-available-trophy-${trophy.id}`}>
      <strong>{trophy.name}</strong>
      <span className={`trophy-list-owned${copies === 0 ? ' is-unowned' : ''}`} data-testid={`trophy-owned-count-${trophy.id}`}>{copies} {copies === 1 ? 'copy' : 'copies'} owned{copies === 0 ? ' · Unowned' : ''}</span>
      <div className="trophy-form-previews">
        <div><TrophyPreview trophy={trophy} className="trophy-available-art" /><span className={standardCopies === 0 ? 'trophy-form-unowned' : ''}>Standard · {standardCopies} owned</span></div>
        <div><TrophyPreview trophy={trophy} className="trophy-available-art" invaluable /><span className={rareCopies === 0 ? 'trophy-form-unowned' : 'trophy-invaluable-label'}>Invaluable · {rareCopies} owned</span></div>
        <div><TrophyPreview trophy={trophy} className="trophy-available-art" monochrome /><span className={monochromeCopies === 0 ? 'trophy-form-unowned' : 'trophy-monochrome-label'}>Monochrome · {monochromeCopies} owned</span></div>
      </div>
    </article>;
  })}</div>;
}

export function TrophyMachinePanel({ balance, medalsBalance, gemsBalance, machine, machines, fallbackMachineImage, switchDisabled = false, onSelectMachine, busy, now, error, result, catalogCounts, prizePage, prizePageLoading, prizePageError, catalogLoading, catalogError, spotlight, spotlightEnabled, spotlightLoading, spotlightReady, spotlightBusy, spotlightError, onToggleSpotlight, onRoll, onRetiredRoll, onFreeRoll, onDismiss, onRetry, onRetryRoll, onLoadPrizePage, onRetryPrizePage }: {
  balance: number; medalsBalance: number; gemsBalance: number; machine: TrophyMachine | null; machines: TrophyMachine[]; fallbackMachineImage: string; switchDisabled?: boolean; onSelectMachine: (id: string) => void; busy: boolean; now: number; error: string; result: TrophyPurchase | null;
  catalogCounts: TrophyMachineCatalogCount[]; prizePage: TrophyPrizePage | null; prizePageLoading: boolean; prizePageError: string;
  catalogLoading: boolean; catalogError: boolean; spotlight?: TrophySpotlight | null;
  spotlightEnabled: boolean; spotlightLoading: boolean; spotlightReady: boolean; spotlightBusy: boolean; spotlightError: string;
  onToggleSpotlight: (enabled: boolean) => void; onRoll: () => void; onRetiredRoll: (currency: Exclude<TrophyPaymentCurrency, 'coins'>) => void; onFreeRoll: () => void; onDismiss: () => void;
  onRetry?: () => void; onRetryRoll?: () => void; onLoadPrizePage: (machineId: string, page: number) => void; onRetryPrizePage: (machineId: string, page: number) => void;
}) {
  const [showTrophyList, setShowTrophyList] = useState(false);
  const [trophyPage, setTrophyPage] = useState(0);
  const [showMachines, setShowMachines] = useState(false);
  const machineCounts = catalogCounts.find(summary => summary.machine_id === machine?.id);
  const availableCount = machineCounts?.available_count ?? 0;
  const collectedStandardCount = machineCounts?.standard_collected_count ?? 0;
  const machineSpotlight = spotlight?.trophy?.machine_id === machine?.id ? spotlight?.trophy ?? null : null;
  const visiblePrizePage = prizePage && prizePage.machine_id === machine?.id && prizePage.page === trophyPage ? prizePage : null;
  const rollCost = machine?.roll_cost ?? 0;
  const canRoll = !!machine?.active && availableCount > 0 && balance >= rollCost;
  const freeSpinReadyAt = machine?.free_spin_ready_at ? Date.parse(machine.free_spin_ready_at) : 0;
  const freeSpinRemaining = Number.isFinite(freeSpinReadyAt) ? Math.max(0, freeSpinReadyAt - now) : 0;
  const canFreeRoll = !!machine?.active && availableCount > 0 && freeSpinRemaining <= 0;
  useEffect(() => {
    setTrophyPage(0);
  }, [machine?.id]);
  useEffect(() => {
    if (!showTrophyList || !machine?.id || visiblePrizePage) return;
    onLoadPrizePage(machine.id, trophyPage);
  }, [showTrophyList, machine?.id, trophyPage, visiblePrizePage, onLoadPrizePage]);
  return <section className="trophy-machine panel" aria-labelledby="trophy-machine-title" data-testid="panel-trophy-machine">
    <div className="trophy-machine-copy">
      <div className="trophy-machine-title-row">
        <span className="trophy-kicker"><Trophy size={14} /> {machine?.name ?? 'TROPHY MACHINE'}</span>
        {machines.length > 1 && <button type="button" className="btn secondary trophy-machine-switch" aria-expanded={showMachines}
          aria-controls="trophy-machine-options" disabled={switchDisabled || busy}
          onClick={() => setShowMachines(open => !open)} data-testid="button-switch-trophy-machine">
          {showMachines ? 'Close machines' : 'Switch machine'} <ChevronDown size={14} className={showMachines ? 'is-open' : ''} />
        </button>}
      </div>
      {showMachines && machines.length > 1 && <div className="trophy-machine-options" id="trophy-machine-options" role="group" aria-label="Choose a Trophy Machine">
        {machines.map(option => <button type="button" key={option.id} className={`trophy-machine-option${option.id === machine?.id ? ' selected' : ''}`}
          aria-pressed={option.id === machine?.id} disabled={switchDisabled || busy}
          onClick={() => { onSelectMachine(option.id); setShowMachines(false); }}
          data-testid={`button-select-trophy-machine-${option.id}`}>
          <span>{option.name}{!option.active && <em>Retired</em>}</span>
          <small>{option.active ? `${option.roll_cost.toLocaleString()} coins per roll` : '50 gems or 100 medals'}</small>
        </button>)}
      </div>}
      <h2 id="trophy-machine-title">A little luck. A lasting prize.</h2>
      <p>Each Trophy Machine has its own prize list. Choose a machine to see the trophies available from it.</p>
      <div className="trophy-collection-progress" aria-label="Standard trophy collection progress" data-testid="text-trophy-collection-progress">
        <span>Standard trophies collected</span>
        <strong>{catalogLoading ? 'Loading…' : catalogError ? 'Unavailable' : `${collectedStandardCount} / ${availableCount}`}</strong>
        <small>Each available trophy counts once; Invaluable and Monochrome versions don’t count.</small>
      </div>
      <div className="trophy-wallet" data-testid="text-trophy-balance"><Coins size={17} /><strong>{balance.toLocaleString()}</strong><span>coins</span></div>
      {machine && !machine.active && <div className="trophy-archive-wallet" aria-label="Retired machine currency balances">
        <span><Gem size={15} /><strong>{gemsBalance.toLocaleString()}</strong> gems</span>
        <span><Medal size={15} /><strong>{medalsBalance.toLocaleString()}</strong> medals</span>
      </div>}
      {result && <TrophyAwardReveal
        trophy={result.trophy}
        invaluable={result.invaluable}
        monochrome={result.monochrome}
        duplicate={result.duplicate}
        quantity={result.monochrome
          ? result.monochrome_quantity ?? 0
          : result.invaluable
            ? result.invaluable_quantity ?? 0
            : result.quantity - (result.invaluable_quantity ?? 0) - (result.monochrome_quantity ?? 0)}
        freeSpin={result.free_spin}
        paymentCurrency={result.payment_currency}
        paymentAmount={result.payment_amount}
        alreadyApplied={result.already_applied}
        onDismiss={onDismiss}
        testId="result-trophy-purchase"
      />}
      <div className="trophy-roll-actions">
        {machine?.active && <button type="button" className="btn trophy-free-roll" onClick={onFreeRoll}
          disabled={busy || spotlightBusy || !canFreeRoll} data-testid="button-trophy-free-roll">
          {busy ? <><LoaderCircle size={16} className="trophy-spin" /> Rolling…</> : canFreeRoll
            ? <>Free spin ready <Trophy size={16} /></>
            : availableCount === 0 ? 'No prizes available'
              : <>Free spin in {formatTrophyCooldown(freeSpinRemaining)}</>}
        </button>}
        {machine?.active
          ? <button type="button" className="btn trophy-roll" onClick={onRoll} disabled={busy || spotlightBusy || !canRoll} data-testid="button-trophy-roll">
              {busy ? <><LoaderCircle size={16} className="trophy-spin" /> Rolling…</> : <>Roll for {rollCost.toLocaleString()} coins <Trophy size={16} /></>}
            </button>
          : machine && <div className="trophy-retired-actions" aria-label="Retired Trophy Machine roll options">
              <p>Retired machine · coin and free rolls are unavailable.</p>
              <button type="button" className="btn trophy-retired-roll" onClick={() => onRetiredRoll('gems')}
                disabled={busy || spotlightBusy || availableCount === 0 || gemsBalance < 50}
                data-testid="button-retired-trophy-roll-gems">
                {busy ? <><LoaderCircle size={16} className="trophy-spin" /> Rolling…</> : <><Gem size={16} /> Roll for 50 gems</>}
              </button>
              <button type="button" className="btn trophy-retired-roll" onClick={() => onRetiredRoll('medals')}
                disabled={busy || spotlightBusy || availableCount === 0 || medalsBalance < 100}
                data-testid="button-retired-trophy-roll-medals">
                {busy ? <><LoaderCircle size={16} className="trophy-spin" /> Rolling…</> : <><Medal size={16} /> Roll for 100 medals</>}
              </button>
            </div>}
      </div>
      {machine?.active && <p className="trophy-free-spin-note">Each Trophy Machine gives you one free spin every 12 hours.</p>}
      {machine && !machine.active && <p className="trophy-footnote">Retired machines accept either 50 gems or 100 medals per roll. No coins are spent.</p>}
      <p className="trophy-invaluable-odds">
        Trophy forms: 90% Standard, 5% Invaluable, 5% <b>Monochrome</b>. Separately, 70% of rolls guarantee a trophy you have not collected while this machine has unowned prizes.
      </p>
      {machine && !catalogLoading && !catalogError && availableCount === 0 && <p className="trophy-footnote">This machine has no trophies yet. Prizes can be added from Admin → Trophy catalog.</p>}
      {machine?.active && balance < rollCost && <p className="trophy-footnote">You need {(rollCost - balance).toLocaleString()} more coins for a roll.</p>}
      {switchDisabled && error && <p className="trophy-footnote">Retry this roll before switching machines so it cannot be charged twice.</p>}
    </div>
    <div className="trophy-machine-visual" data-testid="visual-trophy-machine">
      <div className="trophy-machine-halo" aria-hidden="true" />
      {machine?.image_url || fallbackMachineImage ? <img src={machine?.image_url || fallbackMachineImage} alt={machine?.name ?? 'Trophy Machine'} /> : <div className="trophy-machine-fallback"><Trophy size={58} /><span>{machine?.name ?? 'TROPHY MACHINE'}</span></div>}
      <span className="trophy-machine-plate">COLLECT · TRADE · SHOWCASE</span>
    </div>
    <div className={`trophy-spotlight${spotlight?.status === 'available' ? ' has-trophy' : ''}`} role="status" aria-live="polite" data-testid="panel-trophy-spotlight">
      {catalogLoading ? <p>Loading today’s spotlight…</p>
        : spotlight?.status === 'available' && spotlight.trophy && machineSpotlight ? <>
          <div className="trophy-spotlight-copy">
            <span className="trophy-spotlight-kicker">TODAY’S SPOTLIGHT</span>
            <h3>{machineSpotlight.name}</h3>
            <p>{spotlightEnabled
              ? `${availableCount === 1 ? '100%' : '33%'} chance when the spotlight is in the selected pool. New-trophy rolls use only unowned prizes.`
              : 'Spotlight off · this machine’s trophies have equal odds'}</p>
          </div>
          <TrophyPreview trophy={machineSpotlight} className="trophy-spotlight-art" />
        </> : <p>{spotlight?.status === 'available' && spotlight.trophy && !machineSpotlight
          ? 'Today’s spotlight is on a different machine. This machine’s trophies have equal odds.'
          : spotlight?.status === 'empty' ? 'No active trophies are available yet. Add trophies in Admin Catalog to start the spotlight.' :
          spotlight?.status === 'exhausted' ? 'All active trophies have already been featured this week. A new spotlight begins next week.' :
            spotlight?.status === 'unavailable' ? 'Today’s spotlight trophy is no longer active.' :
              'The daily spotlight is not configured yet.'}</p>}
    </div>
    <button type="button" className="btn secondary trophy-spotlight-toggle" onClick={() => onToggleSpotlight(!spotlightEnabled)}
      disabled={spotlightLoading || !spotlightReady || spotlightBusy || busy}
      aria-pressed={spotlightEnabled} title={`${spotlightEnabled ? 'Turn off' : 'Turn on'} the daily spotlight odds boost`}
      data-testid="button-toggle-trophy-spotlight">
      {spotlightEnabled ? <Zap size={15} /> : <ZapOff size={15} />}
      {spotlightLoading ? 'Loading…' : spotlightBusy ? 'Saving…' : spotlightEnabled ? 'Turn off spotlight' : 'Turn on spotlight'}
    </button>
    {!spotlightLoading && !spotlightReady && <p className="trophy-server-pending" role="status">Spotlight controls will be available soon.</p>}
    {spotlightError && <div className="notice error trophy-machine-error" role="alert" data-testid="error-trophy-spotlight">{spotlightError}</div>}
    <button type="button" className="btn secondary trophy-list-toggle" onClick={() => setShowTrophyList(open => !open)}
      aria-expanded={showTrophyList} aria-controls="trophy-available-list" data-testid="button-view-trophy-list">
      <Trophy size={16} /> View Trophy List <ChevronDown size={16} className={showTrophyList ? 'is-open' : ''} />
    </button>
    {showTrophyList && <div className="trophy-available-list" id="trophy-available-list" role="region" aria-labelledby="trophy-available-title" data-testid="list-available-trophies">
      <div className="trophy-available-heading"><div><span className="trophy-kicker">TROPHY MACHINE PRIZES</span><h3 id="trophy-available-title">Available trophies</h3></div>
          {!catalogLoading && !catalogError && <span>{availableCount} available</span>}
      </div>
      <p className="trophy-list-note">Newest trophies appear first. Preview all three forms below. Invaluable (5%) has glossy rainbow art; Monochrome (10%) is black-and-white with fading white stars. Spotlight changes which trophy is selected, not these rarity odds.</p>
      {catalogLoading ? <p className="trophy-list-message" role="status">Loading available trophies…</p>
        : catalogError ? <p className="trophy-list-message" role="alert">The trophy list could not be loaded. Please refresh the shop and try again.</p>
            : availableCount ? prizePageError
              ? <p className="trophy-list-message" role="alert">
                  {prizePageError}
                  {machine && <button type="button" className="btn secondary" onClick={() => onRetryPrizePage(machine.id, trophyPage)}
                    data-testid="button-retry-trophy-prize-page">Try again</button>}
                </p>
              : prizePageLoading || !visiblePrizePage
                ? <p className="trophy-list-message" role="status">Loading available trophies…</p>
                : <>
              {visiblePrizePage.page_count > 1 && <nav className="trophy-prize-pagination" aria-label="Trophy prize pages" data-testid="pagination-trophy-prizes">
                <button type="button" className="btn secondary" onClick={() => setTrophyPage(visiblePrizePage.page - 1)}
                  disabled={visiblePrizePage.page === 0 || prizePageLoading} data-testid="button-trophy-prizes-previous">Previous</button>
              <span aria-live="polite" data-testid="text-trophy-prize-page">
                  Showing {visiblePrizePage.page * visiblePrizePage.page_size + 1}–{Math.min((visiblePrizePage.page + 1) * visiblePrizePage.page_size, visiblePrizePage.total_count)} of {visiblePrizePage.total_count}
                  {' · '}Page {visiblePrizePage.page + 1} of {visiblePrizePage.page_count}
              </span>
                <button type="button" className="btn secondary" onClick={() => setTrophyPage(visiblePrizePage.page + 1)}
                  disabled={visiblePrizePage.page >= visiblePrizePage.page_count - 1 || prizePageLoading} data-testid="button-trophy-prizes-next">Next</button>
            </nav>}
              <TrophyPrizeGrid trophies={visiblePrizePage.items} owned={visiblePrizePage.items} />
          </>
              : <p className="trophy-list-message">No trophies are currently available in the machine.</p>}
    </div>}
    {error && <div className="notice error trophy-machine-error" role="alert" data-testid="error-trophy-roll">
      {error}
      {onRetryRoll && <button type="button" className="btn secondary" onClick={onRetryRoll} disabled={busy}
        data-testid="button-retry-trophy-roll">Retry roll</button>}
      {catalogError && onRetry && <button type="button" className="btn secondary" onClick={onRetry}
        data-testid="button-retry-trophy-state">Retry loading</button>}
    </div>}
  </section>;
}

export function TrophyCollectionPanel({ trophies, favoriteIds, loading, busy, craftBusyId, onToggleFavorite, onCraftInvaluable }: {
  trophies: OwnedTrophy[]; favoriteIds: string[]; loading: boolean; busy: boolean; craftBusyId?: string | null;
  onToggleFavorite: (id: string) => void; onCraftInvaluable: (id: string) => Promise<boolean>;
}) {
  const atLimit = favoriteIds.length >= 5;
  const [confirmingCraft, setConfirmingCraft] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<TrophyCollectionSort>('newest');
  const sortedTrophies = useMemo(() => sortOwnedTrophies(trophies, sortBy), [trophies, sortBy]);
  return <section className="trophy-section panel" aria-labelledby="trophy-collection-title" data-testid="panel-trophy-collection">
      <div className="trophy-section-head"><div><span className="trophy-kicker">YOUR TROPHY CASE</span><h2 id="trophy-collection-title">Collected trophies</h2><p>Choose up to five to display on your profile. Combine 10 extra Standard duplicates of one trophy to create an Invaluable copy; one Standard copy stays in your case.</p></div>
      <span className="trophy-count" data-testid="text-trophy-favorite-count"><Star size={14} />{favoriteIds.length}<span>/5 featured</span></span>
    </div>
    {!loading && trophies.length > 0 && <div className="trophy-collection-sort">
      <label htmlFor="select-trophy-collection-sort">Sort trophies</label>
      <select id="select-trophy-collection-sort" className="select" value={sortBy}
        onChange={event => setSortBy(event.target.value as TrophyCollectionSort)}
        aria-label="Sort collected trophies" data-testid="select-trophy-collection-sort">
        <option value="newest">Newest</option>
        <option value="monochrome">Monochrome</option>
        <option value="invaluable">Golden · Invaluable</option>
        <option value="name">Name (A–Z)</option>
      </select>
    </div>}
    {loading ? <div className="trophy-grid" aria-label="Loading trophies" data-testid="loading-trophy-collection">{[0,1,2,3].map(n => <div className="trophy-skeleton" key={n} />)}</div>
      : trophies.length ? <div className="trophy-grid" data-testid="grid-owned-trophies">{sortedTrophies.map(trophy => {
        const selected = favoriteIds.includes(trophy.id);
        const locked = busy || (!selected && atLimit);
        const standardQuantity = trophy.quantity - (trophy.invaluable_quantity ?? 0) - (trophy.monochrome_quantity ?? 0);
        const hasInvaluable = (trophy.invaluable_quantity ?? 0) > 0;
        const hasMonochrome = (trophy.monochrome_quantity ?? 0) > 0;
        const showInvaluable = sortBy === 'invaluable' ? hasInvaluable : !hasMonochrome && hasInvaluable;
        const showMonochrome = sortBy === 'invaluable' ? !hasInvaluable && hasMonochrome : hasMonochrome;
        const craftable = Math.floor(Math.max(0, standardQuantity - 1) / 10);
        const craftBusy = craftBusyId === trophy.id;
        return <article className={`trophy-card ${selected ? 'featured' : ''}`} key={trophy.id} data-testid={`card-owned-trophy-${trophy.id}`}>
          <TrophyPreview trophy={trophy} invaluable={showInvaluable} monochrome={showMonochrome} />
          <div className="trophy-card-copy"><h3>{trophy.name}</h3><span>{trophy.quantity} owned · {standardQuantity} Standard</span>{!!trophy.invaluable_quantity && <span className="trophy-invaluable-label">{trophy.invaluable_quantity} Invaluable</span>}{!!trophy.monochrome_quantity && <span className="trophy-monochrome-label">{trophy.monochrome_quantity} Monochrome</span>}</div>
          <button type="button" className={`trophy-favorite ${selected ? 'selected' : ''}`} aria-pressed={selected}
            aria-label={`${selected ? 'Remove' : 'Feature'} ${trophy.name} ${selected ? 'from' : 'on'} your profile`}
            disabled={locked} onClick={() => onToggleFavorite(trophy.id)} data-testid={`button-feature-trophy-${trophy.id}`}>
            <Star size={15} fill={selected ? 'currentColor' : 'none'} />{selected ? 'Featured' : atLimit ? 'Five selected' : 'Feature'}
          </button>
          {craftable > 0 && <div className="trophy-craft">
            <span>{standardQuantity} Standard · {craftable} craft{craftable === 1 ? '' : 's'} available</span>
            {confirmingCraft === trophy.id
              ? <div className="trophy-craft-confirm" role="group" aria-label={`Confirm combining ${trophy.name} duplicates`}>
                  <p>Spend 10 Standard duplicates to create 1 Invaluable copy? This cannot be undone.</p>
                  <div>
                    <button type="button" className="btn secondary" disabled={craftBusy} onClick={() => setConfirmingCraft(null)}>Cancel</button>
                    <button type="button" className="btn" disabled={craftBusy} onClick={async () => {
                      if (await onCraftInvaluable(trophy.id)) setConfirmingCraft(null);
                    }} data-testid={`button-confirm-craft-trophy-${trophy.id}`}>{craftBusy ? 'Combining…' : 'Combine 10'}</button>
                  </div>
                </div>
              : <button type="button" className="btn secondary trophy-craft-button" disabled={craftBusy}
                  onClick={() => setConfirmingCraft(trophy.id)} data-testid={`button-craft-trophy-${trophy.id}`}>
                  {craftBusy ? 'Combining…' : 'Combine 10 into Invaluable'}
                </button>}
          </div>}
        </article>;
      })}</div>
      : <div className="trophy-empty" data-testid="empty-trophy-collection"><span className="trophy-empty-mark"><Trophy size={22} /></span><strong>Your case is waiting.</strong><p>Visit the Trophy Machine in the Shop to bring home your first prize.</p></div>}
  </section>;
}

export function TrophyProfileShowcase({ trophies, loading, error }: { trophies: Trophy[]; loading: boolean; error?: string }) {
  return <section className="trophy-profile panel" aria-labelledby="trophy-profile-title" data-testid="panel-profile-trophies">
    <div className="trophy-section-head"><div><span className="trophy-kicker">FIELD HONORS</span><h2 id="trophy-profile-title">Trophy shelf</h2></div><Shield size={18} aria-hidden="true" /></div>
     {loading ? <div className="trophy-profile-loading" aria-label="Loading featured trophies" data-testid="loading-profile-trophies"><span /><span /><span /></div>
       : error ? <div className="trophy-profile-empty" role="alert" data-testid="error-profile-trophies">{error}</div>
      : trophies.length ? <div className="trophy-profile-rail" role="list" aria-label="Featured trophies" data-testid="list-profile-trophies">{trophies.slice(0, 5).map((trophy, index) =>
        <article className="trophy-profile-item" role="listitem" key={trophy.id} style={{ '--trophy-index': index } as CSSProperties} data-testid={`profile-trophy-${trophy.id}`}>
           <TrophyPreview trophy={trophy} /><strong>{trophy.name}</strong>{trophy.monochrome && <span className="trophy-monochrome-label">Monochrome</span>}{!trophy.monochrome && trophy.invaluable && <span className="trophy-invaluable-label">Invaluable</span>}
        </article>)}</div>
      : <div className="trophy-profile-empty"><Trophy size={20} /><span>No trophies on display yet.</span></div>}
  </section>;
}

export function AdminTrophyCatalogPanel({ trophies, machines, selectedMachineId, machineLoading, machineError, onSelectMachine, onRetryMachines, loading, saving, catalogError, onRetry, onUpload, onDownloadForCrop, onDiscardUpload, onSave, onMessagePlayers }: {
  trophies: Trophy[]; machines: TrophyMachine[]; selectedMachineId: string; machineLoading: boolean; machineError?: string;
  onSelectMachine: (id: string) => void; onRetryMachines?: () => void; loading: boolean; saving: boolean; catalogError?: string; onRetry?: () => void; onUpload: (file: File) => Promise<string>;
  onDownloadForCrop: (path: string, name: string) => Promise<File>; onDiscardUpload?: (path: string) => Promise<void>;
  onSave: (input: { id?: string | null; machine_id: string; name: string; image_path: string; active: boolean }) => Promise<void>;
  onMessagePlayers?: () => void;
}) {
  const [editing, setEditing] = useState<Trophy | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [imagePath, setImagePath] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropLoading, setCropLoading] = useState(false);
  const [cropMessage, setCropMessage] = useState('');
  const [active, setActive] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const savingRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState(1);
  const freshUploadPaths = useRef(new Set<string>());
  const discardUploadRef = useRef(onDiscardUpload);
  discardUploadRef.current = onDiscardUpload;
  const pageSize = 12;
  const selectedMachine = machines.find(machine => machine.id === selectedMachineId) ?? null;
  const newestFirst = useMemo(() => [...trophies].sort((a, b) =>
    Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id)
  ), [trophies]);
  const pageCount = Math.max(1, Math.ceil(newestFirst.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleTrophies = newestFirst.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  useEffect(() => () => { if (imagePreview) URL.revokeObjectURL(imagePreview); }, [imagePreview]);
  useEffect(() => () => {
    if (savingRef.current) return;
    const paths = [...freshUploadPaths.current];
    freshUploadPaths.current.clear();
    paths.forEach(path => { void discardUploadRef.current?.(path).catch(() => undefined); });
  }, []);
  const discardFreshUploads = async () => {
    const paths = [...freshUploadPaths.current];
    freshUploadPaths.current.clear();
    await Promise.all(paths.map(async path => {
      try { await onDiscardUpload?.(path); } catch { /* A canceled upload may already be gone. */ }
    }));
  };
  const uploadAndSetArt = async (file: File) => {
    const previousPath = imagePath;
    const path = await onUpload(file);
    freshUploadPaths.current.add(path);
    setImagePath(path);
    setSourceFile(file);
    setImagePreview(URL.createObjectURL(file));
    setCropMessage('');
    if (previousPath && freshUploadPaths.current.has(previousPath)) {
      freshUploadPaths.current.delete(previousPath);
      await onDiscardUpload?.(previousPath).catch(() => undefined);
    }
  };
  const begin = (trophy?: Trophy) => {
    void discardFreshUploads();
    setEditing(trophy ?? null); setCreating(!trophy); setName(trophy?.name ?? '');
    setImagePath(trophy?.image_path ?? ''); setImagePreview(''); setSourceFile(null); setCropFile(null);
    setCropMessage(''); setActive(trophy?.active ?? true); setError('');
  };
  const close = () => {
    if (!saving && !savingRef.current && !uploading && !cropLoading) {
      void discardFreshUploads();
      setEditing(null); setCreating(false); setError(''); setImagePath(''); setImagePreview('');
      setSourceFile(null); setCropFile(null); setCropMessage('');
    }
  };
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return; }
    setUploading(true); setError('');
    try { await uploadAndSetArt(file); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Image upload failed.'); }
    finally { setUploading(false); }
  };
  const openCropper = async () => {
    if (cropLoading || uploading || saving || !imagePath) return;
    setCropLoading(true); setCropMessage(''); setError('');
    try {
      setCropFile(sourceFile ?? await onDownloadForCrop(imagePath, name || 'Trophy'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Trophy image could not be opened for cropping.');
    } finally {
      setCropLoading(false);
    }
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) { setError('Enter a trophy name.'); return; }
    if (!imagePath.trim()) { setError('Upload or provide an image path.'); return; }
    if (!selectedMachineId) { setError('Choose a Trophy Machine first.'); return; }
    const wasCreating = creating;
    setError('');
    savingRef.current = true;
    try {
      await onSave({ id: editing?.id ?? null, machine_id: selectedMachineId, name: name.trim(), image_path: imagePath.trim(), active });
      freshUploadPaths.current.clear();
      if (wasCreating) setPage(1);
      setEditing(null); setCreating(false); setError(''); setImagePath(''); setImagePreview('');
      setSourceFile(null); setCropFile(null); setCropMessage('');
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Trophy could not be saved.'); }
    finally { savingRef.current = false; }
  };
  return <section className="trophy-admin panel" aria-labelledby="trophy-admin-title" data-testid="panel-admin-trophy-catalog">
    <div className="trophy-section-head"><div><span className="trophy-kicker">CATALOG CONTROL</span><h2 id="trophy-admin-title">Trophy catalog</h2><p>Manage prizes for one Trophy Machine at a time.</p></div>
      <div className="trophy-admin-actions">
        {onMessagePlayers && <button type="button" className="btn secondary" onClick={onMessagePlayers} data-testid="button-admin-message-trophies"><Send size={15} />Message & send trophies</button>}
        <button type="button" className="btn" onClick={() => begin()} disabled={!selectedMachineId || machineLoading || saving || uploading || cropLoading || creating || !!editing || !!cropFile} data-testid="button-admin-add-trophy"><Plus size={15} />Add trophy</button>
      </div>
    </div>
    <div className="trophy-admin-machine-select">
      <label className="field"><span>Selected Trophy Machine</span>
        <select className="input" value={selectedMachineId} disabled={machineLoading || machines.length === 0 || saving || uploading || cropLoading || creating || !!editing || !!cropFile}
          onChange={event => { setEditing(null); setCreating(false); setError(''); onSelectMachine(event.target.value); }}
          data-testid="select-admin-trophy-machine">
          {machines.length === 0 && <option value="">No machines available</option>}
          {machines.map(machine => <option key={machine.id} value={machine.id}>{machine.name}{machine.active ? '' : ' · Inactive'}</option>)}
        </select>
      </label>
      {machineError && <div className="notice error" role="alert" data-testid="error-admin-trophy-machines">{machineError}{onRetryMachines && <button type="button" className="btn secondary" onClick={onRetryMachines}>Retry</button>}</div>}
      {!machineError && selectedMachine && <p>Adding or editing here only changes <strong>{selectedMachine.name}</strong>.</p>}
    </div>
    {(creating || editing) && <div className="trophy-admin-form-wrap">
      <form className="trophy-admin-form" onSubmit={save} aria-label={editing ? `Edit ${editing.name}` : 'Add trophy'} data-testid="form-admin-trophy">
        <div className="trophy-form-head"><div><span className="trophy-kicker">{editing ? 'UPDATE PRIZE' : 'NEW PRIZE'}</span><h3>{editing ? `Edit ${editing.name}` : 'Add a trophy'}</h3></div>
           <button type="button" className="btn secondary" onClick={close} disabled={saving || uploading || cropLoading || !!cropFile} aria-label="Back to trophy collection" data-testid="button-close-trophy-editor"><ArrowLeft size={15} />Back</button></div>
        <label className="field"><span>Trophy name</span><input className="input" value={name} maxLength={80} onChange={event => setName(event.target.value)} required data-testid="input-admin-trophy-name" /></label>
        <div className="trophy-upload-field"><span className="trophy-field-label">Trophy image</span><div className="trophy-upload-preview">
           {imagePath ? <img src={imagePreview || editing?.image_url || imagePath} alt="Trophy image preview" /> : <ImagePlus size={25} aria-hidden="true" />}
          <div><strong>{imagePath ? 'Image ready' : 'No image selected'}</strong><small>Frame it once; the square crop is used across trophy views.</small></div>
          <button type="button" className="btn secondary" disabled={saving || uploading || cropLoading || !!cropFile} onClick={() => fileRef.current?.click()} data-testid="button-upload-trophy-image">{uploading ? 'Uploading…' : <><ImagePlus size={14} />{imagePath ? 'Replace' : 'Upload'}</>}</button>
        </div><input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={event => void upload(event)} data-testid="input-admin-trophy-file" />
          <button type="button" className="btn secondary trophy-crop-button" disabled={!imagePath || saving || uploading || cropLoading} onClick={() => void openCropper()} data-testid="button-crop-trophy-image">
            {cropLoading ? <LoaderCircle size={14} className="spin" /> : <Crop size={14} />}{cropLoading ? 'Opening crop tool…' : 'Crop to square'}
          </button>
          {cropMessage && <p className="trophy-crop-message" role="status" data-testid="text-trophy-crop-status">{cropMessage}</p>}
        </div>
         <label className="trophy-active-toggle"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} data-testid="checkbox-admin-trophy-active" /><span><strong>Available in {selectedMachine?.name ?? 'this machine'}</strong><small>Deactivated trophies remain in player collections.</small></span></label>
        {error && <div className="notice error" role="alert" data-testid="error-admin-trophy">{error}</div>}
        <div className="trophy-form-actions"><button type="button" className="btn secondary" disabled={saving || uploading} onClick={close} data-testid="button-cancel-trophy-edit">Cancel</button>
          <button type="submit" className="btn" disabled={saving || uploading || cropLoading || !!cropFile} data-testid="button-save-trophy">{saving ? 'Saving…' : 'Save trophy'}</button></div>
      </form>
    </div>}
    {cropFile && <QuickArtDialog
      entry={{ name: name.trim() || 'Trophy', category: 'Trophy' }}
      file={cropFile}
      close={() => setCropFile(null)}
      done={message => { setCropMessage(message); setCropFile(null); }}
      onSave={async file => { await uploadAndSetArt(file); }}
      outputFormat="image/webp"
      stepLabel="Square crop"
      saveLabel="Use this crop"
      contextLabel="Trophy art"
      successMessage="Square crop ready. Save the trophy to apply it everywhere."
      footerNote="Creates a 1,024 px square WebP used across Trophy Machine results, collections, trades, and Trophy Wars. Cancel keeps the saved trophy unchanged."
    />}
    {loading ? <div className="trophy-admin-list" aria-label="Loading trophy catalog" data-testid="loading-admin-trophies">{[0,1,2].map(n => <div className="trophy-admin-skeleton" key={n} />)}</div>
        : catalogError ? <div className="notice error" role="alert" data-testid="error-admin-trophies">{catalogError}{onRetry && <button type="button" className="btn secondary" onClick={onRetry} data-testid="button-retry-admin-trophies">Retry</button>}</div>
       : newestFirst.length ? <>
       <nav className="trophy-admin-pagination" aria-label="Trophy catalog pages" data-testid="admin-trophy-pagination">
         <button type="button" className="btn secondary" onClick={() => setPage(currentPage - 1)} disabled={currentPage <= 1}>Previous</button>
         <span>Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, newestFirst.length)} of {newestFirst.length} · Page {currentPage} of {pageCount}</span>
         <button type="button" className="btn secondary" onClick={() => setPage(currentPage + 1)} disabled={currentPage >= pageCount}>Next</button>
       </nav>
       <div className="trophy-admin-list" data-testid="list-admin-trophies">{visibleTrophies.map(trophy =>
            <article className="trophy-admin-row" key={trophy.id} data-testid={`row-admin-trophy-${trophy.id}`}>
            <TrophyArt trophy={trophy} /><div className="trophy-admin-copy"><strong>{trophy.name}</strong><span>{trophy.active ? `Active in ${selectedMachine?.name ?? 'machine'}` : 'Deactivated'} · Added {new Date(trophy.created_at).toLocaleDateString()}</span></div>
          <span className={`trophy-status ${trophy.active ? 'active' : ''}`}>{trophy.active ? 'Active' : 'Inactive'}</span>
             <button type="button" className="btn secondary trophy-admin-edit" onClick={() => begin(trophy)} disabled={saving || uploading || cropLoading || creating || !!editing || !!cropFile} data-testid={`button-edit-trophy-${trophy.id}`}>Edit</button>
        </article>)}</div>
       </>
        : <div className="trophy-empty"><span className="trophy-empty-mark"><Trophy size={22} /></span><strong>{selectedMachine ? `No trophies in ${selectedMachine.name}.` : 'No Trophy Machine selected.'}</strong><p>{selectedMachine ? 'Add a prize to make it available from this machine.' : 'Create a Trophy Machine first, then choose it here.'}</p></div>}
  </section>;
}

function TradePickerTrophyArt({ trophy, invaluable, monochrome, resolveArtwork }: {
  trophy: OwnedTrophy; invaluable: boolean; monochrome: boolean;
  resolveArtwork: (imagePath: string | null) => Promise<string | null>;
}) {
  const [resolved, setResolved] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    setResolved(null);
    if (trophy.image_url || !trophy.image_path) return () => { live = false; };
    void resolveArtwork(trophy.image_path)
      .then(url => { if (live) setResolved({ path: trophy.image_path, url: url ?? '' }); })
      .catch(() => { if (live) setResolved({ path: trophy.image_path, url: '' }); });
    return () => { live = false; };
  }, [trophy.image_path, trophy.image_url, resolveArtwork]);

  const imageUrl = trophy.image_url || (resolved?.path === trophy.image_path ? resolved.url : '');
  return <TrophyArt
    trophy={{ ...trophy, image_path: imageUrl ? trophy.image_path : '', image_url: imageUrl || undefined }}
    invaluable={invaluable} monochrome={monochrome}
  />;
}

export function TrophyTradePicker({ trophies, selected, onChange, resolveArtwork, disabled = false }: {
  trophies: OwnedTrophy[]; selected: TradeSelection[]; onChange: (items: TradeSelection[]) => void;
  resolveArtwork: (imagePath: string | null) => Promise<string | null>; disabled?: boolean;
}) {
  const [page, setPage] = useState(0);
  const update = (id: string, amount: number, form: 'standard' | 'invaluable' | 'monochrome') => {
    const previous = selected.find(item => item.id === id);
    const counts = {
      invaluable: previous?.invaluable_quantity ?? 0,
      monochrome: previous?.monochrome_quantity ?? 0,
      standard: (previous?.quantity ?? 0) - (previous?.invaluable_quantity ?? 0) - (previous?.monochrome_quantity ?? 0),
    };
    counts[form] = amount;
    const next = selected.filter(item => item.id !== id);
    const quantity = counts.standard + counts.invaluable + counts.monochrome;
    if (quantity > 0) next.push({ id, quantity, invaluable_quantity: counts.invaluable, monochrome_quantity: counts.monochrome });
    onChange(next);
  };
  const rows = trophies.flatMap(trophy => (['standard', 'invaluable', 'monochrome'] as const).flatMap(form => {
    const available = form === 'standard'
      ? trophy.quantity - (trophy.invaluable_quantity ?? 0) - (trophy.monochrome_quantity ?? 0)
      : form === 'invaluable' ? trophy.invaluable_quantity ?? 0 : trophy.monochrome_quantity ?? 0;
    if (!available) return [];
    const selection = selected.find(item => item.id === trophy.id);
    const quantity = form === 'standard'
      ? (selection?.quantity ?? 0) - (selection?.invaluable_quantity ?? 0) - (selection?.monochrome_quantity ?? 0)
      : form === 'invaluable' ? selection?.invaluable_quantity ?? 0 : selection?.monochrome_quantity ?? 0;
    const key = `${trophy.id}${form === 'standard' ? '' : `-${form}`}`;
    const name = `${form === 'standard' ? '' : `${form.charAt(0).toUpperCase()}${form.slice(1)} `}${trophy.name}`;
    return [{ trophy, form, available, quantity, key, name }];
  }));
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleRows = rows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  useEffect(() => {
    setPage(current => Math.min(current, pageCount - 1));
  }, [pageCount]);
  return <section className="trophy-trade" aria-labelledby="trophy-trade-title" data-testid="panel-trade-trophies">
    <div className="trophy-trade-heading"><h3 id="trophy-trade-title">Trophies</h3><span>Choose copies to include</span></div>
    {rows.length > pageSize && <nav className="trophy-trade-pagination" aria-label="Trophy selection pages">
      <button type="button" className="btn secondary" onClick={() => setPage(Math.max(0, safePage - 1))} disabled={safePage === 0}>Previous</button>
      <span aria-live="polite">Showing {safePage * pageSize + 1}–{Math.min((safePage + 1) * pageSize, rows.length)} of {rows.length}</span>
      <button type="button" className="btn secondary" onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))} disabled={safePage >= pageCount - 1}>Next</button>
    </nav>}
    {rows.length ? <div className="trophy-trade-list" data-testid="list-trade-trophies">{visibleRows.map(({ trophy, form, available, quantity, key, name }) =>
      <div className={`trophy-trade-row ${quantity ? 'selected' : ''}`} key={key} data-testid={`row-trade-trophy-${key}`}>
        <TradePickerTrophyArt trophy={trophy} invaluable={form === 'invaluable'} monochrome={form === 'monochrome'} resolveArtwork={resolveArtwork} /><span className="trophy-trade-copy"><strong>{name}</strong><small>{available} available</small></span>
        <div className="trophy-quantity" role="group" aria-label={`${name} trade quantity`}>
          <button type="button" aria-label={`Remove one ${name}`} disabled={disabled || quantity <= 0} onClick={() => update(trophy.id, quantity - 1, form)} data-testid={`button-trade-trophy-minus-${key}`}><Minus size={14} /></button>
          <input type="number" min={0} max={available} value={quantity || ''} placeholder="0" inputMode="numeric" disabled={disabled}
            aria-label={`${name} quantity, maximum ${available}`}
            onChange={event => update(trophy.id, Math.max(0, Math.min(available, Math.floor(Number(event.target.value)) || 0)), form)}
            data-testid={`input-trade-trophy-quantity-${key}`} />
          <button type="button" aria-label={`Add one ${name}`} disabled={disabled || quantity >= available} onClick={() => update(trophy.id, quantity + 1, form)} data-testid={`button-trade-trophy-plus-${key}`}><Plus size={14} /></button>
        </div>
      </div>)}</div> : <p className="trophy-trade-empty">No trophies available to trade.</p>}
  </section>;
}
