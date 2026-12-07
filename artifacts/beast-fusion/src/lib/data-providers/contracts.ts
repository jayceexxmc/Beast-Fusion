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

export type OfflineSaveKind = 'automatic' | 'manual';

export type OfflineSaveArchive = import('./offline-save-archive').OfflineSaveArchive;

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
};

export type GameRewardReceipt = {
  balance: number;
  totalXp: number;
  level: number;
  coins: number;
  accountXp: number;
  duplicate: boolean;
};

export interface OfflineDataProvider extends ProfileDataProvider<OfflinePlayerProfile> {
  initialize(): Promise<void>;
  listProfiles(): Promise<OfflinePlayerProfile[]>;
  createProfile(username: string): Promise<OfflinePlayerProfile>;
  getActiveProfileId(): Promise<string | null>;
  listSaveSlots(profileId: string): Promise<OfflineSaveSlot[]>;
  createSaveSlot(profileId: string, label: string): Promise<OfflineSaveSlot>;
  getActiveSaveSlot(profileId: string): Promise<OfflineSaveSlot | null>;
  selectSaveSlot(profileId: string, slotId: string): Promise<void>;
  exportProfile(profileId: string): Promise<OfflineSaveArchive>;
  importProfile(archive: unknown): Promise<OfflinePlayerProfile>;
  getWalletBalance(slotId: string, currency: string): Promise<number>;
  applyCurrencyDelta(request: CurrencyDeltaRequest): Promise<CurrencyDeltaResult>;
  settleGameReward(request: GameRewardRequest): Promise<GameRewardReceipt>;
  saveGameState<T>(
    slotId: string,
    featureKey: string,
    version: number,
    state: T,
    saveKind?: OfflineSaveKind,
  ): Promise<void>;
  loadGameState<T>(slotId: string, featureKey: string): Promise<T | null>;
}
