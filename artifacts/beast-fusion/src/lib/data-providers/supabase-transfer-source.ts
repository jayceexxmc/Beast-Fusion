import type { SupabaseClient } from '@supabase/supabase-js';

const PAGE_SIZE = 500;
const MAX_SOURCE_ROWS = 250_000;
const MAX_TRAINING_ROWS = 50_000;
const PET_TRAINING_STATS = ['strength', 'luck', 'beauty', 'speed', 'endurance'] as const;
const ZERO_PET_TRAINING_STATS = {
  strength: 0,
  luck: 0,
  beauty: 0,
  speed: 0,
  endurance: 0,
};

type SourceRecord = Record<string, unknown>;
type OwnedTable = 'cards' | 'decks' | 'bf_companions' | 'bf_care_pet_slots';
type SourceWalletTable = 'bf_wallets' | 'bf_care_wallets' | 'bf_care_active' | 'bf_care_breeding';

export type OfflineAccountSourceSnapshot = {
  /** Kept in memory only so the transfer envelope can derive its one-way account fingerprint. */
  sourceAccountId: string;
  capturedAt: string;
  profile: SourceRecord;
  cards: SourceRecord[];
  gradedCopies: SourceRecord[];
  gradedCopiesExcludedInTrade: number;
  decks: SourceRecord[];
  coinWallet: SourceRecord | null;
  careWallet: SourceRecord | null;
  companions: SourceRecord[];
  petSlots: SourceRecord[];
  activeCare: SourceRecord | null;
  careBreeding: SourceRecord | null;
  inventory: SourceRecord;
  cosmeticItems: SourceRecord[];
  freeOutlineAssignments: SourceRecord[];
  borderlessCardIds: string[];
  ownedVariants: SourceRecord[];
  equippedVariants: SourceRecord[];
  questAssignments: SourceRecord[];
  lifetimeQuestProgress: SourceRecord[];
  questClaims: SourceRecord[];
  questStateCapturedAt: string;
  trophyWars: {
    ownedTrophies: SourceRecord[];
    progress: SourceRecord[];
    teams: SourceRecord[];
  };
  artworkPaths: string[];
  omissions: string[];
};

function isRecord(value: unknown): value is SourceRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function trainingPointCount(value: unknown, stat: string): number {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(parsed) || (parsed as number) < 0) {
    throw new Error(`The account returned an invalid ${stat} training total.`);
  }
  return parsed as number;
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

function collectArtworkPaths(value: unknown, paths: Set<string>) {
  if (Array.isArray(value)) {
    for (const entry of value) collectArtworkPaths(entry, paths);
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    if (
      typeof entry === 'string'
      && /(?:image|art|avatar|photo|background|portrait).*(?:path|url)|(?:path|url).*(?:image|art|avatar|photo|background|portrait)/.test(normalizedKey)
      && entry.trim()
    ) {
      paths.add(entry);
    } else if (entry && typeof entry === 'object') {
      collectArtworkPaths(entry, paths);
    }
  }
}

async function readOwnedRows(
  db: SupabaseClient,
  table: OwnedTable,
  ownerColumn: 'owner_id' | 'user_id',
  ownerId: string,
  orderColumn: 'id' | 'card_id' | 'slot_number',
): Promise<SourceRecord[]> {
  const results: SourceRecord[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    if (offset >= MAX_SOURCE_ROWS) throw new Error(`The account has too many ${table} records to transfer safely.`);
    const { data, error } = await db.from(table)
      .select('*')
      .eq(ownerColumn, ownerId)
      .order(orderColumn, { ascending: true })
      .range(offset, Math.min(offset + PAGE_SIZE - 1, MAX_SOURCE_ROWS - 1));
    if (error) throw new Error(`Could not read the account's ${table} records: ${error.message}`);
    const page = (data ?? []) as SourceRecord[];
    results.push(...page);
    if (page.length < PAGE_SIZE) return results;
  }
}

async function readOwnedSingle(
  db: SupabaseClient,
  table: SourceWalletTable,
  ownerId: string,
): Promise<SourceRecord | null> {
  const { data, error } = await db.from(table).select('*').eq('user_id', ownerId).maybeSingle();
  if (error) throw new Error(`Could not read the account's ${table} data: ${error.message}`);
  return isRecord(data) ? data : null;
}

export async function readOfflineAccountSourceSnapshot(
  db: SupabaseClient,
  options: { now?: () => string } = {},
): Promise<OfflineAccountSourceSnapshot> {
  const { data: authData, error: authError } = await db.auth.getUser();
  const userId = authData.user?.id;
  if (authError || !userId) throw new Error('Sign in to the online account before preparing a transfer.');

  const [
    profileResult,
    cards,
    gradingResult,
    decks,
    coinWallet,
    careWallet,
    companions,
    petSlots,
    activeCare,
    careBreeding,
    inventoryResult,
    petTrainingResult,
  ] = await Promise.all([
    db.from('profiles').select('*').eq('id', userId).maybeSingle(),
    readOwnedRows(db, 'cards', 'owner_id', userId, 'id'),
    db.rpc('bf_offline_transfer_grading_state'),
    readOwnedRows(db, 'decks', 'owner_id', userId, 'id'),
    readOwnedSingle(db, 'bf_wallets', userId),
    readOwnedSingle(db, 'bf_care_wallets', userId),
    readOwnedRows(db, 'bf_companions', 'user_id', userId, 'card_id'),
    readOwnedRows(db, 'bf_care_pet_slots', 'user_id', userId, 'slot_number'),
    readOwnedSingle(db, 'bf_care_active', userId),
    readOwnedSingle(db, 'bf_care_breeding', userId),
    db.rpc('bf_offline_transfer_inventory_state'),
    db.rpc('bf_offline_transfer_pet_training_state'),
  ]);
  if (profileResult.error) throw new Error(`Could not read the online player profile: ${profileResult.error.message}`);
  if (!isRecord(profileResult.data)) throw new Error('The signed-in account has no player profile to transfer.');
  if (gradingResult.error) {
    throw new Error(`Could not read graded card copies without settling pending results: ${gradingResult.error.message}`);
  }
  if (!isRecord(gradingResult.data) || !Array.isArray(gradingResult.data.copies)) {
    throw new Error('The account returned an invalid read-only graded-card snapshot.');
  }
  if (inventoryResult.error) {
    throw new Error(`Could not read owned inventory without changing it: ${inventoryResult.error.message}`);
  }
  if (
    !isRecord(inventoryResult.data)
    || !Array.isArray(inventoryResult.data.crate_items)
    || !isRecord(inventoryResult.data.ranked_items)
    || !Array.isArray(inventoryResult.data.graded_packs)
    || !Array.isArray(inventoryResult.data.treasures)
    || !Array.isArray(inventoryResult.data.treasure_favorites)
  ) {
    throw new Error('The account returned an invalid read-only inventory snapshot.');
  }
  if (petTrainingResult.error) {
    throw new Error(`Could not read Care Den training without changing it: ${petTrainingResult.error.message}`);
  }
  if (!Array.isArray(petTrainingResult.data) || petTrainingResult.data.length > MAX_TRAINING_ROWS) {
    throw new Error('The account returned an invalid read-only pet training snapshot.');
  }
  const ownedCardIds = new Set(
    cards.map((card) => card.id).filter((cardId): cardId is string => typeof cardId === 'string'),
  );
  const companionCardIds = new Set(
    companions.map((companion) => companion.card_id)
      .filter((cardId): cardId is string => typeof cardId === 'string'),
  );
  const trainingByCardId = new Map<string, Record<(typeof PET_TRAINING_STATS)[number], number>>();
  for (const entry of petTrainingResult.data) {
    if (!isRecord(entry) || typeof entry.card_id !== 'string' || !entry.card_id.trim()) {
      throw new Error('The account returned a pet training row without a valid card ID.');
    }
    if (!ownedCardIds.has(entry.card_id) || !companionCardIds.has(entry.card_id)) {
      throw new Error('The account returned pet training for a card outside this transfer.');
    }
    if (trainingByCardId.has(entry.card_id) || !isRecord(entry.training_stats)) {
      throw new Error('The account returned duplicate or incomplete pet training data.');
    }
    const sourceStats = entry.training_stats;
    const stats = Object.fromEntries(
      PET_TRAINING_STATS.map((stat) => [
        stat,
        trainingPointCount(sourceStats[stat], stat),
      ]),
    ) as Record<(typeof PET_TRAINING_STATS)[number], number>;
    trainingByCardId.set(entry.card_id, stats);
  }
  const companionsWithTraining = companions.map((companion) => ({
    ...companion,
    training_stats: typeof companion.card_id === 'string'
      ? trainingByCardId.get(companion.card_id) ?? ZERO_PET_TRAINING_STATS
      : ZERO_PET_TRAINING_STATS,
  }));
  const excludedInTradeValue = gradingResult.data.excluded_in_trade;
  const gradedCopiesExcludedInTrade = typeof excludedInTradeValue === 'number'
    && Number.isSafeInteger(excludedInTradeValue)
    && excludedInTradeValue >= 0
    ? excludedInTradeValue
    : null;
  if (
    gradedCopiesExcludedInTrade === null
    || gradingResult.data.copies.some((copy) => !isRecord(copy))
  ) {
    throw new Error('The account returned invalid graded-card transfer data.');
  }
  const [
    { data: cosmeticsData, error: cosmeticsError },
    { data: discoveryArtData, error: discoveryArtError },
    { data: questData, error: questError },
    { data: trophyWarsData, error: trophyWarsError },
  ] =
    await Promise.all([
      db.rpc('bf_cosmetics_state'),
      db.rpc('bf_discovery_art_state'),
      db.rpc('bf_offline_transfer_quest_state'),
      db.rpc('bf_trophy_wars_state'),
    ]);
  if (cosmeticsError) throw new Error(`Could not read owned cosmetics: ${cosmeticsError.message}`);
  if (discoveryArtError) throw new Error(`Could not read owned card variants: ${discoveryArtError.message}`);
  if (questError) {
    throw new Error(`Could not read quest progress without creating or changing assignments: ${questError.message}`);
  }
  if (trophyWarsError) {
    throw new Error(`Could not read Trophy Wars inventory and progress: ${trophyWarsError.message}`);
  }
  if (
    !isRecord(cosmeticsData)
    || !Array.isArray(cosmeticsData.items)
    || !Array.isArray(cosmeticsData.free_outline_assignments)
    || !Array.isArray(cosmeticsData.borderless_card_ids)
    || !isRecord(discoveryArtData)
    || !Array.isArray(discoveryArtData.variants)
    || !Array.isArray(discoveryArtData.equips)
  ) {
    throw new Error('The account returned incomplete cosmetic or variant transfer data.');
  }
  const cosmeticItems = cosmeticsData.items.filter(isRecord);
  const freeOutlineAssignments = cosmeticsData.free_outline_assignments.filter(isRecord);
  const borderlessCardIds = cosmeticsData.borderless_card_ids.filter((value): value is string => typeof value === 'string');
  const ownedVariants = discoveryArtData.variants.filter(isRecord);
  const equippedVariants = discoveryArtData.equips.filter(isRecord);
  if (
    cosmeticItems.length !== cosmeticsData.items.length
    || freeOutlineAssignments.length !== cosmeticsData.free_outline_assignments.length
    || borderlessCardIds.length !== cosmeticsData.borderless_card_ids.length
    || ownedVariants.length !== discoveryArtData.variants.length
    || equippedVariants.length !== discoveryArtData.equips.length
    || ownedVariants.some((variant) => variant.owned !== true)
  ) {
    throw new Error('The account returned invalid cosmetic or owned-variant records.');
  }
  if (
    !isRecord(questData)
    || typeof questData.captured_at !== 'string'
    || !Array.isArray(questData.assignments)
    || !Array.isArray(questData.lifetime_progress)
    || !Array.isArray(questData.claims)
    || questData.assignments.some((entry) => !isRecord(entry))
    || questData.lifetime_progress.some((entry) => !isRecord(entry))
    || questData.claims.some((entry) => !isRecord(entry))
  ) {
    throw new Error('The account returned incomplete quest transfer data.');
  }
  if (
    !isRecord(trophyWarsData)
    || !Array.isArray(trophyWarsData.owned_trophies)
    || !Array.isArray(trophyWarsData.trophy_progress)
    || !Array.isArray(trophyWarsData.teams)
    || trophyWarsData.owned_trophies.length > MAX_SOURCE_ROWS
    || trophyWarsData.trophy_progress.length > MAX_SOURCE_ROWS
    || trophyWarsData.teams.length > 100
  ) {
    throw new Error('The account returned incomplete Trophy Wars transfer data.');
  }
  const ownedTrophies = trophyWarsData.owned_trophies.filter(isRecord);
  const trophyProgress = trophyWarsData.trophy_progress.filter(isRecord);
  const teams = trophyWarsData.teams.filter(isRecord);
  if (
    ownedTrophies.length !== trophyWarsData.owned_trophies.length
    || trophyProgress.length !== trophyWarsData.trophy_progress.length
    || teams.length !== trophyWarsData.teams.length
    || ownedTrophies.some((trophy) =>
      typeof trophy.id !== 'string'
      || !trophy.id.trim()
      || typeof trophy.name !== 'string'
      || !trophy.name.trim()
      || typeof trophy.image_path !== 'string'
      || !trophy.image_path.trim()
      || typeof trophy.active !== 'boolean'
      || !Number.isSafeInteger(Number(trophy.quantity))
      || Number(trophy.quantity) < 1
      || !Number.isSafeInteger(Number(trophy.invaluable_quantity ?? 0))
      || Number(trophy.invaluable_quantity ?? 0) < 0
      || !Number.isSafeInteger(Number(trophy.monochrome_quantity ?? 0))
      || Number(trophy.monochrome_quantity ?? 0) < 0
      || Number(trophy.invaluable_quantity ?? 0) + Number(trophy.monochrome_quantity ?? 0) > Number(trophy.quantity))
    || trophyProgress.some((entry) =>
      typeof entry.trophy_id !== 'string'
      || !entry.trophy_id.trim()
      || !Number.isSafeInteger(Number(entry.wins))
      || Number(entry.wins) < 0
      || !Number.isSafeInteger(Number(entry.xp_total ?? 0))
      || Number(entry.xp_total ?? 0) < 0
      || !Number.isSafeInteger(Number(entry.upgrades_used ?? 0))
      || Number(entry.upgrades_used ?? 0) < 0
      || (entry.gold_unlocked_at != null
        && (typeof entry.gold_unlocked_at !== 'string' || !Number.isFinite(Date.parse(entry.gold_unlocked_at)))))
    || teams.some((team) =>
      !Number.isSafeInteger(Number(team.slot))
      || Number(team.slot) < 1
      || typeof team.name !== 'string'
      || !Array.isArray(team.roster))
  ) {
    throw new Error('The account returned invalid Trophy Wars transfer records.');
  }

  const profileWithoutAccountId = Object.fromEntries(
    Object.entries(profileResult.data).filter(([key]) => key.toLowerCase() !== 'id'),
  );
  const profile = stripAccountIdentifiers(profileWithoutAccountId) as SourceRecord;
  const safeCards = stripAccountIdentifiers(cards) as SourceRecord[];
  const safeGradedCopies = stripAccountIdentifiers(gradingResult.data.copies) as SourceRecord[];
  const safeDecks = stripAccountIdentifiers(decks) as SourceRecord[];
  const safeCoinWallet = coinWallet ? stripAccountIdentifiers(coinWallet) as SourceRecord : null;
  const safeCareWallet = careWallet ? stripAccountIdentifiers(careWallet) as SourceRecord : null;
  const safeCompanions = stripAccountIdentifiers(companionsWithTraining) as SourceRecord[];
  const safePetSlots = stripAccountIdentifiers(petSlots) as SourceRecord[];
  const safeActiveCare = activeCare ? stripAccountIdentifiers(activeCare) as SourceRecord : null;
  const safeCareBreeding = careBreeding ? stripAccountIdentifiers(careBreeding) as SourceRecord : null;
  const safeCosmeticItems = stripAccountIdentifiers(cosmeticItems) as SourceRecord[];
  const safeFreeOutlineAssignments = stripAccountIdentifiers(freeOutlineAssignments) as SourceRecord[];
  const safeOwnedVariants = stripAccountIdentifiers(ownedVariants) as SourceRecord[];
  const safeEquippedVariants = stripAccountIdentifiers(equippedVariants) as SourceRecord[];
  const safeQuestAssignments = stripAccountIdentifiers(questData.assignments) as SourceRecord[];
  const safeLifetimeQuestProgress = stripAccountIdentifiers(questData.lifetime_progress) as SourceRecord[];
  const safeQuestClaims = stripAccountIdentifiers(questData.claims) as SourceRecord[];
  const safeTrophyWars = stripAccountIdentifiers({
    ownedTrophies,
    progress: trophyProgress,
    teams,
  }) as {
    ownedTrophies: SourceRecord[];
    progress: SourceRecord[];
    teams: SourceRecord[];
  };
  const safeInventory = stripAccountIdentifiers(inventoryResult.data) as SourceRecord;
  const artworkPaths = new Set<string>();
  collectArtworkPaths(profile, artworkPaths);
  collectArtworkPaths(safeCards, artworkPaths);
  collectArtworkPaths(safeCompanions, artworkPaths);
  collectArtworkPaths(safeOwnedVariants, artworkPaths);
  collectArtworkPaths(safeInventory, artworkPaths);
  collectArtworkPaths(safeTrophyWars.ownedTrophies, artworkPaths);

  return {
    sourceAccountId: userId,
    capturedAt: (options.now ?? (() => new Date().toISOString()))(),
    profile,
    cards: safeCards,
    gradedCopies: safeGradedCopies,
    gradedCopiesExcludedInTrade,
    decks: safeDecks,
    coinWallet: safeCoinWallet,
    careWallet: safeCareWallet,
    companions: safeCompanions,
    petSlots: safePetSlots,
    activeCare: safeActiveCare,
    careBreeding: safeCareBreeding,
    inventory: safeInventory,
    cosmeticItems: safeCosmeticItems,
    freeOutlineAssignments: safeFreeOutlineAssignments,
    borderlessCardIds,
    ownedVariants: safeOwnedVariants,
    equippedVariants: safeEquippedVariants,
    questAssignments: safeQuestAssignments,
    lifetimeQuestProgress: safeLifetimeQuestProgress,
    questClaims: safeQuestClaims,
    questStateCapturedAt: questData.captured_at,
    trophyWars: safeTrophyWars,
    artworkPaths: [...artworkPaths].sort(),
    omissions: [
      ...(gradedCopiesExcludedInTrade > 0
        ? [`${gradedCopiesExcludedInTrade} graded copies in active trades were excluded from the transfer`]
        : []),
      'specialized pack/treasure gameplay and full Care Den activity history are not available yet',
      'avatar cosmetics, level rewards, and browser preferences are not transferred yet',
      'Trophy Wars active matches, multiplayer, weekly standings, and online reward history are not transferred',
      'other mode-specific saves and history are not transferred until their local games are ported',
    ],
  };
}
