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

test('game rewards update local XP and coins exactly once in one transaction', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Reward player');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);

  const request = {
    slotId: slot.id,
    game: 'chess',
    requestId: 'chess-game-result-1',
    outcome: 'win' as const,
    coins: 50,
    accountXp: 100,
  };
  const receipt = await provider.settleGameReward(request);
  assert.deepEqual(receipt, {
    balance: 50,
    totalXp: 100,
    level: 2,
    coins: 50,
    accountXp: 100,
    duplicate: false,
  });
  assert.deepEqual(await provider.settleGameReward(request), { ...receipt, duplicate: true });
  await assert.rejects(
    provider.settleGameReward({ ...request, coins: 500 }),
    /already used for a different result/i,
  );

  const updated = await provider.getActiveSaveSlot(profile.id);
  assert.equal(updated?.total_xp, 100);
  assert.equal(updated?.wins, 1);
  assert.equal(updated?.matches_played, 1);
  const resignation = await provider.settleGameReward({
    slotId: slot.id,
    game: 'chess',
    requestId: 'chess-game-resignation',
    outcome: 'resigned',
    coins: 0,
    accountXp: 0,
  });
  assert.equal(resignation.balance, 50);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.losses, 0);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.matches_played, 2);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 50);
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_game_results').get()?.count),
    2,
  );
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_currency_ledger').get()?.count),
    1,
  );
  database.close();
});

test('failed coin recording rolls back the whole game reward', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Atomic reward');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  database.prepare(
    `INSERT INTO offline_currency_ledger(
      id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
    ) VALUES (?, ?, 'coins', 1, 1, 'existing action', ?, ?)`,
  ).run('prior-ledger-row', slot.id, 'chess:atomic-result:coins', '2026-12-07T00:01:00.000Z');

  await assert.rejects(
    provider.settleGameReward({
      slotId: slot.id,
      game: 'chess',
      requestId: 'chess:atomic-result',
      outcome: 'win',
      coins: 50,
      accountXp: 100,
    }),
  );
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.total_xp, 0);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.matches_played, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_game_results').get()?.count),
    0,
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

test('save export and import create an independent profile with every slot intact', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Archive player');
  const firstSlot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(firstSlot);
  const secondSlot = await provider.createSaveSlot(profile.id, 'Second run');
  await provider.applyCurrencyDelta({
    slotId: firstSlot.id,
    currency: 'coins',
    delta: 520,
    reason: 'test grant',
    idempotencyKey: 'archive-grant',
  });
  database.prepare(
    'INSERT INTO offline_settings(profile_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)',
  ).run(profile.id, 'motion', JSON.stringify({ reduced: false }), '2026-12-07T00:01:00.000Z');
  await provider.saveGameState(firstSlot.id, 'collection', 1, { cards: ['bear', 'eagle'] });
  await provider.saveGameState(secondSlot.id, 'raid', 1, { bossHp: 1250 }, 'manual');

  const archive = await provider.exportProfile(profile.id);
  assert.equal(archive.slots.length, 2);
  assert.equal(archive.slots[0]?.tables.wallets[0]?.balance, 520);
  const imported = await provider.importProfile(archive);
  assert.notEqual(imported.id, profile.id);
  assert.equal(imported.username, profile.username);
  const importedSlots = await provider.listSaveSlots(imported.id);
  assert.equal(importedSlots.length, 2);
  assert.notEqual(importedSlots[0]?.id, firstSlot.id);
  assert.equal(await provider.getWalletBalance(importedSlots[0]!.id, 'coins'), 520);
  const importedSetting = database.prepare(
    'SELECT value_json FROM offline_settings WHERE profile_id = ? AND key = ?',
  ).get(imported.id, 'motion') as { value_json: string };
  assert.deepEqual(JSON.parse(importedSetting.value_json), { reduced: false });
  assert.deepEqual(
    await provider.loadGameState(importedSlots[0]!.id, 'collection'),
    { cards: ['bear', 'eagle'] },
  );
  assert.deepEqual(
    await provider.loadGameState(importedSlots[1]!.id, 'raid'),
    { bossHp: 1250 },
  );
  assert.equal(await provider.getWalletBalance(firstSlot.id, 'coins'), 520);
  assert.equal(await provider.getActiveProfileId(), imported.id);
  database.close();
});

test('save import rejects unsupported and damaged archives without creating a profile', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Archive guard');
  const archive = await provider.exportProfile(profile.id);
  const profilesBeforeImport = await provider.listProfiles();

  await assert.rejects(
    provider.importProfile({ ...archive, format: 'another-game' }),
    /not a Beast Fusion offline save/i,
  );
  await assert.rejects(
    provider.importProfile({ ...archive, schemaVersion: 999 }),
    /newer version/i,
  );
  const damaged = structuredClone(archive);
  damaged.slots[0]!.tables.wallets.push({ currency: 'coins' });
  await assert.rejects(provider.importProfile(damaged), /incomplete wallets record/i);
  const invalidConstraint = structuredClone(archive);
  invalidConstraint.slots[0]!.tables.wallets.push({
    currency: 'coins',
    balance: -10,
    updated_at: '2026-12-07T00:01:00.000Z',
  });
  await assert.rejects(provider.importProfile(invalidConstraint));

  assert.equal((await provider.listProfiles()).length, profilesBeforeImport.length);
  assert.equal(await provider.getActiveProfileId(), profile.id);
  database.close();
});
