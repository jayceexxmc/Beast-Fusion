type TrophyRequestError = {
  code?: unknown;
  status?: unknown;
  statusCode?: unknown;
  name?: unknown;
  message?: unknown;
};

const RETRYABLE_SQLSTATES = new Set([
  '08000', '08001', '08003', '08006', '40001', '40P01', '53300', '55000', '55P03', '57014', '57P01',
]);

export function isRetryableTrophyError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as TrophyRequestError;
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const status = Number(candidate.status ?? candidate.statusCode);
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const message = typeof candidate.message === 'string' ? candidate.message : String(error);

  return RETRYABLE_SQLSTATES.has(code)
    || status === 429
    || status >= 500
    || name === 'AbortError' || name === 'TimeoutError'
    || /fetch failed|failed to fetch|network|timed?\s*out|statement timeout|connection (?:reset|closed|refused)|temporarily unavailable|upstream error/i.test(message);
}

const pause = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export async function retryTrophyRequest<T>(
  request: () => Promise<T>,
  wait: (milliseconds: number) => Promise<void> = pause,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
      const maxRetries = code === '57014' || code === '55P03' ? 1 : 2;
      if (attempt >= maxRetries || !isRetryableTrophyError(error)) throw error;
      await wait(300 * (attempt + 1));
    }
  }
}
