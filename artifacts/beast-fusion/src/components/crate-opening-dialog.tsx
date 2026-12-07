import { shouldReduceMotion } from '@/lib/motion-preference';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { ArrowLeft, ArrowRight, Coins, Eye, FastForward, Layers, RotateCcw, Shield, Sparkles, Wheat, X } from 'lucide-react';
import { useCrateArt, useCratePackArt, type CrateArtState } from './use-crate-art';
import type { CrateOpening, CrateVariantReward } from '@/lib/economy-db';
import { normalizeRarity, RARITIES, RARITY_LABEL, RaritySymbol } from './card-traits';
import { ALL_COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import {
  readCrateAutoRevealPreference,
  readCrateSummaryAtTopPreference,
  setCrateAutoRevealPreference,
  setCrateSummaryAtTopPreference,
} from '@/lib/crate-display-preference';
import { preloadSpecimenArtwork, SpecimenCard } from '@/components/specimen-card';
import { RewardCardPreview } from '@/components/reward-card-preview';
import { BfaGradeSeal } from '@/components/bfa-grade-seal';
import { BfaGradeCropEditor } from '@/components/bfa-grade-crop-editor';
import { VariantAwardPreview } from '@/components/variant-award-preview';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { CosmeticSwatch, KIND_LABEL } from '@/components/cosmetics';
import type { CosmeticKind } from '@/lib/cosmetics-db';
import { beginCrateFinishDialog, endCrateFinishDialog, revealCrateFinishCard } from '@/lib/crate-finish-events';
import boosterPackClosed from '@/assets/crate-booster-closed.webp';
import './crate-opening-dialog.css';

type BonusRewardReceipt = NonNullable<CrateOpening['bonus_rewards']>[number];
type OpeningMode = 'tap' | 'summary' | 'pack';
const TAPS = 3;
const PACK_REVEAL_STAGGER_MS = 700;
const PACK_REVEAL_FAST_STAGGER_MS = 350;
const PACK_OPEN_ANIMATION_MS = 820;
/** Index of the bonus duplicate: last card matching the saved bonus id. */
const bonusIndex = (o: CrateOpening) => { if (!o.bonus_copy_card_id) return -1; for (let i = o.cards.length - 1; i >= 0; i--) if (o.cards[i].id === o.bonus_copy_card_id) return i; return -1; };
const isMythic = (c: { rarity?: string | null }) => normalizeRarity(c.rarity) === 'mythical';
const isNewCrateCard = (card: { copies: number }) => card.copies === 1;
const CONFETTI = Array.from({ length: 28 }, (_, i) => ({ a: (i * 137.5) % 360, d: 90 + ((i * 53) % 110), h: (i * 47) % 360, t: (i * 31) % 160, s: i % 3 }));
const CARD_SPARKLES = [{ x: 8, y: 12 }, { x: 91, y: 16 }, { x: 95, y: 84 }, { x: 7, y: 89 }, { x: 50, y: 4 }, { x: 52, y: 96 }];

function CrateRewardFace({ item, large = false, ...props }: Omit<ComponentProps<typeof SpecimenCard>, 'item'> & {
  item: CrateOpening['cards'][number];
  large?: boolean;
}) {
  const ability = ALL_COMPLEX_ABILITIES.find((entry) => entry.id === item.complex_ability_id);
  const abilityName = item.complex_ability_id === 'none' ? 'No ability' : ability?.name ?? (item.complex_ability_id ? item.complex_ability_id.replaceAll('_', ' ') : 'No ability');
  const abilityLine = <div className="cod-card-ability" data-testid={`text-pack-card-ability-${item.id}`}>
    <span>Ability</span><strong>{abilityName}</strong>
  </div>;
  if (item.bfa_grade != null) {
    const gradeFace = large
      ? <BfaGradeCropEditor card={item} grade={item.bfa_grade} imageUrl={props.imageUrl} testId={props.testId} />
      : <BfaGradeSeal card={item} grade={item.bfa_grade} imageUrl={props.imageUrl} testId={props.testId} />;
    return <div className={`cod-graded-card-face${large ? ' is-large' : ''}`}>
      <span className="cod-card-rarity-corner"><RaritySymbol rarity={item.rarity} variant={Boolean(item.variant_id || item.standalone_variant_id)} /></span>
      {gradeFace}
      {!large && abilityLine}
    </div>;
  }
  return <SpecimenCard
    item={item}
    {...props}
    alwaysShowEffects={large}
    showMythicSweep={!large}
    className={`specimen-pack-reveal ${props.className ?? ''}`}
    details={large ? props.details : <>{abilityLine}{props.details}</>}
  />;
}

function RewardCard({ children, item, testId, newTestId, celebrate }: { children: React.ReactNode; item: { id: string; rarity?: string | null; variant_id?: string; variant_label?: string; is_golden?: boolean | null; is_monochrome?: boolean | null; bfa_grade?: number; copies: number }; testId: string; newTestId: string; celebrate: boolean }) {
  const rarity = normalizeRarity(item.rarity);
  const variant = Boolean(item.variant_id || item.variant_label);
  const golden = Boolean(item.is_golden);
  const monochrome = Boolean(item.is_monochrome);
  const isNew = isNewCrateCard(item);
  const sparkles = rarity === 'legendary' || rarity === 'mythical' || variant || golden || monochrome;
  if (item.bfa_grade != null) return <div className="cod-reward-card-slot cod-graded-reward" data-testid={`graded-pack-result-${item.id}`}>
    {isNew && <span className="cod-new-card-label" data-testid={newTestId} aria-label="New card added to your collection">NEW</span>}
    {children}
  </div>;
  return <div className="cod-reward-card-slot">
    {isNew && <span className="cod-new-card-label" data-testid={newTestId} aria-label="New card added to your collection">NEW</span>}
    <div
      className={`cod-reward-card cod-r-${rarity}${celebrate ? ' animated' : ' static'}${variant ? ' variant' : ''}${golden ? ' cod-finish-golden' : ''}${monochrome ? ' cod-finish-monochrome' : ''}`}
      data-testid={rarity === 'mythical' ? testId : undefined}
      data-rarity={rarity}
      data-variant={variant || undefined}
      data-finish={golden ? 'golden' : monochrome ? 'monochrome' : undefined}
    >
      {(rarity === 'mythical' || golden || monochrome) && <span className={`cod-card-rays${golden ? ' is-golden' : monochrome ? ' is-monochrome' : ''}`} aria-hidden="true" />}
      {sparkles && <span className={`cod-card-sparkles${celebrate ? ' animated' : ' static'}`} aria-hidden="true">
        {CARD_SPARKLES.map((point, i) => <i key={i} style={{ left: `${point.x}%`, top: `${point.y}%`, animationDelay: `${i * 170}ms` }} />)}
      </span>}
      {children}
    </div>
  </div>;
}

export function CrateOpeningDialog({ openings, initialMode, onClose, onRewardsRevealed, names = {}, allowPackMode = false, forcePackReveal = false, forceSummaryReveal = false, fastRevealOnOpen = false, overlayClassName = '', backLabel = 'Back to Market Hub' }: { openings: CrateOpening[]; initialMode: 'tap' | 'summary'; onClose: () => void; onRewardsRevealed?: () => void; names?: Record<string, string>; allowPackMode?: boolean; forcePackReveal?: boolean; forceSummaryReveal?: boolean; fastRevealOnOpen?: boolean; overlayClassName?: string; backLabel?: string }) {
  const hasCardRewards = openings.some((opening) => opening.cards.length > 0);
  const startWithPacks = allowPackMode && hasCardRewards;
  const [mode, setMode] = useState<OpeningMode>(() => {
    if (forcePackReveal && startWithPacks) return 'pack';
    if (forceSummaryReveal && startWithPacks) return 'summary';
    if (initialMode === 'summary') return 'summary';
    if (startWithPacks) return 'pack';
    return readCrateAutoRevealPreference() ? 'summary' : 'tap';
  });
  const packModeEnabled = startWithPacks;
  const [skipFutureReveals, setSkipFutureReveals] = useState(readCrateAutoRevealPreference);
  const [summaryAtTop, setSummaryAtTop] = useState(readCrateSummaryAtTopPreference);
  const showAutoRevealControls = !startWithPacks && !forcePackReveal && !forceSummaryReveal;
  const [showAutoRevealSetting, setShowAutoRevealSetting] = useState(showAutoRevealControls);
  const [index, setIndex] = useState(0);
  const [taps, setTaps] = useState(0);
  const [impact, setImpact] = useState(0);
  const [opened, setOpened] = useState(false);
  const [packOpened, setPackOpened] = useState(() => fastRevealOnOpen && mode === 'pack');
  const [packOpeningAnimation, setPackOpeningAnimation] = useState(false);
  const [packRevealingAll, setPackRevealingAll] = useState(false);
  const packSequenceRef = useRef(0);
  const packOpeningRef = useRef(false);
  const packOpeningTimerRef = useRef<number | null>(null);
  const autoPackRevealStartedForRef = useRef<string | null>(null);
  const [revealedCards, setRevealedCards] = useState<Set<number>>(() => new Set());
  const [summaryRevealedCards, setSummaryRevealedCards] = useState<Set<string>>(() => new Set());
  const [artworkStatuses, setArtworkStatuses] = useState<Record<string, 'loading' | 'error'>>({});
  const [revealingAllCurrent, setRevealingAllCurrent] = useState(false);
  const summaryRevealedRef = useRef(summaryRevealedCards);
  const summaryRevealQueueRef = useRef<string[]>([]);
  const queuedSummaryRevealKeysRef = useRef(new Set<string>());
  const summaryRevealTimerRef = useRef<number | null>(null);
  summaryRevealedRef.current = summaryRevealedCards;
  const [revealedFinishCardKeys, setRevealedFinishCardKeys] = useState<Set<string>>(() => new Set());
  const ref = useRef<HTMLDivElement>(null);
  const rewardsRefreshed = useRef(false);
  const finishRevealSignaled = useRef(new Set<string>());
  const pendingFinishCards = useRef(new Map<string, { key: string; card: CrateOpening['cards'][number] }>());
  const finishRevealTimers = useRef(new Map<string, number>());
  const artworkReadyRef = useRef(new Set<string>());
  const artworkUrlsRef = useRef(new Map<string, string>());
  const artworkPromisesRef = useRef(new Map<string, Promise<boolean>>());
  const batchId = useMemo(() => openings.map((opening) => opening.id).join('|'), [openings]);
  const cardsByKey = useMemo<Map<string, CrateOpening['cards'][number]>>(() => new Map(openings.flatMap((opening) => opening.cards.map((card, cardIndex) => [
    `${opening.id}:${cardIndex}`,
    card,
  ] as const))), [openings]);
  const ensureArtworkReady = useCallback((key: string, card: CrateOpening['cards'][number]) => {
    if (artworkReadyRef.current.has(key)) return Promise.resolve(true);
    const pending = artworkPromisesRef.current.get(key);
    if (pending) return pending;
    setArtworkStatuses((currentState) => ({ ...currentState, [key]: 'loading' }));
    const request = preloadSpecimenArtwork(card)
      .then((url) => {
        artworkReadyRef.current.add(key);
        artworkUrlsRef.current.set(key, url);
        setArtworkStatuses((currentState) => {
          const nextState = { ...currentState };
          delete nextState[key];
          return nextState;
        });
        return true;
      })
      .catch(() => {
        setArtworkStatuses((currentState) => ({ ...currentState, [key]: 'error' }));
        return false;
      })
      .finally(() => artworkPromisesRef.current.delete(key));
    artworkPromisesRef.current.set(key, request);
    return request;
  }, []);
  const finishCardsByKey = useMemo<Map<string, CrateOpening['cards'][number]>>(() => new Map(openings.flatMap((opening) => opening.cards.flatMap((card, cardIndex) => {
    if (!card.is_golden && !card.is_monochrome) return [];
    return [[`${opening.id}:${cardIndex}`, card] as const];
  }))), [openings]);
  const finishCardKeys = useMemo(() => [...finishCardsByKey.keys()], [finishCardsByKey]);
  const finishCardIds = useMemo(() => finishCardKeys.map((key) => finishCardsByKey.get(key)!.id), [finishCardKeys, finishCardsByKey]);
  const allOpeningCardsRevealed = [...cardsByKey.keys()].every((key) => summaryRevealedCards.has(key));
  const signalFinishCardRevealed = useCallback((key: string, card: CrateOpening['cards'][number]) => {
    if (!card.is_golden && !card.is_monochrome) return;
    setRevealedFinishCardKeys((currentSet) => currentSet.has(key) ? currentSet : new Set(currentSet).add(key));
    const timer = finishRevealTimers.current.get(key);
    if (timer !== undefined) window.clearTimeout(timer);
    finishRevealTimers.current.delete(key);
    pendingFinishCards.current.delete(key);
    if (finishRevealSignaled.current.has(key)) return;
    finishRevealSignaled.current.add(key);
    revealCrateFinishCard(batchId, {
      revealKey: key,
      cardId: card.id,
      finish: card.is_golden ? 'golden' : 'monochrome',
      name: card.pet_nickname || card.name,
    });
  }, [batchId]);
  const markFinishCardRevealed = useCallback((key: string, card: CrateOpening['cards'][number]) => {
    if (!card.is_golden && !card.is_monochrome) return;
    if (revealedFinishCardKeys.has(key) || finishRevealSignaled.current.has(key) || pendingFinishCards.current.has(key)) return;
    pendingFinishCards.current.set(key, { key, card });
    const delay = shouldReduceMotion() ? 80 : 700;
    const timer = window.setTimeout(() => signalFinishCardRevealed(key, card), delay);
    finishRevealTimers.current.set(key, timer);
  }, [revealedFinishCardKeys, signalFinishCardRevealed]);
  const flushPendingFinishReveals = useCallback(() => {
    for (const { key, card } of pendingFinishCards.current.values()) signalFinishCardRevealed(key, card);
  }, [signalFinishCardRevealed]);
  useEffect(() => () => {
    for (const timer of finishRevealTimers.current.values()) window.clearTimeout(timer);
    finishRevealTimers.current.clear();
    pendingFinishCards.current.clear();
  }, []);
  const revealSummaryOne = useCallback(async (key: string) => {
    summaryRevealQueueRef.current = summaryRevealQueueRef.current.filter((queuedKey) => queuedKey !== key);
    queuedSummaryRevealKeysRef.current.delete(key);
    if (summaryRevealedRef.current.has(key)) return;
    const card = cardsByKey.get(key);
    if (!card) return;
    await ensureArtworkReady(key, card);
    if (summaryRevealedRef.current.has(key)) return;
    const finishCard = finishCardsByKey.get(key);
    if (finishCard) markFinishCardRevealed(key, finishCard);
    const next = new Set(summaryRevealedRef.current);
    next.add(key);
    summaryRevealedRef.current = next;
    setSummaryRevealedCards(next);
  }, [cardsByKey, ensureArtworkReady, finishCardsByKey, markFinishCardRevealed]);
  const summaryRevealWorkerRef = useRef<() => void>(() => {});
  summaryRevealWorkerRef.current = () => {
    if (summaryRevealTimerRef.current !== null || !summaryRevealQueueRef.current.length) return;
    summaryRevealTimerRef.current = window.setTimeout(() => {
      summaryRevealTimerRef.current = null;
      const key = summaryRevealQueueRef.current.shift();
      if (key) {
        void revealSummaryOne(key).finally(() => summaryRevealWorkerRef.current());
      } else {
        summaryRevealWorkerRef.current();
      }
    }, 500);
  };
  const enqueueSummaryReveals = useCallback((keys: string[]) => {
    keys.forEach((key) => {
      if (summaryRevealedRef.current.has(key) || queuedSummaryRevealKeysRef.current.has(key)) return;
      summaryRevealQueueRef.current.push(key);
      queuedSummaryRevealKeysRef.current.add(key);
    });
    summaryRevealWorkerRef.current();
  }, []);
  useEffect(() => () => {
    if (summaryRevealTimerRef.current !== null) window.clearTimeout(summaryRevealTimerRef.current);
  }, []);
  const refreshCollectionAfterReveal = useCallback(() => {
    if (rewardsRefreshed.current) return;
    rewardsRefreshed.current = true;
    onRewardsRevealed?.();
  }, [onRewardsRevealed]);
  const closeDialog = useCallback(() => {
    flushPendingFinishReveals();
    refreshCollectionAfterReveal();
    onClose();
  }, [flushPendingFinishReveals, onClose, refreshCollectionAfterReveal]);
  const closeRef = useRef(closeDialog); closeRef.current = closeDialog;
  const total = openings.length;
  const current = openings[Math.min(index, total - 1)];
  const packOpenings = useMemo(() => openings.filter((opening) => opening.cards.length > 0), [openings]);
  const packOpening = packOpenings[0];
  const packCards = useMemo(() => packOpenings.flatMap((opening) => opening.cards.map((card, cardIndex) => ({
    opening,
    card,
    cardIndex,
    key: `${opening.id}:${cardIndex}`,
  }))), [packOpenings]);
  const packArt = useCratePackArt(packOpening?.crate_pack_closed_image_path);
  const packArtLoading = Boolean(packOpening?.crate_pack_closed_image_path && packArt.loading);
  const packImage = packArt.closed ?? (packArtLoading ? null : boosterPackClosed);
  const revealedPackCount = packCards.reduce((count, entry) => count + (summaryRevealedCards.has(entry.key) ? 1 : 0), 0);
  const allPackCardsRevealed = revealedPackCount === packCards.length;
  const cracking = taps >= TAPS;
  const art = useCrateArt(
    current?.crate_key,
    current?.crate_closed_image_path ?? current?.crate_image_path,
    current?.crate_open_image_path ?? current?.crate_image_path,
  );
  const revealedMythics = current
    ? current.cards.reduce((count, card, cardIndex) => count + (revealedCards.has(cardIndex) && isMythic(card) ? 1 : 0), 0)
    : 0;
  const allCurrentCardsRevealed = Boolean(current && current.cards.every((_, cardIndex) => revealedCards.has(cardIndex)));
  const allMythics = useMemo(() => openings.reduce((a, o) => a + o.cards.filter(isMythic).length, 0), [openings]);
  const rarityTotals = useMemo(() => {
    const counts = Object.fromEntries(RARITIES.map((rarity) => [rarity, 0])) as Record<(typeof RARITIES)[number], number>;
    for (const opening of openings) for (const card of opening.cards) counts[normalizeRarity(card.rarity)] += 1;
    return counts;
  }, [openings]);

  const variantCount = useMemo(() => openings.filter((o) => o.variant).length, [openings]);
  const totals = useMemo(() => openings.reduce((a, o) => ({
    cards: a.cards + o.cards.length,
    newCards: a.newCards + o.cards.filter(isNewCrateCard).length,
    cosmetics: a.cosmetics + (o.bonus_rewards ?? []).filter((reward) => reward.kind === 'cosmetic' && reward.status === 'granted').reduce((sum, reward) => sum + reward.quantity, 0),
    food: a.food + (o.food ?? 0),
    cells: a.cells + (o.fusion_cells ?? 0),
    coins: a.coins + (o.bonus_coins ?? 0),
    shields: a.shields + (o.coin_shield_awarded ? 1 : 0),
    accountXp: a.accountXp + (o.account_xp ?? 0),
    cost: a.cost + (o.reward_source ? 0 : o.cost),
  }), { cards: 0, newCards: 0, cosmetics: 0, food: 0, cells: 0, coins: 0, shields: 0, accountXp: 0, cost: 0 }), [openings]);
  const summaryOverview = <>
    <div className="cod-totals" data-testid="text-crate-totals">
      {totals.cards > 0 && <>
        <div><b>{totals.cards}</b><span>cards</span></div>
        <div className="cod-new-total" data-testid="text-crate-new-card-total"><b>{totals.newCards}</b><span>new cards</span></div>
      </>}
      {totals.cosmetics > 0 && <div className="cod-new-total" data-testid="text-crate-cosmetic-total"><b>{totals.cosmetics}</b><span>cosmetic{totals.cosmetics === 1 ? '' : 's'}</span></div>}
      <div className="cell" data-testid="text-crate-account-xp"><b>+{totals.accountXp.toLocaleString()}</b><span>account XP</span></div>
      <div className="food"><b>+{totals.food}</b><span>food</span></div>
      <div className="cell"><b>+{totals.cells}</b><span><FusionCellIcon size={14} /> Fusion Cells</span></div>
      {totals.coins > 0 && <div className="cost bonus"><b>+{totals.coins}</b><span>bonus coins</span></div>}
      {totals.shields > 0 && <div className="cell" data-testid="text-crate-shield-total"><b>+{totals.shields}</b><span>Coin Shield{totals.shields === 1 ? '' : 's'}</span></div>}
      <div className="cost"><b>{totals.cost}</b><span>coins spent</span></div>
      {variantCount > 0 && <div className="cell" data-testid="text-crate-variant-total"><b>{variantCount}</b><span>variant{variantCount === 1 ? '' : 's'}</span></div>}
    </div>
    {totals.cards > 0 && <section className="cod-rarity-breakdown" data-testid="text-crate-rarity-counts" aria-label="Cards pulled by rarity">
      <strong>Cards by rarity</strong>
      <div className="cod-rarity-counts">
        {RARITIES.map((rarity) => <div className={`cod-rarity-count cod-rarity-${rarity}`} key={rarity} data-testid={`text-crate-rarity-${rarity}`}>
          <span>{RARITY_LABEL[rarity]}</span><b>{rarityTotals[rarity]}</b>
        </div>)}
      </div>
    </section>}
    {allMythics > 0 && <div className="cod-mbanner" data-testid="text-mythic-reveal"><Sparkles size={16} /> {allMythics} Mythic{allMythics === 1 ? '' : 's'} found</div>}
  </>;

  useLayoutEffect(() => {
    beginCrateFinishDialog({ batchId, cardIds: finishCardIds });
    return () => {
      endCrateFinishDialog({
        batchId,
        unrevealedCardIds: finishCardKeys
          .filter((key) => !finishRevealSignaled.current.has(key))
          .map((key) => finishCardsByKey.get(key)!.id),
      });
    };
  }, [batchId, finishCardIds, finishCardKeys, finishCardsByKey]);

  // Let the final tap shake finish before replacing the crate with its rewards.
  useEffect(() => {
    if (!cracking || mode !== 'tap') return;
    if (shouldReduceMotion()) { setOpened(true); return; }
    const timer = window.setTimeout(() => setOpened(true), 300);
    return () => window.clearTimeout(timer);
  }, [cracking, mode]);

  // Refresh the collection only after every crate's rewards are visible. This
  // keeps finish-reward confetti from appearing over the unopened crate/loading UI.
  useEffect(() => {
    if ((mode === 'summary' && allOpeningCardsRevealed)
      || (mode === 'tap' && opened && index === total - 1 && allCurrentCardsRevealed)) {
      refreshCollectionAfterReveal();
    }
  }, [mode, opened, index, total, allCurrentCardsRevealed, allOpeningCardsRevealed, refreshCollectionAfterReveal]);

  // Scroll lock, focus return, Escape, focus trap
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const scroll = { left: window.scrollX, top: window.scrollY };
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => (ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current)?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      const f = Array.from(ref.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input,[tabindex]:not([tabindex="-1"])'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (!ref.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t); document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.({ preventScroll: true });
      window.scrollTo({ ...scroll, behavior: 'instant' });
    };
  }, []);

  useEffect(() => { if (mode === 'summary' || opened) ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(); }, [mode, opened]);

  // Prepare every image together, then reveal the saved rewards in order.
  useEffect(() => {
    if (mode !== 'summary') return;
    let active = true;
    const entries = [...cardsByKey.entries()];
    void Promise.all(entries.map(([key, card]) => ensureArtworkReady(key, card))).then(() => {
      if (active) enqueueSummaryReveals(entries.map(([key]) => key));
    });
    return () => { active = false; };
  }, [mode, batchId, cardsByKey, ensureArtworkReady, enqueueSummaryReveals]);

  const tap = () => { if (cracking) return; setTaps((n) => Math.min(TAPS, n + 1)); setImpact((n) => n + 1); };
  const revealCard = async (cardIndex: number) => {
    if (!current || revealedCards.has(cardIndex)) return;
    const key = `${current.id}:${cardIndex}`;
    if (!(await ensureArtworkReady(key, current.cards[cardIndex]))) return;
    markFinishCardRevealed(`${current.id}:${cardIndex}`, current.cards[cardIndex]);
    setRevealedCards((currentSet) => new Set(currentSet).add(cardIndex));
  };
  const revealAllCurrentCards = async () => {
    if (!current || revealingAllCurrent) return;
    setRevealingAllCurrent(true);
    await Promise.all(current.cards.map(async (card, cardIndex) => {
      const key = `${current.id}:${cardIndex}`;
      if (!(await ensureArtworkReady(key, card))) return;
      markFinishCardRevealed(key, card);
      setRevealedCards((currentSet) => new Set(currentSet).add(cardIndex));
    }));
    setRevealingAllCurrent(false);
  };
  const changeSkipPreference = (checked: boolean) => {
    setSkipFutureReveals(checked);
    setCrateAutoRevealPreference(checked);
    if (checked) {
      flushPendingFinishReveals();
      setMode('summary');
    } else if (!checked && mode === 'summary') {
      setMode(packModeEnabled ? 'pack' : 'tap');
    }
  };
  const revealPackBatch = async () => {
    const sequence = ++packSequenceRef.current;
    setPackRevealingAll(true);
    try {
      await Promise.all(packCards.map((entry) => ensureArtworkReady(entry.key, entry.card)));
      if (sequence !== packSequenceRef.current) return;
      let revealedOne = false;
      const stagger = shouldReduceMotion() ? PACK_REVEAL_FAST_STAGGER_MS : PACK_REVEAL_STAGGER_MS;
      for (const entry of packCards) {
        if (sequence !== packSequenceRef.current) return;
        if (summaryRevealedRef.current.has(entry.key)) continue;
        if (revealedOne) await new Promise<void>((resolve) => window.setTimeout(resolve, stagger));
        if (sequence !== packSequenceRef.current) return;
        markFinishCardRevealed(entry.key, entry.card);
        const next = new Set(summaryRevealedRef.current);
        next.add(entry.key);
        summaryRevealedRef.current = next;
        setSummaryRevealedCards(next);
        revealedOne = true;
      }
    } finally {
      if (sequence === packSequenceRef.current) setPackRevealingAll(false);
    }
  };
  const finishPackOpening = () => {
    if (!packOpeningRef.current) return;
    packOpeningRef.current = false;
    packOpeningTimerRef.current = null;
    setPackOpeningAnimation(false);
    setPackOpened(true);
    void revealPackBatch();
  };
  const openPackBatch = () => {
    if (packOpened || packOpeningRef.current) return;
    packOpeningRef.current = true;
    setPackOpeningAnimation(true);
    if (shouldReduceMotion()) {
      finishPackOpening();
      return;
    }
    packOpeningTimerRef.current = window.setTimeout(finishPackOpening, PACK_OPEN_ANIMATION_MS);
  };
  const revealAllPackCards = useCallback(async () => {
    const sequence = ++packSequenceRef.current;
    setPackRevealingAll(true);
    try {
      await Promise.all(packCards.map((entry) => ensureArtworkReady(entry.key, entry.card)));
      if (sequence !== packSequenceRef.current) return;
      for (const entry of packCards) {
        if (sequence !== packSequenceRef.current) return;
        if (summaryRevealedRef.current.has(entry.key)) continue;
        markFinishCardRevealed(entry.key, entry.card);
        const next = new Set(summaryRevealedRef.current);
        next.add(entry.key);
        summaryRevealedRef.current = next;
        setSummaryRevealedCards(next);
      }
    } finally {
      if (sequence === packSequenceRef.current) setPackRevealingAll(false);
    }
  }, [ensureArtworkReady, markFinishCardRevealed, packCards]);
  useEffect(() => {
    if (!fastRevealOnOpen || mode !== 'pack' || !packOpened || !packCards.length || autoPackRevealStartedForRef.current === batchId) return;
    autoPackRevealStartedForRef.current = batchId;
    void revealPackBatch();
  }, [batchId, fastRevealOnOpen, mode, packCards.length, packOpened]);
  useEffect(() => () => {
    packSequenceRef.current += 1;
    packOpeningRef.current = false;
    if (packOpeningTimerRef.current !== null) window.clearTimeout(packOpeningTimerRef.current);
  }, []);
  const next = () => {
    flushPendingFinishReveals();
    if (index + 1 >= total) { setMode('summary'); return; }
    setIndex(index + 1);
    setTaps(total > 1 ? TAPS : 0);
    setOpened(total > 1);
    setRevealedCards(new Set());
    window.setTimeout(() => ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 20);
  };

  // Outside the animated page's transformed containing block: truly viewport-fixed.
  return createPortal(<div className={`cod-overlay${overlayClassName ? ` ${overlayClassName}` : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) closeDialog(); }}>
    <div ref={ref} className="cod" role="dialog" aria-modal="true" aria-labelledby="cod-title" aria-describedby="cod-note" tabIndex={-1} data-testid="dialog-crate-rewards">
      <header className="cod-head">
        <div>
          <div className="eyebrow cod-eyebrow">{mode === 'pack'
            ? `${openings.length > 1 ? `${openings.length} packs · ${packCards.length} cards` : (packOpening?.crate_key && names[packOpening.crate_key]) || packOpening?.crate_name || 'Pack'}`
            : mode === 'tap'
              ? `${(current?.crate_key && names[current.crate_key]) || current?.crate_name || (current?.crate_key === 'mythic_plus' ? 'Mythic+ Pack' : current?.crate_key === 'mythic' ? 'Mythic Pack' : 'Pack')} · ${index + 1} of ${total}`
              : `${total} pack${total === 1 ? '' : 's'} opened`}</div>
          <h2 id="cod-title">{mode === 'pack' ? (packOpened ? 'Your cards' : 'Open your pack') : mode === 'tap' ? (opened ? 'Your rewards' : 'Open the pack') : 'Your haul'}</h2>
        </div>
         <button className="btn secondary" aria-label={backLabel} onClick={closeDialog} data-testid="button-close-crate-rewards"><ArrowLeft size={15} />Back</button>
      </header>
      {showAutoRevealControls && (showAutoRevealSetting
        ? <div className="cod-setting-row">
          <label className="cod-auto-reveal">
            <input type="checkbox" checked={skipFutureReveals} onChange={(event) => changeSkipPreference(event.target.checked)} data-testid="checkbox-auto-show-crate-cards" />
             <span>Automatically show all cards in future pack openings</span>
          </label>
          <button className="cod-setting-hide" type="button" onClick={() => setShowAutoRevealSetting(false)} aria-label="Hide Auto Reveals setting" aria-expanded="true" data-testid="button-hide-auto-reveals-setting">HIDE</button>
        </div>
        : <button className="cod-setting-collapsed" type="button" onClick={() => setShowAutoRevealSetting(true)} aria-label={`Show Auto Reveals setting. ${skipFutureReveals ? 'On' : 'Off'}`} aria-expanded="false" data-testid="button-show-auto-reveals-setting">
          <span>Auto Reveals</span><small>{skipFutureReveals ? 'On' : 'Off'}</small>
        </button>)}
      <p id="cod-note" className="cod-note">{mode === 'pack'
        ? fastRevealOnOpen
          ? 'Your saved cards reveal one at a time automatically. Tap any card to view it larger.'
          : 'Your saved cards reveal one at a time automatically. Reveal all now to skip the sequence; hold a card to view it larger.'
        : 'Rewards are fixed once generated. Cards reveal automatically in order.'}</p>

      {mode === 'tap' && current && <div className="cod-body">
        {total > 1 && <div className="cod-track" aria-hidden="true">{openings.map((o, i) => <span key={o.id} className={i < index ? 'done' : i === index ? 'on' : ''} />)}</div>}
        {!opened ? <div className="cod-stage">
          <div className="cod-stage-art" data-crate-family={art.kind === 'legacy' ? 'air-legacy' : art.family}>
          <button className={`cod-crate hits-${taps}${art.kind !== 'legacy' ? ' photo' : ''}`} key={`${index}`} onClick={tap} disabled={cracking} aria-busy={art.kind === 'loading' || cracking} data-autofocus data-testid="button-crate-tap" aria-label={cracking ? 'Opening crate' : `Tap crate, ${TAPS - taps} hit${TAPS - taps === 1 ? '' : 's'} left`}>
            {impact > 0 && <span className="cod-burst" key={impact} aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 45}deg` }} />)}</span>}
            <span className="cod-crate-wrap" key={`w${impact}`}><ClosedArt art={art} hits={taps} /></span>
          </button>
          {art.kind === 'error' && <div className="cod-art-error" role="alert" data-testid="crate-art-error">Crate artwork did not load, but you can still open your saved rewards with the built-in crate art. <button className="btn secondary" onClick={art.retry} data-testid="button-retry-crate-art"><RotateCcw size={14} /> Retry art</button></div>}
          </div>
          <div className="cod-pips" role="status" aria-live="polite">{Array.from({ length: TAPS }, (_, i) => <span key={i} className={i < taps ? 'hit' : ''} />)}<em>{cracking ? 'Opening...' : `${TAPS - taps} tap${TAPS - taps === 1 ? '' : 's'} to open${art.kind === 'loading' ? ' · art loading' : art.kind === 'error' ? ' · fallback art' : ''}`}</em></div>
        </div> : <div className="cod-reveal" role="status" aria-live="polite">
          <div className="cod-flash" aria-hidden="true" />
          {art.kind === 'ready'
            ? <OpenArt key={`o${index}`} src={art.open} family={art.family} mythic={revealedMythics > 0} />
            : <div className={`cod-open cod-open-fallback${revealedMythics > 0 ? ' mythic' : ''}`} role="img" aria-label="Opened crate using built-in artwork" data-testid="crate-art-open-fallback"><span className="cod-open-rays" aria-hidden="true" /><CrateSvg hits={TAPS} /></div>}
          {revealedMythics > 0 && <div className="cod-mcele" key={`m${index}-${revealedMythics}`} data-testid="crate-mythic-celebration" aria-hidden="true">
            <span className="cod-mstar" />
            {CONFETTI.map((c, i) => <i key={i} className={`s${c.s}`} style={{ ['--a' as string]: `${c.a}deg`, ['--d' as string]: `${c.d}px`, ['--h' as string]: c.h, animationDelay: `${c.t}ms` }} />)}
          </div>}
          {revealedMythics > 0 && <div className="cod-mbanner live" data-testid="text-mythic-reveal"><Sparkles size={16} /> {revealedMythics} Mythic{revealedMythics === 1 ? '' : 's'} revealed!</div>}
          <Bonuses food={current.food ?? 0} cells={current.fusion_cells ?? 0} coins={current.bonus_coins ?? 0} shields={current.coin_shield_awarded ? 1 : 0} />
          <BonusDropReceipts rewards={current.bonus_rewards ?? []} testId="text-crate-bonus-drops" />
          {current.variant && <VariantReceipt v={current.variant} testId="text-crate-variant" celebrate />}
          {!allCurrentCardsRevealed && <div className="cod-reveal-controls">
            <span>{revealedCards.size} of {current.cards.length} cards revealed</span>
            <button className="btn secondary" type="button" onClick={() => void revealAllCurrentCards()} disabled={revealingAllCurrent} data-testid="button-reveal-all-cards"><Eye size={16} /> {revealingAllCurrent ? 'Loading artwork…' : `Reveal all ${current.cards.length}`}</button>
          </div>}
          <div className="card-grid cod-cards">{current.cards.map((c, i) => {
            const cardKey = `${current.id}:${i}`;
            const artworkStatus = artworkStatuses[cardKey];
            return revealedCards.has(i)
              ? <RewardCardPreview key={`${c.id}-${i}`} item={c} showComplexAbilityFooter largePreview={<CrateRewardFace large item={c} imageUrl={artworkUrlsRef.current.get(cardKey)} artworkPreloaded eagerArtwork showProceduralArt={false} artFit="contain" showFinishStamp showFinishStampLabel={forcePackReveal} testId={`large-preview-crate-${current.id}-${i}`} />} className="reward-card-preview-trigger--stacked cod-card-front" testId={`button-card-preview-${i}`} onRevealAnimationEnd={() => signalFinishCardRevealed(cardKey, c)}>
                <RewardCard item={c} celebrate testId={`card-mythic-highlight-${i}`} newTestId={`text-crate-card-new-${i}`}>
                  <CrateRewardFace item={c} imageUrl={artworkUrlsRef.current.get(cardKey)} artworkPreloaded delay={i * 120} eagerArtwork showProceduralArt={false} showFinishStamp showFinishStampLabel={forcePackReveal} testId={`card-reveal-${i}`} particleRevealToken={`crate:${current.id}:${c.id}:${i}`} status={i === bonusIndex(current) ? `Bonus copy · ${c.name}` : !isNewCrateCard(c) ? `Copy ${c.copies} owned` : 'New to your collection'} />
                </RewardCard>
              </RewardCardPreview>
              : <div className="cod-face-down-slot" key={`face-down-${i}`}>
                <button className={`cod-face-down cod-r-${normalizeRarity(c.rarity)}`} type="button" onClick={() => void revealCard(i)} disabled={artworkStatus === 'loading'} aria-label={`Reveal card ${i + 1} of ${current.cards.length}`} data-art-loading={artworkStatus === 'loading' || undefined} data-testid={`button-reveal-card-${i}`}>
                  <span className="cod-card-back-pattern" aria-hidden="true" />
                  <span className="cod-card-back-logo">BEAST<br />FUSION</span>
                  <span className="cod-card-back-seal" aria-hidden="true">BF</span>
                  <span className="cod-card-back-caption">COLLECT · DISCOVER</span>
                  {artworkStatus && <span className="cod-card-art-status" role="status">{artworkStatus === 'loading' ? 'Loading artwork…' : 'Art failed · tap to retry'}</span>}
                </button>
                <span className="cod-face-down-hint">{artworkStatus === 'loading' ? 'Preparing card art' : artworkStatus === 'error' ? 'Tap to retry artwork' : 'Tap to reveal'}</span>
              </div>;
          })}</div>
          {bonusIndex(current) >= 0 && <div className="cod-bonus" data-testid="text-bonus-copy"><span className="cell"><Sparkles size={15} /> Bonus copy: {current.cards[bonusIndex(current)].name}</span></div>}
        </div>}
      </div>}

      {mode === 'pack' && packOpening && <div className="cod-body cod-pack-body" data-testid="panel-booster-pack-opening">
        <div className="cod-pack-stage">
          {!packOpened && <div className="cod-pack-progress"><span>{openings.length > 1 ? `${openings.length} packs · ${packCards.length} cards` : `${packCards.length} cards inside`}</span><span>{openings.length > 1 ? 'One tap opens all packs' : 'Tap once to open'}</span></div>}
          {!packOpened ? (
            <button className={`cod-booster-button${packOpeningAnimation ? ' is-opening' : ''}`} type="button" onClick={openPackBatch} disabled={packOpeningAnimation || packArtLoading} aria-busy={packOpeningAnimation || packArtLoading || undefined} aria-label={packOpeningAnimation ? 'Opening pack' : packArtLoading ? 'Loading pack art' : openings.length > 1 ? `Open all ${openings.length} packs together` : 'Open the pack'} data-testid="button-booster-pack-tap">
              {packImage
                ? <img src={packImage} alt="Sealed booster pack" draggable={false} />
                : <div className="cod-booster-art-loading" role="status">Loading pack art…</div>}
              <span>{packOpeningAnimation ? 'Opening pack…' : packArtLoading ? 'Loading pack art…' : openings.length > 1 ? `Open ${openings.length} packs` : 'Open your pack'}</span>
            </button>
          ) : (
            <>
              <div className="cod-pack-progress" role="status" aria-live="polite">
                <span>{revealedPackCount} of {packCards.length} cards revealed</span>
                <span>{allPackCardsRevealed ? 'All rewards ready' : 'Revealing one at a time'}</span>
              </div>
              {!allPackCardsRevealed && <div className="cod-reveal-controls cod-pack-reveal-controls">
                <span>{packCards.length - revealedPackCount} card{packCards.length - revealedPackCount === 1 ? '' : 's'} remaining</span>
                <button className="btn secondary" type="button" onClick={() => void revealAllPackCards()} data-testid="button-reveal-all-pack-cards"><Eye size={16} /> {packRevealingAll ? 'Reveal all now' : 'Reveal all'}</button>
              </div>}
              {packCards.some(({ card }) => isMythic(card)) && <div className="cod-mbanner live" data-testid="text-pack-mythic-reveal"><Sparkles size={16} /> {packCards.filter(({ card }) => isMythic(card)).length} Mythic{packCards.filter(({ card }) => isMythic(card)).length === 1 ? '' : 's'} in this haul</div>}
              <div className="card-grid cod-cards cod-pack-cards" aria-label="Pack reward cards">
                {packCards.map(({ opening, card, cardIndex, key }, cardPosition) => {
                  const revealed = summaryRevealedCards.has(key);
                  const artworkStatus = artworkStatuses[key];
                  return revealed
                    ? <RewardCardPreview key={key} item={card} showComplexAbilityFooter largePreview={<CrateRewardFace large item={card} imageUrl={artworkUrlsRef.current.get(key)} artworkPreloaded eagerArtwork showProceduralArt={false} artFit="contain" showFinishStamp showFinishStampLabel={forcePackReveal} testId={`large-preview-pack-${cardPosition}`} />} className="reward-card-preview-trigger--stacked cod-card-front" testId={`button-pack-card-preview-${cardPosition}`} onRevealAnimationEnd={() => signalFinishCardRevealed(key, card)}>
                      <RewardCard item={card} celebrate testId={`card-pack-highlight-${cardPosition}`} newTestId={`text-pack-card-new-${cardPosition}`}>
                        <CrateRewardFace item={card} imageUrl={artworkUrlsRef.current.get(key)} artworkPreloaded delay={0} eagerArtwork showProceduralArt={false} showFinishStamp showFinishStampLabel={forcePackReveal} testId={`card-pack-reveal-${cardPosition}`} particleRevealToken={`crate-pack:${opening.id}:${card.id}:${cardIndex}`} status={cardIndex === bonusIndex(opening) ? `Bonus copy · ${card.name}` : !isNewCrateCard(card) ? `Copy ${card.copies} owned` : 'New to your collection'} />
                      </RewardCard>
                    </RewardCardPreview>
                    : <div className="cod-face-down-slot" key={key}>
                      <div className={`cod-face-down cod-r-${normalizeRarity(card.rarity)}`} role="status" aria-label={`Card ${cardPosition + 1} of ${packCards.length} is revealing automatically`} data-art-loading={artworkStatus === 'loading' || undefined} data-testid={`pack-card-revealing-${cardPosition}`}>
                        <span className="cod-card-back-pattern" aria-hidden="true" />
                        <span className="cod-card-back-logo">BEAST<br />FUSION</span>
                        <span className="cod-card-back-seal" aria-hidden="true">BF</span>
                        <span className="cod-card-back-caption">COLLECT · DISCOVER</span>
                        {artworkStatus && <span className="cod-card-art-status">{artworkStatus === 'loading' ? 'Loading artwork…' : 'Artwork unavailable · card details will still appear'}</span>}
                      </div>
                      <span className="cod-face-down-hint">{artworkStatus === 'loading' ? 'Preparing card art' : 'Revealing automatically'}</span>
                    </div>;
                })}
              </div>
              {openings.map((opening, openingIndex) => <div className="cod-pack-receipts" key={opening.id}>
                {openings.length > 1 && <strong>{(opening.crate_key && names[opening.crate_key]) || opening.crate_name || 'Pack'} {openingIndex + 1}</strong>}
                <Bonuses food={opening.food ?? 0} cells={opening.fusion_cells ?? 0} coins={opening.bonus_coins ?? 0} shields={opening.coin_shield_awarded ? 1 : 0} />
                <BonusDropReceipts rewards={opening.bonus_rewards ?? []} testId={`text-pack-bonus-drops-${openingIndex}`} />
                {opening.variant && <VariantReceipt v={opening.variant} testId={`text-pack-variant-${openingIndex}`} celebrate />}
              </div>)}
            </>
          )}
        </div>
      </div>}

      {mode === 'summary' && <div className="cod-body cod-summary">
        {summaryAtTop && summaryOverview}
        {openings.map((o, oi) => <section key={o.id} className="cod-group" data-testid={`group-opening-${oi}`}>
          <div className="cod-group-head"><strong>{(o.crate_key && names[o.crate_key]) || o.crate_name || (o.crate_key === 'mythic_plus' ? 'Mythic+ Pack' : 'Pack')} {oi + 1}</strong>{o.cards.some(isMythic) && <em className="cod-mtag inline">Mythic</em>}<span>{o.reward_source === 'ranked' ? 'Free · Simple Mode' : o.reward_source === 'care_level' ? 'Free · Care Den' : o.reward_source === 'inbox' ? 'Free · Inbox' : `${o.cost} coins`} · +{o.food ?? 0} food · +{(o.account_xp ?? 0).toLocaleString()} Account XP{o.fusion_cells ? <> · <FusionCellIcon size={14} /> +{o.fusion_cells} Fusion Cell</> : null}{o.bonus_coins ? ` · +${o.bonus_coins} bonus coins` : ''}{o.coin_shield_awarded ? ' · +1 Coin Shield' : ''}{bonusIndex(o) >= 0 ? ` · Bonus copy: ${o.cards[bonusIndex(o)].name}` : ''}</span></div>
          {o.variant && <VariantReceipt v={o.variant} testId={`text-crate-variant-${oi}`} celebrate={false} />}
          <BonusDropReceipts rewards={o.bonus_rewards ?? []} testId={`text-crate-bonus-drops-${oi}`} />
            <div className="card-grid cod-cards">{o.cards.map((c, i) => {
              const summaryCardKey = `${o.id}:${i}`;
              const revealed = summaryRevealedCards.has(summaryCardKey);
              const artworkStatus = artworkStatuses[summaryCardKey];
              return <div key={`${c.id}-${i}`} className="cod-summary-card-slot"
                data-summary-card-key={summaryCardKey}
                data-testid={`summary-card-${oi}-${i}`}
                data-summary-revealed={revealed || undefined}>
                {revealed
                  ? <RewardCardPreview item={c} showComplexAbilityFooter largePreview={<CrateRewardFace large item={c} imageUrl={artworkUrlsRef.current.get(summaryCardKey)} artworkPreloaded eagerArtwork showProceduralArt={false} artFit="contain" showFinishStamp showFinishStampLabel={forcePackReveal} testId={`large-preview-summary-${o.id}-${i}`} />} className="reward-card-preview-trigger--stacked cod-summary-card-front" testId={`button-card-preview-${oi}-${i}`} onRevealAnimationEnd={() => signalFinishCardRevealed(summaryCardKey, c)}>
                    <RewardCard item={c} celebrate={false} testId={`card-mythic-highlight-${oi}-${i}`} newTestId={`text-crate-card-new-${oi}-${i}`}>
                      <CrateRewardFace item={c} imageUrl={artworkUrlsRef.current.get(summaryCardKey)} artworkPreloaded delay={0} eagerArtwork showProceduralArt={false} showFinishStamp showFinishStampLabel={forcePackReveal} testId={`card-reveal-${oi}-${i}`} particleRevealToken={`crate-summary:${o.id}:${c.id}:${i}`} status={i === bonusIndex(o) ? `Bonus copy · ${c.name}` : !isNewCrateCard(c) ? `Copy ${c.copies} owned` : 'New to your collection'} />
                    </RewardCard>
                  </RewardCardPreview>
                  : <div className="cod-face-down-slot cod-summary-card-back">
                    <div className={`cod-face-down cod-r-${normalizeRarity(c.rarity)}`} role="status" aria-label={`Card ${i + 1} of ${o.cards.length} is revealing automatically`} data-art-loading={artworkStatus === 'loading' || undefined}
                      data-testid={`summary-card-revealing-${oi}-${i}`}>
                      <span className="cod-card-back-pattern" aria-hidden="true" />
                      <span className="cod-card-back-logo">BEAST<br />FUSION</span>
                      <span className="cod-card-back-seal" aria-hidden="true">BF</span>
                      <span className="cod-card-back-caption">COLLECT · DISCOVER</span>
                      {artworkStatus && <span className="cod-card-art-status">{artworkStatus === 'loading' ? 'Loading artwork…' : 'Artwork unavailable · card details will still appear'}</span>}
                    </div>
                    <span className="cod-face-down-hint">{artworkStatus === 'loading' ? 'Preparing card art' : 'Revealing automatically'}</span>
                  </div>}
              </div>;
            })}</div>
        </section>)}
        {!summaryAtTop && summaryOverview}
        <button
          className="btn secondary cod-summary-position"
          type="button"
          onClick={() => {
            const next = !summaryAtTop;
            setSummaryAtTop(next);
            setCrateSummaryAtTopPreference(next);
          }}
          data-testid="button-crate-summary-position"
        >
          {summaryAtTop ? 'Move reward summary to bottom' : 'Move reward summary to top'}
        </button>
      </div>}

      <footer className={`cod-foot${mode === 'pack' ? ' cod-foot-pack' : ''}`}>
         {mode === 'tap' && <button className="btn secondary cod-skip-all" onClick={() => setMode('summary')} data-testid="button-skip-opening" title={total > 1 ? 'Skip each crate animation and reveal every saved card automatically.' : 'Skip this reveal and show your rewards.'}><FastForward size={17} /><span><strong>{total > 1 ? 'Skip ALL reveals' : 'Skip reveal'}</strong>{total > 1 && <small>All saved cards will reveal automatically in order.</small>}</span></button>}
        {mode === 'pack' && packOpened && allPackCardsRevealed && <button className="btn" onClick={() => { flushPendingFinishReveals(); setMode('summary'); }} data-autofocus data-testid="button-next-pack-card">
          Continue <ArrowRight size={15} />
        </button>}
         {mode === 'tap' && opened && <button className="btn" onClick={next} disabled={!allCurrentCardsRevealed} data-autofocus data-testid="button-next-crate">{index + 1 >= total ? (total > 1 ? 'See full haul' : 'See summary') : `Next crate (${index + 2}/${total})`} <ArrowRight size={15} /></button>}
         {mode === 'summary' && <><Link href="/collection" className="btn secondary" onClick={closeDialog} data-testid="link-reveal-collection">See collection</Link><button className="btn" onClick={closeDialog} data-autofocus data-testid="button-done-crate-rewards">Done</button></>}
      </footer>
    </div>
  </div>, document.body);
}

function VariantReceipt({ v, testId, celebrate }: { v: CrateVariantReward; testId: string; celebrate: boolean }) {
  return <div style={{ display: 'grid', gap: 12, justifyItems: 'start', minWidth: 0 }}>
    <div className={`cod-bonus cod-variant-receipt${celebrate ? ' animated' : ' static'}`} data-testid={testId}>
      <span className="cell"><Layers size={15} /> Variant: {v.parent_name} · {v.label}{v.already_owned ? ' · already owned, kept' : ' · new look unlocked'}</span>
      {CARD_SPARKLES.map((point, i) => <i key={i} aria-hidden="true" style={{ left: `${point.x}%`, top: `${point.y}%`, animationDelay: `${i * 170}ms` }} />)}
    </div>
    <VariantAwardPreview variant={v} testId={`${testId}-card-preview`} />
  </div>;
}

function Bonuses({ food, cells, coins, shields }: { food: number; cells: number; coins: number; shields: number }) {
  if (!food && !cells && !coins && !shields) return null;
  return <div className="cod-bonus">
    <span className="food" data-testid="text-crate-food"><Wheat size={15} /> +{food} food</span>
    {cells > 0 && <span className="cell" data-testid="text-crate-cell"><FusionCellIcon size={16} /> +{cells} Fusion Cell{cells === 1 ? '' : 's'}</span>}
    {coins > 0 && <span className="coins" data-testid="text-crate-bonus-coins"><Coins size={15} /> +{coins} bonus coins</span>}
    {shields > 0 && <span className="cell" data-testid="text-crate-bonus-shield"><Shield size={15} /> +{shields} Coin Shield</span>}
  </div>;
}

function BonusDropReceipts({ rewards, testId }: { rewards: BonusRewardReceipt[]; testId: string }) {
  if (!rewards.length) return null;
  const cosmeticKinds: CosmeticKind[] = ['border', 'sticker', 'name_color', 'name_outline', 'footer_color', 'particle'];
  const cosmeticParts = (reward: BonusRewardReceipt) => {
    if (reward.kind !== 'cosmetic' || reward.status !== 'granted' || reward.quantity < 1) return null;
    const separator = reward.key.indexOf(':');
    if (separator < 1) return null;
    const kind = reward.key.slice(0, separator);
    const styleKey = reward.key.slice(separator + 1);
    if (!styleKey || !cosmeticKinds.includes(kind as CosmeticKind)) return null;
    return { kind: kind as CosmeticKind, styleKey };
  };
  const resultText = (reward: BonusRewardReceipt) => {
    if (reward.quantity > 0) return `+${reward.quantity} ${reward.name}`;
    if (reward.status === 'already_owned') return `Already owned · ${reward.name}`;
    if (reward.status === 'copy_limit') return `Copy limit reached · ${reward.name}`;
    if (reward.status === 'no_active_pet') return `No active pet · ${reward.name} not granted`;
    if (reward.status === 'not_allowed') return `Not eligible in this crate · ${reward.name}`;
    return `Unavailable · ${reward.name}`;
  };
  return <div className="cod-custom-rewards" role="status" data-testid={testId}>
    <strong>{rewards.some(reward => reward.kind === 'cosmetic' && reward.status === 'granted' && reward.quantity > 0) ? 'Cosmetic reward' : 'Bonus item drops'}</strong>
    {rewards.map((reward, index) => {
      const cosmetic = cosmeticParts(reward);
      return cosmetic
        ? <div key={`${reward.kind}:${reward.key}:${index}`} className="cod-cosmetic-award" data-testid="crate-cosmetic-award">
          <CosmeticSwatch kind={cosmetic.kind} styleKey={cosmetic.styleKey} label={reward.name} />
          <span className="cod-cosmetic-award-copy">
            <small>Cosmetic earned · {KIND_LABEL[cosmetic.kind]}</small>
            <strong>{reward.name}</strong>
            <em>Added to your collection{reward.quantity > 1 ? ` · ×${reward.quantity}` : ''}</em>
          </span>
        </div>
        : <span key={`${reward.kind}:${reward.key}:${index}`} className={reward.quantity > 0 ? 'granted' : 'not-granted'}>{/fusion cells?/i.test(reward.name) && <FusionCellIcon size={14} />} {resultText(reward)}</span>;
    })}
  </div>;
}

function CrateSvg({ hits }: { hits: number }) {
  return <svg viewBox="0 0 200 180" className="cod-svg" aria-hidden="true">
    <ellipse cx="100" cy="166" rx="78" ry="9" fill="#1d3a2c" opacity=".25" />
    <path d="M18 64c10-30 34-40 50-30-4-16 22-28 34-10 12-18 42-10 40 10 20-8 44 6 40 30z" fill="#3f8a54" />
    <path d="M30 60c8-14 22-18 34-12M120 48c10-8 26-6 34 4" stroke="#2a6a3f" strokeWidth="4" fill="none" strokeLinecap="round" />
    <rect x="26" y="56" width="148" height="104" rx="10" fill="#c98a43" />
    <g fill="#b2742f">{[0, 1, 2, 3].map((i) => <rect key={i} x="26" y={60 + i * 25} width="148" height="3" />)}</g>
    <rect x="26" y="56" width="148" height="104" rx="10" fill="none" stroke="#6b3f17" strokeWidth="5" />
    <path d="M34 64l132 88M166 64L34 152" stroke="#8a5320" strokeWidth="11" strokeLinecap="round" />
    <rect x="72" y="88" width="56" height="40" rx="8" fill="#f3e3b5" stroke="#6b3f17" strokeWidth="3" />
    <path d="M86 116c2-10 8-14 14-14s12 4 14 14M92 101a3 3 0 1 0 0.1 0M108 101a3 3 0 1 0 0.1 0" stroke="#2c5a40" strokeWidth="3" fill="#2c5a40" strokeLinecap="round" />
    <path d="M150 50c6 4 10 12 8 22" stroke="#5aa86a" strokeWidth="5" fill="none" strokeLinecap="round" />
    <circle cx="160" cy="76" r="5" fill="#f2b33d" />
    {hits >= 1 && <path className="crack" d="M60 58l8 18-10 12 12 16" stroke="#3a1f08" strokeWidth="3.5" fill="none" strokeLinejoin="round" />}
    {hits >= 2 && <path className="crack" d="M150 158l-10-22 12-14-8-20 10-12" stroke="#3a1f08" strokeWidth="3.5" fill="none" strokeLinejoin="round" />}
    {hits >= 2 && <path className="glow" d="M60 58l8 18-10 12 12 16" stroke="#f6d36a" strokeWidth="1.5" fill="none" />}
  </svg>;
}

function ClosedArt({ art, hits }: { art: CrateArtState; hits: number }) {
  if (art.kind === 'ready') return <span className={`cod-photo fam-${art.family}`}><img src={art.closed} alt="" draggable={false} data-testid="crate-art-closed" data-crate-family={art.family} /><span className={`cod-photo-crack lv-${hits}`} aria-hidden="true" /></span>;
  return <CrateSvg hits={hits} />;
}

function OpenArt({ src, family, mythic }: { src: string; family: string; mythic: boolean }) {
  return <div className={`cod-open fam-${family}${mythic ? ' mythic' : ''}`}>
    <span className="cod-open-rays" aria-hidden="true" />
    <span className="cod-photo open"><img src={src} alt="Opened crate" draggable={false} data-testid="crate-art-open" data-crate-family={family} /></span>
  </div>;
}
