/** The SDK can wait on initialization as well as network requests. */
export async function withSessionRestoreDeadline<T>(load: () => Promise<T>, timeoutMs = 12_000): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(load),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Your saved sign-in could not be restored. Check your connection and try again.')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

/** Bound Auth network waits without changing database queries or file uploads.
 * Abort errors remain retryable in Supabase, so an outage does not erase a
 * player's stored session or sign them out.
 */
export function createAuthFetch(fetcher: typeof fetch, timeoutMs = 10_000): typeof fetch {
  return async (input, init) => {
    const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!new URL(address).pathname.includes('/auth/v1/')) return fetcher(input, init);
    const controller = new AbortController();
    const signal = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : undefined);
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, timeoutMs);
    try {
      return await fetcher(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  };
}
