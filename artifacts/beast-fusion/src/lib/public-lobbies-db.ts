import { requireDb } from './beast-db';
export type PublicLobby = {
  ranked?: boolean;
  id: string; game: 'arena' | 'complex' | 'youknow' | 'blackjack' | 'connect_four' | 'chess' | 'checkers'; kind: 'public' | 'quick';
  mode: string; capacity: number; host_name: string; players: number; bots: number;
  open_seats: number; difficulty: string | null; created_at: string; fill_at: string | null;
};
export async function publicLobbies(game?: PublicLobby['game']): Promise<PublicLobby[]> {
  const { data, error } = await requireDb().rpc('bf_public_lobbies', { p_game: game ?? null });
  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) throw new Error('The open-room service returned an invalid room list.');
  const byId = new Map<string, PublicLobby>();
  for (const value of data as unknown[]) {
    if (!value || typeof value !== 'object' || typeof (value as { id?: unknown }).id !== 'string') {
      throw new Error('The open-room service returned an invalid room entry.');
    }
    const room = value as PublicLobby;
    byId.set(room.id, room);
  }
  return [...byId.values()];
}
