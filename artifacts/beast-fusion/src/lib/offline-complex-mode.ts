import type { ComplexGameState, ComplexPlanPlay } from '@workspace/game-engines';
import {
  getOfflineSessionById,
  listOfflineSessions,
  listPendingOfflineCompletions,
  markOfflineCompletionSynced,
  queueOfflineCompletion,
  removeSyncedOfflineCompletion,
  saveOfflineSession,
  type OfflineSession,
} from './offline-minigame-store';

export type ComplexOfflinePayload = {
  matchId: string;
  startTurn: number;
  turns: ComplexPlanPlay[][];
  draft: ComplexPlanPlay[];
  meta: {
    match: {
      id: string;
      code: string;
      status: string;
      host_user_id: string;
      guest_user_id: string | null;
      guest_is_bot: boolean;
      is_public: boolean;
      winner_user_id: string | null;
      version: number;
      turn_deadline_at: string | null;
      reveal?: {
        active: boolean;
        deadline_at: string | null;
        self_ready: boolean;
        opponent_ready: boolean;
        chooser_user_id: string;
        first_reveal_user_id: string;
      };
      reward?: {
        outcome: 'win' | 'loss' | 'draw';
        current_streak: number;
        base_streak_bonus: number;
        streak_bonus: number;
        weekend_multiplier: number;
        lane_sweep_bonus: number;
      } | null;
    };
    appearances: { instanceId: string; cardId: string; appearance: unknown }[];
    reveal_completed?: boolean;
    first_reveal_user_id?: string | null;
  };
};
export type ComplexOfflineSession = OfflineSession<ComplexOfflinePayload, ComplexGameState>;
const GAME = 'complex-mode' as const;

export function canUseComplexOfflineSession(
  state: Pick<ComplexGameState, 'ruleset'> | null | undefined,
): boolean {
  return state?.ruleset !== 'roguelite';
}

export function assertComplexOfflineCompletionConfirmed(result: unknown): void {
  const match = result && typeof result === 'object'
    ? (result as { match?: { status?: unknown } }).match
    : undefined;
  if (match?.status === 'forfeited') {
    throw new Error('The server marked this bot match as forfeited instead of verifying its completed result. Your finished board remains saved locally.');
  }
  if (match?.status !== 'complete') {
    throw new Error('The server did not confirm this bot match as complete. Your finished board remains saved locally.');
  }
}

export type ComplexOfflineSyncFailure = { matchId: string; message: string };
export type ComplexOfflineSyncReport = { settled: unknown[]; failures: ComplexOfflineSyncFailure[] };

export async function syncComplexOfflineBatch<T>(
  sessions: T[],
  matchIdFor: (session: T) => string,
  syncOne: (session: T) => Promise<unknown>,
): Promise<ComplexOfflineSyncReport> {
  const report: ComplexOfflineSyncReport = { settled: [], failures: [] };
  for (const session of sessions) {
    try {
      report.settled.push(await syncOne(session));
    } catch (error) {
      report.failures.push({
        matchId: matchIdFor(session),
        message: error instanceof Error ? error.message : 'The saved bot-match result could not upload yet.',
      });
    }
  }
  return report;
}

export async function getComplexOfflineSession(userId: string, matchId: string) {
  const session = await getOfflineSessionById<ComplexOfflinePayload, ComplexGameState>(matchId);
  return session?.userId === userId && session.game === GAME && canUseComplexOfflineSession(session.state)
    ? session
    : null;
}

export async function getLatestComplexOfflineSession(userId: string) {
  const sessions = await listOfflineSessions<ComplexOfflinePayload, ComplexGameState>(userId, GAME);
  return sessions
    .filter((session) => (session.status === 'active' || session.status === 'completed')
      && canUseComplexOfflineSession(session.state))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export async function prepareComplexOfflineSession(
  userId: string,
  matchId: string,
  initialState: ComplexGameState,
  meta: ComplexOfflinePayload['meta'],
): Promise<ComplexOfflineSession> {
  if (!canUseComplexOfflineSession(initialState)) {
    throw new Error('Roguelite battles are server-authoritative and cannot be opened as offline Complex Mode matches.');
  }
  const existing = await getComplexOfflineSession(userId, matchId);
  if (existing) return existing;
  const session: ComplexOfflineSession = {
    id: matchId,
    userId,
    game: GAME,
    mode: 'bot',
    payload: { matchId, startTurn: initialState.turn, turns: [], draft: [], meta },
    state: initialState,
    status: 'active',
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  };
  await saveOfflineSession(session);
  return session;
}

export async function persistComplexOfflineSession(session: ComplexOfflineSession) {
  await saveOfflineSession(session);
}

export async function completeComplexOfflineReveal(session: ComplexOfflineSession, firstRevealUserId: string | null) {
  if (!session.state) return session;
  const completed: ComplexOfflineSession = {
    ...session,
    state: firstRevealUserId
      ? { ...session.state, firstRevealPlayerId: firstRevealUserId }
      : session.state,
    payload: {
      ...session.payload,
      meta: {
        ...session.payload.meta,
        reveal_completed: true,
        first_reveal_user_id: firstRevealUserId ?? session.payload.meta.first_reveal_user_id ?? null,
      },
    },
  };
  await saveOfflineSession(completed);
  return completed;
}

export async function completeComplexOfflineSession(session: ComplexOfflineSession) {
  const completed = { ...session, status: 'completed' as const, payload: { ...session.payload, draft: [] } };
  await saveOfflineSession(completed);
  const pending = await listPendingOfflineCompletions<ComplexOfflinePayload>(session.userId);
  if (!pending.some((item) => item.sessionId === session.id && item.game === GAME)) {
    await queueOfflineCompletion({
      id: session.id,
      userId: session.userId,
      game: GAME,
      sessionId: session.id,
      result: completed.payload,
      queuedAt: new Date().toISOString(),
    });
  }
  return completed;
}

export async function syncCompletedComplexMatches(
  userId: string,
  send: (matchId: string, startTurn: number, turns: ComplexPlanPlay[][], firstRevealUserId: string | null) => Promise<unknown>,
) {
  const sessions = await listOfflineSessions<ComplexOfflinePayload, ComplexGameState>(userId, GAME);
  const pending = await listPendingOfflineCompletions<ComplexOfflinePayload>(userId);
  const completed = sessions.filter((session) => session.status === 'completed'
    && canUseComplexOfflineSession(session.state)
    && !pending.some((item) => item.sessionId === session.id && item.game === GAME && item.receipt));
  return syncComplexOfflineBatch(completed, (session) => session.id, async (session) => {
    const completion = pending.find((item) => item.sessionId === session.id && item.game === GAME);
    if (!completion) {
      await queueOfflineCompletion({
        id: session.id,
        userId,
        game: GAME,
        sessionId: session.id,
        result: session.payload,
        queuedAt: new Date().toISOString(),
      });
    }
    const result = await send(
      session.payload.matchId,
      session.payload.startTurn,
      session.payload.turns,
      session.payload.meta.first_reveal_user_id ?? null,
    );
    assertComplexOfflineCompletionConfirmed(result);
    const id = completion?.id ?? session.id;
    await markOfflineCompletionSynced(userId, id, session.id, result);
    const saved = { ...session, status: 'synced' as const };
    await saveOfflineSession(saved);
    await removeSyncedOfflineCompletion(userId, id);
    return result;
  });
}
