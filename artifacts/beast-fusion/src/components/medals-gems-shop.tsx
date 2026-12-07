import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock3, Gem, Medal, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { CosmeticSwatch } from '@/components/cosmetics';
import { formatCountdown, useServerNow } from '@/components/economy-provider';
import {
  buyMedalsGemsCosmetic,
  loadMedalsGemsShopState,
  type MedalsGemsShopCurrency,
  type MedalsGemsShopOffer,
  type MedalsGemsShopState,
} from '@/lib/medals-gems-shop-db';
import { isRetryableTrophyError } from '@/lib/trophy-retry';
import './medals-gems-shop.css';

type PendingPurchase = {
  requestId: string;
  rotationStart: string;
  slot: number;
  currency: MedalsGemsShopCurrency;
};

type MedalsGemsShopProps = {
  userId: string;
  offset: number;
  onCollectionChanged: () => void;
};

const pendingKey = (userId: string) => `beast-fusion:medals-gems-shop:pending:${userId}`;
const priceLabel = (value: number) => new Intl.NumberFormat().format(value);
const kindLabel: Record<MedalsGemsShopOffer['kind'], string> = {
  border: 'Card border',
  sticker: 'Sticker',
  name_color: 'Name color',
  name_outline: 'Name outline',
  footer_color: 'Footer color',
  particle: 'Particle effect',
};

function readPending(userId: string): PendingPurchase | null {
  try {
    const value = window.localStorage.getItem(pendingKey(userId));
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<PendingPurchase>;
    if (typeof parsed.requestId !== 'string' || typeof parsed.rotationStart !== 'string'
      || typeof parsed.slot !== 'number' || (parsed.currency !== 'medals' && parsed.currency !== 'gems')) return null;
    return parsed as PendingPurchase;
  } catch {
    return null;
  }
}

function createRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Secure purchase recovery is unavailable in this browser.');
}

function formatError(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return 'The shop could not complete that request. Please try again.';
}

export function MedalsGemsShop({ userId, offset, onCollectionChanged }: MedalsGemsShopProps) {
  const [shopTimeOffset, setShopTimeOffset] = useState<number | null>(null);
  const now = useServerNow(shopTimeOffset ?? offset);
  const [shop, setShop] = useState<MedalsGemsShopState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [purchaseError, setPurchaseError] = useState('');
  const [pending, setPending] = useState<PendingPurchase | null>(null);
  const [busy, setBusy] = useState(false);
  const requestInProgress = useRef(false);
  const refreshedRotation = useRef('');
  const callbackRef = useRef(onCollectionChanged);
  callbackRef.current = onCollectionChanged;

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) {
      if (shop) setRefreshing(true);
      else setLoading(true);
    }
    setLoadError('');
    try {
      const result = await loadMedalsGemsShopState();
      setShop(result);
      setShopTimeOffset(Date.parse(result.server_now) - Date.now());
      refreshedRotation.current = '';
      return result;
    } catch (error) {
      setLoadError(formatError(error));
      return null;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [shop]);

  useEffect(() => {
    let current = true;
    setShop(null);
    setLoading(true);
    setLoadError('');
    setPurchaseError('');
    setPending(readPending(userId));
    void loadMedalsGemsShopState().then(result => {
      if (!current) return;
      setShop(result);
      setShopTimeOffset(Date.parse(result.server_now) - Date.now());
      setLoadError('');
    }).catch(error => {
      if (current) setLoadError(formatError(error));
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [userId]);

  useEffect(() => {
    if (!shop || Date.parse(shop.next_at) > now || refreshedRotation.current === shop.rotation_start) return;
    refreshedRotation.current = shop.rotation_start;
    void refresh(true);
  }, [now, refresh, shop]);

  const clearPending = useCallback(() => {
    try {
      window.localStorage.removeItem(pendingKey(userId));
    } catch {
      // Keep the in-memory flow usable if browser storage is unavailable.
    }
    setPending(null);
  }, [userId]);

  const executePurchase = useCallback(async (request: PendingPurchase) => {
    if (requestInProgress.current) return;
    requestInProgress.current = true;
    setBusy(true);
    setPurchaseError('');
    try {
      await buyMedalsGemsCosmetic(request.requestId, request.rotationStart, request.slot, request.currency);
      clearPending();
      setPurchaseError('');
      await refresh(true);
      callbackRef.current();
    } catch (error) {
      if (isRetryableTrophyError(error)) {
        setPending(request);
        setPurchaseError('We could not confirm this purchase. It is safely saved; resume it to check the same request without risking a second charge.');
      } else {
        clearPending();
        setPurchaseError(`${formatError(error)} You can try this purchase again.`);
      }
    } finally {
      requestInProgress.current = false;
      setBusy(false);
    }
  }, [clearPending, refresh]);

  const purchase = (slot: number, currency: MedalsGemsShopCurrency) => {
    if (!shop || pending || busy) return;
    let requestId: string;
    try {
      requestId = createRequestId();
    } catch (error) {
      setPurchaseError(formatError(error));
      return;
    }
    const request: PendingPurchase = {
      requestId,
      rotationStart: shop.rotation_start,
      slot,
      currency,
    };
    try {
      window.localStorage.setItem(pendingKey(userId), JSON.stringify(request));
    } catch {
      setPurchaseError('Secure purchase recovery is unavailable because this browser could not save the request. Please enable local storage and try again.');
      return;
    }
    setPending(request);
    void executePurchase(request);
  };

  const resumePurchase = () => {
    if (pending && !busy) void executePurchase(pending);
  };

  const countdown = shop ? formatCountdown(Date.parse(shop.next_at) - now) : '—';

  return (
    <section className="mg-shop" aria-labelledby="mg-shop-title">
      <header className="mg-shop-head">
        <div className="mg-shop-title-copy">
          <span className="mg-shop-kicker">Care Den · Trophy Wars</span>
          <h2 id="mg-shop-title">Medals &amp; Gems</h2>
          <p>Rotating finishes for the cards in your collection.</p>
        </div>
        <button
          type="button"
          className="mg-refresh"
          onClick={() => void refresh()}
          disabled={loading || refreshing || busy}
          data-testid="button-refresh-medals-gems-shop"
          aria-label="Refresh medals and gems offers"
        >
          <RefreshCw size={15} aria-hidden="true" className={refreshing ? 'mg-spinning' : ''} />
          <span>{refreshing ? 'Refreshing' : 'Refresh offers'}</span>
        </button>
      </header>

      <div className="mg-shop-status">
        <div className="mg-balances" aria-label="Currency balances">
          <div className="mg-balance mg-balance-medals" data-testid="balance-medals">
            <span className="mg-currency-icon"><Medal size={17} aria-hidden="true" /></span>
            <span className="mg-balance-label">Medals</span>
            <strong>{shop ? priceLabel(shop.medals_balance) : '—'}</strong>
          </div>
          <div className="mg-balance mg-balance-gems" data-testid="balance-gems">
            <span className="mg-currency-icon"><Gem size={17} aria-hidden="true" /></span>
            <span className="mg-balance-label">Gems</span>
            <strong>{shop ? priceLabel(shop.gems_balance) : '—'}</strong>
          </div>
        </div>
        <div className="mg-rotation" data-testid="text-shop-rotation-countdown">
          <span className="mg-rotation-icon"><Clock3 size={16} aria-hidden="true" /></span>
          <span><small>Next rotation</small><strong>{countdown}</strong></span>
        </div>
      </div>

      {pending && (
        <div className="mg-pending" role="alert" data-testid="status-pending-medals-gems-purchase">
          <div>
            <strong>Purchase awaiting confirmation</strong>
            <p>Your request is saved on this device. Resume it to safely confirm the same purchase.</p>
          </div>
          <button type="button" onClick={resumePurchase} disabled={busy} data-testid="button-resume-medals-gems-purchase">
            <RotateCcw size={15} aria-hidden="true" /> {busy ? 'Checking…' : 'Resume purchase'}
          </button>
        </div>
      )}

      {purchaseError && !pending && <div className="mg-error" role="alert" data-testid="error-medals-gems-purchase">{purchaseError}</div>}
      {pending && purchaseError && <p className="mg-pending-note" data-testid="text-pending-medals-gems-detail">{purchaseError}</p>}
      {loadError && (
        <div className="mg-error" role="alert" data-testid="error-medals-gems-shop">
          <span><strong>Shop offers unavailable.</strong> {loadError}</span>
          <button type="button" onClick={() => void refresh()} disabled={refreshing} data-testid="button-retry-medals-gems-shop">Try again</button>
        </div>
      )}

      {loading && !shop ? (
        <div className="mg-grid" aria-label="Loading shop offers" data-testid="loading-medals-gems-shop">
          {Array.from({ length: 10 }, (_, index) => <div className="mg-skeleton" key={index} />)}
        </div>
      ) : shop && shop.offers.length === 0 ? (
        <div className="mg-empty" data-testid="empty-medals-gems-shop">
          <Sparkles size={24} aria-hidden="true" />
          <strong>No cosmetics in this rotation</strong>
          <span>Check back soon for the next collection.</span>
        </div>
      ) : shop ? (
        <div className="mg-grid" role="list" aria-label="Rotating card cosmetics" data-testid="grid-medals-gems-offers">
          {shop.offers.map(offer => (
            <article className={`mg-offer${offer.animated ? ' is-animated' : ''}`} role="listitem" key={`${offer.slot}-${offer.key}`} data-testid={`card-medals-gems-offer-${offer.slot}`}>
              <div className="mg-offer-visual">
                <span className="mg-slot">ROTATION {String(offer.slot).padStart(2, '0')}</span>
                <CosmeticSwatch kind={offer.kind} styleKey={offer.key} label={offer.name} />
              </div>
              <div className="mg-offer-info">
                <div className="mg-offer-meta">
                  <span className="mg-kind">{kindLabel[offer.kind]}</span>
                  {offer.animated && <span className="mg-animated"><Sparkles size={11} aria-hidden="true" /> Animated</span>}
                </div>
                <h3>{offer.name}</h3>
                <span className="mg-owned-count" data-testid={`text-owned-cosmetic-${offer.slot}`}>
                  {offer.owned_copies == null
                    ? 'Ownership unavailable'
                    : offer.owned_copies === 0
                      ? 'Not owned'
                      : `Owned · ${offer.owned_copies} ${offer.owned_copies === 1 ? 'copy' : 'copies'}`}
                </span>
              </div>
              <div className="mg-buy-actions">
                <button
                  type="button"
                  className="mg-buy mg-buy-medals"
                  onClick={() => purchase(offer.slot, 'medals')}
                  disabled={Boolean(pending) || busy || loading || !shop}
                  data-testid={`button-buy-medals-${offer.slot}`}
                  aria-label={`Buy ${offer.name} for ${priceLabel(offer.medals_price)} medals`}
                >
                  <Medal size={14} aria-hidden="true" />
                  <span>{priceLabel(offer.medals_price)}</span>
                </button>
                <button
                  type="button"
                  className="mg-buy mg-buy-gems"
                  onClick={() => purchase(offer.slot, 'gems')}
                  disabled={Boolean(pending) || busy || loading || !shop}
                  data-testid={`button-buy-gems-${offer.slot}`}
                  aria-label={`Buy ${offer.name} for ${priceLabel(offer.gems_price)} gems`}
                >
                  <Gem size={14} aria-hidden="true" />
                  <span>{priceLabel(offer.gems_price)}</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
