import type {
  OfflineExplorationTier,
  OfflinePetExploration,
} from '../offline-care-exploration';
import type {
  OfflinePetTrainingStat,
  OfflinePetTrainingStats,
} from '../offline-pet-progression';
import type { OfflinePackOpeningReceipt } from './offline-pack-opening';
export type { OfflinePackOpeningReceipt } from './offline-pack-opening';
export type {
  OfflinePetTrainingStat,
  OfflinePetTrainingStats,
} from '../offline-pet-progression';

export type PlayerProfileRecord = {
  id: string;
  username: string;
  avatar_url: string | null;
  total_xp: number;
  level: number;
  wins: number;
  losses: number;
  matches_played: number;
};

export interface ProfileDataProvider<TProfile extends PlayerProfileRecord = PlayerProfileRecord> {
  getProfile(id: string): Promise<TProfile | null>;
}

export type OfflinePlayerProfile = PlayerProfileRecord & {
  created_at: string;
  updated_at: string;
};

export type OfflineSaveSlot = {
  id: string;
  profile_id: string;
  label: string;
  created_at: string;
  updated_at: string;
  total_xp: number;
  level: number;
  wins: number;
  losses: number;
  matches_played: number;
};

export type OfflineCollectionCard = {
  card_id: string;
  quantity: number;
  card: Record<string, unknown>;
  updated_at: string;
};

export type OfflineGradedCardCopy = {
  id: string;
  card_id: string;
  grade: number | null;
  status: 'pending' | 'graded';
  result_due_at: string | null;
  pending_regrade: boolean;
  regrade_count: number;
  previous_grade: number | null;
  grade_history: number[];
  created_at: string;
  updated_at: string;
};

export type OfflineCardGradeRequest = {
  slotId: string;
  cardId: string;
  requestId: string;
  regradeCopyId?: string | null;
  expedite?: boolean;
};

export type OfflineCardGradeReceipt = {
  copy: OfflineGradedCardCopy;
  coinsSpent: number;
  duplicate: boolean;
};

export type OfflineFusionIngredient = OfflineCollectionCard & {
  ungradedCopies: number;
};

export type OfflineInventoryItem = {
  item_id: string;
  quantity: number;
  data: Record<string, unknown>;
  updated_at: string;
};

export type OfflineDeck = {
  deck_id: string;
  name: string;
  card_ids: string[];
  updated_at: string;
};

export type OfflineDeckSaveRequest = {
  slotId: string;
  deckId?: string | null;
  name: string;
  cardIds: string[];
};

export type OfflinePetCompanion = {
  pet_id: string;
  data: Record<string, unknown>;
  updated_at: string;
};

export type OfflineSaveKind = 'automatic' | 'manual';

export type OfflineSaveArchive = import('./offline-save-archive').OfflineSaveArchive;
export type OfflineAccountTransfer = import('./offline-account-transfer').OfflineAccountTransfer;

export type CurrencyDeltaRequest = {
  slotId: string;
  currency: string;
  delta: number;
  reason: string;
  idempotencyKey: string;
};

export type CurrencyDeltaResult = {
  balance: number;
  duplicate: boolean;
};

export type GameRewardRequest = {
  slotId: string;
  game: string;
  requestId: string;
  outcome: 'win' | 'loss' | 'draw' | 'resigned';
  coins: number;
  accountXp: number;
  levelUpCoinsPerLevel?: number;
  countsAsMatch?: boolean;
  dailyFirstWinBonus?: boolean;
  weeklyBoard?: {
    game: 'chess' | 'checkers' | 'connect_four' | 'blackjack' | 'beastdoku';
    difficulty?: 'easiest' | 'easy' | 'normal' | 'hard';
    scoreDelta?: number;
  };
};

export type GameRewardReceipt = {
  balance: number;
  totalXp: number;
  level: number;
  coins: number;
  accountXp: number;
  levelUpCoins?: number;
  duplicate: boolean;
};

export type OfflineMinigameRewardRequest = {
  slotId: string;
  game: string;
  requestId: string;
  coins: number;
  accountXp: number;
};

export type OfflineMinigameRewardReceipt = {
  balance: number;
  totalXp: number;
  level: number;
  coins: number;
  accountXp: number;
  levelUpCoins: number;
  duplicate: boolean;
};

export type OfflineRoomRaidCosmetic = {
  key: string;
  kind: string;
  name: string;
};

export type OfflineRoomRaidClaimRequest = {
  slotId: string;
  raidRunId: string;
  petId: string;
  rewards: {
    coins: number;
    accountXp: number;
    petXp: number;
    fusionCells: number;
    petPills: number;
    bonusPercent: number;
    cosmetics: OfflineRoomRaidCosmetic[];
  };
};

export type OfflineRoomRaidClaimReceipt = {
  pet: OfflinePetCompanion;
  balance: number;
  totalXp: number;
  accountLevel: number;
  coins: number;
  accountXp: number;
  petXp: number;
  fusionCells: number;
  petPills: number;
  levelUpCoins: number;
  bonusPercent: number;
  cosmetics: OfflineRoomRaidCosmetic[];
  duplicate: boolean;
};

export type OfflineWeeklyLeaderboardClaimRequest = {
  slotId: string;
  game: 'animalquiz' | 'blackjack' | 'chess' | 'checkers' | 'connect_four' | 'beastdoku';
  difficulty?: 'easiest' | 'easy' | 'normal' | 'hard';
  weekStart: string;
  position: number;
  score: number;
};

export type OfflineWeeklyLeaderboardClaimReceipt = {
  game: 'animalquiz' | 'blackjack' | 'chess' | 'checkers' | 'connect_four' | 'beastdoku';
  difficulty?: 'easiest' | 'easy' | 'normal' | 'hard';
  weekStart: string;
  position: number;
  score: number;
  coins: number;
  balance: number;
  mythicCards: OfflineCollectionCard[];
  blessedCrates: number;
  unownedCard: OfflineCollectionCard | null;
  duplicate: boolean;
};

export type OfflineBeastPeggleCardTarget = {
  catalogCardId: string;
  name: string;
  rarity: string;
  element: string;
};

export type OfflineBeastPeggleCardRewardReceipt = {
  card: OfflineCollectionCard | null;
  duplicate: boolean;
};

export type OfflineBeastPeggleRainbowReward = {
  kind: 'coins' | 'card';
  name: string;
  coins: number;
  catalogCardId: string | null;
};

export type OfflinePetFeedRequest = {
  slotId: string;
  petId: string;
  quantity: number;
  requestId: string;
};

export type OfflinePetFeedReceipt = {
  pet: OfflinePetCompanion;
  foodConsumed: number;
  foodRemaining: number;
  feedXp: number;
  passiveXp: number;
  duplicate: boolean;
};

export type OfflinePetCleanRequest = {
  slotId: string;
  petId: string;
  requestId: string;
};

export type OfflinePetCleanReceipt = {
  pet: OfflinePetCompanion;
  rewardKind: 'coins' | 'fusion_cell' | 'extra_xp';
  coins: number;
  fusionCells: number;
  accountXp: number;
  petXp: number;
  passiveXp: number;
  totalXp: number;
  level: number;
  nextCleanAt: string;
  duplicate: boolean;
};

export type OfflinePetLevelRewardKind =
  | 'fusion_cell'
  | 'crate'
  | 'account_xp'
  | 'coins'
  | 'card';

export type OfflinePetLevelReward = {
  level: number;
  kind: OfflinePetLevelRewardKind;
  amount: number;
  name: string;
  card?: OfflineCollectionCard | null;
  crateKey?: string | null;
};

export type OfflinePetLevelClaimReceipt = {
  pet: OfflinePetCompanion;
  rewards: OfflinePetLevelReward[];
  levelsClaimed: number;
  moreLevelsReady: boolean;
  accountXp: number;
  totalXp: number;
  accountLevel: number;
  coins: number;
  fusionCells: number;
  duplicate: boolean;
};

export type OfflinePetPillUseReceipt = {
  pet: OfflinePetCompanion;
  quantity: number;
  pillsUsed: number;
  pillsRemaining: number;
  duplicate: boolean;
};

export type OfflinePetTrainingReceipt = {
  pet: OfflinePetCompanion;
  level: number;
  earnedPoints: number;
  spentPoints: number;
  availablePoints: number;
  stats: OfflinePetTrainingStats;
  stat?: OfflinePetTrainingStat;
  duplicate: boolean;
};

export type OfflinePetExplorationStartRequest = {
  slotId: string;
  petId: string;
  tier: OfflineExplorationTier;
  requestId: string;
};

export type OfflinePetExplorationStartReceipt = {
  pet: OfflinePetCompanion;
  exploration: OfflinePetExploration;
  hungerAfter: number;
  passiveXp: number;
  duplicate: boolean;
};

export type OfflinePetExplorationReturnRequest = {
  slotId: string;
  petId: string;
  explorationId: string;
};

export type OfflinePetExplorationTapRequest = {
  slotId: string;
  petId: string;
  explorationId: string;
  tapCount: number;
  requestId: string;
};

export type OfflinePetExplorationTapReceipt = {
  pet: OfflinePetCompanion;
  taps: number;
  requiredTaps: number;
  remainingTaps: number;
  duplicate: boolean;
};

export type OfflinePetExplorationReturnReceipt = {
  pet: OfflinePetCompanion;
  rewardKind: 'coins' | 'food' | 'pet_xp' | 'animal_card' | 'injury' | 'card_pool_unavailable';
  coins: number;
  food: number;
  foodRemaining: number;
  petXp: number;
  passiveXp: number;
  hungerAfter: number;
  accountXp: number;
  totalXp: number;
  level: number;
  cardId: string | null;
  cardName: string | null;
  card: OfflineCollectionCard | null;
  companion: OfflinePetCompanion | null;
  injuryUntil: string | null;
  duplicate: boolean;
};

export interface OfflineDataProvider extends ProfileDataProvider<OfflinePlayerProfile> {
  initialize(): Promise<void>;
  listProfiles(): Promise<OfflinePlayerProfile[]>;
  createProfile(username: string): Promise<OfflinePlayerProfile>;
  getActiveProfileId(): Promise<string | null>;
  listSaveSlots(profileId: string): Promise<OfflineSaveSlot[]>;
  listCollectionCards(slotId: string): Promise<OfflineCollectionCard[]>;
  listGradedCardCopies(slotId: string): Promise<OfflineGradedCardCopy[]>;
  submitCardGrade(request: OfflineCardGradeRequest): Promise<OfflineCardGradeReceipt>;
  listInventory(slotId: string): Promise<OfflineInventoryItem[]>;
  listDecks(slotId: string): Promise<OfflineDeck[]>;
  saveDeck(request: OfflineDeckSaveRequest): Promise<OfflineDeck>;
  deleteDeck(slotId: string, deckId: string): Promise<void>;
  claimStarterArenaDeck(slotId: string): Promise<OfflineDeck>;
  listPets(slotId: string): Promise<OfflinePetCompanion[]>;
  createSaveSlot(profileId: string, label: string): Promise<OfflineSaveSlot>;
  getActiveSaveSlot(profileId: string): Promise<OfflineSaveSlot | null>;
  selectSaveSlot(profileId: string, slotId: string): Promise<void>;
  exportProfile(profileId: string): Promise<OfflineSaveArchive>;
  importProfile(archive: unknown): Promise<OfflinePlayerProfile>;
  importAccountTransfer(transfer: unknown): Promise<OfflinePlayerProfile>;
  getWalletBalance(slotId: string, currency: string): Promise<number>;
  applyCurrencyDelta(request: CurrencyDeltaRequest): Promise<CurrencyDeltaResult>;
  settleGameReward(request: GameRewardRequest): Promise<GameRewardReceipt>;
  awardMinigameReward(request: OfflineMinigameRewardRequest): Promise<OfflineMinigameRewardReceipt>;
  claimOfflineRoomRaidReward(request: OfflineRoomRaidClaimRequest): Promise<OfflineRoomRaidClaimReceipt>;
  claimOfflineWeeklyLeaderboardReward(
    request: OfflineWeeklyLeaderboardClaimRequest,
  ): Promise<OfflineWeeklyLeaderboardClaimReceipt>;
  prepareOfflineBeastPeggleCardTarget(slotId: string, levelId: string): Promise<OfflineBeastPeggleCardTarget | null>;
  prepareOfflineBeastPeggleRainbowReward(slotId: string, levelId: string): Promise<OfflineBeastPeggleRainbowReward>;
  awardOfflineBeastPeggleCard(
    slotId: string,
    levelId: string,
    catalogCardId: string,
    source?: 'target' | 'rainbow',
  ): Promise<OfflineBeastPeggleCardRewardReceipt>;
  feedPet(request: OfflinePetFeedRequest): Promise<OfflinePetFeedReceipt>;
  cleanPet(request: OfflinePetCleanRequest): Promise<OfflinePetCleanReceipt>;
  claimPetLevels(
    slotId: string,
    petId: string,
    claimAll: boolean,
    requestId: string,
  ): Promise<OfflinePetLevelClaimReceipt>;
  usePetPills(
    slotId: string,
    petId: string,
    quantity: number,
    requestId: string,
  ): Promise<OfflinePetPillUseReceipt>;
  investPetTraining(
    slotId: string,
    petId: string,
    stat: OfflinePetTrainingStat,
    requestId: string,
  ): Promise<OfflinePetTrainingReceipt>;
  startPetExploration(request: OfflinePetExplorationStartRequest): Promise<OfflinePetExplorationStartReceipt>;
  tapPetExploration(request: OfflinePetExplorationTapRequest): Promise<OfflinePetExplorationTapReceipt>;
  returnPetExploration(request: OfflinePetExplorationReturnRequest): Promise<OfflinePetExplorationReturnReceipt>;
  openInventoryPack(request: OfflinePackOpenRequest): Promise<OfflinePackOpeningReceipt>;
  purchaseOfflinePack(request: OfflinePackPurchaseRequest): Promise<OfflinePackPurchaseReceipt>;
  listFusionIngredients(slotId: string): Promise<OfflineFusionIngredient[]>;
  createFusion(request: OfflineFusionCreateRequest): Promise<OfflineFusionCreateReceipt>;
  saveGameState<T>(
    slotId: string,
    featureKey: string,
    version: number,
    state: T,
    saveKind?: OfflineSaveKind,
  ): Promise<void>;
  loadGameState<T>(slotId: string, featureKey: string): Promise<T | null>;
}

export type OfflinePackOpenRequest = {
  slotId: string;
  packKey: string;
  requestId: string;
};

export type OfflinePackPurchaseRequest = {
  slotId: string;
  packKey: string;
  quantity: number;
  requestId: string;
};

export type OfflinePackPurchaseReceipt = {
  packKey: string;
  packName: string;
  pricePerPack: number;
  purchasedQuantity: number;
  bonusQuantity: number;
  receivedQuantity: number;
  coinsSpent: number;
  balance: number;
  inventoryQuantity: number;
  duplicate: boolean;
};

export type OfflineFusionCreateRequest = {
  slotId: string;
  requestId: string;
  parentCardIds: string[];
  element: string;
  secondaryElement: string | null;
  tertiaryElement: string | null;
  power: number;
  mythicUpgrade: boolean;
  confirmedDuplicate: boolean;
};

export type OfflineFusionCreateReceipt = {
  card: OfflineCollectionCard;
  parentCount: number;
  rarity: string;
  fusionBonus: number;
  coinsSpent: number;
  accountXp: number;
  balance: number;
  totalXp: number;
  level: number;
  duplicateRecipe: boolean;
  duplicate: boolean;
};
