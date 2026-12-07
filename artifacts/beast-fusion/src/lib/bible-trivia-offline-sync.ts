export type BibleTriviaOutboxEntry = {
  game: string;
  receipt?: unknown;
};

function isRejectedCompletion(error: unknown) {
  return !!error && typeof error === "object"
    && "status" in error && error.status === 400;
}

export async function startAfterPendingBibleTriviaSync<T>(
  syncPending: () => Promise<unknown>,
  startOnline: () => Promise<T>,
): Promise<{ mode: "offline" } | { mode: "online"; state: T }> {
  try {
    await syncPending();
    return { mode: "offline" };
  } catch (error) {
    if (!isRejectedCompletion(error)) throw error;
    return { mode: "online", state: await startOnline() };
  }
}

export function partitionBibleTriviaOutbox<T extends BibleTriviaOutboxEntry>(entries: T[]) {
  const trivia = entries.filter((entry) => entry.game === "bible-trivia");
  return {
    synced: trivia.filter((entry) => Boolean(entry.receipt)),
    pending: trivia.filter((entry) => !entry.receipt),
  };
}
