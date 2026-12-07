import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { getTransferClient } from './mobile-supabase';
import {
  LOCAL_SAVE_KEY,
  LOCAL_STAGING_KEY,
  type LocalCard,
  type LocalSave,
  saveLocalSave,
} from './local-save';

export type TransferProgress = {
  label: string;
  current: number;
  total: number;
};

type StorageLocation = { bucket: string; path: string };

function displayArtPath(card: Record<string, unknown>): string | null {
  const privatePath = card.discovery_private_image_path;
  if (
    typeof privatePath === 'string'
    && (card.discovery_art_status === 'pending' || card.discovery_art_status === 'revision')
  ) {
    return `discovery:${privatePath}`;
  }

  const imagePath = typeof card.image_path === 'string' ? card.image_path : null;
  const sharedPath = typeof card.shared_image_path === 'string' ? card.shared_image_path : null;
  if (
    sharedPath
    && card.category === 'Fusion'
    && imagePath
    && isGeneratedFusionArt(card)
  ) {
    return `shared:${sharedPath}`;
  }
  return imagePath ?? (sharedPath ? `shared:${sharedPath}` : null);
}

function isGeneratedFusionArt(card: Record<string, unknown>): boolean {
  const path = card.image_path;
  const ownerId = card.owner_id;
  const cardId = card.id;
  if (
    card.category !== 'Fusion'
    || typeof path !== 'string'
    || typeof ownerId !== 'string'
    || typeof cardId !== 'string'
  ) return false;
  if (path === `${ownerId}/reward-fusions/${cardId}.jpg`) return true;
  const prefix = `${ownerId}/fusions/`;
  const generatedPrefix = `${prefix}generated/`;
  if (path.startsWith(generatedPrefix)) {
    return /^[0-9a-f-]{36}\.jpg$/i.test(path.slice(generatedPrefix.length));
  }
  return path === `${prefix}${cardId}.jpg`;
}

function storageLocation(path: string): StorageLocation {
  if (path.startsWith('discovery:')) {
    return { bucket: 'discovery-art', path: path.slice('discovery:'.length) };
  }
  if (path.startsWith('shared:')) {
    return { bucket: 'catalog-art', path: path.slice('shared:'.length) };
  }
  return { bucket: 'card-art', path };
}

function fileExtension(path: string): string {
  const candidate = path.split('?')[0]?.split('.').pop()?.toLowerCase() ?? '';
  return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4'].includes(candidate) ? candidate : 'jpg';
}

async function fetchAllOwnedCards(userId: string): Promise<Record<string, unknown>[]> {
  const db = getTransferClient();
  const cards: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db
      .from('cards')
      .select('*')
      .eq('owner_id', userId)
      .gt('copies', 0)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + 499);
    if (error) throw new Error('Could not read your collection. Check your connection and try again.');
    const page = (data ?? []) as Record<string, unknown>[];
    cards.push(...page);
    if (page.length < 500) return cards;
  }
}

async function requiredRpc<T>(name: string, label: string): Promise<T> {
  const { data, error } = await getTransferClient().rpc(name);
  if (error) throw new Error(`${label} could not be transferred. Check your connection and retry.`);
  return data as T;
}

async function downloadCardArt(card: LocalCard): Promise<string | null> {
  const path = displayArtPath(card);
  if (!path) return null;
  if (!/^[0-9a-f-]{36}$/i.test(card.id)) {
    throw new Error('A card record has an invalid ID, so its artwork cannot be saved safely.');
  }

  const location = storageLocation(path);
  const ext = fileExtension(location.path);
  const directory = `${FileSystem.documentDirectory}beast-fusion/artwork/cards/`;
  const destination = `${directory}${card.id}.${ext}`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });

  const existing = await FileSystem.getInfoAsync(destination);
  if (existing.exists) return destination;

  const { data, error } = await getTransferClient()
    .storage
    .from(location.bucket)
    .createSignedUrl(location.path, 600);
  if (error || !data?.signedUrl) {
    throw new Error(`Artwork for ${card.name} could not be downloaded. Retry the transfer while online.`);
  }
  const downloaded = await FileSystem.downloadAsync(data.signedUrl, destination);
  if (downloaded.status < 200 || downloaded.status >= 300) {
    await FileSystem.deleteAsync(destination, { idempotent: true });
    throw new Error(`Artwork for ${card.name} did not download successfully. Retry the transfer.`);
  }
  return downloaded.uri;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export async function transferPlayerToDevice(
  email: string,
  password: string,
  onProgress: (progress: TransferProgress) => void,
): Promise<LocalSave> {
  if (await AsyncStorage.getItem(LOCAL_SAVE_KEY)) {
    throw new Error('This device already has a local game save. Back it up before replacing it.');
  }

  const db = getTransferClient();
  const { data: authData, error: authError } = await db.auth.signInWithPassword({ email, password });
  if (authError || !authData.user) {
    throw new Error('Sign-in failed. Check the email and password for your Beast Fusion account.');
  }

  try {
    const userId = authData.user.id;
    const stagedRaw = await AsyncStorage.getItem(LOCAL_STAGING_KEY);
    let save: LocalSave;

    if (stagedRaw) {
      const staged = JSON.parse(stagedRaw) as LocalSave;
      if (staged.sourceUserId !== userId) {
        throw new Error('A transfer for another account is waiting on this device. Restore it or clear the transfer first.');
      }
      save = staged;
    } else {
      onProgress({ label: 'Checking account data', current: 0, total: 1 });
      const [
        profileResult,
        cardsResult,
        decksResult,
        matchesResult,
        walletResult,
        companionsResult,
        careState,
        cosmetics,
        avatarCosmetics,
        grading,
        petNicknames,
        customCardIds,
        raidBoard,
      ] = await Promise.all([
        db.from('profiles').select('*').eq('id', userId).maybeSingle(),
        fetchAllOwnedCards(userId),
        db.from('decks').select('*').eq('owner_id', userId).order('updated_at', { ascending: false }),
        db.from('matches').select('*').eq('owner_id', userId).order('created_at', { ascending: false }).limit(100),
        db.from('bf_wallets').select('*').eq('user_id', userId).maybeSingle(),
        db.from('bf_companions').select('*').eq('user_id', userId).order('level', { ascending: false }),
        requiredRpc<Record<string, unknown>>('bf_care_state', 'Care Den progress'),
        requiredRpc<Record<string, unknown>>('bf_cosmetics_state', 'Card cosmetics'),
        requiredRpc<Record<string, unknown>>('bf_avatar_cosmetics_state', 'Avatar cosmetics'),
        requiredRpc<Array<Record<string, unknown>>>('bf_card_grading_state', 'BFA grading'),
        requiredRpc<Record<string, string>>('bf_care_pet_nicknames', 'Pet nicknames'),
        requiredRpc<string[]>('bf_custom_card_owned_ids', 'Custom card ownership'),
        requiredRpc<Record<string, unknown>>('bf_room_raid_board', 'Room Raid templates'),
      ]);

      if (profileResult.error || !profileResult.data) {
        throw new Error('Your player profile could not be transferred. Check your connection and retry.');
      }
      if (decksResult.error) throw new Error('Your saved decks could not be transferred. Retry while online.');
      if (matchesResult.error) throw new Error('Your match history could not be transferred. Retry while online.');
      if (walletResult.error) throw new Error('Your coin balance could not be transferred. Retry while online.');
      if (companionsResult.error) throw new Error('Your pet progression could not be transferred. Retry while online.');

      const gradesByCard = new Map<string, Array<Record<string, unknown>>>();
      for (const row of grading ?? []) {
        const cardId = typeof row.card_id === 'string' ? row.card_id : '';
        if (!cardId) continue;
        gradesByCard.set(cardId, [...(gradesByCard.get(cardId) ?? []), row]);
      }
      const nicknameMap = petNicknames && typeof petNicknames === 'object' ? petNicknames : {};
      const ownedCustomIds = Array.isArray(customCardIds) ? customCardIds : [];
      const cards = (cardsResult as Record<string, unknown>[]).map((row): LocalCard => {
        if (
          typeof row.id !== 'string'
          || typeof row.name !== 'string'
          || typeof row.copies !== 'number'
        ) {
          throw new Error('A card record is incomplete, so the transfer cannot be verified.');
        }
        return {
          ...row,
          id: row.id,
          name: row.name,
          copies: row.copies,
          pet_nickname: nicknameMap[row.id] ?? null,
          is_custom_card: ownedCustomIds.includes(row.id),
          graded_copies: gradesByCard.get(row.id) ?? [],
          local_art_uri: null,
        };
      });

      save = {
        schemaVersion: 1,
        sourceUserId: userId,
        transferredAt: new Date().toISOString(),
        profile: profileResult.data as Record<string, unknown>,
        cards,
        decks: (decksResult.data ?? []) as Array<Record<string, unknown>>,
        matches: (matchesResult.data ?? []) as Array<Record<string, unknown>>,
        wallet: walletResult.data as Record<string, unknown> | null,
        companions: (companionsResult.data ?? []) as Array<Record<string, unknown>>,
        careState: asRecord(careState),
        cosmetics: asRecord(cosmetics),
        avatarCosmetics: asRecord(avatarCosmetics),
        grading: (grading ?? []) as Array<Record<string, unknown>>,
        petNicknames: nicknameMap,
        customCardIds: ownedCustomIds,
        raidTemplates: Array.isArray(raidBoard.templates)
          ? raidBoard.templates as Array<Record<string, unknown>>
          : [],
        localSettings: { soundEffects: true, haptics: true, reducedMotion: false },
      };
      await AsyncStorage.setItem(LOCAL_STAGING_KEY, JSON.stringify(save));
    }

    onProgress({ label: 'Saving card artwork for offline play', current: 0, total: save.cards.length });
    for (let index = 0; index < save.cards.length; index += 1) {
      const card = save.cards[index]!;
      card.local_art_uri = await downloadCardArt(card);
      if (index % 8 === 0 || index === save.cards.length - 1) {
        await AsyncStorage.setItem(LOCAL_STAGING_KEY, JSON.stringify(save));
      }
      onProgress({ label: 'Saving card artwork for offline play', current: index + 1, total: save.cards.length });
    }

    await saveLocalSave(save);
    await AsyncStorage.removeItem(LOCAL_STAGING_KEY);
    onProgress({ label: 'Transfer complete', current: 1, total: 1 });
    return save;
  } finally {
    await db.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
}
