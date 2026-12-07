import { requireDb, type CardRecord } from './beast-db';
export type CompletionSource = 'solo' | 'online' | 'youknow' | 'blackjack' | 'chess' | 'beastdoku' | 'raid' | 'checkers' | 'complex';
export type MinigameTreasureGame =
  | 'mini_room'
  | 'chess'
  | 'checkers'
  | 'beastdoku'
  | 'beast_peggle'
  | 'trophy_wars'
  | 'word_rush'
  | 'animal_quiz'
  | 'bible_trivia'
  | 'gladiator_pit'
  | 'weekly_raid'
  | 'room_raid'
  | 'solo_raid';
export type CompletionDrop = {
  source: CompletionSource; source_id: string; status: 'miss' | 'pending' | 'awarded';
  card: CardRecord | null; newly_awarded: boolean;
};
export type MinigameTreasure = {
  id: string;
  name: string;
  rarity: string;
  image_path: string;
  quantity: number;
  is_one_of_one?: boolean;
};
export type MinigameTreasureDrop = {
  game: MinigameTreasureGame;
  source_id: string;
  treasure_status: 'miss' | 'pending' | 'awarded';
  treasure: MinigameTreasure | null;
  newly_awarded: boolean;
  one_of_one_status: 'miss' | 'pending' | 'awarded';
  one_of_one_treasure: MinigameTreasure | null;
  newly_awarded_one_of_one: boolean;
};
export async function collectCompletionBonus(source?: CompletionSource, id?: string): Promise<CompletionDrop[]> {
  const { data, error } = await requireDb().rpc('bf_completion_card_bonus',
    source && id ? { p_source: source, p_id: id } : {});
  if (error) throw new Error(error.message);
  return data.drops as CompletionDrop[];
}

export async function collectMinigameTreasureBonus(
  game?: MinigameTreasureGame,
  id?: string,
): Promise<MinigameTreasureDrop[]> {
  const { data, error } = await requireDb().rpc('bf_minigame_treasure_bonus',
    game && id ? { p_game: game, p_id: id } : {});
  if (error) throw new Error(error.message);
  return data.drops as MinigameTreasureDrop[];
}
