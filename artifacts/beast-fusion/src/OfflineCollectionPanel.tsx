import { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type {
  OfflineCollectionCard,
  OfflineDataProvider,
  OfflineDeck,
  OfflineInventoryItem,
  OfflinePackOpeningReceipt,
  OfflinePackPurchaseReceipt,
  OfflinePetCompanion,
  OfflinePetTrainingStat,
} from './lib/data-providers/contracts';
import type { BfaGradeCardSnapshot } from './components/bfa-grade-seal';
import type {
  OfflineExplorationTier,
  OfflinePetExploration,
} from './lib/offline-care-exploration';
import type { OfflineSaveSlot } from './lib/data-providers/contracts';
import {
  offlineCareHasActiveExploration,
  selectOfflineActivePet,
  type OfflineCareAccountState,
} from './lib/offline-care-state';
import { careFeedPreview, type CareFeedQuantity } from './lib/care-feed-xp';
import {
  offlinePetLevelsReady,
  offlinePetTrainingSummary,
  offlinePetXpRequiredForNextLevel,
  petPillCostForLevels,
  petPillMaxLevelsAffordable,
} from './lib/offline-pet-progression';
import { resolveOfflinePetCareTick } from './lib/offline-care-feeding';
import { OFFLINE_EXPLORATION_CHOICES, offlineExplorationChoice } from './lib/offline-care-exploration';
import { ProceduralArt } from './components/card-traits';
import {
  OFFLINE_PACK_BY_KEY,
  offlineGradedCardPackTarget,
} from './lib/data-providers/offline-pack-opening';
import { OFFLINE_PACK_SHOP_OFFERS, quoteOfflinePackPurchase } from './lib/data-providers/offline-pack-shop';
import { OfflineBfaGradeSeal } from './components/offline-bfa-grade-seal';
import { OfflineFusionPanel } from './OfflineFusionPanel';
import { OfflineDeckEditor } from './OfflineDeckEditor';
import { OfflineArenaPanel } from './OfflineArenaPanel';
import { OfflineCardGradingPanel } from './OfflineCardGradingPanel';

type Props = {
  provider: OfflineDataProvider;
  slot: OfflineSaveSlot;
  revision: number;
  onAccountProgressChanged: () => void;
};

type LocalCardImage = { cardId: string; source: string };
type PendingOfflinePackOpen = { packKey: string; requestId: string };
type PendingOfflinePackPurchase = { packKey: string; quantity: number; requestId: string };
const FEED_OPTIONS: CareFeedQuantity[] = [1, 5, 10, 20, 'max'];
const PET_TRAINING_STATS: OfflinePetTrainingStat[] = [
  'strength',
  'luck',
  'beauty',
  'speed',
  'endurance',
];
const CLEAN_COOLDOWN_MS = 60 * 60 * 1000;

function cleanCooldownRemaining(pet: OfflinePetCompanion | undefined, nowMs: number): number {
  if (!pet || pet.data.last_clean_at == null) return 0;
  if (typeof pet.data.last_clean_at !== 'string') return Number.POSITIVE_INFINITY;
  const cleanedAt = Date.parse(pet.data.last_clean_at);
  return Number.isFinite(cleanedAt)
    ? Math.max(0, cleanedAt + CLEAN_COOLDOWN_MS - nowMs)
    : Number.POSITIVE_INFINITY;
}

function cleanCooldownLabel(remainingMs: number): string {
  if (!Number.isFinite(remainingMs)) return 'Cleaning timer unavailable';
  if (remainingMs <= 0) return 'Cleaning ready';
  const minutes = Math.ceil(remainingMs / 60_000);
  return `Clean in ${minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`}`;
}

function explorationTimeLabel(remainingMs: number): string {
  if (remainingMs <= 0) return 'Ready to return';
  if (!Number.isFinite(remainingMs)) return 'Trip timer unavailable';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return hours > 0
    ? `Returns in ${hours}h ${minutes}m`
    : minutes > 0
      ? `Returns in ${minutes}m ${seconds}s`
      : `Returns in ${seconds}s`;
}

function recordText(card: Record<string, unknown>, key: string): string {
  const value = card[key];
  return typeof value === 'string' ? value : '';
}

function cardImageReference(card: Record<string, unknown>): string {
  const shared = recordText(card, 'shared_image_path');
  return shared || recordText(card, 'image_path');
}

function isSafeOfflinePath(path: string): boolean {
  return path.startsWith('offline-assets/')
    && path.split('/').every((segment) => segment && segment !== '.' && segment !== '..');
}

async function resolveLocalImage(path: string): Promise<string | null> {
  if (!isSafeOfflinePath(path)) return null;
  const file = await Filesystem.getUri({ path, directory: Directory.Data });
  return Capacitor.convertFileSrc(file.uri);
}

function inventoryName(item: OfflineInventoryItem): string {
  const data = item.data;
  if (item.item_id === 'food') return 'Food';
  if (item.item_id === 'coin_shields') return 'Coin Shields';
  if (data.kind === 'crate' || item.item_id.startsWith('crate:')) {
    const key = typeof data.crate_key === 'string'
      ? data.crate_key
      : item.item_id.startsWith('crate:') ? item.item_id.slice('crate:'.length) : '';
    if (key === 'graded_card') return 'Graded Card Pack';
    const supported = OFFLINE_PACK_BY_KEY.get(key);
    if (supported) return supported.name;
    if (typeof data.name === 'string') return data.name.replace(/\bcrate\b/gi, 'Pack');
    return `${key.replaceAll('_', ' ')} pack`;
  }
  if (typeof data.name === 'string') return data.name;
  if (data.kind === 'graded_card_pack' && typeof data.grade_target === 'number') {
    return `Grade ${data.grade_target} Pack`;
  }
  if (data.kind === 'ranked_item' && typeof data.item === 'string') return data.item.replaceAll('_', ' ');
  if (data.kind === 'treasure_favorite') return `Treasure favorite ${String(data.slot ?? '')}`;
  return item.item_id.replaceAll('_', ' ');
}

function inventoryPackKey(item: OfflineInventoryItem): string | null {
  if (item.data.kind === 'graded_card_pack' && Number.isSafeInteger(item.data.grade_target)) {
    const gradeTarget = Number(item.data.grade_target);
    if (gradeTarget >= 1 && gradeTarget <= 10) return `graded_card_pack:${gradeTarget}`;
  }
  if (/^graded_card_pack:(10|[1-9])$/.test(item.item_id)) return item.item_id;
  if (typeof item.data.crate_key === 'string' && item.data.crate_key) {
    return item.data.crate_key;
  }
  return item.item_id.startsWith('crate:')
    ? item.item_id.slice('crate:'.length)
    : null;
}

function gradeCardSnapshot(card: Record<string, unknown>): BfaGradeCardSnapshot {
  return {
    name: recordText(card, 'shared_name') || recordText(card, 'name') || 'Animal card',
    species: recordText(card, 'species') || null,
    art_seed: typeof card.art_seed === 'number' ? card.art_seed : null,
    element: recordText(card, 'element') || null,
    secondary_element: recordText(card, 'secondary_element') || null,
    crop_x: typeof card.crop_x === 'number' ? card.crop_x : null,
    crop_y: typeof card.crop_y === 'number' ? card.crop_y : null,
    image_path: recordText(card, 'image_path') || null,
    shared_image_path: recordText(card, 'shared_image_path') || null,
    is_golden: card.is_golden === true,
    is_monochrome: card.is_monochrome === true,
  };
}

function isPendingOfflinePackOpen(value: unknown): value is PendingOfflinePackOpen {
  return !!value
    && typeof value === 'object'
    && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).packKey === 'string'
    && typeof (value as Record<string, unknown>).requestId === 'string';
}

function isPendingOfflinePackPurchase(value: unknown): value is PendingOfflinePackPurchase {
  return !!value
    && typeof value === 'object'
    && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).packKey === 'string'
    && Number.isSafeInteger((value as Record<string, unknown>).quantity)
    && typeof (value as Record<string, unknown>).requestId === 'string';
}

function rarityClass(rarity: string): string {
  const normalized = rarity.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return normalized ? `offline-rarity-${normalized}` : 'offline-rarity-default';
}

function petProgressLabel(pet: OfflinePetCompanion | undefined): string | null {
  if (!pet) return null;
  const level = pet.data.level;
  const xp = pet.data.xp;
  if (!Number.isSafeInteger(level) || (level as number) < 1) return 'Companion';
  const levelValue = level as number;
  let needed: number;
  try {
    needed = offlinePetXpRequiredForNextLevel(levelValue);
  } catch {
    return `Pet · Level ${levelValue} · XP requirement unavailable`;
  }
  const xpValue = Number.isSafeInteger(xp) && (xp as number) >= 0 ? xp as number : null;
  const xpLabel = xpValue === null
    ? 'XP saved'
    : `${xpValue.toLocaleString()}/${needed.toLocaleString()} XP`;
  const readyLabel = xpValue !== null && xpValue >= needed ? ' · Level reward ready' : '';
  return `Pet · Level ${levelValue} · ${xpLabel}${readyLabel}`;
}

export function OfflineCollectionPanel({ provider, slot, revision, onAccountProgressChanged }: Props) {
  const [cards, setCards] = useState<OfflineCollectionCard[]>([]);
  const [inventory, setInventory] = useState<OfflineInventoryItem[]>([]);
  const [coinBalance, setCoinBalance] = useState(0);
  const [decks, setDecks] = useState<OfflineDeck[]>([]);
  const [pets, setPets] = useState<OfflinePetCompanion[]>([]);
  const [careState, setCareState] = useState<OfflineCareAccountState | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(60);
  const [selected, setSelected] = useState<OfflineCollectionCard | null>(null);
  const [selectedPackGrade, setSelectedPackGrade] = useState<{ cardId: string; grade: number } | null>(null);
  const [openedPack, setOpenedPack] = useState<OfflinePackOpeningReceipt | null>(null);
  const [pendingPackPurchase, setPendingPackPurchase] = useState<PendingOfflinePackPurchase | null>(null);
  const [packPurchaseStatus, setPackPurchaseStatus] = useState('');
  const [buyingPackKey, setBuyingPackKey] = useState<string | null>(null);
  const [revealedPackCards, setRevealedPackCards] = useState<number[]>([]);
  const [pendingPackOpen, setPendingPackOpen] = useState<PendingOfflinePackOpen | null>(null);
  const [openingPackKey, setOpeningPackKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [imageFailed, setImageFailed] = useState<Record<string, boolean>>({});
  const [petActionStatus, setPetActionStatus] = useState('');
  const [petProgressAction, setPetProgressAction] = useState<'claim' | 'pills' | 'training' | null>(null);
  const [petPillAmount, setPetPillAmount] = useState('1');
  const [savingPetId, setSavingPetId] = useState<string | null>(null);
  const [feedingPet, setFeedingPet] = useState(false);
  const [cleaningPet, setCleaningPet] = useState(false);
  const [exploringPet, setExploringPet] = useState(false);
  const [explorationTier, setExplorationTier] = useState<OfflineExplorationTier>('short');
  const [clockMs, setClockMs] = useState(() => Date.now());
  const petSaveInFlight = useRef(false);
  const feedInFlight = useRef(false);
  const cleanInFlight = useRef(false);
  const explorationInFlight = useRef(false);
  const petProgressInFlight = useRef(false);
  const packOpenInFlight = useRef(false);
  const packPurchaseInFlight = useRef(false);
  const activeSlotId = useRef(slot.id);

  const finishPackOpening = async (
    slotId: string,
    pending: PendingOfflinePackOpen,
  ) => {
    if (packOpenInFlight.current) return;
    packOpenInFlight.current = true;
    setOpeningPackKey(pending.packKey);
    setError('');
    try {
      const receipt = await provider.openInventoryPack({
        slotId,
        packKey: pending.packKey,
        requestId: pending.requestId,
      });
      await provider.saveGameState<PendingOfflinePackOpen | null>(
        slotId,
        'offline-pack-opening-pending',
        1,
        null,
        'automatic',
      );
      const [savedCards, savedInventory] = await Promise.all([
        provider.listCollectionCards(slotId),
        provider.listInventory(slotId),
      ]);
      if (activeSlotId.current !== slotId) return;
      setCards(savedCards);
      setInventory(savedInventory);
      setOpenedPack(receipt);
      setRevealedPackCards([]);
      setPendingPackOpen(null);
    } catch (cause) {
      if (activeSlotId.current === slotId) {
        setPendingPackOpen(pending);
        setError(cause instanceof Error
          ? cause.message
          : 'The pack opening could not be saved. Retry to safely resume it.');
      }
    } finally {
      packOpenInFlight.current = false;
      if (activeSlotId.current === slotId) setOpeningPackKey(null);
    }
  };

  const finishPackPurchase = async (slotId: string, pending: PendingOfflinePackPurchase) => {
    if (packPurchaseInFlight.current) return;
    packPurchaseInFlight.current = true;
    setBuyingPackKey(`${pending.packKey}:${pending.quantity}`);
    setError('');
    setPackPurchaseStatus('');
    try {
      const receipt: OfflinePackPurchaseReceipt = await provider.purchaseOfflinePack({
        slotId,
        packKey: pending.packKey,
        quantity: pending.quantity,
        requestId: pending.requestId,
      });
      await provider.saveGameState<PendingOfflinePackPurchase | null>(
        slotId,
        'offline-pack-purchase-pending',
        1,
        null,
        'automatic',
      );
      const [savedInventory, balance] = await Promise.all([
        provider.listInventory(slotId),
        provider.getWalletBalance(slotId, 'coins'),
      ]);
      if (activeSlotId.current !== slotId) return;
      setInventory(savedInventory);
      setCoinBalance(balance);
      setPendingPackPurchase(null);
      setPackPurchaseStatus(
        `${receipt.receivedQuantity} sealed ${receipt.packName}${receipt.receivedQuantity === 1 ? '' : 's'} added. `
        + `${receipt.coinsSpent.toLocaleString()} coins spent; ${receipt.balance.toLocaleString()} remain.`,
      );
    } catch (cause) {
      if (activeSlotId.current === slotId) {
        setPendingPackPurchase(pending);
        setError(cause instanceof Error
          ? cause.message
          : 'The local pack purchase could not be confirmed. Resume it to safely check the receipt.');
      }
    } finally {
      packPurchaseInFlight.current = false;
      if (activeSlotId.current === slotId) setBuyingPackKey(null);
    }
  };

  const startPackPurchase = async (packKey: string, quantity: number) => {
    if (packPurchaseInFlight.current || loading) return;
    if (pendingPackPurchase) {
      await finishPackPurchase(slot.id, pendingPackPurchase);
      return;
    }
    const pending = { packKey, quantity, requestId: globalThis.crypto.randomUUID() };
    try {
      await provider.saveGameState(
        slot.id,
        'offline-pack-purchase-pending',
        1,
        pending,
        'automatic',
      );
      setPendingPackPurchase(pending);
      await finishPackPurchase(slot.id, pending);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The local pack purchase could not be started.');
    }
  };

  const startPackOpening = async (packKey: string) => {
    if (packOpenInFlight.current || loading) return;
    if (pendingPackOpen) {
      await finishPackOpening(slot.id, pendingPackOpen);
      return;
    }
    const pending = { packKey, requestId: globalThis.crypto.randomUUID() };
    try {
      await provider.saveGameState(
        slot.id,
        'offline-pack-opening-pending',
        1,
        pending,
        'automatic',
      );
      setPendingPackOpen(pending);
      await finishPackOpening(slot.id, pending);
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : 'The pack opening could not be started.');
    }
  };

  useEffect(() => {
    activeSlotId.current = slot.id;
    setSavingPetId(null);
    setPetActionStatus('');
    setPetProgressAction(null);
    setOpenedPack(null);
    setPendingPackPurchase(null);
    setPackPurchaseStatus('');
    setRevealedPackCards([]);
    setPendingPackOpen(null);
    setOpeningPackKey(null);
  }, [slot.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    setCards([]);
    setInventory([]);
    setCoinBalance(0);
    setDecks([]);
    setPets([]);
    setCareState(null);
    setImages({});
    setImageFailed({});
    setSelected(null);
    setSelectedPackGrade(null);
    setOpenedPack(null);
    setRevealedPackCards([]);
    setPendingPackOpen(null);
    setPendingPackPurchase(null);
    setPackPurchaseStatus('');
    setBuyingPackKey(null);
    setOpeningPackKey(null);
    setSearch('');
    setVisibleCount(60);
    void Promise.all([
      provider.listCollectionCards(slot.id),
      provider.listInventory(slot.id),
      provider.listDecks(slot.id),
      provider.listPets(slot.id),
      provider.loadGameState<OfflineCareAccountState>(slot.id, 'care-account-state'),
      provider.getWalletBalance(slot.id, 'coins'),
      provider.loadGameState<PendingOfflinePackOpen | null>(slot.id, 'offline-pack-opening-pending'),
      provider.loadGameState<PendingOfflinePackPurchase | null>(slot.id, 'offline-pack-purchase-pending'),
    ]).then(([savedCards, savedInventory, savedDecks, savedPets, savedCareState, savedCoins, pendingPack, pendingPurchase]) => {
      if (!live) return;
      setCards(savedCards);
      setInventory(savedInventory);
      setDecks(savedDecks);
      setPets(savedPets);
      setCareState(savedCareState);
      setCoinBalance(savedCoins);
      if (isPendingOfflinePackOpen(pendingPack)) {
        setPendingPackOpen(pendingPack);
        void finishPackOpening(slot.id, pendingPack);
      }
      if (isPendingOfflinePackPurchase(pendingPurchase)) {
        setPendingPackPurchase(pendingPurchase);
        void finishPackPurchase(slot.id, pendingPurchase);
      }
    }).catch((cause: unknown) => {
      if (!live) return;
      setError(cause instanceof Error ? cause.message : 'Local collection data could not be opened.');
    }).finally(() => {
      if (live) setLoading(false);
    });
    return () => { live = false; };
  }, [provider, slot.id, revision]);

  useEffect(() => {
    if (!selected) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelected(null);
        setSelectedPackGrade(null);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selected]);

  const filteredCards = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return cards;
    return cards.filter((entry) => {
      const card = entry.card;
      return [
        recordText(card, 'name'),
        recordText(card, 'shared_name'),
        recordText(card, 'rarity'),
        recordText(card, 'element'),
        recordText(card, 'category'),
      ].some((value) => value.toLowerCase().includes(query));
    });
  }, [cards, search]);
  const visibleCards = useMemo(
    () => filteredCards.slice(0, visibleCount),
    [filteredCards, visibleCount],
  );
  const cardById = useMemo(
    () => new Map(cards.map((entry) => [entry.card_id, entry])),
    [cards],
  );
  const petByCardId = useMemo(
    () => new Map(pets.map((pet) => [pet.pet_id, pet])),
    [pets],
  );
  const activePetId = typeof careState?.card_id === 'string' ? careState.card_id : null;
  const activePet = activePetId ? petByCardId.get(activePetId) : undefined;
  const legacyActiveExploration = offlineCareHasActiveExploration(careState);
  const activePetExploration = activePet?.data.exploration
    && typeof activePet.data.exploration === 'object'
    && !Array.isArray(activePet.data.exploration)
    ? activePet.data.exploration as OfflinePetExploration
    : null;
  const activeExploration = legacyActiveExploration || activePetExploration !== null;
  const activePetCard = activePetId ? cardById.get(activePetId)?.card : undefined;
  const activePetProgressData = (() => {
    if (!activePet) return null;
    try {
      return resolveOfflinePetCareTick(
        activePet.data,
        activePet.updated_at,
        new Date(clockMs).toISOString(),
      ).petData;
    } catch {
      return activePet.data;
    }
  })();
  const foodBalance = inventory.find((item) => item.item_id === 'food')?.quantity ?? 0;
  const activePetHunger = activePet && Number.isFinite(Number(activePet.data.hunger))
    ? Math.max(0, Math.min(100, Number(activePet.data.hunger)))
    : 100;
  const cleanRemainingMs = cleanCooldownRemaining(activePet, clockMs);
  const explorationEndMs = activePetExploration ? Date.parse(activePetExploration.endsAt) : null;
  const explorationRemainingMs = explorationEndMs === null
    ? 0
    : Number.isFinite(explorationEndMs) ? explorationEndMs - clockMs : Number.POSITIVE_INFINITY;
  const explorationRequiredTaps = activePetExploration
    ? Number(activePetExploration.requiredTaps ?? activePetExploration.minutes * 20)
    : 0;
  const explorationTaps = activePetExploration ? Number(activePetExploration.taps ?? 0) : 0;
  const explorationTapsRemaining = activePetExploration
    && Number.isSafeInteger(explorationRequiredTaps)
    && Number.isSafeInteger(explorationTaps)
    && explorationRequiredTaps >= 0
    && explorationTaps >= 0
    ? Math.max(0, explorationRequiredTaps - explorationTaps)
    : Number.POSITIVE_INFINITY;
  const explorationReturnReady = explorationRemainingMs <= 0 || explorationTapsRemaining === 0;
  const activePetLevel = activePet && Number.isSafeInteger(activePet.data.level)
    ? activePet.data.level as number
    : 1;
  const activePetXp = activePet && Number.isSafeInteger(activePet.data.xp)
    ? Number(activePetProgressData?.xp ?? activePet.data.xp)
    : 0;
  const activePetReadyLevels = (() => {
    try {
      return activePetProgressData ? offlinePetLevelsReady(activePetProgressData) : 0;
    } catch {
      return 0;
    }
  })();
  const activePetRequiredXp = (() => {
    try {
      return activePet ? offlinePetXpRequiredForNextLevel(activePetLevel) : null;
    } catch {
      return null;
    }
  })();
  const activePetTraining = (() => {
    try {
      return activePetProgressData ? offlinePetTrainingSummary(activePetProgressData) : null;
    } catch {
      return null;
    }
  })();
  const petPillBalance = inventory.find((item) => item.item_id === 'pet_pills')?.quantity ?? 0;
  const maxPetPillLevels = petPillMaxLevelsAffordable(activePetLevel, petPillBalance);
  const petPillQuantity = Number(petPillAmount);
  const petPillsRequired = Number.isSafeInteger(petPillQuantity) && petPillQuantity > 0
    ? petPillCostForLevels(activePetLevel, petPillQuantity)
    : Number.POSITIVE_INFINITY;
  const canUsePetPills = !!activePet
    && Number.isSafeInteger(petPillQuantity)
    && petPillQuantity >= 1
    && petPillQuantity <= maxPetPillLevels
    && petPillsRequired <= petPillBalance;
  const safeExplorationTier = OFFLINE_EXPLORATION_CHOICES.some(
    (choice) => choice.tier === explorationTier && activePetLevel >= choice.unlockLevel,
  ) ? explorationTier : 'short';
  const activePetInjuryRemainingMs = activePet?.data.injured_until
    ? Date.parse(String(activePet.data.injured_until)) - clockMs
    : 0;
  const activePetName = activePetCard
    ? recordText(activePetCard, 'shared_name') || recordText(activePetCard, 'name') || 'Pet'
    : 'Pet';

  const chooseActivePet = async (petId: string) => {
    if (petSaveInFlight.current || feedInFlight.current || cleanInFlight.current || explorationInFlight.current) return;
    petSaveInFlight.current = true;
    setSavingPetId(petId);
    setPetActionStatus('');
    setError('');
    try {
      const latest = await provider.loadGameState<OfflineCareAccountState>(slot.id, 'care-account-state');
      const nextState = selectOfflineActivePet(latest, petId, pets.map((pet) => pet.pet_id));
      if (nextState !== latest) {
        await provider.saveGameState(slot.id, 'care-account-state', 1, nextState, 'automatic');
      }
      if (activeSlotId.current === slot.id) {
        setCareState(nextState);
        setPetActionStatus('Active companion saved to this local save.');
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'The active companion could not be saved locally.');
      }
    } finally {
      petSaveInFlight.current = false;
      if (activeSlotId.current === slot.id) setSavingPetId(null);
    }
  };

  const feedActivePet = async (choice: CareFeedQuantity) => {
    if (!activePetId || activeExploration || petSaveInFlight.current || feedInFlight.current || cleanInFlight.current || explorationInFlight.current) return;
    const quantity = careFeedPreview(choice, foodBalance).quantity;
    if (quantity < 1 || quantity > foodBalance) return;
    feedInFlight.current = true;
    setFeedingPet(true);
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.feedPet({
        slotId: slot.id,
        petId: activePetId,
        quantity,
        requestId: globalThis.crypto.randomUUID(),
      });
      if (activeSlotId.current === slot.id) {
        setPets((current) => current.map((pet) => pet.pet_id === receipt.pet.pet_id ? receipt.pet : pet));
        setInventory((current) => {
          if (receipt.foodRemaining === 0) {
            return current.filter((item) => item.item_id !== 'food');
          }
          const food = current.find((item) => item.item_id === 'food');
          if (!food) {
            return [...current, {
              item_id: 'food',
              quantity: receipt.foodRemaining,
              data: {},
              updated_at: receipt.pet.updated_at,
            }];
          }
          return current.map((item) => item.item_id === 'food'
            ? { ...item, quantity: receipt.foodRemaining, updated_at: receipt.pet.updated_at }
            : item);
        });
        setPetActionStatus(
          `Used ${receipt.foodConsumed} food. +${receipt.feedXp} feed XP`
          + (receipt.passiveXp > 0 ? ` and +${receipt.passiveXp} passive XP` : '')
          + ` · Hunger ${String(receipt.pet.data.hunger)}/100.`,
        );
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'The local feeding could not be saved.');
      }
    } finally {
      feedInFlight.current = false;
      if (activeSlotId.current === slot.id) setFeedingPet(false);
    }
  };

  const cleanActivePet = async () => {
    if (
      !activePetId
      || activeExploration
      || cleanRemainingMs > 0
      || petSaveInFlight.current
      || feedInFlight.current
      || cleanInFlight.current
      || explorationInFlight.current
    ) return;
    cleanInFlight.current = true;
    setCleaningPet(true);
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.cleanPet({
        slotId: slot.id,
        petId: activePetId,
        requestId: globalThis.crypto.randomUUID(),
      });
      if (activeSlotId.current === slot.id) {
        setPets((current) => current.map((pet) => pet.pet_id === receipt.pet.pet_id ? receipt.pet : pet));
        setCoinBalance((current) => current + receipt.coins);
        if (receipt.fusionCells > 0) {
          setInventory((current) => {
            const cells = current.find((item) => item.item_id === 'fusion_cells');
            if (!cells) {
              return [...current, {
                item_id: 'fusion_cells',
                quantity: receipt.fusionCells,
                data: {},
                updated_at: receipt.pet.updated_at,
              }];
            }
            return current.map((item) => item.item_id === 'fusion_cells'
              ? { ...item, quantity: item.quantity + receipt.fusionCells, updated_at: receipt.pet.updated_at }
              : item);
          });
        }
        setClockMs(Date.now());
        const bonus = receipt.rewardKind === 'coins'
          ? `Bonus: +${receipt.coins} coins.`
          : receipt.rewardKind === 'fusion_cell'
            ? `Bonus: +${receipt.fusionCells} Fusion Cells.`
            : 'Bonus: extra XP.';
        setPetActionStatus(
          `Cleaned. +${receipt.accountXp} account XP, +${receipt.petXp} Pet XP. ${bonus}`
          + (receipt.passiveXp > 0 ? ` +${receipt.passiveXp} passive Pet XP.` : ''),
        );
        onAccountProgressChanged();
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'The local cleaning could not be saved.');
      }
    } finally {
      cleanInFlight.current = false;
      if (activeSlotId.current === slot.id) setCleaningPet(false);
    }
  };

  const refreshPetProgressState = async () => {
    const [savedPets, savedInventory, savedCards, savedCoins] = await Promise.all([
      provider.listPets(slot.id),
      provider.listInventory(slot.id),
      provider.listCollectionCards(slot.id),
      provider.getWalletBalance(slot.id, 'coins'),
    ]);
    if (activeSlotId.current !== slot.id) return;
    setPets(savedPets);
    setInventory(savedInventory);
    setCards(savedCards);
    setCoinBalance(savedCoins);
    onAccountProgressChanged();
  };

  const claimActivePetLevels = async (claimAll: boolean) => {
    if (!activePetId || petProgressInFlight.current) return;
    petProgressInFlight.current = true;
    setPetProgressAction('claim');
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.claimPetLevels(
        slot.id,
        activePetId,
        claimAll,
        globalThis.crypto.randomUUID(),
      );
      await refreshPetProgressState();
      const rewards = receipt.rewards.map((reward) => `Level ${reward.level}: ${reward.name}`).join(' · ');
      setPetActionStatus(
        `Claimed ${receipt.levelsClaimed} pet level${receipt.levelsClaimed === 1 ? '' : 's'}.`
        + (rewards ? ` ${rewards}.` : '')
        + (receipt.moreLevelsReady ? ' More level rewards are ready; claim again.' : ''),
      );
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'Pet level rewards could not be saved locally.');
      }
    } finally {
      petProgressInFlight.current = false;
      if (activeSlotId.current === slot.id) setPetProgressAction(null);
    }
  };

  const useActivePetPills = async () => {
    if (!activePetId || !canUsePetPills || petProgressInFlight.current) return;
    const accepted = window.confirm(
      `Use ${petPillsRequired.toLocaleString()} Pet Pill${petPillsRequired === 1 ? '' : 's'} for ${petPillQuantity.toLocaleString()} pet level${petPillQuantity === 1 ? '' : 's'}? Your saved Pet XP will stay.`,
    );
    if (!accepted) return;
    petProgressInFlight.current = true;
    setPetProgressAction('pills');
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.usePetPills(
        slot.id,
        activePetId,
        petPillQuantity,
        globalThis.crypto.randomUUID(),
      );
      let rewardSummary = '';
      const readyAfterPillUse = offlinePetLevelsReady(receipt.pet.data);
      if (readyAfterPillUse > 0) {
        try {
          const claim = await provider.claimPetLevels(
            slot.id,
            activePetId,
            true,
            globalThis.crypto.randomUUID(),
          );
          rewardSummary = claim.rewards.length
            ? ` Claimed ${claim.rewards.length} ready level reward${claim.rewards.length === 1 ? '' : 's'}: ${claim.rewards.map((reward) => reward.name).join(', ')}.`
            : '';
          if (claim.moreLevelsReady) rewardSummary += ' More level rewards are ready; claim again.';
        } catch (cause) {
          rewardSummary = ` Ready level rewards could not be claimed: ${cause instanceof Error ? cause.message : 'try again from the level controls'}.`;
        }
      }
      await refreshPetProgressState();
      setPetPillAmount('1');
      setPetActionStatus(
        `Used ${receipt.pillsUsed.toLocaleString()} Pet Pill${receipt.pillsUsed === 1 ? '' : 's'} for ${receipt.quantity.toLocaleString()} level${receipt.quantity === 1 ? '' : 's'}. Pet reached level ${Number(receipt.pet.data.level).toLocaleString()}; ${receipt.pillsRemaining.toLocaleString()} Pet Pills remain. XP was kept.`
        + rewardSummary,
      );
    } catch (cause) {
      await refreshPetProgressState().catch(() => undefined);
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'Pet Pills could not be saved locally.');
      }
    } finally {
      petProgressInFlight.current = false;
      if (activeSlotId.current === slot.id) setPetProgressAction(null);
    }
  };

  const trainActivePet = async (stat: OfflinePetTrainingStat) => {
    if (!activePetId || petProgressInFlight.current) return;
    petProgressInFlight.current = true;
    setPetProgressAction('training');
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.investPetTraining(
        slot.id,
        activePetId,
        stat,
        globalThis.crypto.randomUUID(),
      );
      if (activeSlotId.current === slot.id) {
        setPets((current) => current.map((pet) => pet.pet_id === receipt.pet.pet_id ? receipt.pet : pet));
        setPetActionStatus(
          `Added 1 ${stat} training point. ${receipt.availablePoints} point${receipt.availablePoints === 1 ? '' : 's'} remain to assign. Training saves to this offline companion.`,
        );
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'Pet training could not be saved locally.');
      }
    } finally {
      petProgressInFlight.current = false;
      if (activeSlotId.current === slot.id) setPetProgressAction(null);
    }
  };

  const startActivePetExploration = async () => {
    if (
      !activePetId
      || activeExploration
      || activePetHunger <= 20
      || activePetInjuryRemainingMs > 0
      || petSaveInFlight.current
      || feedInFlight.current
      || cleanInFlight.current
      || explorationInFlight.current
    ) return;
    let choice: ReturnType<typeof offlineExplorationChoice>;
    try {
      choice = offlineExplorationChoice(safeExplorationTier, activePetLevel);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That exploration length is unavailable.');
      return;
    }
    explorationInFlight.current = true;
    setExploringPet(true);
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.startPetExploration({
        slotId: slot.id,
        petId: activePetId,
        tier: choice.tier,
        requestId: globalThis.crypto.randomUUID(),
      });
      if (activeSlotId.current === slot.id) {
        setPets((current) => current.map((pet) => pet.pet_id === receipt.pet.pet_id ? receipt.pet : pet));
        setClockMs(Date.now());
        setPetActionStatus(
          `Your companion left on a ${receipt.exploration.minutes}-minute trip. Hunger is ${receipt.hungerAfter}/100.`
          + (receipt.passiveXp > 0 ? ` +${receipt.passiveXp} passive Pet XP.` : ''),
        );
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'The local exploration could not be started.');
      }
    } finally {
      explorationInFlight.current = false;
      if (activeSlotId.current === slot.id) setExploringPet(false);
    }
  };

  const returnActivePetExploration = async () => {
    if (
      !activePetId
      || !activePetExploration
      || !explorationReturnReady
      || petSaveInFlight.current
      || feedInFlight.current
      || cleanInFlight.current
      || explorationInFlight.current
    ) return;
    explorationInFlight.current = true;
    setExploringPet(true);
    setPetActionStatus('');
    setError('');
    try {
      const receipt = await provider.returnPetExploration({
        slotId: slot.id,
        petId: activePetId,
        explorationId: activePetExploration.id,
      });
      if (activeSlotId.current === slot.id) {
        setPets((current) => current.map((pet) => pet.pet_id === receipt.pet.pet_id ? receipt.pet : pet));
        if (receipt.companion) {
          setPets((current) => current.some((pet) => pet.pet_id === receipt.companion!.pet_id)
            ? current
            : [receipt.companion!, ...current]);
        }
        setCoinBalance((current) => current + receipt.coins);
        setInventory((current) => {
          if (receipt.foodRemaining === 0) return current.filter((item) => item.item_id !== 'food');
          const food = current.find((item) => item.item_id === 'food');
          if (!food) {
            return receipt.foodRemaining > 0
              ? [...current, { item_id: 'food', quantity: receipt.foodRemaining, data: {}, updated_at: receipt.pet.updated_at }]
              : current;
          }
          return current.map((item) => item.item_id === 'food'
            ? { ...item, quantity: receipt.foodRemaining, updated_at: receipt.pet.updated_at }
            : item);
        });
        if (receipt.card) {
          setCards((current) => {
            const existing = current.find((entry) => entry.card_id === receipt.card!.card_id);
            return existing
              ? current.map((entry) => entry.card_id === receipt.card!.card_id ? receipt.card! : entry)
              : [receipt.card!, ...current];
          });
        }
        setClockMs(Date.now());
        const rewardText = receipt.rewardKind === 'injury'
          ? 'Your companion was injured and needs two hours to recover. This trip found no rewards.'
          : receipt.rewardKind === 'coins'
            ? `Found ${receipt.coins.toLocaleString()} coins.`
            : receipt.rewardKind === 'food'
              ? `Found ${receipt.food} food.`
              : receipt.rewardKind === 'pet_xp'
                ? 'Found an extra Pet XP reward.'
                : receipt.rewardKind === 'animal_card'
                  ? `Found ${receipt.cardName ?? 'an animal card'}.`
                  : 'No additional animal cards are available from this local reward pool.';
        setPetActionStatus(
          `${rewardText}`
          + (receipt.accountXp > 0
            ? ` +${receipt.accountXp} account XP and +${receipt.petXp} Pet XP guaranteed.`
            : '')
          + (receipt.passiveXp > 0 ? ` +${receipt.passiveXp} passive Pet XP.` : '')
          + ` Hunger is ${receipt.hungerAfter}/100.`,
        );
        onAccountProgressChanged();
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'The local exploration could not be returned.');
      }
    } finally {
      explorationInFlight.current = false;
      if (activeSlotId.current === slot.id) setExploringPet(false);
    }
  };

  const tapActivePetExploration = async () => {
    if (
      !activePetId
      || !activePetExploration
      || explorationTapsRemaining <= 0
      || petSaveInFlight.current
      || feedInFlight.current
      || cleanInFlight.current
      || explorationInFlight.current
    ) return;
    explorationInFlight.current = true;
    setExploringPet(true);
    setError('');
    try {
      const receipt = await provider.tapPetExploration({
        slotId: slot.id,
        petId: activePetId,
        explorationId: activePetExploration.id,
        tapCount: 1,
        requestId: globalThis.crypto.randomUUID(),
      });
      if (activeSlotId.current === slot.id) {
        setPets((current) => current.map((pet) => pet.pet_id === receipt.pet.pet_id ? receipt.pet : pet));
        setPetActionStatus(
          receipt.remainingTaps === 0
            ? 'Enough taps saved. Your companion can return now.'
            : `Saved ${receipt.taps}/${receipt.requiredTaps} home taps.`,
        );
      }
    } catch (cause) {
      if (activeSlotId.current === slot.id) {
        setError(cause instanceof Error ? cause.message : 'The exploration tap could not be saved.');
      }
    } finally {
      explorationInFlight.current = false;
      if (activeSlotId.current === slot.id) setExploringPet(false);
    }
  };

  useEffect(() => {
    let live = true;
    void Promise.all(visibleCards.map(async (entry) => {
      const path = cardImageReference(entry.card);
      if (!path) return null;
      try {
        const source = await resolveLocalImage(path);
        return source ? { cardId: entry.card_id, source } : null;
      } catch {
        return null;
      }
    })).then((localImages) => {
      if (!live) return;
      setImages((current) => ({
        ...current,
        ...Object.fromEntries(
          localImages.filter((image): image is LocalCardImage => image !== null)
            .map(({ cardId, source }) => [cardId, source]),
        ),
      }));
    });
    return () => { live = false; };
  }, [visibleCards]);

  return (
    <section className="offline-card offline-collection-panel" aria-labelledby="offline-collection-title">
      <div className="offline-card-heading">
        <div>
          <p className="offline-eyebrow">Local collection</p>
          <h2 id="offline-collection-title">Cards and inventory</h2>
        </div>
        <span className="offline-count">{cards.length}</span>
      </div>
      <p className="offline-muted">
        Collection data stays on this device. Supported animal packs open locally; treasure selling is not available yet.
      </p>
      <section className="offline-pack-shop" aria-labelledby="offline-pack-shop-title">
        <div className="offline-pack-shop-heading">
          <div>
            <p className="offline-eyebrow">Local coin shop</p>
            <h3 id="offline-pack-shop-title">Card Packs</h3>
          </div>
          <span className="offline-pack-shop-balance">{coinBalance.toLocaleString()} coins</span>
        </div>
        <p className="offline-muted">
          Buy sealed packs to open here. Buying 10 of one pack grants one extra pack.
        </p>
        <div className="offline-pack-shop-grid">
          {OFFLINE_PACK_SHOP_OFFERS.map((offer) => {
            const stock = inventory.find((item) => item.item_id === `crate:${offer.key}`)?.quantity ?? 0;
            const singleQuote = quoteOfflinePackPurchase(offer.key, 1);
            const bulkQuote = quoteOfflinePackPurchase(offer.key, 10);
            const purchaseBusy = buyingPackKey !== null;
            return (
              <article className="offline-pack-shop-offer" key={offer.key}>
                <div className="offline-pack-shop-copy">
                  <strong>{offer.name}</strong>
                  <span>{offer.description}</span>
                  <small>{offer.cardCount} cards per pack · {stock.toLocaleString()} sealed</small>
                </div>
                {pendingPackPurchase ? (
                  <button
                    className="offline-pet-select"
                    type="button"
                    disabled={purchaseBusy || loading}
                    onClick={() => void startPackPurchase(
                      pendingPackPurchase.packKey,
                      pendingPackPurchase.quantity,
                    )}
                  >
                    {purchaseBusy ? 'Checking purchase…' : 'Resume saved purchase'}
                  </button>
                ) : (
                  <div className="offline-pack-shop-actions">
                    <button
                      className="offline-pet-select"
                      type="button"
                      disabled={loading || purchaseBusy || coinBalance < singleQuote.coinsSpent}
                      onClick={() => void startPackPurchase(offer.key, 1)}
                      aria-label={`Buy one ${offer.name} for ${singleQuote.coinsSpent} coins`}
                    >
                      Buy 1 · {singleQuote.coinsSpent.toLocaleString()}
                    </button>
                    <button
                      className="offline-pet-select"
                      type="button"
                      disabled={loading || purchaseBusy || coinBalance < bulkQuote.coinsSpent}
                      onClick={() => void startPackPurchase(offer.key, 10)}
                      aria-label={`Buy ten ${offer.name} and get one free for ${bulkQuote.coinsSpent} coins`}
                    >
                      Buy 10 + 1 · {bulkQuote.coinsSpent.toLocaleString()}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
        {packPurchaseStatus && <p className="offline-pack-shop-status" role="status">{packPurchaseStatus}</p>}
        <p className="offline-pack-shop-note">
          Local prices are 100 coins per Wild, elemental, or Fusion Pack. Online-only offers are not sold here.
        </p>
      </section>
      <OfflineFusionPanel
        provider={provider}
        slot={slot}
        revision={revision}
        coinBalance={coinBalance}
        onCreated={onAccountProgressChanged}
      />
      {pets.length > 0 && (
        <div className="offline-care-summary">
          <p className="offline-eyebrow">Care Den · Local setup</p>
          <p>
            {activePet
              ? `Active companion: ${activePetName}`
              : 'No active companion is selected in this save.'}
          </p>
          <p className="offline-muted">
            Companion selection, feeding, cleaning, timed explorations, level rewards, Pet Pills, and training points save to this device.
          </p>
          <p>Coins: {coinBalance.toLocaleString()} · Food: {foodBalance.toLocaleString()} · Hunger: {activePetHunger}/100</p>
          {activeExploration && (
            <p className="offline-muted" role="note">
              A transferred online exploration is still active. This offline build cannot safely finish or reroll that existing trip, so it remains locked.
            </p>
          )}
          {activePet && (
            <div className="offline-pet-progression" aria-label="Pet levels and training">
              <p className="offline-eyebrow">Pet progression</p>
              <p data-testid="text-offline-pet-level-progress">
                Level {activePetLevel} · {activePetXp.toLocaleString()}
                {activePetRequiredXp === null ? ' XP requirement unavailable' : ` / ${activePetRequiredXp.toLocaleString()} XP`}
                {activePetReadyLevels > 0 ? ` · ${activePetReadyLevels} level reward${activePetReadyLevels === 1 ? '' : 's'} ready` : ''}
              </p>
              <div className="offline-pet-progression-actions">
                <button
                  className="offline-pet-select"
                  type="button"
                  data-testid="button-offline-claim-pet-level"
                  disabled={petProgressAction !== null || activePetReadyLevels < 1}
                  onClick={() => void claimActivePetLevels(false)}
                >
                  {petProgressAction === 'claim' ? 'Claiming…' : 'Claim one level'}
                </button>
                <button
                  className="offline-pet-select"
                  type="button"
                  data-testid="button-offline-claim-pet-levels"
                  disabled={petProgressAction !== null || activePetReadyLevels < 2}
                  onClick={() => void claimActivePetLevels(true)}
                >
                  Claim up to 5
                </button>
              </div>
              <div className="offline-pet-pill-controls">
                <label className="offline-field">
                  <span>Pet Pills · {petPillBalance.toLocaleString()} available</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={Math.max(1, Math.min(100_000, maxPetPillLevels))}
                    step={1}
                    value={petPillAmount}
                    disabled={petProgressAction !== null || maxPetPillLevels < 1}
                    onChange={(event) => setPetPillAmount(event.target.value)}
                    data-testid="input-offline-pet-pill-levels"
                  />
                </label>
                <button
                  className="offline-pet-select"
                  type="button"
                  data-testid="button-offline-pet-pill-max"
                  disabled={petProgressAction !== null || maxPetPillLevels < 1}
                  onClick={() => setPetPillAmount(String(Math.min(100_000, maxPetPillLevels)))}
                >
                  Max
                </button>
                <button
                  className="offline-pet-select"
                  type="button"
                  data-testid="button-offline-use-pet-pills"
                  disabled={petProgressAction !== null || !canUsePetPills}
                  onClick={() => void useActivePetPills()}
                >
                  {petProgressAction === 'pills'
                    ? 'Using pills…'
                    : `Use ${Number.isFinite(petPillsRequired) ? petPillsRequired.toLocaleString() : '—'} Pet Pills`}
                </button>
              </div>
              <small data-testid="text-offline-pet-pill-cost">
                {petPillQuantity > 0 && Number.isSafeInteger(petPillQuantity) && Number.isFinite(petPillsRequired)
                  ? `${petPillQuantity.toLocaleString()} level${petPillQuantity === 1 ? '' : 's'} cost ${petPillsRequired.toLocaleString()} pill${petPillsRequired === 1 ? '' : 's'}.`
                  : 'Pet Pill cost is based on the pet’s current level.'}
                {' '}Every 100-level band adds one pill per level; Pet XP is retained.
              </small>
              <div className="offline-pet-training" aria-label="Pet training points">
                <div>
                  <strong>Training</strong>
                  <span data-testid="text-offline-pet-training-points">
                    {activePetTraining
                      ? `${activePetTraining.availablePoints} unspent · ${activePetTraining.spentPoints}/${activePetTraining.earnedPoints} assigned`
                      : 'Training data unavailable'}
                  </span>
                </div>
                <small>
                  Each pet level earns one point. Luck cannot exceed the points in the other four stats.
                  Online training totals transfer with the account; offline allocations stay local. Decathlon races are not available yet.
                </small>
                <div className="offline-pet-training-actions">
                  {PET_TRAINING_STATS.map((stat) => {
                    const currentPoints = activePetTraining?.stats[stat] ?? 0;
                    const luckCapped = stat === 'luck' && activePetTraining
                      ? currentPoints >= activePetTraining.stats.strength
                        + activePetTraining.stats.beauty
                        + activePetTraining.stats.speed
                        + activePetTraining.stats.endurance
                      : false;
                    return (
                      <button
                        className="offline-pet-select"
                        type="button"
                        key={stat}
                        data-testid={`button-offline-train-${stat}`}
                        disabled={
                          petProgressAction !== null
                          || !activePetTraining
                          || activePetTraining.availablePoints < 1
                          || luckCapped
                        }
                        onClick={() => void trainActivePet(stat)}
                      >
                        {stat[0]!.toUpperCase() + stat.slice(1)} · {currentPoints}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          {activePet && (
            <div className="offline-exploration-control">
              <p className="offline-eyebrow">Explore</p>
              {activePetExploration ? (
                <>
                  <strong>
                    {OFFLINE_EXPLORATION_CHOICES.find((choice) => choice.tier === activePetExploration.tier)?.label ?? 'Exploration'}
                    {' · '}{activePetExploration.minutes} minutes
                  </strong>
                  <span role="status">
                    {explorationTapsRemaining === 0
                      ? 'Enough taps saved · ready to return'
                      : `${explorationTimeLabel(explorationRemainingMs)} · ${explorationTapsRemaining} taps to call home`}
                  </span>
                  <button
                    className="offline-exploration-tap"
                    type="button"
                    disabled={exploringPet || feedingPet || cleaningPet || savingPetId !== null || explorationTapsRemaining <= 0}
                    onClick={() => void tapActivePetExploration()}
                    aria-label={`Tap to call your companion home. ${explorationTaps} of ${explorationRequiredTaps} taps saved.`}
                  >
                    {exploringPet ? 'Saving tap…' : `Tap to call home · ${explorationTaps}/${explorationRequiredTaps}`}
                  </button>
                  <button
                    className="offline-pet-select"
                    type="button"
                    disabled={exploringPet || feedingPet || cleaningPet || savingPetId !== null || !explorationReturnReady}
                    onClick={() => void returnActivePetExploration()}
                  >
                    {exploringPet ? 'Returning…' : 'Return and collect'}
                  </button>
                </>
              ) : legacyActiveExploration ? (
                <span>Existing online trip cannot be completed in this offline build.</span>
              ) : (
                <>
                  <label className="offline-field">
                    <span>Trip length</span>
                    <select
                      value={safeExplorationTier}
                      disabled={exploringPet || feedingPet || cleaningPet || savingPetId !== null}
                      onChange={(event) => setExplorationTier(event.target.value as OfflineExplorationTier)}
                    >
                      {OFFLINE_EXPLORATION_CHOICES.map((choice) => (
                        <option key={choice.tier} value={choice.tier} disabled={activePetLevel < choice.unlockLevel}>
                          {choice.label} · {choice.minMinutes}–{choice.maxMinutes} minutes
                          {activePetLevel < choice.unlockLevel ? ` · unlocks at level ${choice.unlockLevel}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span>
                    {activePetInjuryRemainingMs > 0
                      ? `Injured · ${explorationTimeLabel(activePetInjuryRemainingMs).replace('Returns in ', 'Recovers in ')}`
                      : activePetHunger <= 20
                        ? 'Feed until hunger is above 20.'
                        : 'Each trip uses 10 hunger. Tap to call home at 20 taps per trip minute, or wait for the timer.'}
                  </span>
                  <button
                    className="offline-pet-select"
                    type="button"
                    disabled={
                      exploringPet || feedingPet || cleaningPet || savingPetId !== null
                      || activePetHunger <= 20 || activePetInjuryRemainingMs > 0
                    }
                    onClick={() => void startActivePetExploration()}
                  >
                    {exploringPet ? 'Sending…' : 'Send exploring'}
                  </button>
                </>
              )}
              <small>
                Exploration awards local coins, food, Pet XP, account XP, and injury recovery. Card finds use the bundled animal catalog and can add a new companion. Custom public cards and cosmetic rewards are not included.
              </small>
            </div>
          )}
          {activePet && (
            <div className="offline-clean-control">
              <span>{cleanCooldownLabel(cleanRemainingMs)}</span>
              <button
                className="offline-pet-select"
                type="button"
                disabled={activeExploration || cleaningPet || feedingPet || exploringPet || savingPetId !== null || cleanRemainingMs > 0}
                onClick={() => void cleanActivePet()}
              >
                {cleaningPet ? 'Cleaning…' : 'Clean pet'}
              </button>
            </div>
          )}
          {activePet && (
            <div className="offline-feed-options" aria-label="Feed active companion">
              {FEED_OPTIONS.map((choice) => {
                const preview = careFeedPreview(choice, foodBalance);
                const disabled = activeExploration || feedingPet || cleaningPet || exploringPet || savingPetId !== null
                  || preview.quantity < 1 || preview.quantity > foodBalance;
                return (
                  <button
                    className="offline-feed-choice"
                    key={choice}
                    type="button"
                    disabled={disabled}
                    onClick={() => void feedActivePet(choice)}
                  >
                    <span>{choice === 'max'
                      ? feedingPet ? 'Feeding…' : `Feed all · ${preview.quantity} food`
                      : `Feed ×${choice}`}</span>
                    <small>+{preview.xp.toLocaleString()} Pet XP</small>
                    <small>Includes {preview.bonusXp.toLocaleString()} bonus XP</small>
                  </button>
                );
              })}
            </div>
          )}
          {petActionStatus && <p role="status">{petActionStatus}</p>}
        </div>
      )}
      {cards.length > 0 && (
        <label className="offline-field">
          <span>Search cards</span>
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setVisibleCount(60);
              setImages({});
              setImageFailed({});
            }}
            placeholder="Name, rarity, element"
          />
        </label>
      )}
      {loading && <p className="offline-muted" role="status">Loading local collection…</p>}
      {error && <p className="offline-error" role="alert">{error}</p>}
      {!loading && !error && cards.length === 0 && (
        <p className="offline-muted">No cards have been added to this save yet.</p>
      )}
      {!loading && !error && cards.length > 0 && filteredCards.length === 0 && (
        <p className="offline-muted">No cards match that search.</p>
      )}
      {filteredCards.length > 0 && (
        <div className="offline-collection-grid">
          {visibleCards.map((entry) => {
            const name = recordText(entry.card, 'shared_name') || recordText(entry.card, 'name') || 'Unnamed card';
            const rarity = recordText(entry.card, 'rarity') || 'Common';
            const image = images[entry.card_id];
              const pet = petByCardId.get(entry.card_id);
              const petProgress = petProgressLabel(pet);
            return (
              <button
                className={`offline-collection-card ${rarityClass(rarity)}`}
                key={entry.card_id}
                type="button"
                onClick={() => {
                  setSelectedPackGrade(null);
                  setSelected(entry);
                }}
                aria-label={`Open ${name}, ${rarity}, ${entry.quantity} owned`}
              >
                <span className="offline-collection-art">
                  {image && !imageFailed[entry.card_id] ? (
                    <img
                      src={image}
                      alt=""
                      loading="lazy"
                      onError={() => setImageFailed((current) => ({ ...current, [entry.card_id]: true }))}
                    />
                  ) : (
                    <ProceduralArt
                      species={recordText(entry.card, 'species') || name}
                      seed={typeof entry.card.art_seed === 'number' ? entry.card.art_seed : null}
                      element={recordText(entry.card, 'element') || 'Earth'}
                      secondary={recordText(entry.card, 'secondary_element') || null}
                      label={name}
                    />
                  )}
                </span>
                <strong>{name}</strong>
                <span>{rarity} · {entry.quantity} owned</span>
                {petProgress && <span className="offline-pet-progress">{petProgress}</span>}
                {pet && activePetId === entry.card_id && (
                  <span className="offline-pet-active">Active companion</span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {!loading && visibleCards.length < filteredCards.length && (
        <button
          className="offline-load-more"
          type="button"
          onClick={() => setVisibleCount((count) => count + 60)}
        >
          Show {Math.min(60, filteredCards.length - visibleCards.length)} more cards
        </button>
      )}
      <OfflineCardGradingPanel
        key={`grading-${slot.id}`}
        provider={provider}
        slot={slot}
        cards={cards}
        coinBalance={coinBalance}
        revision={revision}
        onProgress={onAccountProgressChanged}
      />
      <OfflineDeckEditor
        provider={provider}
        slot={slot}
        collectionCards={cards}
        decks={decks}
        loading={loading}
        onChanged={onAccountProgressChanged}
      />
      <OfflineArenaPanel
        key={`arena-${slot.id}`}
        provider={provider}
        slot={slot}
        collectionCards={cards}
        decks={decks}
        imageUrls={images}
        loading={loading}
        onProgress={onAccountProgressChanged}
      />
      {inventory.length > 0 && (
        <details className="offline-inventory-list">
          <summary>Saved inventory · {inventory.length} types</summary>
          <ul>
            {inventory.map((item) => {
              const packKey = inventoryPackKey(item);
              const pack = packKey ? OFFLINE_PACK_BY_KEY.get(packKey) : undefined;
              const gradedPack = packKey !== null && offlineGradedCardPackTarget(packKey) !== undefined;
              const pendingForThisPack = !!packKey && pendingPackOpen?.packKey === packKey;
              const blockedByAnotherPending = !!pendingPackOpen && !pendingForThisPack;
              return (
                <li className="offline-inventory-item" key={item.item_id}>
                  <span>{inventoryName(item)}</span>
                  <strong>×{item.quantity}</strong>
                  {packKey && (pack || gradedPack) ? (
                    <button
                      className="offline-pack-open-button"
                      type="button"
                      disabled={loading || !!openingPackKey || blockedByAnotherPending}
                      onClick={() => void startPackOpening(packKey)}
                    >
                      {openingPackKey === packKey
                        ? 'Opening…'
                        : pendingForThisPack ? 'Resume opening' : 'Open one'}
                    </button>
                  ) : packKey ? (
                    <small className="offline-pack-unavailable">
                      Not supported offline yet; this pack stays in your save.
                    </small>
                  ) : item.item_id === 'blessed_crates' ? (
                    <small className="offline-pack-unavailable">
                      Blessed Crate opening is not supported offline yet; it stays in your save.
                    </small>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {openedPack && (
        <section className="offline-pack-result" aria-live="polite">
          <div className="offline-pack-result-heading">
            <div>
              <p className="offline-eyebrow">Pack opened</p>
              <h3>{openedPack.packName}</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                const addedGradedCopy = openedPack.gradedCard !== undefined;
                setOpenedPack(null);
                if (addedGradedCopy) onAccountProgressChanged();
              }}
            >
              Close
            </button>
          </div>
          {openedPack.gradedCard && (
            <p className="offline-pack-grade-badge">
              BFA Grade {openedPack.gradedCard.grade}/10
              {openedPack.gradedCard.targetGrade !== null
                ? ` · Target Grade ${openedPack.gradedCard.targetGrade}`
                : ' · Untargeted reward'}
            </p>
          )}
          <p className="offline-muted">
            Tap each card to reveal it. Tap a revealed card again to enlarge it.
          </p>
          <div className="offline-pack-reveal-grid">
            {openedPack.cards.map((card, index) => {
              const name = recordText(card.card, 'shared_name')
                || recordText(card.card, 'name')
                || 'Animal card';
              const rarity = recordText(card.card, 'rarity') || 'Unknown rarity';
              const isRevealed = revealedPackCards.includes(index);
              return (
                <button
                  className={`offline-pack-reveal-card ${isRevealed ? rarityClass(rarity) : 'is-face-down'}`}
                  type="button"
                  key={`${card.card_id}:${index}`}
                  aria-label={isRevealed ? `${name}, ${rarity}, tap to enlarge` : `Reveal pack card ${index + 1}`}
                  onClick={() => {
                    if (!isRevealed) {
                      setRevealedPackCards((current) => [...current, index]);
                    } else {
                      setSelectedPackGrade(openedPack.gradedCard?.cardId === card.card_id
                        ? { cardId: card.card_id, grade: openedPack.gradedCard.grade }
                        : null);
                      setSelected(card);
                    }
                  }}
                >
                  {isRevealed ? (
                    <>
                      <span className="offline-pack-reveal-art">
                        {images[card.card_id] && !imageFailed[card.card_id] ? (
                          <img
                            src={images[card.card_id]}
                            alt=""
                            onError={() => setImageFailed((current) => ({ ...current, [card.card_id]: true }))}
                          />
                        ) : (
                          <ProceduralArt
                            species={recordText(card.card, 'species') || name}
                            seed={typeof card.card.art_seed === 'number' ? card.card.art_seed : null}
                            element={recordText(card.card, 'element') || 'Earth'}
                            secondary={recordText(card.card, 'secondary_element') || null}
                            label={name}
                          />
                        )}
                      </span>
                      <strong>{name}</strong>
                      <span>{rarity} · {card.quantity} owned</span>
                      {openedPack.gradedCard?.cardId === card.card_id && (
                        <span className="offline-pack-grade-badge">
                          BFA Grade {openedPack.gradedCard.grade}/10
                        </span>
                      )}
                    </>
                  ) : (
                    <span>Pack card {index + 1}<br />Tap to reveal</span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="offline-pack-rewards">
            {openedPack.food > 0 ? `Food +${openedPack.food}` : ''}
            {openedPack.fusionCells > 0 ? ` · Fusion Cells +${openedPack.fusionCells}` : ''}
            {openedPack.coinShields > 0 ? ` · Coin Shields +${openedPack.coinShields}` : ''}
          </p>
          <p className="offline-pack-limitation">
            Cosmetic, variant, fusion-registry, and Ranked packs are not openable offline yet.
            Variant bonus drops are not bundled, and Coin Shield spending controls are not ported yet.
          </p>
        </section>
      )}
      {selected && (
        <div
          className="offline-card-viewer-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setSelected(null);
              setSelectedPackGrade(null);
            }
          }}
        >
          <section
            className={`offline-card-viewer ${rarityClass(recordText(selected.card, 'rarity'))}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="offline-selected-card-title"
          >
            <button
              className="offline-card-viewer-close"
              type="button"
              data-offline-back-control
              autoFocus
              onClick={() => {
                setSelected(null);
                setSelectedPackGrade(null);
              }}
            >
              Close
            </button>
            {selectedPackGrade?.cardId === selected.card_id ? (
              <div className="offline-card-viewer-art offline-card-viewer-art--graded">
                <OfflineBfaGradeSeal
                  card={gradeCardSnapshot(selected.card)}
                  grade={selectedPackGrade.grade}
                  imageUrl={images[selected.card_id] && !imageFailed[selected.card_id]
                    ? images[selected.card_id]
                    : null}
                  large
                />
              </div>
            ) : images[selected.card_id] && !imageFailed[selected.card_id] ? (
              <img
                className="offline-card-viewer-art"
                src={images[selected.card_id]}
                alt=""
                onError={() => setImageFailed((current) => ({ ...current, [selected.card_id]: true }))}
              />
            ) : (
              <div className="offline-card-viewer-art">
                <ProceduralArt
                  species={recordText(selected.card, 'species') || recordText(selected.card, 'name')}
                  seed={typeof selected.card.art_seed === 'number' ? selected.card.art_seed : null}
                  element={recordText(selected.card, 'element') || 'Earth'}
                  secondary={recordText(selected.card, 'secondary_element') || null}
                  label={recordText(selected.card, 'name')}
                />
              </div>
            )}
            <p className="offline-eyebrow">{recordText(selected.card, 'rarity') || 'Card'}</p>
            {selectedPackGrade?.cardId === selected.card_id && (
              <p className="offline-pack-grade-badge">
                BFA Grade {selectedPackGrade.grade}/10
              </p>
            )}
            <h2 id="offline-selected-card-title">
              {recordText(selected.card, 'shared_name') || recordText(selected.card, 'name') || 'Unnamed card'}
            </h2>
            <p>
              {recordText(selected.card, 'category')}
              {recordText(selected.card, 'element') ? ` · ${recordText(selected.card, 'element')}` : ''}
              {typeof selected.card.power === 'number' ? ` · Power ${selected.card.power}` : ''}
            </p>
            <p>{recordText(selected.card, 'description') || 'No description saved.'}</p>
            {petProgressLabel(petByCardId.get(selected.card_id)) && (
              <p className="offline-pet-progress">
                {petProgressLabel(petByCardId.get(selected.card_id))}
              </p>
            )}
            {petByCardId.has(selected.card_id) && (
              activePetId === selected.card_id ? (
                <p className="offline-pet-active" role="status">Current active companion</p>
              ) : (
                <button
                  className="offline-pet-select"
                  type="button"
                  disabled={legacyActiveExploration || feedingPet || cleaningPet || exploringPet || savingPetId !== null}
                  onClick={() => void chooseActivePet(selected.card_id)}
                >
                  {savingPetId === selected.card_id ? 'Saving locally…' : 'Make active companion'}
                </button>
              )
            )}
            <strong>{selected.quantity} owned</strong>
          </section>
        </div>
      )}
    </section>
  );
}
