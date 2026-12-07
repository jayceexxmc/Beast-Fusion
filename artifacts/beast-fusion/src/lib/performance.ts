/** Small, in-memory caches only. Never persist private artwork URLs in storage. */
export function createAsyncCache<K, V>(ttlMs: number, limit = 500, now = Date.now) {
  const cache = new Map<K, { value: V; expires: number }>();
  const pending = new Map<K, Promise<V>>();
  let generation = 0;
  return {
    clear() { generation++; cache.clear(); pending.clear(); },
    delete(key: K) { cache.delete(key); pending.delete(key); },
    get(key: K, load: () => Promise<V>): Promise<V> {
      const entry = cache.get(key);
      if (entry && entry.expires > now()) return Promise.resolve(entry.value);
      cache.delete(key);
      const existing = pending.get(key);
      if (existing) return existing;
      const version = generation;
      const request = Promise.resolve().then(load).then(value => {
        if (version === generation) {
          cache.set(key, { value, expires: now() + ttlMs });
          while (cache.size > limit) cache.delete(cache.keys().next().value!);
        }
        return value;
      }).finally(() => {
        if (pending.get(key) === request) pending.delete(key);
      });
      pending.set(key, request);
      return request;
    },
  };
}

/**
 * Polls join an in-flight refresh; real-time events request one trailing refresh.
 * This prevents concurrent reads without dropping an update received mid-read.
 */
export function createRefreshQueue<T>(
  fetchValue: () => Promise<T>,
  receive: (value: T) => void,
  failed: (error: unknown) => void,
) {
  let running: Promise<void> | null = null;
  let trailing = false;
  let disposed = false;
  return {
    request(replay = false): Promise<void> {
      if (disposed) return Promise.resolve();
      if (running) {
        trailing ||= replay;
        return running;
      }
      running = Promise.resolve().then(async () => {
        do {
          trailing = false;
          try {
            const value = await fetchValue();
            if (!disposed) receive(value);
          } catch (error) { if (!disposed) failed(error); }
        } while (trailing && !disposed);
      }).finally(() => { running = null; });
      return running;
    },
    dispose() { disposed = true; trailing = false; },
  };
}
