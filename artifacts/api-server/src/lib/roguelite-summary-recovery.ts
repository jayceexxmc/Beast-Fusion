export async function loadRogueliteBattleSummary<T>(
  loadSummary: () => Promise<T>,
  settleBattle: () => Promise<unknown>,
  wait: (milliseconds: number) => Promise<void> = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
): Promise<T> {
  let lastError: unknown;
  try {
    return await loadSummary();
  } catch (error) {
    lastError = error;
  }

  // The summary RPC can fail for more than the unsettled-rewards message.
  // Settlement is idempotent, so retry it once before retrying the read.
  await settleBattle();
  for (const delay of [250]) {
    await wait(delay);
    try {
      return await loadSummary();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
