import { requireDb, type CardRecord, type MatchRecord } from './beast-db';
import { cardPointParts } from './arena-scoring';
import { getOfflineSessionById, listOfflineSessions, listPendingOfflineCompletions, markOfflineCompletionSynced, queueOfflineCompletion, removeSyncedOfflineCompletion, saveOfflineSession, type OfflineSession } from './offline-minigame-store';

type Choice = { seat: number; card_id: string };
export type OfflineArenaReveal = { turn: number; choices: Choice[]; points: number[]; scores: number[]; point_multiplier: number; complete: boolean };
export type ArenaOfflinePayload = { matchId: string; cardIds: string[]; requestId?: string; botChoices?: Choice[][] };
export type ArenaOfflineSession = OfflineSession<ArenaOfflinePayload, MatchRecord>;
type PreparedArena = { session_id: string; expires_at: string; match: MatchRecord; card_ids?: string[]; bot_choices?: Choice[][] };

export async function storePreparedArena(userId: string, value: PreparedArena): Promise<ArenaOfflineSession> {
  if (!value?.session_id || !value.expires_at || !value.match?.id || value.match.owner_id !== userId) {
    throw new Error('Offline Arena could not be prepared. Check your connection and try again.');
  }
  const cached = await getOfflineSessionById<ArenaOfflinePayload, MatchRecord>(value.session_id);
  if (cached) {
    if (cached.userId !== userId || cached.payload.matchId !== value.match.id) throw new Error('This saved match belongs to another account. Sign in to that account to continue.');
    if (!cached.payload.botChoices && value.bot_choices) {
      const updated = { ...cached, payload: { ...cached.payload, botChoices: value.bot_choices } };
      await saveOfflineSession(updated); return updated;
    }
    return cached;
  }
  const log = Array.isArray(value.match.turn_log) ? value.match.turn_log as { choices: { seat: number; card_id: string }[] }[] : [];
  const cardIds = value.card_ids ?? log.flatMap(turn => turn.choices.filter(choice => choice.seat === 0).map(choice => choice.card_id));
  const session: ArenaOfflineSession = {
    id: value.session_id, userId, game: 'arena', mode: value.match.mode,
    payload: { matchId: value.match.id, cardIds, botChoices: value.bot_choices }, state: value.match, status: 'active',
    createdAt: new Date().toISOString(), expiresAt: value.expires_at,
  };
  await saveOfflineSession(session);
  return session;
}
export function replayOfflineArena(session: ArenaOfflineSession, cardIds = session.payload.cardIds): OfflineArenaReveal[] {
  const state = session.state;
  if (!state) throw new Error('The prepared battle snapshot is missing.');
  const roster = (state.deck_snapshot as { participants: { seat: number; deck: CardRecord[] }[] }).participants;
  const history = [...(Array.isArray(state.turn_log) ? state.turn_log : [])] as OfflineArenaReveal[];
  if (!session.payload.botChoices) return history;
  for (let index = history.length; index < cardIds.length; index++) {
    const choices = [{ seat: 0, card_id: cardIds[index] }, ...session.payload.botChoices[index]].sort((a, b) => a.seat - b.seat);
    const cards = choices.map(choice => {
      const card = roster.find(part => part.seat === choice.seat)?.deck.find(item => item.id === choice.card_id);
      if (!card) throw new Error('A prepared battle card is missing.');
      return card;
    });
    const points = cards.map((card, seat) => cardPointParts(card, state.schedule[index], index + 1, cards.filter((_, other) => other !== seat))
      .reduce((total, part) => total + part.points, 0));
    const previous = history.at(-1)?.scores || state.scores;
    history.push({ turn: index + 1, choices, points, scores: points.map((point, seat) => (previous[seat] || 0) + point), point_multiplier: index === 5 ? 2 : 1, complete: index === 5 });
  }
  return history;
}

export function offlineArenaHref(session: ArenaOfflineSession): string {
  return `/battle?match=${encodeURIComponent(session.payload.matchId)}&offline_session=${encodeURIComponent(session.id)}`;
}
export async function prepareOfflineArenaRoom(userId: string, roomId: string): Promise<string> {
  const { data, error } = await requireDb().rpc('bf_online_bot_offline_prepare', { p_room_id: roomId });
  if (error) throw new Error(error.message || 'This room could not be prepared for offline play. Check your connection and try again.');
  if (data?.match?.owner_id !== userId) throw new Error('This battle belongs to another account.');
  if (data.match.outcome) return `/results?match=${encodeURIComponent(data.match.id)}`;
  return offlineArenaHref(await storePreparedArena(userId, data));
}

const syncing = new Map<string, Promise<MatchRecord[]>>();
export function syncOfflineArena(userId: string): Promise<MatchRecord[]> {
  const existingRun = syncing.get(userId);
  if (existingRun) return existingRun;
  const run = async () => {
    const sessions = await listOfflineSessions<ArenaOfflinePayload, MatchRecord>(userId, 'arena');
    const existing = await listPendingOfflineCompletions<ArenaOfflinePayload>(userId);
    for (const session of sessions) {
      if (session.status === 'synced' || session.payload.cardIds.length < 6
        || existing.some(completion => completion.sessionId === session.id)) continue;
      // A session UUID is also a stable request UUID across reloads and tabs.
      const requestId = session.payload.requestId || session.id;
      const completed: ArenaOfflineSession = { ...session, status: 'completed', payload: { ...session.payload, requestId } };
      await saveOfflineSession(completed);
      await queueOfflineCompletion({
        id: requestId, userId, game: 'arena', sessionId: session.id,
        result: completed.payload, queuedAt: new Date().toISOString(),
      });
    }
    const pending = (await listPendingOfflineCompletions<ArenaOfflinePayload>(userId)).filter(completion => completion.game === 'arena');
    const settled: MatchRecord[] = [];
    for (const completion of pending) {
      if (completion.receipt) { await removeSyncedOfflineCompletion(userId, completion.id); continue; }
      const { matchId, cardIds } = completion.result;
      const { data, error } = await requireDb().rpc('bf_solo_offline_complete', {
        p_match_id: matchId, p_session_id: completion.sessionId, p_request_id: completion.id, p_card_ids: cardIds,
      });
      if (error) throw error;
      await markOfflineCompletionSynced(userId, completion.id, completion.sessionId, data);
      window.dispatchEvent(new Event('beast:offline-arena-synced'));
      await removeSyncedOfflineCompletion(userId, completion.id);
      settled.push(data as MatchRecord);
    }
    return settled;
  };
  const runLocked = async (): Promise<MatchRecord[]> => navigator.locks
    ? await navigator.locks.request(`beast:arena-sync:${userId}`, run) : await run();
  const promise = runLocked().finally(() => { if (syncing.get(userId) === promise) syncing.delete(userId); });
  syncing.set(userId, promise);
  return promise;
}
