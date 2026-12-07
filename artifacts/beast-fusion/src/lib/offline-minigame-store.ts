export type OfflineGame =
  | 'beastdoku'
  | 'chess'
  | 'checkers'
  | 'blackjack'
  | 'youknow'
  | 'connect_four'
  | 'animal-quiz'
  | 'bible-trivia'
  | 'arena'
  | 'complex-mode';

export type OfflineSession<TPayload = unknown, TState = unknown> = {
  id: string;
  userId: string;
  game: OfflineGame;
  mode: string;
  payload: TPayload;
  state?: TState;
  status: 'ready' | 'active' | 'completed' | 'synced';
  createdAt: string;
  expiresAt: string;
};

export type OfflineCompletion<TResult = unknown> = {
  id: string;
  userId: string;
  game: OfflineGame;
  sessionId: string;
  result: TResult;
  queuedAt: string;
  receipt?: unknown;
};

const DATABASE = 'beast-fusion-offline-games';
const VERSION = 1;
const SESSIONS = 'sessions';
const OUTBOX = 'outbox';

let databasePromise: Promise<IDBDatabase> | undefined;
let activeDatabase: IDBDatabase | undefined;

function forgetDatabase(database: IDBDatabase, close = false) {
  if (activeDatabase === database) {
    activeDatabase = undefined;
    databasePromise = undefined;
  }
  if (close) {
    try { database.close(); } catch { /* The browser may already have closed it. */ }
  }
}

function isClosingConnection(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; message?: unknown };
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  return /database connection is closing|connection is closing|database connection is closed|connection is closed/i.test(message)
    || (name === 'InvalidStateError' && /database|connection/i.test(message));
}

function openDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('This browser does not support offline game storage.'));
  }
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SESSIONS)) {
        const sessions = database.createObjectStore(SESSIONS, { keyPath: 'id' });
        sessions.createIndex('by-user', 'userId', { unique: false });
        sessions.createIndex('by-user-game', ['userId', 'game'], { unique: false });
      }
      if (!database.objectStoreNames.contains(OUTBOX)) {
        const outbox = database.createObjectStore(OUTBOX, { keyPath: 'id' });
        outbox.createIndex('by-user', 'userId', { unique: false });
        outbox.createIndex('by-session', 'sessionId', { unique: false });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      activeDatabase = database;
      database.onversionchange = () => forgetDatabase(database, true);
      database.addEventListener('close', () => forgetDatabase(database), { once: true });
      resolve(database);
    };
    request.onerror = () => {
      databasePromise = undefined;
      reject(request.error ?? new Error('Could not open offline game storage.'));
    };
    request.onblocked = () => {
      databasePromise = undefined;
      reject(new Error('Offline game storage is blocked by another open tab.'));
    };
  });

  return databasePromise;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline game storage request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Offline game storage transaction was aborted.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Offline game storage transaction failed.'));
  });
}

async function withTransaction<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  run: (transaction: IDBTransaction) => T | Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const database = await openDatabase();
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(stores, mode);
    } catch (error) {
      if (attempt === 0 && isClosingConnection(error)) {
        forgetDatabase(database, true);
        continue;
      }
      throw error;
    }

    const done = transactionDone(transaction);
    try {
      const result = await run(transaction);
      await done;
      return result;
    } catch (error) {
      const transactionError = await done.then(() => null, (cause: unknown) => cause);
      if (attempt === 0 && (isClosingConnection(error) || isClosingConnection(transactionError))) {
        forgetDatabase(database, true);
        continue;
      }
      throw error;
    }
  }
  throw new Error('Offline game storage could not reopen after its connection closed.');
}

export async function saveOfflineSession<TPayload, TState>(
  session: OfflineSession<TPayload, TState>,
): Promise<void> {
  await withTransaction(SESSIONS, 'readwrite', (transaction) => {
    transaction.objectStore(SESSIONS).put(session);
  });
}

export async function getOfflineSession<TPayload = unknown, TState = unknown>(
  userId: string,
  sessionId: string,
): Promise<OfflineSession<TPayload, TState> | null> {
  return withTransaction(SESSIONS, 'readonly', async (transaction) => {
    const session = await requestResult(
      transaction.objectStore(SESSIONS).get(sessionId) as IDBRequest<OfflineSession<TPayload, TState> | undefined>,
    );
    if (!session || session.userId !== userId) return null;
    return session;
  });
}

export async function getOfflineSessionById<TPayload = unknown, TState = unknown>(
  sessionId: string,
): Promise<OfflineSession<TPayload, TState> | null> {
  return withTransaction(SESSIONS, 'readonly', async (transaction) => {
    const session = await requestResult(
      transaction.objectStore(SESSIONS).get(sessionId) as IDBRequest<OfflineSession<TPayload, TState> | undefined>,
    );
    return session ?? null;
  });
}

export async function listOfflineSessions<TPayload = unknown, TState = unknown>(
  userId: string,
  game?: OfflineGame,
): Promise<OfflineSession<TPayload, TState>[]> {
  return withTransaction(SESSIONS, 'readonly', async (transaction) => {
    const index = transaction.objectStore(SESSIONS).index(game ? 'by-user-game' : 'by-user');
    const key = game ? [userId, game] : userId;
    const sessions = await requestResult(
      index.getAll(key) as IDBRequest<OfflineSession<TPayload, TState>[]>,
    );
    return sessions.filter((session) => Date.parse(session.expiresAt) > Date.now());
  });
}

export async function queueOfflineCompletion<TResult>(
  completion: OfflineCompletion<TResult>,
): Promise<void> {
  await withTransaction([SESSIONS, OUTBOX], 'readwrite', (transaction) => {
    const sessions = transaction.objectStore(SESSIONS);
    const request = sessions.get(completion.sessionId) as IDBRequest<OfflineSession | undefined>;
    request.onsuccess = () => {
      const session = request.result;
      if (!session || session.userId !== completion.userId || session.game !== completion.game) {
        transaction.abort();
        return;
      }
      session.status = 'completed';
      sessions.put(session);
      transaction.objectStore(OUTBOX).put(completion);
    };
  });
}

export async function listPendingOfflineCompletions<TResult = unknown>(
  userId: string,
): Promise<OfflineCompletion<TResult>[]> {
  return withTransaction(OUTBOX, 'readonly', (transaction) =>
    requestResult(
      transaction.objectStore(OUTBOX).index('by-user').getAll(userId) as IDBRequest<OfflineCompletion<TResult>[]>,
    ),
  );
}

export async function deleteOfflineSession(
  userId: string,
  sessionId: string,
  game: OfflineGame,
): Promise<boolean> {
  return withTransaction([SESSIONS, OUTBOX], 'readwrite', async (transaction) => {
    const sessions = transaction.objectStore(SESSIONS);
    const outbox = transaction.objectStore(OUTBOX);
    const sessionRequest = sessions.get(sessionId) as IDBRequest<OfflineSession | undefined>;
    const completionsRequest = outbox.index('by-session').getAll(sessionId) as IDBRequest<OfflineCompletion[]>;
    const [session, completions] = await Promise.all([
      requestResult(sessionRequest),
      requestResult(completionsRequest),
    ]);

    if (!session || session.userId !== userId || session.game !== game) return false;

    sessions.delete(sessionId);
    for (const completion of completions) {
      if (completion.userId === userId && completion.game === game) outbox.delete(completion.id);
    }
    return true;
  });
}

export async function markOfflineCompletionSynced(
  userId: string,
  completionId: string,
  sessionId: string,
  receipt: unknown,
): Promise<void> {
  await withTransaction([SESSIONS, OUTBOX], 'readwrite', (transaction) => {
    const outbox = transaction.objectStore(OUTBOX);
    const completionRequest = outbox.get(completionId) as IDBRequest<OfflineCompletion | undefined>;
    completionRequest.onsuccess = () => {
      const completion = completionRequest.result;
      if (!completion || completion.userId !== userId || completion.sessionId !== sessionId) {
        transaction.abort();
        return;
      }
      completion.receipt = receipt;
      outbox.put(completion);
      const sessions = transaction.objectStore(SESSIONS);
      const sessionRequest = sessions.get(sessionId) as IDBRequest<OfflineSession | undefined>;
      sessionRequest.onsuccess = () => {
        const session = sessionRequest.result;
        if (!session || session.userId !== userId) {
          transaction.abort();
          return;
        }
        session.status = 'synced';
        sessions.put(session);
      };
    };
  });
}

export async function removeSyncedOfflineCompletion(
  userId: string,
  completionId: string,
): Promise<void> {
  await withTransaction(OUTBOX, 'readwrite', (transaction) => {
    const store = transaction.objectStore(OUTBOX);
    const request = store.get(completionId) as IDBRequest<OfflineCompletion | undefined>;
    request.onsuccess = () => {
      if (request.result?.userId === userId && request.result.receipt) store.delete(completionId);
    };
  });
}

export async function clearOfflineAccountData(userId: string): Promise<void> {
  await withTransaction([SESSIONS, OUTBOX], 'readwrite', (transaction) => {
    for (const name of [SESSIONS, OUTBOX]) {
      const store = transaction.objectStore(name);
      const request = store.index('by-user').openCursor(userId);
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        cursor.delete();
        cursor.continue();
      };
    }
  });
}
