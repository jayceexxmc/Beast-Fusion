import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite';
import { SQLiteDataProvider } from './sqlite-data-provider';

const DATABASE_NAME = 'beast_fusion_offline';
let providerPromise: Promise<SQLiteDataProvider> | undefined;

export function openSQLiteDataProvider(): Promise<SQLiteDataProvider> {
  if (!Capacitor.isNativePlatform()) {
    return Promise.reject(new Error('Local SQLite saves are available in the installed Android app.'));
  }
  if (providerPromise) return providerPromise;

  providerPromise = (async () => {
    const manager = new SQLiteConnection(CapacitorSQLite);
    await manager.checkConnectionsConsistency();
    const existing = await manager.isConnection(DATABASE_NAME, false);
    const database = existing.result
      ? await manager.retrieveConnection(DATABASE_NAME, false)
      : await manager.createConnection(DATABASE_NAME, false, 'no-encryption', 1, false);

    const isOpen = await database.isDBOpen();
    if (!isOpen.result) await database.open();

    const provider = new SQLiteDataProvider(database);
    await provider.initialize();
    return provider;
  })().catch((error: unknown) => {
    providerPromise = undefined;
    throw error;
  });

  return providerPromise;
}
