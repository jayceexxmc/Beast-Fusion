import { requireDb, type CardRecord } from './beast-db';
import { catalogMemoryRpc } from './catalog-memory-api';

export type WinRewardGame = 'beastdoku' | 'chess' | 'checkers';
export type WinCardReward = {
  status: 'pending' | 'awarded';
  game: WinRewardGame;
  win_count: number;
  reward_type: 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythical' | 'variant';
  already_applied?: boolean;
  message?: string;
  reward?: {
    kind: 'card' | 'variant' | 'variant_token';
    rarity?: string;
    quantity?: number;
    variant?: { id: string; label: string; image_path?: string | null };
    card?: CardRecord;
  };
};

export async function claimWinCardRewards(game?: WinRewardGame, sourceId?: string): Promise<WinCardReward[]> {
  if (Boolean(game) !== Boolean(sourceId)) throw new Error('A game and result ID must be provided together.');
  const { data, error } = await catalogMemoryRpc('bf_minigame_win_card_claim', {
    p_game: game ?? null,
    p_source_id: sourceId ?? null,
  });
  if (error) throw new Error(error.message);
  return ((data as { rewards?: WinCardReward[] } | null)?.rewards ?? []);
}
