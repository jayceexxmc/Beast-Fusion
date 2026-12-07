import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { CheckCircle2, Clock3, Coins, Flower2, Leaf, RefreshCw, ShoppingBag, Snowflake, Sparkles, Sun } from 'lucide-react';
import { SpecimenCard } from '@/components/specimen-card';
import { RarityBadge } from '@/components/card-traits';
import { buyMarketCard, buyMarketVariant, loadMarketState, type MarketRarity, type MarketState, type MarketSlot } from '@/lib/market-db';
import { getAmericanSeason, seasonLabel, type AmericanSeason } from '@/lib/seasons';
import { useHubAppearance } from '@/components/hub-appearance-provider';
import { formatCountdown, useServerNow } from '@/components/economy-provider';
import { marketOwnershipLabel } from '@/lib/market-ownership';
import { MARKET_CARD_PRICES } from '@/lib/market-pricing';
import './market-hub.css';

type Notify = (text: string, tone?: 'error' | 'success') => void;
const MARKET_SEASON_ICONS = { winter: Snowflake, spring: Flower2, summer: Sun, fall: Leaf } satisfies Record<AmericanSeason, typeof Snowflake>;
const RARITY_LABEL: Record<MarketRarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
  mythical: 'Mythic',
};
const getError = playerErrorMessage;

export function MarketHub({
  balance,
  offset,
  reloadWallet,
  onCollectionChanged,
  notify,
}: {
  balance: number;
  offset: number;
  reloadWallet: () => Promise<void>;
  onCollectionChanged: () => void;
  notify: Notify;
}) {
  const [market, setMarket] = useState<MarketState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState<MarketRarity | 'variant' | null>(null);
  const pendingRequests = useRef(new Map<string, string>());
  const latestFetch = useRef(0);
  const marketRef = useRef<MarketState | null>(null);
  const notifyRef = useRef(notify);
  const lastWakeRefreshAt = useRef(0);
  notifyRef.current = notify;
  const now = useServerNow(offset);
  const season = getAmericanSeason(now);
  const { seasonal } = useHubAppearance();
  const SeasonIcon = MARKET_SEASON_ICONS[season];
  const currentSeasonLabel = seasonLabel(season);

  const reload = useCallback(async (silent = false) => {
    const fetchId = ++latestFetch.current;
    if (silent) setRefreshing(true);
    try {
      const current = await loadMarketState();
      if (fetchId === latestFetch.current) {
        marketRef.current = current;
        setMarket(current);
        setLoadError('');
      }
    } catch (error) {
      if (fetchId === latestFetch.current) {
        setLoadError(getError(error));
        if (!silent || !marketRef.current) notifyRef.current(getError(error), 'error');
      }
    } finally {
      if (fetchId === latestFetch.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void reload();
    lastWakeRefreshAt.current = Date.now();
    const onWake = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastWakeRefreshAt.current < 1500) return;
      lastWakeRefreshAt.current = now;
      void reload(true);
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [reload]);

  useEffect(() => {
    if (!market) return;
    const delay = Date.parse(market.next_restock_at) - (Date.now() + offset) + 300;
    const timer = window.setTimeout(() => void reload(true), Math.max(250, delay));
    return () => window.clearTimeout(timer);
  }, [market?.next_restock_at, offset, reload]);

  const purchase = async (slot: MarketSlot) => {
    if (busy || slot.purchased || !slot.card) return;
    const requestId = pendingRequests.current.get(slot.rarity) ?? crypto.randomUUID();
    pendingRequests.current.set(slot.rarity, requestId);
    setBusy(slot.rarity);
    try {
      const result = await buyMarketCard(requestId, slot.rarity);
      pendingRequests.current.delete(slot.rarity);
      latestFetch.current += 1;
      marketRef.current = result.market;
      setMarket(result.market);
      setLoadError('');
      await Promise.all([reloadWallet(), Promise.resolve(onCollectionChanged())]);
      notifyRef.current(result.already_applied
        ? `${RARITY_LABEL[slot.rarity]} purchase recovered; you were not charged twice.`
        : `${result.purchase.card.name} added to your collection for ${result.purchase.price.toLocaleString()} coins.`,
      'success');
    } catch (error) {
      notifyRef.current(getError(error), 'error');
      void reload(true);
      void reloadWallet();
    } finally {
      setBusy(null);
    }
  };

  const purchaseVariant = async () => {
    const slot = market?.variant_slot;
    if (busy || !slot?.card || slot.purchased || slot.owned_copies >= 99) return;
    const requestId = pendingRequests.current.get('variant') ?? crypto.randomUUID();
    pendingRequests.current.set('variant', requestId);
    setBusy('variant');
    try {
      const result = await buyMarketVariant(requestId);
      pendingRequests.current.delete('variant');
      latestFetch.current += 1;
      marketRef.current = result.market;
      setMarket(result.market);
      setLoadError('');
      await Promise.all([reloadWallet(), Promise.resolve(onCollectionChanged())]);
      notifyRef.current(result.already_applied
        ? 'Featured variant purchase recovered; you were not charged twice.'
        : `${result.purchase.variant.name} added to your collection for ${result.purchase.price.toLocaleString()} coins.`,
      'success');
    } catch (error) {
      notifyRef.current(getError(error), 'error');
      void reload(true);
      void reloadWallet();
    } finally {
      setBusy(null);
    }
  };

  const nextAt = market ? Date.parse(market.next_restock_at) : 0;
  return <section className="market-hub panel" aria-labelledby="market-hub-title" data-season={seasonal ? season : undefined} data-testid="panel-market-hub">
    <div className="market-heading">
      <div>
        <div className="eyebrow">Free shop · earned coins only</div>
        <h2 id="market-hub-title"><ShoppingBag size={21} /> Market Hub</h2>
        <p>Featured animal cards have separate prices for new cards and duplicates. Mythic prices double with each Mythic purchase that day and reset at midnight Eastern. Each account can buy each rarity once per hour. You can buy another copy of a featured variant after a later hourly refresh, even if you already own it. Exclusive variants are kept out. Animated variants cost 10,000 coins; other featured variants cost 1,250.</p>
      </div>
      <div className="market-refresh">
        {seasonal && <div className={`market-season-mark season-${season}`} aria-label={`${currentSeasonLabel} seasonal Market Hub`}>
          <SeasonIcon size={15} aria-hidden="true" /><span>{currentSeasonLabel} market</span>
        </div>}
        <div className="market-time"><Clock3 size={15} /><span>Restocks in {market ? formatCountdown(nextAt - now) : '—'}</span></div>
        <button type="button" className="btn secondary market-refresh-button" onClick={() => void reload(true)} disabled={refreshing} aria-label="Refresh Market Hub" data-testid="button-market-refresh">
          <RefreshCw size={15} className={refreshing ? 'market-spinning' : ''} />
        </button>
      </div>
    </div>

    <div className="market-prices" aria-label="Market prices">
      {(['common','uncommon','rare','epic','legendary','mythical'] as MarketRarity[]).map((rarity) => {
        const price = MARKET_CARD_PRICES[rarity];
        const dailyNote = rarity === 'mythical' ? '. Mythic prices double daily' : '';
        return <span
          key={rarity}
          className={`market-price market-price-${rarity}`}
          aria-label={`${RARITY_LABEL[rarity]}: ${price.newCard.toLocaleString()} coins new, ${price.duplicate.toLocaleString()} coins duplicate${dailyNote}`}
        >
          <RarityBadge rarity={rarity} compact />
          {RARITY_LABEL[rarity]} · {price.newCard.toLocaleString()} new / {price.duplicate.toLocaleString()} copy
        </span>;
      })}
      <span className="market-price market-price-variant"><Sparkles size={13} aria-hidden="true" />Variant · 2,500 new / 1,250 copy · Animated 10,000</span>
    </div>

    {loadError && <div className="notice error market-error" role="alert">{loadError}</div>}
    {loading && !market ? <div className="market-slots" aria-label="Loading featured cards">{Array.from({ length: 7 }, (_, index) => <div className="market-skeleton" key={index} />)}</div>
      : !market ? <div className="notice error" role="alert">Market Hub inventory could not be loaded. Use Refresh to try again.</div>
        : <>
          <div className="market-balance"><Coins size={16} /><strong>{balance.toLocaleString()}</strong> coins available</div>
          <div className="market-slots">
            {market.slots.map((slot) => <article className={`market-slot${slot.purchased ? ' is-sold' : ''}${!slot.card ? ' is-empty' : ''}`} key={slot.rarity} data-testid={`market-slot-${slot.rarity}`}>
              <div className="market-slot-title">
                <span>{RARITY_LABEL[slot.rarity]}</span>
                <span className="market-slot-price"><Coins size={14} />{slot.price.toLocaleString()}</span>
              </div>
              {slot.card ? <SpecimenCard item={slot.card} status={slot.purchased ? 'Bought this hour' : 'Featured card'} testId={`market-card-${slot.rarity}`} />
                : <div className="market-empty-card"><RarityBadge rarity={slot.rarity} /><strong>No {RARITY_LABEL[slot.rarity]} animal in the catalog yet</strong><p>The slot will fill on a future hourly refresh after an eligible card is added.</p></div>}
              {slot.card && typeof slot.owned_copies === 'number' && <div className={`market-ownership ${slot.owned_copies > 0 ? 'is-owned' : 'is-new'}`} data-testid={`market-ownership-${slot.rarity}`}>
                {slot.owned_copies > 0 ? <CheckCircle2 size={16} aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                <span>{marketOwnershipLabel(slot.owned_copies)}</span>
              </div>}
              <button
                type="button"
                className={`btn market-buy${slot.purchased ? ' market-buy-sold' : ''}`}
                disabled={!slot.card || slot.purchased || !!busy || balance < slot.price}
                onClick={() => void purchase(slot)}
                data-testid={`button-buy-market-${slot.rarity}`}
              >
                {busy === slot.rarity ? 'Buying…' : slot.purchased ? 'Out of stock for you' : balance < slot.price ? `Need ${(slot.price - balance).toLocaleString()} more coins` : `Buy ${slot.owned_copies > 0 ? 'duplicate' : 'new card'} · ${slot.price.toLocaleString()} coins`}
              </button>
            </article>)}
            {market.variant_slot && <article
              className={`market-slot market-slot-variant${market.variant_slot.purchased ? ' is-sold' : ''}${!market.variant_slot.card ? ' is-empty' : ''}`}
              data-testid="market-slot-variant"
            >
              <div className="market-slot-title">
                <span><Sparkles size={15} aria-hidden="true" /> Featured variant</span>
                <span className="market-slot-price"><Coins size={14} />{market.variant_slot.price.toLocaleString()}</span>
              </div>
              {market.variant_slot.card
                ? <SpecimenCard
                    item={market.variant_slot.card}
                    status={market.variant_slot.purchased ? 'Bought this hour' : market.variant_slot.owned_copies > 0 ? `${market.variant_slot.owned_copies} owned · more available` : 'Featured variant'}
                    testId="market-card-variant"
                  />
                : <div className="market-empty-card"><Sparkles size={24} /><strong>No eligible variant is in stock</strong><p>Active, non-exclusive variants with valid card stats can appear here after the hourly refresh.</p></div>}
              {market.variant_slot.card && <div className={`market-ownership ${market.variant_slot.owned_copies > 0 ? 'is-owned' : 'is-new'}`} data-testid="market-ownership-variant">
                {market.variant_slot.owned_copies > 0 ? <CheckCircle2 size={16} aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                <span>{market.variant_slot.owned_copies > 0
                  ? `You own ${market.variant_slot.owned_copies} ${market.variant_slot.owned_copies === 1 ? 'copy' : 'copies'} · another is available after the next hourly refresh`
                  : 'Playable variant card · duplicate copies are allowed'}</span>
              </div>}
              <button
                type="button"
                className={`btn market-buy${market.variant_slot.purchased ? ' market-buy-sold' : ''}`}
                disabled={!market.variant_slot.card || market.variant_slot.purchased || market.variant_slot.owned_copies >= 99 || !!busy || balance < market.variant_slot.price}
                onClick={() => void purchaseVariant()}
                data-testid="button-buy-market-variant"
              >
                {busy === 'variant' ? 'Buying…'
                  : market.variant_slot.purchased ? 'Out of stock for you'
                    : market.variant_slot.owned_copies >= 99 ? '99-copy limit reached'
                      : balance < market.variant_slot.price ? `Need ${(market.variant_slot.price - balance).toLocaleString()} more coins`
                        : `${market.variant_slot.owned_copies > 0 ? 'Buy duplicate' : 'Buy new variant'} · ${market.variant_slot.price.toLocaleString()} coins`}
              </button>
            </article>}
          </div>
          <p className="market-note">Featured cards rotate at the top of each Eastern hour. Each slot can be purchased once per hour, and variant copies can be bought again in later hours up to 99 copies. Exclusive, raid, and ranked-prize variants are not eligible for the rotating variant slot.</p>
        </>}
  </section>;
}
