import { OFFLINE_SCHEMA_VERSION } from './offline-schema';
import {
  createOfflineAccountTransfer,
  type OfflineAccountTransfer,
} from './offline-account-transfer';
import {
  OFFLINE_SAVE_ARCHIVE_FORMAT,
  OFFLINE_SAVE_ARCHIVE_VERSION,
  parseOfflineSaveArchive,
  type OfflineSaveArchive,
  type SaveArchiveRow,
} from './offline-save-archive';
import type { OfflineAccountSourceSnapshot } from './supabase-transfer-source';

export type OfflineAccountArchiveResult = {
  archive: OfflineSaveArchive;
  omissions: string[];
};

export type OfflineAccountTransferResult = {
  transfer: OfflineAccountTransfer;
  omissions: string[];
};

const ARTWORK_FIELD_PATTERN = /(?:image|art|avatar|photo|background|portrait).*(?:path|url)|(?:path|url).*(?:image|art|avatar|photo|background|portrait)/;
const PROFILE_COSMETIC_FIELDS = [
  'avatar_url',
  'avatar_border',
  'avatar_hat',
  'username_effect',
  'temporary_username_effect',
  'temporary_username_effect_until',
] as const;
const CARE_RESOURCE_FIELDS = ['food', 'fusion_cells', 'pet_pills'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stripAccountIdentifiers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripAccountIdentifiers);
  if (!isRecord(value)) return value;
  const blockedKeys = new Set([
    'owner_id',
    'user_id',
    'account_id',
    'founder_id',
    'created_by',
    'email',
    'access_token',
    'refresh_token',
    'provider_token',
    'provider_refresh_token',
  ]);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !blockedKeys.has(key.toLowerCase()))
      .map(([key, entry]) => [key, stripAccountIdentifiers(entry)]),
  );
}

function requiredText(value: unknown, label: string, maxLength = 512): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength || value.includes('\0')) {
    throw new Error(`The account transfer has an invalid ${label}.`);
  }
  return value;
}

function safeTimestamp(value: unknown, label: string, fallback?: string): string {
  const candidate = value ?? fallback;
  if (typeof candidate !== 'string' || !Number.isFinite(Date.parse(candidate))) {
    throw new Error(`The account transfer has an invalid ${label}.`);
  }
  return candidate;
}

function safeCount(value: unknown, label: string, minimum = 0): number {
  const numeric = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (!Number.isSafeInteger(numeric) || (numeric as number) < minimum) {
    throw new Error(`The account transfer has an invalid ${label}.`);
  }
  return numeric as number;
}

function safeJson(value: unknown, label: string): string {
  try {
    return JSON.stringify(value);
  } catch {
    throw new Error(`The account transfer contains unsupported ${label} data.`);
  }
}

function safeBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`The account transfer has an invalid ${label}.`);
  return value;
}

function mapQuestProgress(
  entry: Record<string, unknown>,
  expectedPeriod: 'daily' | 'weekly' | 'lifetime',
  capturedAt: string,
): Record<string, unknown> {
  const period = entry.period;
  if (period !== expectedPeriod) throw new Error('The account transfer contains a quest in the wrong period.');
  const mapped: Record<string, unknown> = {
    id: requiredText(entry.id, 'quest ID', 128),
    period,
    title: requiredText(entry.title, 'quest title', 120),
    progress: safeCount(entry.progress, 'quest progress'),
    target: safeCount(entry.target, 'quest target', 1),
    completed: safeBoolean(entry.completed, 'quest completion state'),
    claimed: safeBoolean(entry.claimed, 'quest claim state'),
  };
  if (typeof entry.description === 'string') {
    mapped.description = requiredText(entry.description, 'quest description', 500);
  }
  if (period !== 'lifetime') {
    mapped.period_start = requiredText(entry.period_start, 'quest period date', 32);
    if (!mapped.description) {
      throw new Error('The account transfer contains a regular quest without a description.');
    }
  }
  if (entry.rewards !== undefined) {
    if (!isRecord(entry.rewards)) throw new Error('The account transfer contains invalid quest rewards.');
    const rewardFields = [
      ['coins', 'quest coin reward'],
      ['accountXp', 'quest account XP reward'],
      ['mythicPlusCrates', 'quest crate reward'],
      ['randomCrates', 'quest random crate reward'],
      ['fusionCells', 'quest Fusion Cell reward'],
    ] as const;
    const rewards: Record<string, number> = {};
    for (const [field, label] of rewardFields) {
      if (entry.rewards[field] == null) {
        if (period !== 'lifetime') throw new Error(`The account transfer is missing a ${label}.`);
        continue;
      }
      rewards[field] = safeCount(entry.rewards[field], label);
    }
    mapped.rewards = rewards;
  }
  if (period !== 'lifetime' && !mapped.rewards) {
    throw new Error('The account transfer contains a regular quest without reward details.');
  }
  return mapped;
}

function normalizeKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function safeLocalArtworkPath(sourcePath: string, localPath: unknown): string {
  if (
    typeof localPath !== 'string'
    || !/^offline-assets\/[A-Za-z0-9._/-]+$/.test(localPath)
    || localPath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`Artwork for ${sourcePath} has not been staged at a safe local path.`);
  }
  return localPath;
}

function rewriteArtworkPaths(
  value: unknown,
  stagedArtwork: Record<string, string>,
): unknown {
  if (Array.isArray(value)) return value.map((entry) => rewriteArtworkPaths(entry, stagedArtwork));
  if (!isRecord(value)) return value;
  const rewritten: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = normalizeKey(key);
    if (
      typeof entry === 'string'
      && ARTWORK_FIELD_PATTERN.test(normalizedKey)
    ) {
      const stagedPath = stagedArtwork[entry];
      if (!stagedPath) {
        throw new Error(`Artwork file ${entry} has no staged local copy.`);
      }
      rewritten[key] = safeLocalArtworkPath(entry, stagedPath);
    } else {
      rewritten[key] = rewriteArtworkPaths(entry, stagedArtwork);
    }
  }
  return rewritten;
}

function emptyTables(): OfflineSaveArchive['slots'][number]['tables'] {
  return {
    wallets: [],
    currencyLedger: [],
    inventory: [],
    cards: [],
    gradedCopies: [],
    decks: [],
    pets: [],
    gameResults: [],
    raidProgress: [],
    achievements: [],
    cosmetics: [],
    gameState: [],
    recoverySnapshots: [],
  };
}

function requireCardId(row: Record<string, unknown>, label: string): string {
  return requiredText(row.id, `${label} ID`, 128);
}

export function buildOfflineAccountArchive(
  snapshot: OfflineAccountSourceSnapshot,
  stagedArtwork: Record<string, string>,
): OfflineAccountArchiveResult {
  const capturedAt = safeTimestamp(snapshot.capturedAt, 'capture date');
  const username = requiredText(snapshot.profile.username, 'player name', 32).trim();
  const profileCreatedAt = safeTimestamp(snapshot.profile.created_at, 'profile creation date');
  const profileUpdatedAt = safeTimestamp(snapshot.profile.updated_at, 'profile update date', capturedAt);
  const cardsById = new Map<string, Record<string, unknown>>();
  const seenCardIds = new Set<string>();
  const cardRows: SaveArchiveRow[] = [];

  for (const sourceCard of snapshot.cards) {
    const cardId = requireCardId(sourceCard, 'card');
    if (seenCardIds.has(cardId)) throw new Error('The account transfer contains duplicate card IDs.');
    seenCardIds.add(cardId);
    const copies = safeCount(sourceCard.copies, 'card quantity');
    if (copies < 1) continue;
    const updatedAt = safeTimestamp(sourceCard.updated_at ?? sourceCard.created_at, 'card update date', capturedAt);
    const offlineCard = rewriteArtworkPaths(
      stripAccountIdentifiers(sourceCard),
      stagedArtwork,
    ) as Record<string, unknown>;
    cardsById.set(cardId, offlineCard);
    cardRows.push({
      card_id: cardId,
      quantity: copies,
      data_json: safeJson(offlineCard, 'card'),
      updated_at: updatedAt,
    });
  }

  const deckRows: SaveArchiveRow[] = snapshot.decks.map((deck) => {
    const deckId = requireCardId(deck, 'deck');
    const name = requiredText(deck.name, 'deck name', 80).trim();
    let cardIds = deck.card_ids;
    if (typeof cardIds === 'string') {
      try {
        cardIds = JSON.parse(cardIds) as unknown;
      } catch {
        throw new Error(`Deck ${name} has unreadable card references.`);
      }
    }
    if (!Array.isArray(cardIds) || cardIds.some((id) => typeof id !== 'string' || !cardsById.has(id))) {
      throw new Error(`Deck ${name} refers to a card that is not in the transferred collection.`);
    }
    return {
      deck_id: deckId,
      name,
      card_ids_json: safeJson(cardIds, 'deck'),
      updated_at: safeTimestamp(deck.updated_at, 'deck update date', capturedAt),
    };
  });

  const tables = emptyTables();
  tables.cards = cardRows;
  tables.decks = deckRows;
  const seenGradeIds = new Set<string>();
  for (const sourceGrade of snapshot.gradedCopies) {
    const gradeId = requiredText(sourceGrade.id, 'graded copy ID', 128);
    const cardId = requiredText(sourceGrade.card_id, 'graded copy card ID', 128);
    if (seenGradeIds.has(gradeId)) throw new Error('The account transfer contains duplicate graded copy IDs.');
    if (!cardsById.has(cardId)) {
      throw new Error('The account transfer contains a graded copy whose card is missing.');
    }
    seenGradeIds.add(gradeId);
    const status = sourceGrade.grade_status;
    if (status !== 'pending' && status !== 'graded') {
      throw new Error('The account transfer contains an invalid graded-copy status.');
    }
    const grade = sourceGrade.grade == null ? null : safeCount(sourceGrade.grade, 'card grade', 1);
    if (grade !== null && grade > 10) throw new Error('The account transfer contains an invalid card grade.');
    const resultDueAt = sourceGrade.result_due_at == null
      ? null
      : safeTimestamp(sourceGrade.result_due_at, 'grade result date');
    if (status === 'pending' && !resultDueAt) {
      throw new Error('The account transfer contains a pending grade without a result date.');
    }
    if (status === 'graded' && resultDueAt) {
      throw new Error('The account transfer contains a completed grade with a pending result date.');
    }
    const regradeCount = safeCount(sourceGrade.regrade_count ?? 0, 'regrade count');
    if (regradeCount > 1) throw new Error('The account transfer contains an invalid regrade count.');
    const pendingRegrade = sourceGrade.pending_regrade === true;
    if (pendingRegrade && (status !== 'pending' || grade === null || regradeCount !== 1)) {
      throw new Error('The account transfer contains an invalid pending regrade.');
    }
    const gradeData = {
      result_due_at: resultDueAt,
      pending_regrade: pendingRegrade,
      regrade_count: regradeCount,
      created_at: sourceGrade.created_at,
    };
    tables.gradedCopies.push({
      id: gradeId,
      card_id: cardId,
      grade,
      status,
      data_json: safeJson(gradeData, 'graded copy'),
      updated_at: safeTimestamp(sourceGrade.created_at, 'graded copy date', capturedAt),
    });
  }

  if (snapshot.coinWallet) {
    tables.wallets.push({
      currency: 'coins',
      balance: safeCount(snapshot.coinWallet.balance, 'coin balance'),
      updated_at: safeTimestamp(snapshot.coinWallet.updated_at, 'coin balance date', capturedAt),
    });
  }

  if (snapshot.careWallet) {
    const walletTimestamp = safeTimestamp(snapshot.careWallet.updated_at, 'care resource date', capturedAt);
    for (const currency of CARE_RESOURCE_FIELDS) {
      if (snapshot.careWallet[currency] == null) continue;
      tables.inventory.push({
        item_id: currency,
        quantity: safeCount(snapshot.careWallet[currency], `${currency} balance`),
        data_json: '{}',
        updated_at: walletTimestamp,
      });
    }
  }

  const inventorySnapshot = snapshot.inventory;
  const crateItems = inventorySnapshot.crate_items;
  const rankedItems = inventorySnapshot.ranked_items;
  const gradedPacks = inventorySnapshot.graded_packs;
  const treasures = inventorySnapshot.treasures;
  const treasureFavorites = inventorySnapshot.treasure_favorites;
  if (
    !Array.isArray(crateItems)
    || !isRecord(rankedItems)
    || !Array.isArray(gradedPacks)
    || !Array.isArray(treasures)
    || !Array.isArray(treasureFavorites)
  ) {
    throw new Error('The account transfer contains an invalid inventory snapshot.');
  }

  for (const crate of crateItems) {
    if (!isRecord(crate)) throw new Error('The account transfer contains an invalid pack inventory row.');
    const crateKey = requiredText(crate.crate_key, 'pack key', 160);
    const quantity = safeCount(crate.quantity, 'pack quantity');
    if (quantity === 0) continue;
    tables.inventory.push({
      item_id: `crate:${crateKey}`,
      quantity,
      data_json: safeJson({ kind: 'crate', crate_key: crateKey }, 'pack inventory'),
      updated_at: safeTimestamp(crate.updated_at, 'pack inventory date', capturedAt),
    });
  }

  const rankedInventory = Object.fromEntries(
    ['mythic_plus', 'unique_crates', 'variant_tokens', 'milestones'].flatMap((key) => {
      const value = rankedItems[key];
      return value == null ? [] : [[key, safeCount(value, `ranked ${key}`)]];
    }),
  );
  for (const key of ['mythic_plus', 'unique_crates', 'variant_tokens'] as const) {
    const quantity = rankedInventory[key] ?? 0;
    if (quantity === 0) continue;
    tables.inventory.push({
      item_id: `ranked:${key}`,
      quantity,
      data_json: safeJson({ kind: 'ranked_item', item: key }, 'ranked inventory'),
      updated_at: capturedAt,
    });
  }
  if (Object.keys(rankedInventory).length) {
    tables.gameState.push({
      feature_key: 'ranked-account-inventory',
      version: 1,
      state_json: safeJson(rankedInventory, 'ranked account inventory'),
      save_kind: 'automatic',
      updated_at: capturedAt,
    });
  }

  const gradedPackCounts = new Map<number, number>();
  for (const pack of gradedPacks) {
    if (!isRecord(pack)) throw new Error('The account transfer contains an invalid graded-pack row.');
    const gradeTarget = safeCount(pack.grade_target, 'graded-pack target', 1);
    if (gradeTarget > 10) throw new Error('The account transfer contains an invalid graded-pack target.');
    const remaining = safeCount(pack.remaining_quantity, 'graded-pack quantity');
    if (remaining === 0) continue;
    gradedPackCounts.set(gradeTarget, (gradedPackCounts.get(gradeTarget) ?? 0) + remaining);
  }
  for (const [gradeTarget, quantity] of gradedPackCounts) {
    tables.inventory.push({
      item_id: `graded_card_pack:${gradeTarget}`,
      quantity,
      data_json: safeJson({ kind: 'graded_card_pack', grade_target: gradeTarget }, 'graded-pack inventory'),
      updated_at: capturedAt,
    });
  }

  for (const treasure of treasures) {
    if (!isRecord(treasure)) throw new Error('The account transfer contains an invalid treasure row.');
    const treasureId = requiredText(treasure.treasure_id, 'treasure ID', 128);
    const quantity = safeCount(treasure.quantity, 'treasure quantity');
    if (quantity === 0) continue;
    const treasureData = rewriteArtworkPaths({
      name: requiredText(treasure.name, 'treasure name', 120),
      rarity: requiredText(treasure.rarity, 'treasure rarity', 32),
      image_path: requiredText(treasure.image_path, 'treasure artwork path', 1024),
      sell_value: safeCount(treasure.sell_value, 'treasure sell value'),
      acquired_at: safeTimestamp(treasure.acquired_at, 'treasure acquisition date', capturedAt),
    }, stagedArtwork);
    tables.inventory.push({
      item_id: `treasure:${treasureId}`,
      quantity,
      data_json: safeJson(treasureData, 'treasure inventory'),
      updated_at: safeTimestamp(treasure.acquired_at, 'treasure acquisition date', capturedAt),
    });
  }

  for (const favorite of treasureFavorites) {
    if (!isRecord(favorite)) throw new Error('The account transfer contains an invalid treasure favorite.');
    const slotNumber = safeCount(favorite.slot, 'treasure favorite slot', 1);
    const treasureId = requiredText(favorite.treasure_id, 'favorite treasure ID', 128);
    tables.inventory.push({
      item_id: `treasure_favorite:${slotNumber}`,
      quantity: 1,
      data_json: safeJson({ kind: 'treasure_favorite', slot: slotNumber, treasure_id: treasureId }, 'treasure favorite'),
      updated_at: capturedAt,
    });
  }

  const trophyIds = new Set<string>();
  for (const trophy of snapshot.trophyWars.ownedTrophies) {
    const trophyId = requiredText(trophy.id, 'Trophy Wars trophy ID', 128);
    if (trophyIds.has(trophyId)) throw new Error('The account transfer contains duplicate Trophy Wars trophies.');
    trophyIds.add(trophyId);
    const quantity = safeCount(trophy.quantity, 'Trophy Wars trophy quantity', 1);
    const invaluableQuantity = safeCount(trophy.invaluable_quantity ?? 0, 'invaluable trophy quantity');
    const monochromeQuantity = safeCount(trophy.monochrome_quantity ?? 0, 'monochrome trophy quantity');
    if (invaluableQuantity + monochromeQuantity > quantity) {
      throw new Error('The account transfer contains more special-form trophies than owned copies.');
    }
    const trophyData = rewriteArtworkPaths({
      id: trophyId,
      name: requiredText(trophy.name, 'Trophy Wars trophy name', 120),
      image_path: requiredText(trophy.image_path, 'Trophy Wars trophy artwork path', 1024),
      active: safeBoolean(trophy.active, 'Trophy Wars trophy availability'),
      invaluable_quantity: invaluableQuantity,
      monochrome_quantity: monochromeQuantity,
    }, stagedArtwork) as Record<string, unknown>;
    tables.inventory.push({
      item_id: `trophy-wars:${trophyId}`,
      quantity,
      data_json: safeJson({ kind: 'trophy_wars_trophy', ...trophyData }, 'Trophy Wars inventory'),
      updated_at: capturedAt,
    });
  }

  const progressIds = new Set<string>();
  const trophyProgress = snapshot.trophyWars.progress.map((entry) => {
    const trophyId = requiredText(entry.trophy_id, 'Trophy Wars progress trophy ID', 128);
    if (progressIds.has(trophyId)) throw new Error('The account transfer contains duplicate Trophy Wars progress.');
    progressIds.add(trophyId);
    return {
      trophy_id: trophyId,
      wins: safeCount(entry.wins, 'Trophy Wars trophy wins'),
      gold_unlocked_at: entry.gold_unlocked_at == null
        ? null
        : safeTimestamp(entry.gold_unlocked_at, 'Trophy Wars gold unlock date'),
      xp_total: safeCount(entry.xp_total ?? 0, 'Trophy Wars trophy XP'),
      upgrades_used: safeCount(entry.upgrades_used ?? 0, 'Trophy Wars upgrades used'),
    };
  });
  const teamSlots = new Set<number>();
  const trophyTeams = snapshot.trophyWars.teams.map((team) => {
    const slot = safeCount(team.slot, 'Trophy Wars team slot', 1);
    if (teamSlots.has(slot)) throw new Error('The account transfer contains duplicate Trophy Wars team slots.');
    teamSlots.add(slot);
    if (!Array.isArray(team.roster)) throw new Error('The account transfer contains an invalid Trophy Wars roster.');
    return {
      slot,
      name: requiredText(team.name, 'Trophy Wars team name', 32),
      roster: stripAccountIdentifiers(team.roster),
      updated_at: safeTimestamp(team.updated_at, 'Trophy Wars team date', capturedAt),
    };
  });
  if (trophyProgress.length || trophyTeams.length) {
    tables.gameState.push({
      feature_key: 'trophy-wars-account-progress',
      version: 1,
      state_json: safeJson({ progress: trophyProgress, teams: trophyTeams }, 'Trophy Wars progress'),
      save_kind: 'automatic',
      updated_at: capturedAt,
    });
  }

  for (const companion of snapshot.companions) {
    const cardId = requiredText(companion.card_id, 'companion card ID', 128);
    if (!cardsById.has(cardId)) {
      throw new Error('The account transfer contains a companion whose card is missing.');
    }
    const updatedAt = safeTimestamp(companion.updated_at ?? companion.last_tick, 'companion update date', capturedAt);
    tables.pets.push({
      pet_id: cardId,
      data_json: safeJson(stripAccountIdentifiers(companion), 'companion'),
      updated_at: updatedAt,
    });
  }

  if (snapshot.activeCare) {
    const activeCardId = snapshot.activeCare.card_id;
    if (activeCardId != null && (typeof activeCardId !== 'string' || !cardsById.has(activeCardId))) {
      throw new Error('The account transfer active companion does not belong to the transferred collection.');
    }
    tables.gameState.push({
      feature_key: 'care-account-state',
      version: 1,
      state_json: safeJson(stripAccountIdentifiers(snapshot.activeCare), 'active care state'),
      save_kind: 'automatic',
      updated_at: safeTimestamp(snapshot.activeCare.updated_at, 'active care update date', capturedAt),
    });
  }

  if (snapshot.petSlots.length) {
    const slotNumbers = new Set<number>();
    const slottedCards = new Set<string>();
    const slots = snapshot.petSlots.map((slot) => {
      const cardId = requiredText(slot.card_id, 'Care Den slot card ID', 128);
      if (!cardsById.has(cardId)) {
        throw new Error('The account transfer contains a Care Den slot for a missing card.');
      }
      const slotNumber = safeCount(slot.slot_number, 'Care Den slot number', 1);
      if (slotNumbers.has(slotNumber) || slottedCards.has(cardId)) {
        throw new Error('The account transfer contains duplicate Care Den slots.');
      }
      slotNumbers.add(slotNumber);
      slottedCards.add(cardId);
      return {
        slot_number: slotNumber,
        card_id: cardId,
        created_at: safeTimestamp(slot.created_at, 'Care Den slot date', capturedAt),
      };
    });
    tables.gameState.push({
      feature_key: 'care-pet-slots',
      version: 1,
      state_json: safeJson({ slots }, 'Care Den slots'),
      save_kind: 'automatic',
      updated_at: capturedAt,
    });
  }

  if (snapshot.careBreeding) {
    const breedingCardId = requiredText(snapshot.careBreeding.card_id, 'breeding pet card ID', 128);
    if (!cardsById.has(breedingCardId)) {
      throw new Error('The account transfer contains breeding state for a missing card.');
    }
    tables.gameState.push({
      feature_key: 'care-breeding-progress',
      version: 1,
      state_json: safeJson(stripAccountIdentifiers(snapshot.careBreeding), 'breeding state'),
      save_kind: 'automatic',
      updated_at: safeTimestamp(snapshot.careBreeding.created_at, 'breeding date', capturedAt),
    });
  }

  const profileCosmetics: Record<string, unknown> = {};
  for (const key of PROFILE_COSMETIC_FIELDS) {
    if (snapshot.profile[key] !== undefined && snapshot.profile[key] !== null) {
      profileCosmetics[key] = snapshot.profile[key];
    }
  }
  if (Object.keys(profileCosmetics).length) {
    const localProfileCosmetics = rewriteArtworkPaths(profileCosmetics, stagedArtwork);
    tables.cosmetics.push({
      cosmetic_id: 'profile-appearance',
      data_json: safeJson(localProfileCosmetics, 'profile appearance'),
      updated_at: profileUpdatedAt,
    });
  }

  for (const item of snapshot.cosmeticItems) {
    const itemId = requiredText(item.id, 'cosmetic item ID', 128);
    const key = requiredText(item.key, 'cosmetic key', 128);
    const kind = requiredText(item.kind, 'cosmetic kind', 64);
    const cardId = item.card_id == null ? null : requiredText(item.card_id, 'cosmetic card ID', 128);
    if (cardId && !cardsById.has(cardId)) {
      throw new Error('The account transfer contains a cosmetic attached to a missing card.');
    }
    const acquiredAt = safeTimestamp(item.acquired_at, 'cosmetic acquisition date', capturedAt);
    const cosmeticData: Record<string, unknown> = {
      key,
      kind,
      card_id: cardId,
      acquired_at: acquiredAt,
    };
    for (const field of ['name', 'symbol'] as const) {
      if (typeof item[field] === 'string') cosmeticData[field] = item[field];
    }
    for (const field of ['sticker_x', 'sticker_y'] as const) {
      if (item[field] !== undefined && item[field] !== null) {
        const value = item[field];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new Error(`The account transfer has an invalid cosmetic ${field} position.`);
        }
        cosmeticData[field] = value;
      }
    }
    tables.cosmetics.push({
      cosmetic_id: `item:${itemId}`,
      data_json: safeJson(cosmeticData, 'owned cosmetic'),
      updated_at: acquiredAt,
    });
  }

  for (const assignment of snapshot.freeOutlineAssignments) {
    const cardId = requiredText(assignment.card_id, 'free-outline card ID', 128);
    const key = requiredText(assignment.key, 'free-outline key', 128);
    if (!cardsById.has(cardId)) {
      throw new Error('The account transfer contains a free outline assigned to a missing card.');
    }
    tables.cosmetics.push({
      cosmetic_id: `free-outline:${cardId}`,
      data_json: safeJson({ card_id: cardId, key }, 'free outline assignment'),
      updated_at: capturedAt,
    });
  }

  for (const cardIdValue of snapshot.borderlessCardIds) {
    const cardId = requiredText(cardIdValue, 'borderless card ID', 128);
    if (!cardsById.has(cardId)) {
      throw new Error('The account transfer contains a border preference for a missing card.');
    }
    tables.cosmetics.push({
      cosmetic_id: `borderless:${cardId}`,
      data_json: safeJson({ card_id: cardId, borderless: true }, 'card border preference'),
      updated_at: capturedAt,
    });
  }

  const variantIds = new Set<string>();
  for (const variant of snapshot.ownedVariants) {
    const variantId = requiredText(variant.id, 'owned variant ID', 128);
    if (variantIds.has(variantId)) throw new Error('The account transfer contains duplicate owned variants.');
    variantIds.add(variantId);
    const localVariant: Record<string, unknown> = {
      id: variantId,
      parent_identity: requiredText(variant.parent_identity, 'variant parent identity', 256),
      parent_name: requiredText(variant.parent_name, 'variant parent name', 128),
      label: requiredText(variant.label, 'variant label', 48),
      image_path: variant.image_path ?? null,
      active: variant.active === true,
      discovered_at: variant.discovered_at ?? null,
    };
    const rewrittenVariant = rewriteArtworkPaths(localVariant, stagedArtwork);
    tables.cosmetics.push({
      cosmetic_id: `variant:${variantId}`,
      data_json: safeJson(rewrittenVariant, 'owned variant'),
      updated_at: safeTimestamp(variant.discovered_at, 'variant acquisition date', capturedAt),
    });
  }

  const equippedCardIds = new Set<string>();
  for (const equip of snapshot.equippedVariants) {
    const cardId = requiredText(equip.card_id, 'variant equip card ID', 128);
    const variantId = requiredText(equip.variant_id, 'equipped variant ID', 128);
    if (!cardsById.has(cardId) || !variantIds.has(variantId)) {
      throw new Error('The account transfer contains a variant equip without its owned card and variant.');
    }
    if (equippedCardIds.has(cardId)) {
      throw new Error('The account transfer contains duplicate variant equips for one card.');
    }
    equippedCardIds.add(cardId);
    tables.cosmetics.push({
      cosmetic_id: `variant-equip:${cardId}`,
      data_json: safeJson({ card_id: cardId, variant_id: variantId }, 'equipped variant'),
      updated_at: capturedAt,
    });
  }

  const achievementIds = new Set<string>();
  for (const claim of snapshot.questClaims) {
    const period = claim.period;
    if (period !== 'daily' && period !== 'weekly' && period !== 'lifetime') {
      throw new Error('The account transfer contains an invalid quest claim period.');
    }
    const periodStart = requiredText(claim.period_start, 'quest claim date', 32);
    const questId = requiredText(claim.quest_id, 'claimed quest ID', 128);
    const milestoneTarget = safeCount(claim.milestone_target, 'quest milestone target', 1);
    const achievementId = `online-quest:${period}:${periodStart}:${questId}:${milestoneTarget}`;
    if (achievementIds.has(achievementId)) throw new Error('The account transfer contains duplicate quest claims.');
    achievementIds.add(achievementId);
    const claimedAt = safeTimestamp(claim.claimed_at, 'quest claim date', capturedAt);
    tables.achievements.push({
      achievement_id: achievementId,
      unlocked_at: claimedAt,
      data_json: safeJson({
        period,
        period_start: periodStart,
        quest_id: questId,
        milestone_target: milestoneTarget,
      }, 'settled quest claim'),
    });
  }

  const questStateCapturedAt = safeTimestamp(snapshot.questStateCapturedAt, 'quest snapshot date', capturedAt);
  const currentQuestAssignments = snapshot.questAssignments.map((entry) =>
    mapQuestProgress(entry, entry.period === 'weekly' ? 'weekly' : 'daily', questStateCapturedAt));
  const currentLifetimeProgress = snapshot.lifetimeQuestProgress.map((entry) =>
    mapQuestProgress(entry, 'lifetime', questStateCapturedAt));
  if (currentQuestAssignments.length || currentLifetimeProgress.length || tables.achievements.length) {
    tables.gameState.push({
      feature_key: 'imported-quest-progress',
      version: 1,
      state_json: safeJson({
        captured_at: questStateCapturedAt,
        assignments: currentQuestAssignments,
        lifetime_progress: currentLifetimeProgress,
      }, 'quest progress'),
      save_kind: 'automatic',
      updated_at: questStateCapturedAt,
    });
  }

  const archive: OfflineSaveArchive = {
    format: OFFLINE_SAVE_ARCHIVE_FORMAT,
    formatVersion: OFFLINE_SAVE_ARCHIVE_VERSION,
    schemaVersion: OFFLINE_SCHEMA_VERSION,
    exportedAt: capturedAt,
    profile: {
      username,
      created_at: profileCreatedAt,
      updated_at: profileUpdatedAt,
    },
    slots: [{
      label: 'Imported progress',
      total_xp: safeCount(snapshot.profile.total_xp ?? 0, 'account XP'),
      level: safeCount(snapshot.profile.level ?? 1, 'account level', 1),
      wins: safeCount(snapshot.profile.wins ?? 0, 'win count'),
      losses: safeCount(snapshot.profile.losses ?? 0, 'loss count'),
      matches_played: safeCount(snapshot.profile.matches_played ?? 0, 'match count'),
      created_at: profileCreatedAt,
      updated_at: capturedAt,
      tables,
    }],
    settings: [],
  };

  const validated = parseOfflineSaveArchive(archive, OFFLINE_SCHEMA_VERSION);
  return {
    archive: validated,
    omissions: [...snapshot.omissions],
  };
}

export async function createOfflineAccountTransferFromSnapshot(
  snapshot: OfflineAccountSourceSnapshot,
  stagedArtwork: Record<string, string>,
  options: { createId?: () => string } = {},
): Promise<OfflineAccountTransferResult> {
  const { archive, omissions } = buildOfflineAccountArchive(snapshot, stagedArtwork);
  const transfer = await createOfflineAccountTransfer(snapshot.sourceAccountId, archive, {
    createId: options.createId,
    now: () => snapshot.capturedAt,
  });
  return { transfer, omissions };
}
