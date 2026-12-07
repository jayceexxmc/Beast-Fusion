export function isFusionNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { message?: string; status?: number; statusCode?: number };
  return /failed to fetch|fetch failed|networkerror|network request failed|load failed|timed? ?out/i.test(e.message ?? '')
    || [408, 429, 502, 503, 504].includes(Number(e.status ?? e.statusCode));
}

/** A mutation response can be lost after the server has already committed it. */
export function isUncertainFusionMutationError(error: unknown): boolean {
  if (isFusionNetworkError(error)) return true;
  if (!error || typeof error !== 'object') return false;
  const e = error as { status?: number; statusCode?: number };
  const status = Number(e.status ?? e.statusCode);
  return status >= 500 && status < 600;
}

/** Only use with reads or idempotent writes; never retry an ordinary crafting mutation. */
export async function retryFusionNetwork<T>(operation: () => Promise<T>, onRetry?: (attempt: number) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (attempt >= 2 || !isFusionNetworkError(error)) throw error;
      onRetry?.(attempt + 1);
      await new Promise(resolve => setTimeout(resolve, 600 * 2 ** attempt));
    }
  }
}
