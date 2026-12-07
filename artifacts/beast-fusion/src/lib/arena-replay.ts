import { requireDb, recoverSoloMatch, type MatchRecord } from './beast-db';
import { onlineAction, type OnlineMode, type OnlineDifficulty } from './online-db';
import { syncOfflineArena, storePreparedArena, offlineArenaHref } from './offline-arena';

export type ArenaReplaySource = { matchId: string; roomId?: never } | { roomId: string; matchId?: never };
type ReplaySettings = {
  mode: OnlineMode; difficulty: OnlineDifficulty; ranked: boolean; deck_id: string;
  kind?: 'quick' | 'public' | 'private'; auto_fill?: boolean; wait_seconds?: number;
  turn_seconds?: number; grace_seconds?: number;
};
export function parseArenaReplaySettings(value: unknown, online: boolean): ReplaySettings {
  const s = value as ReplaySettings | null;
  if (!s || !['1v1', '2v2', 'battle-royale'].includes(s.mode)
    || !['easy', 'normal', 'hard'].includes(s.difficulty)
    || typeof s.ranked !== 'boolean' || typeof s.deck_id !== 'string' || !s.deck_id) {
    throw new Error('The original Arena setup could not be loaded.');
  }
  if (online && (!['quick', 'public', 'private'].includes(s.kind ?? '')
    || typeof s.auto_fill !== 'boolean'
    || ![s.wait_seconds, s.turn_seconds, s.grace_seconds].every(n => Number.isFinite(n) && Number(n) > 0))) {
    throw new Error('The original room settings could not be loaded.');
  }
  return s;
}
export async function startArenaReplay(userId: string, source: ArenaReplaySource): Promise<{ href: string; warning?: string; roomId?: string; inviteable?: boolean }> {
  if (!userId) throw new Error('Sign in before playing again.');
  // Finish any pending result sync before reserving a new Arena activity.
  await syncOfflineArena(userId);
  const { data, error } = await requireDb().rpc('bf_arena_replay_settings', {
    p_match_id: source.matchId ?? null, p_room_id: source.roomId ?? null,
  });
  if (error) throw new Error(error.message);
  const settings = parseArenaReplaySettings(data, Boolean(source.roomId));
  if (source.roomId) {
    const { kind, ...payload } = settings;
    const action = kind === 'quick' ? 'quick_match' : kind === 'public' ? 'create_public_room' : 'create_room';
    const state = await onlineAction(action, payload);
    if (!state?.room?.id || state.room.id === source.roomId) throw new Error('A fresh Arena room was not returned.');
    return {
      href: `/online/room/${encodeURIComponent(state.room.id)}`,
      roomId: state.room.id,
      inviteable: state.room.kind !== 'quick' && Boolean(state.room.invite_token),
    };
  }
  const recovered = await recoverSoloMatch();
  if (recovered.active) throw new Error('You already have an active battle. Resume it from Arena setup before playing again.');
  const { data: result, error: startError } = await requireDb().rpc(settings.ranked ? 'bf_ranked_start' : 'start_match', {
    p_mode: settings.mode, p_difficulty: settings.difficulty, p_deck_id: settings.deck_id,
  });
  if (startError) throw new Error(startError.message);
  const row = (Array.isArray(result) ? result[0] : result) as MatchRecord | { match_id?: string; id?: string } | string | null;
  const matchId = typeof row === 'string' ? row : row && ('match_id' in row ? row.match_id : row.id);
  if (!matchId || matchId === source.matchId) throw new Error('A fresh battle ID was not returned. Check Arena setup before retrying.');
  try {
    const { data: prepared, error: prepareError } = await requireDb().rpc('bf_solo_offline_prepare', { p_match_id: matchId });
    if (prepareError) throw new Error(prepareError.message);
    return { href: offlineArenaHref(await storePreparedArena(userId, prepared)) };
  } catch {
    // The match already exists: resume that exact match, never create another
    // just because signing/downloading its offline preparation failed.
    return { href: `/battle?match=${encodeURIComponent(matchId)}`,
      warning: 'Your new battle is saved. Offline preparation needs to be retried before playing.' };
  }
}
