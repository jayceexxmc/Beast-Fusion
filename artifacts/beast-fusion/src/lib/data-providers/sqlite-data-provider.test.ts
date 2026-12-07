import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { SQLiteDataProvider, type OfflineSqliteConnection } from './sqlite-data-provider';

function createTestProvider() {
  const database = new DatabaseSync(':memory:');
  let id = 0;
  let tick = 0;
  const connection: OfflineSqliteConnection = {
    execute: async (statement) => { database.exec(statement); },
    query: async (statement, values = []) => ({
      values: database.prepare(statement).all(...values as never[]),
    }),
    run: async (statement, values = []) => {
      const result = database.prepare(statement).run(...values as never[]);
      return { changes: { changes: Number(result.changes) } };
    },
    beginTransaction: async () => { database.exec('BEGIN IMMEDIATE'); },
    commitTransaction: async () => { database.exec('COMMIT'); },
    rollbackTransaction: async () => { database.exec('ROLLBACK'); },
  };
  const provider = new SQLiteDataProvider(connection, {
    createId: () => `offline-test-${++id}`,
    now: () => `2026-12-07T00:00:${String(++tick).padStart(2, '0')}.000Z`,
  });
  return { database, provider };
}

test('SQLite schema migrates once and creates the offline progression tables', async () => {
  const { database, provider } = createTestProvider();
  await provider.initialize();
  await provider.initialize();

  const migrations = database.prepare('SELECT version FROM offline_schema_migrations').all();
  const tables = new Set(
    database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
      .map((row) => String((row as { name: string }).name)),
  );
  assert.equal(migrations.length, 1);
  for (const table of [
    'offline_profiles',
    'offline_save_slots',
    'offline_wallets',
    'offline_currency_ledger',
    'offline_cards',
    'offline_pets',
    'offline_game_state',
    'offline_recovery_snapshots',
  ]) {
    assert.ok(tables.has(table), `expected table ${table}`);
  }
  database.close();
});

test('local profiles and save slots are isolated and the active slot survives reads', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Offline player');
  const firstSlot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(firstSlot);
  assert.equal(firstSlot.label, 'Main save');
  assert.equal(await provider.getActiveProfileId(), profile.id);
  await assert.rejects(provider.createSaveSlot(profile.id, 'Main save'), /already exists/i);

  const secondSlot = await provider.createSaveSlot(profile.id, 'Challenge run');
  await provider.selectSaveSlot(profile.id, secondSlot.id);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.id, secondSlot.id);

  const profileList = await provider.listProfiles();
  assert.equal(profileList.length, 1);
  assert.equal(profileList[0]?.username, 'Offline player');
  assert.equal((await provider.listSaveSlots(profile.id)).length, 2);
  database.close();
});

test('currency changes are atomic, non-negative, and idempotent', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Local wallet');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const secondSlot = await provider.createSaveSlot(profile.id, 'Separate wallet');

  const grant = {
    slotId: slot.id,
    currency: 'coins',
    delta: 100,
    reason: 'test grant',
    idempotencyKey: 'grant-001',
  };
  assert.deepEqual(await provider.applyCurrencyDelta(grant), { balance: 100, duplicate: false });
  assert.deepEqual(await provider.applyCurrencyDelta(grant), { balance: 100, duplicate: true });
  await assert.rejects(
    provider.applyCurrencyDelta({ ...grant, delta: 200 }),
    /already used for a different local action/i,
  );
  assert.deepEqual(
    await provider.applyCurrencyDelta({ ...grant, delta: -40, reason: 'test spend', idempotencyKey: 'spend-001' }),
    { balance: 60, duplicate: false },
  );
  await assert.rejects(
    provider.applyCurrencyDelta({ ...grant, delta: -80, reason: 'too expensive', idempotencyKey: 'spend-002' }),
    /not enough local funds/i,
  );
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 60);
  assert.equal(await provider.getWalletBalance(secondSlot.id, 'coins'), 0);
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_currency_ledger').get()?.count),
    2,
  );
  database.close();
});

test('automatic and manual saves keep a recoverable prior checkpoint', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Save recovery');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);

  await provider.saveGameState(slot.id, 'collection', 1, { cards: ['starter'] }, 'automatic');
  await provider.saveGameState(slot.id, 'collection', 1, { cards: ['starter', 'new'] }, 'manual');
  database.prepare(
    `UPDATE offline_game_state SET state_json = '{invalid json'
    WHERE slot_id = ? AND feature_key = 'collection'`,
  ).run(slot.id);

  assert.deepEqual(await provider.loadGameState(slot.id, 'collection'), { cards: ['starter'] });
  const repaired = database.prepare(
    `SELECT state_json, save_kind FROM offline_game_state
    WHERE slot_id = ? AND feature_key = 'collection'`,
  ).get(slot.id) as { state_json: string; save_kind: string };
  assert.deepEqual(JSON.parse(repaired.state_json), { cards: ['starter'] });
  assert.equal(repaired.save_kind, 'automatic');
  database.close();
});
