import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

export type LocalCard = Record<string, unknown> & {
  id: string;
  name: string;
  copies: number;
  local_art_uri?: string | null;
  rarity?: string | null;
  power?: number;
  category?: string;
  bfa_grade?: number | null;
  graded_copies?: Array<Record<string, unknown>>;
};

export type LocalSave = {
  schemaVersion: 1;
  sourceUserId: string;
  transferredAt: string;
  profile: Record<string, unknown>;
  cards: LocalCard[];
  decks: Array<Record<string, unknown>>;
  matches: Array<Record<string, unknown>>;
  wallet: Record<string, unknown> | null;
  companions: Array<Record<string, unknown>>;
  careState: Record<string, unknown>;
  cosmetics: Record<string, unknown>;
  avatarCosmetics: Record<string, unknown>;
  grading: Array<Record<string, unknown>>;
  petNicknames: Record<string, string>;
  customCardIds: string[];
  raidTemplates: Array<Record<string, unknown>>;
  localSettings: {
    soundEffects: boolean;
    haptics: boolean;
    reducedMotion: boolean;
  };
};

export const LOCAL_SAVE_KEY = 'beast-fusion:offline-save:v1';
export const LOCAL_STAGING_KEY = 'beast-fusion:offline-transfer-staging:v1';

export async function loadLocalSave(): Promise<LocalSave | null> {
  const raw = await AsyncStorage.getItem(LOCAL_SAVE_KEY);
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!isLocalSave(parsed)) {
    throw new Error('This device save is not valid. Restore a recent Beast Fusion backup.');
  }
  return parsed;
}

export async function saveLocalSave(save: LocalSave): Promise<void> {
  if (!isLocalSave(save)) throw new Error('The local save could not be verified.');
  await AsyncStorage.setItem(LOCAL_SAVE_KEY, JSON.stringify(save));
}

export async function clearLocalSave(): Promise<void> {
  const localDirectory = FileSystem.documentDirectory
    ? `${FileSystem.documentDirectory}beast-fusion`
    : null;
  if (localDirectory) {
    await FileSystem.deleteAsync(localDirectory, { idempotent: true });
  }
  await AsyncStorage.multiRemove([LOCAL_SAVE_KEY, LOCAL_STAGING_KEY]);
}

export function isLocalSave(value: unknown): value is LocalSave {
  if (!value || typeof value !== 'object') return false;
  const save = value as Partial<LocalSave>;
  return save.schemaVersion === 1
    && typeof save.sourceUserId === 'string'
    && typeof save.transferredAt === 'string'
    && Boolean(save.profile && typeof save.profile === 'object')
    && Array.isArray(save.cards)
    && Array.isArray(save.decks)
    && Array.isArray(save.matches)
    && Array.isArray(save.companions)
    && Array.isArray(save.raidTemplates);
}
