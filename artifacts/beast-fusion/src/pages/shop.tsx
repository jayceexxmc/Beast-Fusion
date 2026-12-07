import { useCallback, useEffect, useRef, useState } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { createPortal } from 'react-dom';
import { ShopNavigation } from '@/components/shop-navigation';
import { Link } from 'wouter';
import { ArrowLeft, ArrowRight, BookOpen, Clock3, Coins, Gift, Medal, Minus, Package, Plus, RefreshCw, Sparkles, Sun, Ticket } from 'lucide-react';
import { formatCountdown, useEconomy, useServerNow, type EconomyAction } from '@/components/economy-provider';
import { CrateBatchProgress } from '@/components/crate-batch-progress';
import { MarketHub } from '@/components/market-hub';
import { ResourceItemArt } from '@/components/resource-item-art';
import { RarityBadge } from '@/components/card-traits';
import { SpecimenCard } from '@/components/specimen-card';
import { FakimalPackShop } from '@/components/fakimal-pack-shop';
import { MedalsGemsShop } from '@/components/medals-gems-shop';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { CrateOpeningDialog } from '@/components/crate-opening-dialog';
import { MythicPlusPackInventory } from '@/components/mythic-plus-pack-inventory';
import { GradedCardPackExample } from '@/components/graded-card-pack-example';
import { useCrateArt, useCratePackArt } from '@/components/use-crate-art';
import { loadCrateExclusiveCatalog, loadShopCrateOffer, type CrateExclusiveCatalogGroup, type CrateKey, type CrateOffer, type CrateOpening } from '@/lib/economy-db';
import { resolveCratePackPreviewImage } from '@/lib/crate-pack-preview';
import {
  crateDisplayName,
  readCrateSkipAllRevealsPreference,
} from '@/lib/crate-display-preference';
import { claimSupporterDaily, getSupporterDailyState, type SupporterDailyState } from '@/lib/supporter-db';
import './economy.css';
import './supporter-claim.css';
import { CoinHistory } from '@/components/coin-history';
import { economyErrorMessage } from '@/lib/economy-errors';
import { stipendClaimPresentation } from '@/lib/stipend-claim-ui';
import { TrophyMachinePanel } from '@/components/trophies-ui';
import { buyRandomTrophy, buyRetiredTrophy, claimFreeTrophy, loadTrophyMachinePrizePage, loadTrophyShopSnapshot, setTrophySpotlightEnabled, type RetiredTrophyCurrency, type TrophyPrizePage, type TrophyShopSnapshot } from '@/lib/trophies-db';
import { isRetryableTrophyError } from '@/lib/trophy-retry';
import { playGameSound } from '@/lib/game-audio';
import trophyMachineArt from '@assets/8123-removebg-preview_1792435165179.png';
import boosterPackClosed from '@/assets/crate-booster-closed.webp';

type ShopTab = 'shop' | 'featured' | 'other' | 'medals';
type Notify = (text: string, tone?: 'error' | 'success') => void;
const errText = playerErrorMessage;
type PurchasedCrates = { key: CrateKey; name: string; quantity: number; bonus?: number };
const PET_PILL_PRICE = 2500;
const MAX_PET_PILL_PURCHASE = 1000;
const CUSTOM_CARD_VOUCHER_PRICE = 20_000;

function crateBonusTypeLabel(kind: string) {
  switch (kind) {
    case 'catalog_card': return 'Animal card';
    case 'variant': return 'Card variant';
    case 'standalone_variant_card': return 'Standalone variant card';
    case 'cosmetic': return 'Card cosmetic';
    case 'avatar_cosmetic': return 'Avatar cosmetic';
    case 'username_effect': return 'Username effect';
    case 'crate': return 'Pack';
    case 'resource': return 'Resource';
    default: return 'Bonus reward';
  }
}

export function ShopPage({ notify, onCollectionChanged, isGuest = false, userId }: { notify: Notify; onCollectionChanged: () => void; isGuest?: boolean; userId: string }) {
  const eco = useEconomy();
  const run = eco.run;
  const [qty, setQty] = useState(1);
  const [petPillQty, setPetPillQty] = useState(1);
  const [customVoucherQty, setCustomVoucherQty] = useState(1);
  const [skipAnim, setSkipAnim] = useState(readCrateSkipAllRevealsPreference);
  const [supporterState, setSupporterState] = useState<SupporterDailyState | null>(null);
  const [supporterLoading, setSupporterLoading] = useState(true);
  const [supporterBusy, setSupporterBusy] = useState(false);
  const [supporterError, setSupporterError] = useState('');
  const now = useServerNow(eco.offset);
  const [purchaseChoice, setPurchaseChoice] = useState<PurchasedCrates | null>(null);
  const [purchaseOpenProgress, setPurchaseOpenProgress] = useState(false);
  const [trophyState, setTrophyState] = useState<TrophyShopSnapshot | null>(null);
  const [trophyPrizePage, setTrophyPrizePage] = useState<TrophyPrizePage | null>(null);
  const [trophyPrizePageLoading, setTrophyPrizePageLoading] = useState(false);
  const [trophyPrizePageError, setTrophyPrizePageError] = useState('');
  const [trophyBusy, setTrophyBusy] = useState(false);
  const [trophyError, setTrophyError] = useState('');
  const [trophySpotlightBusy, setTrophySpotlightBusy] = useState(false);
  const [trophySpotlightError, setTrophySpotlightError] = useState('');
  const [trophyResult, setTrophyResult] = useState<Awaited<ReturnType<typeof buyRandomTrophy>> | null>(null);
  const [selectedTrophyMachineId, setSelectedTrophyMachineId] = useState('');
  const [shopTab, setShopTab] = useState<ShopTab>('shop');
  const [exclusiveCatalog, setExclusiveCatalog] = useState<CrateExclusiveCatalogGroup[] | null>(null);
  const [exclusiveCatalogLoading, setExclusiveCatalogLoading] = useState(true);
  const [exclusiveCatalogError, setExclusiveCatalogError] = useState('');
  const exclusiveCatalogLoadGeneration = useRef(0);
  const crateOfferRef = useRef<HTMLElement | null>(null);
  const [crateOfferVisible, setCrateOfferVisible] = useState(false);
  const [selectedOffer, setSelectedOffer] = useState<CrateOffer | null>(null);
  const [selectedOfferOwner, setSelectedOfferOwner] = useState('');
  const [selectedOfferRequest, setSelectedOfferRequest] = useState<{ key: CrateKey; owner: string; loading: boolean; error: string } | null>(null);
  const selectedOfferGeneration = useRef(0);
  const trophyRequest = useRef<{ id: string; machineId: string; freeSpin: boolean; currency: 'coins' | RetiredTrophyCurrency } | null>(null);
  const trophyLoadGeneration = useRef(0);
  const trophyPrizeGeneration = useRef(0);
  const trophyPrizeCache = useRef(new Map<string, { page: TrophyPrizePage; loadedAt: number }>());
  const s = eco.state;
  const economyReady = Boolean(s);
  const balance = eco.walletBalance ?? s?.balance ?? 0;
  const trophyMachines = trophyState?.machines ?? [];
  const activeTrophyMachines = trophyMachines.filter(machine => machine.active);
  const selectedTrophyMachine = trophyMachines.find(machine => machine.id === selectedTrophyMachineId)
    ?? activeTrophyMachines[0]
    ?? trophyMachines[0]
    ?? null;
  const machinePreferenceKey = `beast-fusion:trophy-machine:${userId}`;
  useEffect(() => {
    if (purchaseOpenProgress && eco.busy !== 'open_crates' && !eco.openingProgress) {
      setPurchaseOpenProgress(false);
    }
  }, [purchaseOpenProgress, eco.busy, eco.openingProgress]);
  const bulkBonusAvailable = s?.crate_purchase_bonus?.buy === 10 && s.crate_purchase_bonus.free === 1;
  const bonusQuantity = bulkBonusAvailable && qty === 10 ? 1 : 0;
  const receivedQuantity = qty + bonusQuantity;
  const refreshSupporter = useCallback(async () => {
    try {
      setSupporterState(await getSupporterDailyState());
      setSupporterError('');
    } catch (e) {
      setSupporterError(errText(e));
    } finally {
      setSupporterLoading(false);
    }
  }, []);
  const refreshExclusiveCatalog = useCallback(async () => {
    const generation = ++exclusiveCatalogLoadGeneration.current;
    setExclusiveCatalogLoading(true);
    setExclusiveCatalogError('');
    try {
      const next = await loadCrateExclusiveCatalog();
      if (generation !== exclusiveCatalogLoadGeneration.current) return;
      setExclusiveCatalog(next);
    } catch (error) {
      if (generation !== exclusiveCatalogLoadGeneration.current) return;
      setExclusiveCatalog(null);
      setExclusiveCatalogError(errText(error));
    } finally {
      if (generation === exclusiveCatalogLoadGeneration.current) setExclusiveCatalogLoading(false);
    }
  }, [userId]);
  useEffect(() => {
    if (!economyReady || shopTab !== 'shop' || crateOfferVisible) return;
    const target = crateOfferRef.current;
    if (!target) return;
    if (typeof IntersectionObserver === 'undefined') {
      setCrateOfferVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setCrateOfferVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '300px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [economyReady, shopTab, crateOfferVisible]);
  useEffect(() => {
    if (!economyReady || shopTab !== 'shop' || !crateOfferVisible) return;
    setExclusiveCatalog(null);
    const timer = window.setTimeout(() => void refreshExclusiveCatalog(), 0);
    return () => {
      window.clearTimeout(timer);
      exclusiveCatalogLoadGeneration.current++;
    };
  }, [refreshExclusiveCatalog, economyReady, shopTab, crateOfferVisible]);
  useEffect(() => {
    if (!economyReady || shopTab !== 'shop') return;
    void refreshSupporter();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshSupporter();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshSupporter, economyReady, shopTab]);
  const refreshTrophies = useCallback(async () => {
    const generation = ++trophyLoadGeneration.current;
    try {
      const next = await loadTrophyShopSnapshot();
      if (generation !== trophyLoadGeneration.current) return;
      setTrophyState(next);
      setTrophyError('');
    } catch (error) {
      if (generation !== trophyLoadGeneration.current) return;
      setTrophyError(errText(error));
    }
  }, []);
  const loadTrophyPrizePageForMachine = useCallback(async (machineId: string, page: number, force = false) => {
    const safePage = Math.max(0, Math.floor(page));
    const cacheKey = `${userId}:${machineId}:${safePage}`;
    const cached = trophyPrizeCache.current.get(cacheKey);
    const generation = ++trophyPrizeGeneration.current;
    if (cached && !force && Date.now() - cached.loadedAt < 30_000) {
      setTrophyPrizePage(cached.page);
      setTrophyPrizePageError('');
      setTrophyPrizePageLoading(false);
      return;
    }
    setTrophyPrizePageLoading(true);
    setTrophyPrizePageError('');
    try {
      const next = await loadTrophyMachinePrizePage(machineId, safePage);
      if (generation !== trophyPrizeGeneration.current) return;
      trophyPrizeCache.current.set(cacheKey, { page: next, loadedAt: Date.now() });
      setTrophyPrizePage(next);
    } catch (error) {
      if (generation !== trophyPrizeGeneration.current) return;
      setTrophyPrizePageError(errText(error));
    } finally {
      if (generation === trophyPrizeGeneration.current) setTrophyPrizePageLoading(false);
    }
  }, [userId]);
  const loadTrophyPrizePage = useCallback((machineId: string, page: number) => {
    void loadTrophyPrizePageForMachine(machineId, page);
  }, [loadTrophyPrizePageForMachine]);
  const retryTrophyPrizePage = useCallback((machineId: string, page: number) => {
    void loadTrophyPrizePageForMachine(machineId, page, true);
  }, [loadTrophyPrizePageForMachine]);
  useEffect(() => {
    trophyPrizeGeneration.current++;
    trophyPrizeCache.current.clear();
    setTrophyPrizePage(null);
    setTrophyPrizePageError('');
    setTrophyPrizePageLoading(false);
  }, [userId]);
  useEffect(() => {
    if (!economyReady || shopTab !== 'shop') return;
    setTrophyState(null);
    setTrophyError('');
    setTrophySpotlightError('');
    const timer = window.setTimeout(() => void refreshTrophies(), 0);
    return () => {
      window.clearTimeout(timer);
      trophyLoadGeneration.current++;
    };
  }, [refreshTrophies, userId, economyReady, shopTab]);
  useEffect(() => {
    if (!trophyMachines.length) return;
    let savedId = '';
    try { savedId = localStorage.getItem(machinePreferenceKey) ?? ''; } catch { /* optional device preference */ }
    setSelectedTrophyMachineId(current => {
      const next = trophyMachines.find(machine => machine.id === savedId)
        ?? trophyMachines.find(machine => machine.id === current)
        ?? activeTrophyMachines[0]
        ?? trophyMachines[0];
      try { localStorage.setItem(machinePreferenceKey, next.id); } catch { /* selection still works for this visit */ }
      return next.id;
    });
  }, [trophyState?.machines, userId]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!economyReady || shopTab !== 'shop' || document.visibilityState !== 'visible'
        || !trophyState?.spotlight?.day) return;
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date());
      if (today !== trophyState.spotlight.day) void refreshTrophies();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshTrophies, trophyState?.spotlight?.day, economyReady, shopTab]);
  useEffect(() => {
    const refreshVisible = () => {
      if (economyReady && shopTab === 'shop' && document.visibilityState === 'visible'
        && !trophyBusy && !trophySpotlightBusy) void refreshTrophies();
    };
    document.addEventListener('visibilitychange', refreshVisible);
    return () => document.removeEventListener('visibilitychange', refreshVisible);
  }, [refreshTrophies, trophyBusy, trophySpotlightBusy, economyReady, shopTab]);
  const performTrophyRoll = async (freeSpin: boolean, currency: 'coins' | RetiredTrophyCurrency = 'coins') => {
    if (trophyBusy || trophySpotlightBusy) return;
    const machine = selectedTrophyMachine;
    if (!machine) {
      setTrophyError('No Trophy Machines are available right now.');
      return;
    }
    if (trophyRequest.current && (trophyRequest.current.machineId !== machine.id
      || trophyRequest.current.freeSpin !== freeSpin || trophyRequest.current.currency !== currency)) {
      setTrophyError('Retry the previous roll before switching machines or spin types so it cannot be counted twice.');
      return;
    }
    setTrophyBusy(true);
    setTrophyError('');
    trophyRequest.current ??= { id: crypto.randomUUID(), machineId: machine.id, freeSpin, currency };
    try {
      const request = trophyRequest.current;
      const receipt = freeSpin
        ? await claimFreeTrophy(request.id, request.machineId)
        : request.currency === 'coins'
          ? await buyRandomTrophy(request.id, request.machineId)
          : await buyRetiredTrophy(request.id, request.machineId, request.currency);
      trophyRequest.current = null;
      setTrophyResult(receipt);
      if (!receipt.already_applied) playGameSound('trophy-reward');
      void refreshTrophies();
      void eco.reload();
      if (trophyPrizePage?.machine_id === request.machineId) {
        trophyPrizeCache.current.delete(`${userId}:${request.machineId}:${trophyPrizePage.page}`);
        void loadTrophyPrizePageForMachine(request.machineId, trophyPrizePage.page, true);
      }
      onCollectionChanged();
    } catch (error) {
      const message = errText(error);
      if (/costs \d+ coins per roll|no active prizes are available|no longer available|free spin is available every 12 hours|need \d+ (gems|medals)|only available for a retired trophy machine/i.test(message)) {
        trophyRequest.current = null;
        void refreshTrophies();
      }
      setTrophyError(isRetryableTrophyError(error)
        ? 'The roll could not be confirmed after automatic retries. Retry this same roll safely; it will not charge you twice.'
        : message);
    } finally {
      setTrophyBusy(false);
    }
  };
  const rollTrophy = () => void performTrophyRoll(false);
  const rollFreeTrophy = () => void performTrophyRoll(true);
  const rollRetiredTrophy = (currency: RetiredTrophyCurrency) => void performTrophyRoll(false, currency);
  const selectTrophyMachine = (machineId: string) => {
    if (trophyRequest.current) return;
    setSelectedTrophyMachineId(machineId);
    try { localStorage.setItem(machinePreferenceKey, machineId); } catch { /* local selection still works */ }
    setTrophyError('');
    setTrophyResult(null);
  };
  const updateTrophySpotlight = async (enabled: boolean) => {
    if (trophySpotlightBusy || trophyBusy || !trophyState) return;
    if (typeof trophyState.spotlight_enabled !== 'boolean') {
      setTrophySpotlightError('Spotlight controls will be available soon.');
      return;
    }
    setTrophySpotlightBusy(true);
    setTrophySpotlightError('');
    try {
      const saved = await setTrophySpotlightEnabled(enabled);
      trophyLoadGeneration.current++;
      setTrophyState(current => current ? { ...current, spotlight_enabled: saved } : current);
    } catch (error) {
      const message = errText(error);
      setTrophySpotlightError(/could not find the function|schema cache/i.test(message)
        ? 'Spotlight controls will be available soon. Please check back later.'
        : message);
    } finally {
      setTrophySpotlightBusy(false);
    }
  };
  const claimSupporter = async () => {
    if (supporterBusy) return false;
    setSupporterBusy(true);
    try {
      const receipt = await claimSupporterDaily(crypto.randomUUID());
      await Promise.all([refreshSupporter(), eco.reload()]);
      notify(receipt.already_applied ? 'Recovered your earlier Supporter coin claim. No duplicate coins were granted.' : `+${receipt.amount.toLocaleString()} Supporter coins collected.`, 'success');
      return true;
    } catch (e) {
      notify(errText(e), 'error');
      return false;
    } finally {
      setSupporterBusy(false);
    }
  };
  const buyPetPills = async () => {
    try {
      const result = await eco.run('buy_pet_pills', { quantity: petPillQty });
      const purchase = result?.pet_pill_purchase;
      if (!result || !purchase) return;
      notify(result.change.already_applied
        ? `Recovered your earlier Pet Pill purchase. ${purchase.received_quantity} pills are already in your inventory.`
        : `Bought ${purchase.paid_quantity} Pet Pills${purchase.bonus_quantity ? ` + ${purchase.bonus_quantity} free` : ''} for ${purchase.amount.toLocaleString()} coins.`, 'success');
    } catch (e) {
      notify(errText(e), 'error');
    }
  };
  const buyCustomCardVoucher = async () => {
    try {
      const result = await eco.run('buy_custom_card_voucher', { quantity: customVoucherQty });
      const purchase = result?.custom_card_voucher_purchase;
      if (!result || !purchase) return;
      notify(result.change.already_applied
        ? `Recovered your earlier order: ${purchase.received_quantity} vouchers (${purchase.bonus_quantity} free). No additional coins were charged.`
        : `Bought ${purchase.paid_quantity} custom-card voucher${purchase.paid_quantity === 1 ? '' : 's'}${purchase.bonus_quantity ? ` + ${purchase.bonus_quantity} free` : ''} for ${purchase.cost.toLocaleString()} coins. Find them under Simple Mode → Custom-card vouchers.`, 'success');
      await eco.reload();
    } catch (error) {
      notify(errText(error), 'error');
    }
  };
  const [crateKey, setCrateKey] = useState<CrateKey>('wild');
  const [gradedCardGrade, setGradedCardGrade] = useState(10);
  const usePacks = true;
  const offers: CrateOffer[] = s ? (s.crates?.length ? s.crates.filter((c) => c.enabled !== false && !c.reward_only) : [{ ...s.crate, element: null, available: true, unavailable_reason: null, fusion_cell_chance: s.crate.fusion_cell_chance ?? 5 }]) : [];
  const selectedOption = offers.find((o) => o.key === crateKey) ?? offers.find((o) => o.key === 'wild') ?? offers[0];
  const refreshSelectedOffer = useCallback(async (key: CrateKey) => {
    const generation = ++selectedOfferGeneration.current;
    setSelectedOfferRequest({ key, owner: userId, loading: true, error: '' });
    try {
      const next = await loadShopCrateOffer(key);
      if (generation !== selectedOfferGeneration.current) return;
      setSelectedOffer(next);
      setSelectedOfferOwner(userId);
      setSelectedOfferRequest({ key, owner: userId, loading: false, error: '' });
    } catch (error) {
      if (generation !== selectedOfferGeneration.current) return;
      setSelectedOffer(null);
      setSelectedOfferOwner('');
      setSelectedOfferRequest({ key, owner: userId, loading: false, error: errText(error) });
    }
  }, [userId]);
  useEffect(() => {
    if (!economyReady || shopTab !== 'shop' || !selectedOption) return;
    void refreshSelectedOffer(selectedOption.key);
    return () => { selectedOfferGeneration.current++; };
  }, [economyReady, refreshSelectedOffer, selectedOption?.key, shopTab, userId]);
  const selectedMatches = selectedOffer?.key === selectedOption?.key && selectedOfferOwner === userId;
  const selected = selectedMatches ? selectedOffer! : selectedOption;
  const selectedOfferLoading = Boolean(
    selectedOption
    && !selectedMatches
    && (
      selectedOfferRequest?.key !== selectedOption.key
      || selectedOfferRequest.owner !== userId
      || selectedOfferRequest.loading
    ),
  );
  const selectedOfferError = selectedOfferRequest?.key === selectedOption?.key && selectedOfferRequest.owner === userId
    ? selectedOfferRequest.error
    : '';
  const displayName = (offer: Pick<CrateOffer, 'key' | 'name' | 'card_count'>) => {
    if (offer.key === 'cosmetic') return 'Cosmetic Pack';
    if (offer.key === 'variant_pack') return 'Variant Pack';
    return crateDisplayName(offer.name, usePacks, offer.card_count > 0);
  };
  const names: Record<string, string> = Object.fromEntries(offers.map((o) => [o.key, displayName(o)]));
  const mythicPlusOffer = s?.crates?.find((offer) => offer.key === 'mythic_plus');
  const hasCardlessStock = offers.some((offer) => offer.card_count === 0 && (s?.crate_inventory?.[offer.key] ?? 0) > 0);
  const inventoryTitle = 'Unopened packs';
  const selectedExclusiveCards = exclusiveCatalog?.find((group) => group.key === selected?.key)?.cards ?? [];
  const selectedArt = useCrateArt(selected?.key, selected?.closed_image_path ?? selected?.image_path, selected?.open_image_path ?? selected?.image_path);
  const isGradedPackOffer = selected?.key === 'graded_card';
  const selectedPackArt = useCratePackArt(isGradedPackOffer ? null : selected?.pack_closed_image_path);
  const selectedPackMode = Boolean(selected && (
    selected.key === 'cosmetic'
    || selected.key === 'variant_pack'
    || selected.card_count > 0
  ));
  const resolvedSelectedArt = selectedArt.kind === 'ready' ? selectedArt.closed : null;
  const selectedPackArtLoading = Boolean(
    !isGradedPackOffer && selectedPackMode && selected?.pack_closed_image_path && selectedPackArt.loading,
  );
  const selectedArtImage = selectedPackMode
    ? resolveCratePackPreviewImage({
      imagePath: selected?.pack_closed_image_path,
      loadedUrl: selectedPackArt.closed,
      loading: selectedPackArt.loading,
      fallbackUrl: boosterPackClosed,
    })
    : resolvedSelectedArt;
  const crateName = (o: CrateOpening) => crateDisplayName(
    o.crate_name || (o.crate_key && names[o.crate_key]) || 'Pack',
    true,
    true,
  );

  const act = async (action: EconomyAction, openQuantity = qty, crateOverride?: CrateKey) => {
    const actionCrate = crateOverride ?? selected.key;
    const actionCrateName = names[actionCrate] ?? actionCrate;
    try {
      const res = action === 'buy_crate'
        ? await run(action, {
          quantity: qty, crate: actionCrate,
          ...(actionCrate === 'graded_card' ? { gradeTarget: gradedCardGrade } : {}),
        })
        : action === 'open_crates'
          ? await run(action, { quantity: openQuantity, skipAnimation: skipAnim, crate: actionCrate })
          : await run(action);
      if (!res) return false;
      if (action === 'buy_crate') {
        if (res.change.kind === 'crate') {
          notify('Recovered an earlier purchase that was already opened. No additional coins were charged or packs added.', 'success');
          return true;
        }
        const purchasedKey = res.purchase?.crate_key ?? res.request?.crate ?? actionCrate;
        setPurchaseChoice({
          key: purchasedKey, name: names[purchasedKey] ?? purchasedKey,
          quantity: res.purchase?.received_quantity ?? res.request?.quantity ?? qty,
          bonus: res.purchase?.bonus_quantity ?? 0,
        });
      }
      else if (res.change.already_applied && action !== 'open_crates') notify('That claim was already recorded.', 'success');
      // Crate rewards are shown in the reveal dialog. A separate toast can cover
      // booster-pack art and cards before the player has a chance to reveal them.
      else if (action !== 'open_crates') notify(`+${res.change.amount} coins collected.`, 'success');
      return true;
    } catch (e) {
      notify(action === 'open_crates'
        ? `${economyErrorMessage(e)} Use Resume opening to continue this same batch safely.`
        : errText(e), 'error');
      return false;
    }
  };
  const claimStipend = async (action: 'claim_hourly' | 'claim_daily') => {
    const succeeded = await act(action);
    if (succeeded) await eco.reload();
    return succeeded;
  };

  const chooseAfterPurchase = (openNow: boolean) => {
    const purchased = purchaseChoice;
    setPurchaseChoice(null);
    if (!purchased) return;
    if (!openNow) {
      setPurchaseOpenProgress(false);
      notify(`${purchased.quantity} ${purchased.name}${purchased.quantity === 1 ? '' : 's'} saved in Collection → Packs.`, 'success');
      return;
    }
    setPurchaseOpenProgress(true);
    setCrateKey(purchased.key);
    void act('open_crates', purchased.quantity, purchased.key);
  };

  if (eco.loading && !s) return <div className="page-wrap"><ShopNavigation isGuest={isGuest} /><ShopPageTabs value={shopTab} onChange={setShopTab} />
    {shopTab === 'other'
      ? <div role="tabpanel" id="shop-panel-other" aria-labelledby="shop-tab-other" tabIndex={0}><FakimalPackShop userId={userId} mode="main" isGuest={isGuest} onPurchased={async () => { await eco.reload(); onCollectionChanged(); }} /></div>
      : shopTab === 'medals'
      ? <div role="tabpanel" id="shop-panel-medals" aria-labelledby="shop-tab-medals" tabIndex={0}><MedalsGemsShop userId={userId} offset={eco.offset} onCollectionChanged={onCollectionChanged} /></div>
      : shopTab === 'featured'
      ? <div role="tabpanel" id="shop-panel-featured" aria-labelledby="shop-tab-featured"><MarketHub balance={balance} offset={eco.offset} reloadWallet={eco.reload} onCollectionChanged={onCollectionChanged} notify={notify} /></div>
      : <div role="tabpanel" id="shop-panel-main" aria-labelledby="shop-tab-main"><div className="notice" role="status" data-testid="loading-economy">Loading your Shop offers and saved coin balance…</div><div className="loading-shimmer" /></div>}
  </div>;
  if (!s) return <div className="page-wrap"><ShopNavigation isGuest={isGuest} /><ShopPageTabs value={shopTab} onChange={setShopTab} />
    {shopTab === 'other'
      ? <div role="tabpanel" id="shop-panel-other" aria-labelledby="shop-tab-other" tabIndex={0}><FakimalPackShop userId={userId} mode="main" isGuest={isGuest} onPurchased={async () => { await eco.reload(); onCollectionChanged(); }} /></div>
      : shopTab === 'medals'
      ? <div role="tabpanel" id="shop-panel-medals" aria-labelledby="shop-tab-medals" tabIndex={0}><MedalsGemsShop userId={userId} offset={eco.offset} onCollectionChanged={onCollectionChanged} /></div>
      : shopTab === 'featured'
      ? <div role="tabpanel" id="shop-panel-featured" aria-labelledby="shop-tab-featured"><MarketHub balance={balance} offset={eco.offset} reloadWallet={eco.reload} onCollectionChanged={onCollectionChanged} notify={notify} /></div>
      : <div className="notice error" role="alert" data-testid="error-economy"><strong>Trading post unavailable</strong><br />{eco.error || 'The economy service did not respond.'}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => void eco.reload()} data-testid="button-retry-economy"><RefreshCw size={15} /> Try again</button></div></div>}
  </div>;

  const hourlyLeft = s.hourly.next_at ? new Date(s.hourly.next_at).getTime() - now : 0;
  const dailyLeft = new Date(s.daily.next_at).getTime() - now;
  const supporterLeft = supporterState?.next_at ? Date.parse(supporterState.next_at) - now : 0;
  const hourlyReady = s.hourly.available || (s.hourly.next_at != null && hourlyLeft <= 0);
  const dailyReady = s.daily.available;
  const c = selected;
  const price = qty * c.cost;
  const canAfford = balance >= price;
  const maxAfford = c.cost > 0 ? Math.max(0, Math.min(10, Math.floor(balance / c.cost))) : 10;
  const petPillBonus = Math.floor(petPillQty / 10);
  const petPillReceived = petPillQty + petPillBonus;
  const petPillCost = petPillQty * PET_PILL_PRICE;
  const maxPetPills = Math.max(0, Math.min(MAX_PET_PILL_PURCHASE, Math.floor(balance / PET_PILL_PRICE)));
  const maxCustomVoucherQty = Math.max(0, Math.min(2_147_483_647, Math.floor(balance / CUSTOM_CARD_VOUCHER_PRICE)));
  const customVoucherBonus = Math.floor(customVoucherQty / 10);
  const customVoucherReceived = customVoucherQty + customVoucherBonus;
  const customVoucherCost = customVoucherQty * CUSTOM_CARD_VOUCHER_PRICE;
  const openings = eco.lastOpenings;
  const closeOpenings = eco.dismissOpenings;

  return <div className="page-wrap eco">
    <ShopNavigation isGuest={isGuest} />
    <ShopPageTabs value={shopTab} onChange={setShopTab} />
    {shopTab === 'other'
      ? <div role="tabpanel" id="shop-panel-other" aria-labelledby="shop-tab-other" tabIndex={0}><FakimalPackShop userId={userId} mode="main" isGuest={isGuest} onPurchased={async () => { await eco.reload(); onCollectionChanged(); }} /></div>
      : shopTab === 'featured'
      ? <div role="tabpanel" id="shop-panel-featured" aria-labelledby="shop-tab-featured" tabIndex={0}>
          <MarketHub balance={balance} offset={eco.offset} reloadWallet={eco.reload} onCollectionChanged={onCollectionChanged} notify={notify} />
        </div>
      : shopTab === 'medals'
      ? <div role="tabpanel" id="shop-panel-medals" aria-labelledby="shop-tab-medals" tabIndex={0}>
          <MedalsGemsShop userId={userId} offset={eco.offset} onCollectionChanged={onCollectionChanged} />
        </div>
      : <div role="tabpanel" id="shop-panel-main" aria-labelledby="shop-tab-main" tabIndex={0}>
    <TrophyMachinePanel balance={trophyState?.balance ?? balance}
      medalsBalance={trophyState?.medals_balance ?? 0} gemsBalance={trophyState?.gems_balance ?? 0}
      now={now} machine={selectedTrophyMachine}
      machines={trophyMachines} fallbackMachineImage={trophyMachineArt}
      switchDisabled={Boolean(trophyRequest.current)} onSelectMachine={selectTrophyMachine}
      busy={trophyBusy} error={trophyError} result={trophyResult} catalogCounts={trophyState?.catalog_counts ?? []}
      prizePage={trophyPrizePage} prizePageLoading={trophyPrizePageLoading} prizePageError={trophyPrizePageError}
      catalogLoading={!trophyState && !trophyError} catalogError={!trophyState && !!trophyError}
      spotlight={trophyState?.spotlight} spotlightEnabled={trophyState?.spotlight_enabled ?? true}
      spotlightLoading={!trophyState} spotlightReady={typeof trophyState?.spotlight_enabled === 'boolean'} spotlightBusy={trophySpotlightBusy} spotlightError={trophySpotlightError}
      onToggleSpotlight={enabled => void updateTrophySpotlight(enabled)}
      onRoll={rollTrophy} onRetiredRoll={rollRetiredTrophy} onFreeRoll={rollFreeTrophy}
      onDismiss={() => setTrophyResult(null)}
      onRetry={() => { setTrophyError(''); void refreshTrophies(); }}
      onRetryRoll={trophyRequest.current
        ? () => void performTrophyRoll(trophyRequest.current!.freeSpin, trophyRequest.current!.currency)
        : undefined}
      onLoadPrizePage={loadTrophyPrizePage} onRetryPrizePage={retryTrophyPrizePage} />
    <section className="eco-hero">
      <div>
        <div className="eyebrow" style={{ color: '#b8cbbb' }}>Trading post · earned coins only</div>
        <h1>Spend what the field <span>paid you.</span></h1>
        <p>Coins come from matches, level-ups and stipends. Choose a pack before buying, then open it for creatures and rewards—or trade unopened packs with other players.</p>
      </div>
      <div className="eco-balance" data-testid="text-balance"><Coins size={22} /><strong>{balance.toLocaleString()}</strong><span>coins</span></div>
    </section>
    {eco.error && <div className="notice error" role="alert">Last refresh failed: {eco.error}</div>}
    {eco.recovering && <div className="notice" role="status" data-testid="notice-recovering">Finishing an interrupted request with its original receipt. You will not be charged twice.</div>}

    <div className="grid eco-claims">
      <ClaimCard key={`${userId}:hourly`} icon={Clock3} title="Hourly stipend" amount={s.hourly.amount} ready={hourlyReady} wait={hourlyLeft} rule="Once per Eastern clock hour" busy={eco.busy === 'claim_hourly'} disabled={!!eco.busy} onClaim={() => claimStipend('claim_hourly')} id="hourly" />
      <ClaimCard key={`${userId}:daily`} icon={Sun} title="Daily stipend" amount={s.daily.amount} ready={dailyReady} wait={dailyLeft} rule="Resets at midnight Eastern" busy={eco.busy === 'claim_daily'} disabled={!!eco.busy} onClaim={() => claimStipend('claim_daily')} id="daily" />
      {supporterState?.active && <ClaimCard key={`${userId}:supporter-daily`} icon={Gift} title="Supporter stipend" amount={2000} ready={supporterState.available} wait={supporterLeft} rule="Once per Eastern day · missed claims go to Inbox" busy={supporterBusy} disabled={!!eco.busy || supporterBusy || supporterLoading} onClaim={claimSupporter} id="supporter-daily" className="supporter-claim" />}
    </div>
    {supporterError && <div className="notice error" role="alert" data-testid="error-supporter-daily">Could not check Supporter access: {supporterError}</div>}

    <section className="panel" aria-labelledby="pet-pill-shop-title" data-testid="panel-pet-pill-shop" style={{ marginBottom: 18 }}>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <div className="eyebrow">Care Den supplies</div>
          <h2 id="pet-pill-shop-title"><ResourceItemArt kind="pet-pill" size={24} /> Pet Pills</h2>
          <p className="row-sub">Use Pet Pills to claim pet levels while keeping saved XP. 2,500 coins per paid pill.</p>
        </div>
        <span className="pill" data-testid="text-shop-pet-pill-stock">{(s.pet_pills ?? 0).toLocaleString()} owned</span>
      </div>
      <p className="notice" data-testid="text-pet-pill-bonus"><strong>Buy 10, get 1 free.</strong> Every 10 paid Pet Pills adds one free pill.</p>
      <div className="eco-qty-row">
        <div className="eco-qty" role="group" aria-label="Pet Pill quantity">
          <button type="button" className="eco-qty-btn" aria-label="One fewer Pet Pill" disabled={petPillQty <= 1 || !!eco.busy} onClick={() => setPetPillQty(Math.max(1, petPillQty - 1))} data-testid="button-pet-pill-qty-minus"><Minus size={15} /></button>
          <input className="eco-qty-input" type="number" inputMode="numeric" min={1} max={MAX_PET_PILL_PURCHASE} value={petPillQty} aria-label={`Number of Pet Pills, 1 to ${MAX_PET_PILL_PURCHASE}`} onChange={(e) => setPetPillQty(Math.max(1, Math.min(MAX_PET_PILL_PURCHASE, Math.floor(Number(e.target.value)) || 1)))} data-testid="input-pet-pill-quantity" />
          <button type="button" className="eco-qty-btn" aria-label="One more Pet Pill" disabled={petPillQty >= MAX_PET_PILL_PURCHASE || !!eco.busy} onClick={() => setPetPillQty(Math.min(MAX_PET_PILL_PURCHASE, petPillQty + 1))} data-testid="button-pet-pill-qty-plus"><Plus size={15} /></button>
        </div>
        <button type="button" className="eco-qty-max" onClick={() => setPetPillQty(maxPetPills)} disabled={!!eco.busy || maxPetPills < 1} data-testid="button-pet-pill-qty-max">Max {maxPetPills}</button>
        <span className="row-sub" data-testid="text-pet-pill-purchase-total">{petPillReceived.toLocaleString()} pills · {petPillCost.toLocaleString()} coins</span>
      </div>
      <div className="eco-buy">
        <button className="btn" type="button" disabled={balance < petPillCost || !!eco.busy} onClick={() => void buyPetPills()} data-testid="button-buy-pet-pills">
          {eco.busy === 'buy_pet_pills' ? 'Buying…' : <>Buy {petPillQty}{petPillBonus ? ` + ${petPillBonus} free` : ''} Pet Pills for {petPillCost.toLocaleString()} coins <Gift size={15} /></>}
        </button>
        {balance < petPillCost && <span className="row-sub" data-testid="text-pet-pill-coins-needed">{(petPillCost - balance).toLocaleString()} more coins needed.</span>}
      </div>
    </section>

    <section className="panel" aria-labelledby="custom-voucher-shop-title" data-testid="panel-custom-voucher-shop" style={{ marginBottom: 18 }}>
      <div className="section-head" style={{ marginTop: 0 }}>
        <div>
          <div className="eyebrow">Custom cards</div>
          <h2 id="custom-voucher-shop-title"><Ticket size={20} aria-hidden="true" /> Custom-card voucher</h2>
          <p className="row-sub">Buy as many as you want for {CUSTOM_CARD_VOUCHER_PRICE.toLocaleString()} coins each. Buy 10 in one order and get 1 free. Use vouchers in Simple Mode to submit custom cards for admin review.</p>
        </div>
      </div>
      <p className="notice" data-testid="text-custom-voucher-shop-available">No daily purchase limit · {customVoucherQty} paid + {customVoucherBonus} free = {customVoucherReceived} vouchers for {customVoucherCost.toLocaleString()} coins.</p>
      <div className="eco-qty-row">
        <div className="eco-qty" role="group" aria-label="Custom-card voucher quantity">
          <button type="button" className="eco-qty-btn" aria-label="One fewer custom-card voucher" disabled={customVoucherQty <= 1 || !!eco.busy} onClick={() => setCustomVoucherQty(Math.max(1, customVoucherQty - 1))} data-testid="button-custom-voucher-qty-minus"><Minus size={15} /></button>
          <input className="eco-qty-input" type="number" inputMode="numeric" min={1} max={maxCustomVoucherQty} value={customVoucherQty} aria-label="Number of custom-card vouchers" onChange={(e) => setCustomVoucherQty(Math.max(1, Math.min(maxCustomVoucherQty || 1, Math.floor(Number(e.target.value)) || 1)))} data-testid="input-custom-voucher-quantity" />
          <button type="button" className="eco-qty-btn" aria-label="One more custom-card voucher" disabled={customVoucherQty >= maxCustomVoucherQty || !!eco.busy} onClick={() => setCustomVoucherQty(Math.min(maxCustomVoucherQty, customVoucherQty + 1))} data-testid="button-custom-voucher-qty-plus"><Plus size={15} /></button>
        </div>
        <button type="button" className="eco-qty-max" onClick={() => setCustomVoucherQty(maxCustomVoucherQty)} disabled={!!eco.busy || maxCustomVoucherQty < 1} data-testid="button-custom-voucher-qty-max">Max {maxCustomVoucherQty}</button>
        <span className="row-sub" data-testid="text-custom-voucher-purchase-total">{customVoucherReceived.toLocaleString()} vouchers · {customVoucherCost.toLocaleString()} coins</span>
      </div>
      <div className="eco-buy">
        <button className="btn" type="button"
          disabled={balance < customVoucherCost || !!eco.busy}
          onClick={() => void buyCustomCardVoucher()} data-testid="button-buy-custom-card-voucher">
          {eco.busy === 'buy_custom_card_voucher' ? 'Buying…' : <>Buy {customVoucherQty}{customVoucherBonus ? ` + ${customVoucherBonus} free` : ''} voucher{customVoucherReceived === 1 ? '' : 's'} for {customVoucherCost.toLocaleString()} coins <Ticket size={15} /></>}
        </button>
        {balance < customVoucherCost && <span className="row-sub" data-testid="text-custom-voucher-coins-needed">{(customVoucherCost - balance).toLocaleString()} more coins needed.</span>}
        <Link href="/ranked#custom-card" className="text-link" data-testid="link-custom-voucher-ranked">View custom-card vouchers in Simple Mode <ArrowRight size={14} /></Link>
      </div>
    </section>

    <section className="panel" aria-labelledby="unopened-crates-title" data-testid="panel-unopened-crates" style={{ marginBottom: 18 }}>
      <div className="section-head" style={{ marginTop: 0 }}><div><h2 id="unopened-crates-title">{inventoryTitle}</h2><p className="row-sub">Packs open right away. Rewards are generated when you open them; anything already saved stays available.</p></div></div>
      {!purchaseOpenProgress && <CrateBatchProgress
        busy={eco.busy === 'open_crates'}
        progress={eco.openingProgress}
        error={eco.openingError}
        canRecover={eco.canRecoverOpening}
        onRecover={() => void eco.recoverCrateBatch()}
        onRefresh={() => void eco.reload(true)}
        itemLabel={selectedPackMode ? 'pack' : 'crate'}
        onResume={() => void eco.resumeCrateBatch()}
      />}
      <div className="eco-picker" data-testid="list-unopened-crates">
        {offers.filter((o) => o.key !== 'mythic_plus' && (s.crate_inventory?.[o.key] ?? 0) > 0).map((o) => {
          const stock = s.crate_inventory?.[o.key] ?? 0;
          return <div className="eco-pick eco-stock-card" key={o.key} data-testid={`stock-crate-${o.key}`}>
            <strong>{displayName(o)}</strong><span>{stock} unopened</span>
            {!o.available && <p className="row-sub" role="status">{o.unavailable_reason || `This ${displayName(o).toLowerCase()} is not available right now.`}</p>}
            <div className="eco-stock-actions">
              <button type="button" className="btn secondary" disabled={!o.available || !!eco.busy} onClick={() => { setCrateKey(o.key); void act('open_crates', 1, o.key); }} data-testid={`button-open-crate-${o.key}`}>Open 1</button>
              {stock > 1 && <button type="button" className="btn secondary" disabled={!o.available || !!eco.busy} onClick={() => { setCrateKey(o.key); void act('open_crates', Math.min(10, stock), o.key); }} data-testid={`button-open-all-crates-${o.key}`}>Open {Math.min(10, stock)}</button>}
            </div>
          </div>;
        })}
        <MythicPlusPackInventory key={userId} userId={userId} offer={mythicPlusOffer} placement="shop" showEmptyState={!offers.some((offer) => offer.key !== 'mythic_plus' && (s.crate_inventory?.[offer.key] ?? 0) > 0)} refreshKey={s.crate_inventory} />
      </div>
    </section>

    {offers.length > 1 && <>
      <p className="row-sub" data-testid="text-shop-offer-selection">Select a pack to review its rewards and price before buying.</p>
      <div className="eco-picker" role="radiogroup" aria-label="Choose a pack offer before buying" data-testid="list-crates">{offers.map((o) => <button key={o.key} type="button" role="radio" aria-checked={o.key === c.key} className={`eco-pick${o.key === c.key ? ' on' : ''}${o.available ? '' : ' off'}`} disabled={!!eco.busy} onClick={() => setCrateKey(o.key)} data-testid={`button-crate-${o.key}`}><strong>{displayName(o)}</strong><span>{o.cost.toLocaleString()} coins</span>{!o.available && <em>Unavailable</em>}</button>)}</div>
    </>}
    <section className="eco-crate" ref={crateOfferRef}>
      <div className={`eco-crate-art${isGradedPackOffer ? ' is-graded-example' : selectedArtImage ? ' has-image' : ''}${selectedPackArtLoading ? ' is-pack-loading' : ''}`} aria-hidden={isGradedPackOffer ? undefined : true} data-art-mode={selectedPackMode ? 'pack' : 'crate'} data-art-loading={selectedPackArtLoading ? 'true' : undefined}>
        {isGradedPackOffer
          ? <GradedCardPackExample />
          : selectedArtImage
            ? <img key={`${selected?.key ?? 'unknown'}:${selectedPackMode ? 'pack' : 'crate'}:${selectedArtImage}`} src={selectedArtImage} alt="" />
            : selectedPackArtLoading ? <div className="eco-pack-art-loading" /> : <Package size={64} strokeWidth={1.3} />}
        {!isGradedPackOffer && <span>{c.key === 'cosmetic' ? '1 cosmetic' : c.key === 'variant_pack' ? '1 variant' : `${c.card_count}x`}</span>}
      </div>
      <div className="eco-crate-body">
        {selectedOfferLoading
          ? <div className="notice" role="status" data-testid="loading-selected-offer">Loading current availability and rewards for {displayName(c)}…</div>
          : selectedOfferError
            ? <div className="notice error" role="alert" data-testid="error-selected-offer"><strong>Offer details unavailable</strong><br />{selectedOfferError}<div style={{ marginTop: 12 }}><button type="button" className="btn secondary" onClick={() => void refreshSelectedOffer(c.key)} data-testid="button-retry-selected-offer"><RefreshCw size={15} /> Try again</button></div></div>
            : <>
        <div className="eyebrow">{selectedPackMode ? 'Pack' : 'Crate'} · {c.key === 'cosmetic' ? `${c.catalog_size.toLocaleString()} eligible cosmetics` : c.key === 'variant_pack' ? `${c.catalog_size.toLocaleString()} eligible non-exclusive variants` : `${c.catalog_size.toLocaleString()} eligible ${c.key === 'graded_card' ? 'non-exclusive ' : ''}animal cards${c.element ? ` · ${c.element} only` : ''}`}</div>
        <h2>{displayName(c)}</h2>
        <p className="subhead" data-testid="text-crate-card-rule">{c.key === 'graded_card' ? 'One random non-exclusive card is guaranteed. Its BFA grade is selected when you open the pack, with your chosen grade receiving a 10 percentage-point boost.' : c.key === 'cosmetic' ? 'One random non-exclusive cosmetic is guaranteed. No animal cards are included.' : c.key === 'variant_pack' ? 'One random non-exclusive card variant is guaranteed. No animal cards are included.' : <>
          {c.guaranteed_new_cards ? `${c.guaranteed_new_cards} guaranteed new card${c.guaranteed_new_cards === 1 ? '' : 's'}` : ''}
          {c.guaranteed_new_cards && c.guaranteed_duplicate_cards ? ' · ' : ''}
          {c.guaranteed_duplicate_cards ? `${c.guaranteed_duplicate_cards} guaranteed duplicate${c.guaranteed_duplicate_cards === 1 ? '' : 's'}` : ''}
          {(c.guaranteed_new_cards ?? 0) + (c.guaranteed_duplicate_cards ?? 0) < c.card_count
            ? `${c.guaranteed_new_cards || c.guaranteed_duplicate_cards ? ' · ' : ''}${c.card_count - (c.guaranteed_new_cards ?? 0) - (c.guaranteed_duplicate_cards ?? 0)} remaining card${c.card_count - (c.guaranteed_new_cards ?? 0) - (c.guaranteed_duplicate_cards ?? 0) === 1 ? '' : 's'}: ${c.duplicate_chance ?? 30}% duplicate / ${c.new_card_chance ?? 70}% new each`
            : ''}
          {c.element ? ` · ${c.element} cards only` : ''}{c.bonus_copy_chance ? ` · ${c.bonus_copy_chance}% separate chance of a bonus copy.` : ''} Existing copies keep their Power, art and progression; rarity remains cosmetic.</>}</p>
         <p className="row-sub">{c.key === 'graded_card' ? 'The selected grade has a 20% chance; each other grade has an 8.89% chance. The grade is permanently recorded on the awarded card copy.' : c.draw_rule}</p>
         {!exclusiveCatalogLoading && !exclusiveCatalogError && selectedExclusiveCards.length > 0 && <section className="eco-exclusive-catalog" aria-label={`Exclusive cards in ${c.name}`} data-testid={`crate-exclusive-list-${c.key}`}>
           <div className="eco-exclusive-catalog-heading">
             <strong>Exclusive reward-only cards</strong>
              <span>{selectedExclusiveCards.length} listed</span>
           </div>
           <p>These named cards are eligible draws from this pack, not guaranteed rewards. Each entry identifies the reward as a card with its element, rarity, and Power.</p>
            <ul className="eco-exclusive-list">
              {selectedExclusiveCards.map((card) => <li key={card.id} data-testid={`crate-exclusive-card-${card.id}`}>
                <span className="eco-exclusive-type">Card</span>
                <span className="eco-exclusive-copy"><strong>{card.name}</strong><small>{card.element} · {card.rarity} · Power {card.power}</small></span>
              </li>)}
            </ul>
         </section>}
        {(c.coins_max ?? 0) > 0 ? <p className="row-sub" data-testid="text-crate-coin-reward">Bonus-coin draw: {c.coins_min === c.coins_max ? (c.coins_min ?? 0) : `${c.coins_min ?? 0}–${c.coins_max ?? 0}`} coins per crate, with each amount in the range equally likely.</p> : null}
          <p className="row-sub">{c.key === 'graded_card'
            ? 'Card artwork is selected randomly from the active non-exclusive reward pool.'
            : c.key === 'cosmetic'
            ? 'A cosmetic is selected uniformly from the active non-exclusive reward pool.'
            : c.key === 'variant_pack'
              ? 'A card variant is selected uniformly from the active, non-exclusive variant pool. Already-owned variants may be drawn again.'
           : c.key === 'fusion' ? 'Owned animals are selected uniformly, regardless of rarity.' : 'Rarity selection weights before new/duplicate filtering, rounded for display. Only eligible rarities participate; weights are normalized again at each draw.'}</p>
           {c.key === 'graded_card' && <label className="eco-grade-picker" data-testid="graded-card-target-picker">
             <span>Choose a target grade</span>
             <select className="select" value={gradedCardGrade} onChange={(event) => setGradedCardGrade(Number(event.target.value))} disabled={!!eco.busy} data-testid="select-graded-card-target">
               {Array.from({ length: 10 }, (_, index) => index + 1).map((grade) => <option key={grade} value={grade}>Grade {grade}</option>)}
             </select>
             <small>Grade {gradedCardGrade} gets a 20% chance instead of 10%. The other nine grades each have an 8.89% chance.</small>
             <small>Your selection is saved with each unopened pack.</small>
           </label>}
           {c.key !== 'graded_card' && <div className="eco-odds" data-testid="list-odds">
             {c.key !== 'cosmetic' && <>
              {(c.guaranteed_duplicate_cards ?? 0) < c.card_count && c.odds.map((o) => <span key={o.rarity} className="eco-odd"><RarityBadge rarity={o.rarity} /><b>{o.percentage.toLocaleString(undefined, { maximumFractionDigits: 2 })}%</b></span>)}
              <span className="eco-odd" data-testid="text-cell-chance"><span className="pill"><FusionCellIcon size={14} /> Fusion Cell</span><b>{c.fusion_cell_chance}%</b></span>
              {!!c.bonus_copy_chance && <span className="eco-odd" data-testid="text-bonus-chance"><span className="pill">Bonus copy</span><b>{c.bonus_copy_chance}%</b></span>}
            </>}
            <span className="eco-odd"><span className="pill">{c.food_min ?? 1}–{c.food_max ?? 10} food</span><b>Guaranteed</b></span>
            {(c.coins_max ?? 0) > 0 && <span className="eco-odd"><span className="pill">{c.coins_min ?? 0}–{c.coins_max ?? 0} bonus coins</span><b>per crate</b></span>}
            {(c.bonus_drops ?? []).map((drop) => <span className="eco-odd" key={`bonus:${drop.kind}:${drop.key}`}><span className="pill">{crateBonusTypeLabel(drop.kind)}: {drop.label}{drop.quantity > 1 ? ` ×${drop.quantity}` : ''}</span><b>{(drop.chance_basis_points / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}% each</b></span>)}
           </div>}
         {(c.key !== 'cosmetic' && (c.bonus_drops?.length ?? 0) > 0) && <p className="row-sub" data-testid="text-crate-independent-drop-rule">Each listed item rolls independently. Multiple additional items can drop from one crate.</p>}
        {s.fusion_cells != null && <p className="row-sub" data-testid="text-shop-cells"><FusionCellIcon size={15} /> You hold {s.fusion_cells} Fusion Cell{s.fusion_cells === 1 ? '' : 's'}.</p>}
        <div className="eco-qty-row">
          <div className="eco-qty" role="group" aria-label={`${selectedPackMode ? 'Pack' : 'Crate'} quantity`}>
            <button type="button" className="eco-qty-btn" aria-label={`One fewer ${selectedPackMode ? 'pack' : 'crate'}`} disabled={qty <= 1 || !!eco.busy} onClick={() => setQty(Math.max(1, qty - 1))} data-testid="button-qty-minus"><Minus size={15} /></button>
            <input className="eco-qty-input" type="number" inputMode="numeric" min={1} max={10} value={qty} aria-label={`Number of ${selectedPackMode ? 'packs' : 'crates'}, 1 to 10`} onChange={(e) => setQty(Math.max(1, Math.min(10, Math.floor(Number(e.target.value)) || 1)))} data-testid="quantity-input" />
            <button type="button" className="eco-qty-btn" aria-label={`One more ${selectedPackMode ? 'pack' : 'crate'}`} disabled={qty >= 10 || !!eco.busy} onClick={() => setQty(Math.min(10, qty + 1))} data-testid="button-qty-plus"><Plus size={15} /></button>
          </div>
          <button type="button" className="eco-qty-max" onClick={() => setQty(maxAfford)} disabled={!!eco.busy || maxAfford < 1} data-testid="button-qty-max">Max {maxAfford}</button>
            <span className="row-sub" data-testid="text-crate-yield">{c.key === 'graded_card' ? `${receivedQuantity} random non-exclusive card${receivedQuantity === 1 ? '' : 's'} · selected grade ${gradedCardGrade} boosted` : c.key === 'cosmetic' ? `${receivedQuantity} random cosmetic${receivedQuantity === 1 ? '' : 's'}` : c.key === 'variant_pack' ? `${receivedQuantity} random non-exclusive variant${receivedQuantity === 1 ? '' : 's'}` : `${receivedQuantity * c.card_count} cards${c.bonus_copy_chance ? ' + possible bonus' : ''}`} {c.key === 'graded_card' ? '' : `· ${receivedQuantity * (c.food_min ?? 1)}–${receivedQuantity * (c.food_max ?? 10)} food`}{c.coins_max ? ` · +${receivedQuantity * (c.coins_min ?? 0)}–${receivedQuantity * c.coins_max} bonus coins` : ''}</span>
        </div>
        {!c.available && <div className="notice error" role="status" data-testid="text-crate-unavailable">{c.unavailable_reason || 'This crate is not available right now.'}</div>}
        <p className="row-sub" data-testid="text-shop-odds">Before you buy: <Link href="/odds" className="text-link" data-testid="link-shop-odds">full reward odds guide</Link>. Coins are earned in play only; there is no paid currency.</p>
        {bulkBonusAvailable && <p className="notice" data-testid="text-crate-bulk-bonus"><strong>Buy 10, get 1 free.</strong> Purchase 10 of this {selectedPackMode ? 'pack' : 'crate'} at once and receive 11 sealed {selectedPackMode ? 'packs' : 'crates'} for the price of 10.</p>}
        <div className="eco-buy">
          <button className="btn" disabled={selectedOfferLoading || !!selectedOfferError || !c.available || !canAfford || !!eco.busy} onClick={() => void act('buy_crate')} data-testid="button-buy-crate">{eco.busy === 'buy_crate' ? 'Buying…' : <>Buy {qty}{bonusQuantity ? ' + 1 free' : ''} sealed {selectedPackMode ? 'pack' : 'crate'}{qty + bonusQuantity === 1 ? '' : 's'} for {price.toLocaleString()} coins <Gift size={15} /></>}</button>
          {c.available && !canAfford && <span className="row-sub" data-testid="text-need-coins">{price - balance} more coins needed{qty > 1 ? ' for this many' : ''}. Win a match or claim a stipend.</span>}
            {purchaseOpenProgress && <div className="eco-buy-crate-progress" data-testid="purchase-crate-progress"><CrateBatchProgress
              busy={eco.busy === 'open_crates'}
              progress={eco.openingProgress}
              error={eco.openingError}
              canRecover={eco.canRecoverOpening}
              onRecover={() => void eco.recoverCrateBatch()}
              onRefresh={() => void eco.reload(true)}
              itemLabel={selectedPackMode ? 'pack' : 'crate'}
              onResume={() => void eco.resumeCrateBatch()}
            /></div>}
        </div>
            </>}
      </div>
    </section>

    <div className="grid eco-lower">
      <CoinHistory key={userId} userId={userId} refreshToken={s.events[0]?.id} />
      <div className="grid">
        <section className="soft-panel">
          <div className="eyebrow">How coins are earned</div>
          <dl className="eco-rates" data-testid="list-rates">
            <div><dt>Match win</dt><dd>{s.match_rewards.win}</dd></div>
            <div><dt>Royale win</dt><dd>{s.match_rewards.battle_royale_win}</dd></div>
            <div><dt>Draw</dt><dd>{s.match_rewards.draw}</dd></div>
            <div><dt>Loss</dt><dd>{s.match_rewards.loss}</dd></div>
            <div><dt>Level up</dt><dd>{s.level_reward}</dd></div>
            <div><dt>Hourly / daily</dt><dd>{s.hourly.amount} / {s.daily.amount}</dd></div>
          </dl>
          <p className="row-sub">Rates are set by the server. Balance shown as of {new Date(s.server_time).toLocaleTimeString()}.</p>
        </section>
        <section className="panel">
          <div className="section-head" style={{ marginTop: 0 }}><h2>Packs opened</h2><Link href="/bestiary" className="text-link" data-testid="link-shop-bestiary"><BookOpen size={13} /> Bestiary</Link></div>
          <p className="row-sub" data-testid="text-shop-pack-reopen-hint">Tap or click any entry to revisit that exact pack opening.</p>
          {s.openings.length ? s.openings.slice(0, 6).map((o) => <button key={o.id} className="eco-row eco-open" onClick={() => eco.setLastOpening(o)} data-testid={`button-opening-${o.id}`}><Package size={16} /><div className="row-main"><div className="row-title">{crateName(o)} · {o.cards.map((c) => c.name).join(', ')}{o.variant ? ` · variant: ${o.variant.parent_name} ${o.variant.label}${o.variant.already_owned ? ' (already owned)' : ''}` : ''}{o.bonus_copy_card_id ? ` · bonusCopy: ${o.cards.find((c) => c.id === o.bonus_copy_card_id)?.name ?? 'extra copy'}` : ''}</div><div className="row-sub">{new Date(o.created_at).toLocaleString()} · {o.reward_source === 'care_level' ? 'Free · Care Den' : o.reward_source === 'inbox' ? 'Free · Inbox' : `${o.cost} coins`}{o.fusion_cells ? <> · <FusionCellIcon size={14} /> +{o.fusion_cells} Fusion Cell</> : null}{o.food ? ` · +${o.food} food` : ''}</div>{o.bonus_rewards?.length ? <div className="row-sub" data-testid={`text-opening-bonus-drops-${o.id}`}>Bonus items: {o.bonus_rewards.map((reward, index) => <span key={`${reward.kind}:${reward.key}:${index}`}>{/fusion cells?/i.test(reward.name) && <FusionCellIcon size={14} />} {reward.quantity > 0 ? `+${reward.quantity} ${reward.name}` : `${reward.name} (${reward.status.replaceAll('_', ' ')})`}{index < o.bonus_rewards!.length - 1 ? ' · ' : ''}</span>)}</div> : null}</div><ArrowRight size={14} /></button>)
            : <p className="row-sub">Your first pack opening will be logged here.</p>}
        </section>
      </div>
    </div>
    </div>}
    {openings.length > 0 && <CrateOpeningDialog key={openings.map((o) => o.id).join('|')} openings={openings} initialMode={eco.openingMode} names={names} allowPackMode onClose={closeOpenings} onRewardsRevealed={eco.refreshCollectionAfterCrateReveal} />}
    {purchaseChoice && <PurchaseChoiceDialog purchase={purchaseChoice} onChoose={chooseAfterPurchase} />}
  </div>;
}

function ShopPageTabs({ value, onChange }: { value: ShopTab; onChange: (tab: ShopTab) => void }) {
  return <div className="shop-content-tabs" role="tablist" aria-label="Shop categories">
    <button
      type="button"
      id="shop-tab-main"
      role="tab"
      aria-selected={value === 'shop'}
      aria-controls="shop-panel-main"
      className={`shop-content-tab${value === 'shop' ? ' is-active' : ''}`}
      onClick={() => onChange('shop')}
      data-testid="tab-shop-main"
    >
      <Package size={16} aria-hidden="true" /> Shop
    </button>
    <button
      type="button"
      id="shop-tab-featured"
      role="tab"
      aria-selected={value === 'featured'}
      aria-controls="shop-panel-featured"
      className={`shop-content-tab${value === 'featured' ? ' is-active' : ''}`}
      onClick={() => onChange('featured')}
      data-testid="tab-shop-featured"
    >
      <Sparkles size={16} aria-hidden="true" /> Featured Cards
    </button>
    <button
      type="button"
      id="shop-tab-other"
      role="tab"
      aria-selected={value === 'other'}
      aria-controls="shop-panel-other"
      className={`shop-content-tab${value === 'other' ? ' is-active' : ''}`}
      onClick={() => onChange('other')}
      data-testid="tab-shop-other"
    >
      <Gift size={16} aria-hidden="true" /> Fakimals
    </button>
    <button
      type="button"
      id="shop-tab-medals"
      role="tab"
      aria-selected={value === 'medals'}
      aria-controls="shop-panel-medals"
      className={`shop-content-tab${value === 'medals' ? ' is-active' : ''}`}
      onClick={() => onChange('medals')}
      data-testid="tab-shop-medals-gems"
    >
      <Medal size={16} aria-hidden="true" /> Medals / Gems
    </button>
  </div>;
}

function PurchaseChoiceDialog({ purchase, onChoose }: { purchase: PurchasedCrates; onChoose: (openNow: boolean) => void }) {
  const chooseRef = useRef(onChoose);
  chooseRef.current = onChoose;
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); chooseRef.current(false); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); };
  }, []);

  return createPortal(<div className="crate-choice-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onChoose(false); }}>
    <section className="crate-choice-dialog" role="dialog" aria-modal="true" aria-labelledby="crate-choice-title" data-testid="dialog-crate-purchase-choice">
      <div className="eyebrow">Purchase complete</div>
      <h2 id="crate-choice-title">{purchase.quantity} {purchase.name}{purchase.quantity === 1 ? '' : 's'} added to your collection</h2>
      {!!purchase.bonus && <p data-testid="text-purchase-free-crate">Includes {purchase.bonus} free {purchase.bonus === 1 ? 'pack' : 'packs'} with your purchase of {purchase.quantity - purchase.bonus}.</p>}
      <p>Would you like to open {purchase.quantity === 1 ? 'it' : 'them'} now, or keep {purchase.quantity === 1 ? 'it' : 'them'} sealed for later?</p>
      <div className="crate-choice-actions">
        <button type="button" className="btn" onClick={() => onChoose(true)} data-testid="button-purchase-open-now"><Package size={16} /> Open now</button>
        <button type="button" className="btn secondary" onClick={() => onChoose(false)} data-testid="button-purchase-save-crate"><ArrowLeft size={15} />Back to collection</button>
      </div>
      <span className="row-sub">Saved packs are available in Collection → Packs and remain in your account across devices.</span>
    </section>
  </div>, document.body);
}

function ClaimCard({ icon: Icon, title, amount, ready, wait, rule, busy, disabled, onClaim, id, className = '' }: { icon: typeof Clock3; title: string; amount: number; ready: boolean; wait: number; rule: string; busy: boolean; disabled: boolean; onClaim: () => Promise<boolean>; id: string; className?: string }) {
  const [claimRecorded, setClaimRecorded] = useState(false);
  const claimLock = useRef(false);
  useEffect(() => {
    if (claimRecorded && !ready) {
      claimLock.current = false;
      setClaimRecorded(false);
    }
  }, [claimRecorded, ready]);
  const presentation = stipendClaimPresentation(ready, busy, claimRecorded);
  const claim = async () => {
    if (claimLock.current || !ready || busy || disabled) return;
    claimLock.current = true;
    setClaimRecorded(true);
    try {
      if (!await onClaim()) {
        claimLock.current = false;
        setClaimRecorded(false);
      }
    } catch {
      claimLock.current = false;
      setClaimRecorded(false);
    }
  };
  return <section className={`eco-claim ${presentation.readyStyle ? 'ready' : ''}${claimRecorded ? ' claimed' : ''} ${className}`} data-testid={`panel-claim-${id}`}>
    <div className="eco-claim-icon"><Icon size={20} /></div>
    <div className="row-main"><div className="eyebrow">{rule}</div><h3>{title} <span>+{amount}</span></h3>
      <div className="row-sub" role={claimRecorded ? 'status' : undefined} data-testid={`text-claim-${id}`}>{presentation.status ?? `Next in ${formatCountdown(wait)}`}</div></div>
    <button className="btn" disabled={presentation.disabled || disabled} onClick={() => void claim()} data-testid={`button-claim-${id}`}>{presentation.buttonLabel}</button>
  </section>;
}
