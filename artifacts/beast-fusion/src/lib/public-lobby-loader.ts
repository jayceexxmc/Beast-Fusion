export type PublicLobbySnapshot<T> = {
  rooms: T[] | null;
  error: string;
  loading: boolean;
};

export function createPublicLobbyLoader<T>(
  fetchRooms: () => Promise<T[]>,
  formatError: (error: unknown) => string,
) {
  let snapshot: PublicLobbySnapshot<T> = { rooms: null, error: '', loading: true };
  let inFlight: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const publish = (next: PublicLobbySnapshot<T>) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load: () => {
      if (inFlight) return inFlight;
      publish({ ...snapshot, error: '', loading: true });
      const request = Promise.resolve()
        .then(fetchRooms)
        .then((rooms) => {
          publish({ rooms, error: '', loading: false });
        })
        .catch((error: unknown) => {
          publish({ ...snapshot, error: formatError(error), loading: false });
        })
        .finally(() => {
          if (inFlight === request) inFlight = null;
        });
      inFlight = request;
      return request;
    },
  };
}
