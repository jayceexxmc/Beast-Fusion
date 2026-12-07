export type CareClaimRpcError = {
  code?: string;
  message?: string;
  status?: number;
};

export type CareClaimRpcResponse<T> = {
  data: T | null;
  error: CareClaimRpcError | null;
};

const RETRY_DELAYS_MS = [400, 800, 1_600, 3_200] as const;
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_SQL_CODES = new Set(['40001', '40P01', '55P03', '57014', '57P01', '57P02', '57P03']);

export const CARE_CLAIM_RETRY_MESSAGE =
  'The Care Den level claim could not be confirmed. Your Pet XP and progress are safe; retrying uses the same request. If it already completed, it will not award the same level twice.';

function isRetryable(error: unknown) {
  if (!error || typeof error !== 'object') return error instanceof TypeError;

  const value = error as { code?: unknown; status?: unknown; message?: unknown; name?: unknown };
  const code = typeof value.code === 'string' ? value.code : '';
  const status = typeof value.status === 'number' ? value.status : 0;
  if (code) {
    if (
      code === 'FETCH_ERROR'
      || code === 'CATALOG_UNAVAILABLE'
      || code === 'UNAVAILABLE'
      || RETRYABLE_SQL_CODES.has(code)
      || code.startsWith('08')
    ) return true;
    // A SQLSTATE such as 42702 is a real database error, not temporary
    // contention. Retrying it only repeats the failure and hides its cause.
    if (/^[0-9A-Z]{5}$/.test(code)) return false;
    if (status === 429 && code === 'ACTION_REJECTED') return true;
    return RETRYABLE_HTTP_STATUSES.has(status);
  }
  if (RETRYABLE_HTTP_STATUSES.has(status)) return true;

  const message = typeof value.message === 'string' ? value.message : '';
  return value.name === 'AbortError'
    || /fetch|network|timeout|timed out|load failed|connection (?:reset|closed|refused)|socket|gateway/i.test(message);
}

/**
 * Replay transient Care Den claim failures with the same request ID.
 * A failed response may arrive after the database has already saved its receipt.
 */
export async function retryCareClaimRpc<T>(
  request: () => Promise<CareClaimRpcResponse<T>>,
  wait: (milliseconds: number) => Promise<void> = (milliseconds) =>
    new Promise((resolve) => window.setTimeout(resolve, milliseconds)),
): Promise<CareClaimRpcResponse<T>> {
  let lastFailure: unknown;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const response = await request();
      if (!response.error || !isRetryable(response.error)) return response;
      lastFailure = response.error;
    } catch (error) {
      if (!isRetryable(error)) throw error;
      lastFailure = error;
    }

    if (attempt === RETRY_DELAYS_MS.length) {
      throw new Error(CARE_CLAIM_RETRY_MESSAGE, { cause: lastFailure });
    }
    await wait(RETRY_DELAYS_MS[attempt]);
  }

  throw new Error(CARE_CLAIM_RETRY_MESSAGE, { cause: lastFailure });
}
