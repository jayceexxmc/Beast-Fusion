import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { SQLiteDataProvider, type OfflineSqliteConnection } from './sqlite-data-provider';
import { createOfflineAccountTransfer } from './offline-account-transfer';
import { OFFLINE_SCHEMA_MIGRATIONS } from './offline-schema';
import { validateDeck } from '../deck-rules';
import { createOfflineBeastPeggleLevel } from '../offline-beast-peggle-engine';
import {
  advanceOfflineQuizWeeklyBoard,
  isOfflineQuizWeeklyBoard,
  rankOfflineQuizBoard,
} from '../offline-weekly-leaderboard';

function createTestProvider(
  randomInt: (maxExclusive: number) => number = () => 0,
  nowProvider?: () => string,
) {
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
    now: nowProvider ?? (() => `2026-12-07T00:00:${String(++tick).padStart(2, '0')}.000Z`),
    randomInt,
  });
  return { database, provider };
}

async function seedActivePet(
  provider: SQLiteDataProvider,
  database: DatabaseSync,
  username: string,
  petData: Record<string, unknown>,
) {
  const profile = await provider.createProfile(username);
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const updatedAt = '2026-12-07T00:00:00.000Z';
  database.prepare(
    'INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at) VALUES (?, ?, ?, ?)',
  ).run(slot.id, 'pet-1', JSON.stringify({
    level: 1,
    xp: 0,
    hunger: 100,
    last_tick: updatedAt,
    hunger_updated_at: updatedAt,
    ...petData,
  }), updatedAt);
  database.prepare(
    `INSERT INTO offline_game_state(slot_id, feature_key, version, state_json, save_kind, updated_at)
    VALUES (?, 'care-account-state', 1, ?, 'automatic', ?)`,
  ).run(slot.id, JSON.stringify({ card_id: 'pet-1' }), updatedAt);
  return { profile, slot };
}

function seedFusionAnimal(
  database: DatabaseSync,
  slotId: string,
  cardId: string,
  card: Record<string, unknown>,
  quantity = 2,
) {
  const now = '2026-12-07T00:00:00.000Z';
  database.prepare(
    `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
    VALUES (?, ?, ?, ?, ?)`,
  ).run(slotId, cardId, quantity, JSON.stringify({ category: 'Animal', copies: quantity, ...card }), now);
}

function seedDeckCards(database: DatabaseSync, slotId: string, prefix = 'deck-card') {
  const now = '2026-12-07T00:00:00.000Z';
  return Array.from({ length: 12 }, (_, index) => {
    const cardId = `${prefix}-${index}`;
    database.prepare(
      `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
      VALUES (?, ?, 1, ?, ?)`,
    ).run(slotId, cardId, JSON.stringify({
      category: 'Animal',
      name: `Deck Animal ${index}`,
      power: Math.floor(index / 2),
      rarity: 'common',
      element: 'Air',
    }), now);
    return cardId;
  });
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
  assert.equal(migrations.length, 2);
  for (const table of [
    'offline_profiles',
    'offline_save_slots',
    'offline_wallets',
    'offline_currency_ledger',
    'offline_cards',
    'offline_pets',
    'offline_game_state',
    'offline_recovery_snapshots',
    'offline_transfer_receipts',
  ]) {
    assert.ok(tables.has(table), `expected table ${table}`);
  }
  database.close();
});

test('existing version-one saves upgrade by adding only the transfer receipt table', async () => {
  const database = new DatabaseSync(':memory:');
  database.exec(`CREATE TABLE offline_schema_migrations (
    version INTEGER PRIMARY KEY NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  for (const statement of OFFLINE_SCHEMA_MIGRATIONS[0]!.statements) database.exec(statement);
  database.prepare('INSERT INTO offline_schema_migrations(version, applied_at) VALUES (1, ?)').run('2026-12-06T00:00:00.000Z');
  const connection: OfflineSqliteConnection = {
    execute: async (statement) => { database.exec(statement); },
    query: async (statement, values = []) => ({ values: database.prepare(statement).all(...values as never[]) }),
    run: async (statement, values = []) => {
      const result = database.prepare(statement).run(...values as never[]);
      return { changes: { changes: Number(result.changes) } };
    },
    beginTransaction: async () => { database.exec('BEGIN IMMEDIATE'); },
    commitTransaction: async () => { database.exec('COMMIT'); },
    rollbackTransaction: async () => { database.exec('ROLLBACK'); },
  };
  const provider = new SQLiteDataProvider(connection);
  await provider.initialize();
  assert.deepEqual(
    database.prepare('SELECT version FROM offline_schema_migrations ORDER BY version').all()
      .map((row) => Number((row as { version: number }).version)),
    [1, 2],
  );
  assert.equal(
    Number(database.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name = 'offline_transfer_receipts'").get()?.count),
    1,
  );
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

test('local collection and inventory reads return parsed records for the selected save', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Collection Player');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    'INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(slot.id, 'card-1', 2, JSON.stringify({ name: 'Clouded Leopard', rarity: 'rare' }), '2026-12-07T00:00:00.000Z');
  database.prepare(
    'INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(slot.id, 'crate:starter', 3, JSON.stringify({ kind: 'crate', crate_key: 'starter' }), '2026-12-07T00:00:00.000Z');
  database.prepare(
    'INSERT INTO offline_decks(slot_id, deck_id, name, card_ids_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(slot.id, 'deck-1', 'Air team', JSON.stringify(['card-1']), '2026-12-07T00:00:00.000Z');
  database.prepare(
    'INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at) VALUES (?, ?, ?, ?)',
  ).run(slot.id, 'card-1', JSON.stringify({ level: 7, xp: 25 }), '2026-12-07T00:00:00.000Z');

  assert.deepEqual(await provider.listCollectionCards(slot.id), [{
    card_id: 'card-1',
    quantity: 2,
    card: { name: 'Clouded Leopard', rarity: 'rare' },
    updated_at: '2026-12-07T00:00:00.000Z',
  }]);
  assert.deepEqual(await provider.listInventory(slot.id), [{
    item_id: 'crate:starter',
    quantity: 3,
    data: { kind: 'crate', crate_key: 'starter' },
    updated_at: '2026-12-07T00:00:00.000Z',
  }]);
  assert.deepEqual(await provider.listDecks(slot.id), [{
    deck_id: 'deck-1',
    name: 'Air team',
    card_ids: ['card-1'],
    updated_at: '2026-12-07T00:00:00.000Z',
  }]);
  assert.deepEqual(await provider.listPets(slot.id), [{
    pet_id: 'card-1',
    data: { level: 7, xp: 25 },
    updated_at: '2026-12-07T00:00:00.000Z',
  }]);
  assert.deepEqual(await provider.listCollectionCards('other-slot'), []);
  assert.deepEqual(await provider.listInventory('other-slot'), []);
  assert.deepEqual(await provider.listDecks('other-slot'), []);
  assert.deepEqual(await provider.listPets('other-slot'), []);
  database.close();
});

test('local deck reads fail explicitly when saved card references are damaged', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Broken deck player');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    'INSERT INTO offline_decks(slot_id, deck_id, name, card_ids_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(slot.id, 'deck-1', 'Invalid deck', '{broken', '2026-12-07T00:00:00.000Z');

  await assert.rejects(provider.listDecks(slot.id), /unreadable deck data/i);
  database.close();
});

test('local decks can be created, edited, and deleted only in their own save slot', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Deck editor');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const otherSlot = await provider.createSaveSlot(profile.id, 'Other deck save');
  const cardIds = seedDeckCards(database, slot.id);
  seedDeckCards(database, otherSlot.id);

  const created = await provider.saveDeck({
    slotId: slot.id,
    name: 'Air roster',
    cardIds,
  });
  assert.equal(created.name, 'Air roster');
  assert.equal(created.card_ids.length, 12);
  assert.deepEqual((await provider.listDecks(slot.id)).map(({ deck_id }) => deck_id), [created.deck_id]);

  const edited = await provider.saveDeck({
    slotId: slot.id,
    deckId: created.deck_id,
    name: 'Revised roster',
    cardIds: [...cardIds].reverse(),
  });
  assert.equal(edited.name, 'Revised roster');
  assert.deepEqual(edited.card_ids, [...cardIds].reverse());
  await assert.rejects(
    provider.saveDeck({
      slotId: otherSlot.id,
      deckId: created.deck_id,
      name: 'Cross-save edit',
      cardIds,
    }),
    /could not be found in this local save/i,
  );
  await assert.rejects(provider.deleteDeck(otherSlot.id, created.deck_id), /could not be found/i);
  assert.equal((await provider.listDecks(slot.id))[0]?.name, 'Revised roster');
  assert.deepEqual(await provider.listDecks(otherSlot.id), []);

  await provider.deleteDeck(slot.id, created.deck_id);
  assert.deepEqual(await provider.listDecks(slot.id), []);
  database.close();
});

test('local deck saves enforce arena limits and keep unrepaired transferred decks unchanged', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Deck repair');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const cardIds = seedDeckCards(database, slot.id);
  database.prepare(
    `INSERT INTO offline_decks(slot_id, deck_id, name, card_ids_json, updated_at)
    VALUES (?, 'legacy-deck', 'Imported deck', ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify(['retired-card', ...cardIds.slice(0, 11)]));

  await assert.rejects(
    provider.saveDeck({
      slotId: slot.id,
      deckId: 'legacy-deck',
      name: 'Attempted invalid edit',
      cardIds: ['retired-card', ...cardIds.slice(0, 11)],
    }),
    /no longer own/i,
  );
  const unchanged = (await provider.listDecks(slot.id))[0]!;
  assert.equal(unchanged.name, 'Imported deck');
  assert.deepEqual(unchanged.card_ids, ['retired-card', ...cardIds.slice(0, 11)]);

  await assert.rejects(
    provider.saveDeck({
      slotId: slot.id,
      deckId: 'legacy-deck',
      name: 'Repeated card',
      cardIds: [cardIds[0]!, cardIds[0]!, ...cardIds.slice(2, 12)],
    }),
    /appears more than once/i,
  );
  const thirdPowerZero = database.prepare(
    'SELECT data_json FROM offline_cards WHERE slot_id = ? AND card_id = ?',
  ).get(slot.id, cardIds[2]!) as { data_json: string };
  const thirdCardData = JSON.parse(thirdPowerZero.data_json) as Record<string, unknown>;
  thirdCardData.power = 0;
  database.prepare(
    'UPDATE offline_cards SET data_json = ? WHERE slot_id = ? AND card_id = ?',
  ).run(JSON.stringify(thirdCardData), slot.id, cardIds[2]!);
  await assert.rejects(
    provider.saveDeck({
      slotId: slot.id,
      name: 'Too many power zero',
      cardIds,
    }),
    /too many cards at Power 0/i,
  );
  thirdCardData.power = 1;
  database.prepare(
    'UPDATE offline_cards SET data_json = ? WHERE slot_id = ? AND card_id = ?',
  ).run(JSON.stringify(thirdCardData), slot.id, cardIds[2]!);
  const repaired = await provider.saveDeck({
    slotId: slot.id,
    deckId: 'legacy-deck',
    name: 'Repaired deck',
    cardIds,
  });
  assert.equal(repaired.name, 'Repaired deck');
  assert.deepEqual(repaired.card_ids, cardIds);
  database.close();
});

test('local starter Arena deck grants the original 12 cards once per save and can restore its deck row', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Starter duel');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const otherSlot = await provider.createSaveSlot(profile.id, 'Another save');

  const first = await provider.claimStarterArenaDeck(slot.id);
  assert.equal(first.name, 'Starter deck');
  assert.equal(first.card_ids.length, 12);
  const starterCollection = await provider.listCollectionCards(slot.id);
  assert.equal(starterCollection.length, 12);
  assert.equal(validateDeck(first.card_ids, starterCollection.map((entry) => ({
    id: entry.card_id,
    name: String(entry.card.name),
    power: Number(entry.card.power),
    copies: entry.quantity,
    rarity: String(entry.card.rarity),
    tertiary_element: typeof entry.card.tertiary_element === 'string' ? entry.card.tertiary_element : null,
  })).filter((card) => Number.isSafeInteger(card.power) && card.power >= 0 && card.power <= 10)).valid, true);
  assert.equal((await provider.getWalletBalance(slot.id, 'coins')), 0);
  const claimedAgain = await provider.claimStarterArenaDeck(slot.id);
  assert.equal(claimedAgain.deck_id, first.deck_id);
  assert.equal((await provider.listCollectionCards(slot.id)).length, 12);
  assert.equal((await provider.listDecks(slot.id)).length, 1);

  await provider.deleteDeck(slot.id, first.deck_id);
  const restored = await provider.claimStarterArenaDeck(slot.id);
  assert.equal(restored.deck_id, first.deck_id);
  assert.deepEqual((await provider.listDecks(slot.id))[0]?.card_ids, first.card_ids);

  const otherSaveStarter = await provider.claimStarterArenaDeck(otherSlot.id);
  assert.notEqual(otherSaveStarter.deck_id, first.deck_id);
  assert.equal((await provider.listCollectionCards(otherSlot.id)).length, 12);
  assert.equal((await provider.listCollectionCards(slot.id)).length, 12);
  database.close();
});

test('local collection reads fail explicitly when saved card JSON is damaged', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Broken Card Player');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    'INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(slot.id, 'card-1', 1, '{broken', '2026-12-07T00:00:00.000Z');

  await assert.rejects(provider.listCollectionCards(slot.id), /unreadable card data/i);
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

test('offline card grading costs coins once, settles after 24 hours, and permits one regrade', async () => {
  let now = '2026-12-07T12:00:00.000Z';
  let gradeRoll = 5;
  const { database, provider } = createTestProvider(() => gradeRoll, () => now);
  const profile = await provider.createProfile('Local grading');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  seedFusionAnimal(database, slot.id, 'grade-card', { name: 'Snow Leopard', rarity: 'rare', element: 'Earth' }, 3);
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 5_000,
    reason: 'grading test balance',
    idempotencyKey: 'grading-test-balance',
  });

  const initial = await provider.submitCardGrade({
    slotId: slot.id,
    cardId: 'grade-card',
    requestId: 'grade-card-first',
  });
  assert.equal(initial.coinsSpent, 1_000);
  assert.equal(initial.copy.status, 'pending');
  assert.equal(initial.copy.grade, null);
  assert.equal(initial.copy.result_due_at, '2026-12-08T12:00:00.000Z');
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 4_000);
  assert.deepEqual(
    (await provider.listFusionIngredients(slot.id)).map(({ card_id, ungradedCopies }) => [card_id, ungradedCopies]),
    [['grade-card', 2]],
  );
  assert.equal((await provider.submitCardGrade({
    slotId: slot.id,
    cardId: 'grade-card',
    requestId: 'grade-card-first',
  })).duplicate, true);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 4_000);

  now = '2026-12-08T12:00:00.000Z';
  const firstGrade = (await provider.listGradedCardCopies(slot.id))[0]!;
  assert.equal(firstGrade.status, 'graded');
  assert.equal(firstGrade.grade, 6);
  assert.deepEqual(firstGrade.grade_history, []);

  gradeRoll = 2;
  const regrade = await provider.submitCardGrade({
    slotId: slot.id,
    cardId: 'grade-card',
    requestId: 'grade-card-regrade',
    regradeCopyId: initial.copy.id,
  });
  assert.equal(regrade.copy.status, 'pending');
  assert.equal(regrade.copy.grade, 6);
  assert.equal(regrade.copy.previous_grade, 6);
  assert.equal(regrade.copy.pending_regrade, true);
  assert.equal(regrade.copy.regrade_count, 1);
  assert.equal((await provider.submitCardGrade({
    slotId: slot.id,
    cardId: 'grade-card',
    requestId: 'grade-card-regrade',
    regradeCopyId: initial.copy.id,
  })).duplicate, true);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 3_000);

  now = '2026-12-09T12:00:00.000Z';
  const regradedCopy = (await provider.listGradedCardCopies(slot.id))[0]!;
  assert.equal(regradedCopy.status, 'graded');
  assert.equal(regradedCopy.grade, 3);
  assert.equal(regradedCopy.pending_regrade, false);
  assert.deepEqual(regradedCopy.grade_history, [6]);
  await assert.rejects(
    provider.submitCardGrade({
      slotId: slot.id,
      cardId: 'grade-card',
      requestId: 'grade-card-regrade-again',
      regradeCopyId: initial.copy.id,
    }),
    /already used its one regrade/i,
  );
  database.close();
});

test('offline immediate grading costs 2,000 coins and failures leave the save unchanged', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Immediate grading');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  seedFusionAnimal(database, slot.id, 'instant-grade-card', { name: 'Sea Otter', rarity: 'uncommon' }, 1);
  await assert.rejects(
    provider.submitCardGrade({
      slotId: slot.id,
      cardId: 'instant-grade-card',
      requestId: 'instant-grade-too-poor',
      expedite: true,
    }),
    /costs 2,000 coins/i,
  );
  assert.deepEqual(await provider.listGradedCardCopies(slot.id), []);

  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 2_000,
    reason: 'immediate grading test balance',
    idempotencyKey: 'immediate-grading-test-balance',
  });
  const result = await provider.submitCardGrade({
    slotId: slot.id,
    cardId: 'instant-grade-card',
    requestId: 'instant-grade-success',
    expedite: true,
  });
  assert.equal(result.coinsSpent, 2_000);
  assert.equal(result.copy.status, 'graded');
  assert.equal(result.copy.grade, 1);
  assert.equal(result.copy.result_due_at, null);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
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

test('solo game wins update their local weekly board atomically and claim once after settlement', async () => {
  let now = '2026-12-07T00:00:00.000Z';
  const { database, provider } = createTestProvider(() => 0, () => now);
  const profile = await provider.createProfile('Chess weekly board');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const request = {
    slotId: slot.id,
    game: 'chess',
    requestId: 'chess-weekly-win-1',
    outcome: 'win' as const,
    coins: 100,
    accountXp: 200,
    weeklyBoard: { game: 'chess' as const, difficulty: 'hard' as const },
  };

  const receipt = await provider.settleGameReward(request);
  assert.equal(receipt.duplicate, false);
  const boardKey = 'offline-weekly-board:chess_hard';
  let board = await provider.loadGameState<unknown>(slot.id, boardKey);
  assert.ok(isOfflineQuizWeeklyBoard(board));
  assert.equal(board.boardKey, 'chess_hard');
  assert.equal(board.playerScore, 1);
  assert.equal((await provider.settleGameReward(request)).duplicate, true);
  board = await provider.loadGameState<unknown>(slot.id, boardKey);
  assert.ok(isOfflineQuizWeeklyBoard(board));
  assert.equal(board.playerScore, 1);

  now = '2026-12-07T07:00:00.000Z';
  const finalized = advanceOfflineQuizWeeklyBoard(board, new Date(now), 'chess_hard');
  await provider.saveGameState(slot.id, boardKey, 1, finalized);
  const result = finalized.history[0];
  assert.ok(result?.position);
  const claim = {
    slotId: slot.id,
    game: 'chess' as const,
    difficulty: 'hard' as const,
    weekStart: '2026-11-30',
    position: result.position,
    score: result.score,
  };
  const prize = await provider.claimOfflineWeeklyLeaderboardReward(claim);
  assert.equal(prize.game, 'chess');
  assert.equal(prize.difficulty, 'hard');
  assert.equal(prize.blessedCrates, 0);
  assert.equal(prize.duplicate, false);
  assert.equal((await provider.claimOfflineWeeklyLeaderboardReward(claim)).duplicate, true);
  const claimed = await provider.loadGameState<unknown>(slot.id, boardKey);
  assert.ok(isOfflineQuizWeeklyBoard(claimed));
  assert.equal(claimed.history[0]?.claimed, true);
  assert.equal(rankOfflineQuizBoard(claimed).some((entry) => entry.id === 'local-player'), false);
  database.close();
});

test('Blackjack winnings add their paid Coins to a local weekly board exactly once', async () => {
  let now = '2026-12-07T07:00:00.000Z';
  const { database, provider } = createTestProvider(() => 0, () => now);
  const profile = await provider.createProfile('Blackjack weekly board');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);

  const request = {
    slotId: slot.id,
    game: 'blackjack',
    requestId: 'blackjack-weekly-win-1',
    outcome: 'win' as const,
    coins: 100_000,
    accountXp: 0,
    weeklyBoard: { game: 'blackjack' as const, scoreDelta: 100_000 },
  };
  const receipt = await provider.settleGameReward(request);
  assert.equal(receipt.balance, 100_000);
  assert.equal(receipt.duplicate, false);
  assert.equal((await provider.settleGameReward(request)).duplicate, true);

  const boardKey = 'offline-weekly-board:blackjack';
  let board = await provider.loadGameState<unknown>(slot.id, boardKey);
  assert.ok(isOfflineQuizWeeklyBoard(board));
  assert.equal(board.boardKey, 'blackjack');
  assert.equal(board.playerScore, 100_000);
  await assert.rejects(
    provider.settleGameReward({
      ...request,
      requestId: 'blackjack-weekly-invalid-score',
      coins: 50,
      weeklyBoard: { game: 'blackjack', scoreDelta: 100 },
    }),
    /must match the positive Coins payout/i,
  );

  now = '2026-12-14T07:00:00.000Z';
  board = advanceOfflineQuizWeeklyBoard(board, new Date(now), 'blackjack');
  await provider.saveGameState(slot.id, boardKey, 1, board);
  const weeklyResult = board.history[0];
  assert.ok(weeklyResult?.position);
  assert.equal(weeklyResult.position, 1);
  const prize = await provider.claimOfflineWeeklyLeaderboardReward({
    slotId: slot.id,
    game: 'blackjack',
    weekStart: '2026-12-07',
    position: weeklyResult.position,
    score: weeklyResult.score,
  });
  assert.equal(prize.game, 'blackjack');
  assert.equal(prize.blessedCrates, 0);
  assert.equal(prize.duplicate, false);
  assert.equal((await provider.claimOfflineWeeklyLeaderboardReward({
    slotId: slot.id,
    game: 'blackjack',
    weekStart: '2026-12-07',
    position: weeklyResult.position,
    score: weeklyResult.score,
  })).duplicate, true);
  database.close();
});

test('Beastdoku rewards, level-up Coins, and per-difficulty board entries settle once in SQLite', async () => {
  let now = '2026-12-07T07:00:00.000Z';
  const { database, provider } = createTestProvider(() => 0, () => now);
  const profile = await provider.createProfile('Offline Beastdoku');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const modes = [
    { difficulty: 'easiest' as const, coins: 50, accountXp: 100 },
    { difficulty: 'easy' as const, coins: 400, accountXp: 800 },
    { difficulty: 'normal' as const, coins: 800, accountXp: 1_600 },
  ];
  let expectedBalance = 0;

  for (const { difficulty, coins, accountXp } of modes) {
    const request = {
      slotId: slot.id,
      game: 'beastdoku',
      requestId: `beastdoku-${difficulty}-complete`,
      outcome: 'win' as const,
      coins,
      accountXp,
      levelUpCoinsPerLevel: 100,
      countsAsMatch: false,
      weeklyBoard: { game: 'beastdoku' as const, difficulty },
    };
    const receipt = await provider.settleGameReward(request);
    assert.equal(receipt.coins, coins);
    assert.ok((receipt.levelUpCoins ?? 0) >= 0);
    expectedBalance += coins + (receipt.levelUpCoins ?? 0);
    assert.equal(receipt.balance, expectedBalance);
    const boardKey = `offline-weekly-board:beastdoku_${difficulty}`;
    const board = await provider.loadGameState<unknown>(slot.id, boardKey);
    assert.ok(isOfflineQuizWeeklyBoard(board));
    assert.equal(board.boardKey, `beastdoku_${difficulty}`);
    assert.equal(board.playerScore, 1);
    const replay = await provider.settleGameReward(request);
    assert.equal(replay.duplicate, true);
    assert.equal(replay.balance, receipt.balance);
    assert.equal(replay.levelUpCoins, receipt.levelUpCoins);
  }
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.matches_played, 0);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.wins, 0);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.losses, 0);

  const boardKey = 'offline-weekly-board:beastdoku_easiest';
  let board = await provider.loadGameState<unknown>(slot.id, boardKey);
  assert.ok(isOfflineQuizWeeklyBoard(board));
  now = '2026-12-14T07:00:00.000Z';
  board = advanceOfflineQuizWeeklyBoard(board, new Date(now), 'beastdoku_easiest');
  await provider.saveGameState(slot.id, boardKey, 1, board);
  const result = board.history[0];
  assert.ok(result?.position);
  const claim = {
    slotId: slot.id,
    game: 'beastdoku' as const,
    difficulty: 'easiest' as const,
    weekStart: '2026-12-07',
    position: result.position,
    score: result.score,
  };
  const prize = await provider.claimOfflineWeeklyLeaderboardReward(claim);
  assert.equal(prize.game, 'beastdoku');
  assert.equal(prize.difficulty, 'easiest');
  assert.equal(prize.blessedCrates, 0);
  assert.equal((await provider.claimOfflineWeeklyLeaderboardReward(claim)).duplicate, true);
  database.close();
});

test('Beast Peggle rewards add local progression without counting as a match', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Offline Peggle');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const request = {
    slotId: slot.id,
    game: 'beast-peggle',
    requestId: 'beast-peggle-level-1',
    outcome: 'win' as const,
    coins: 200,
    accountXp: 200,
    levelUpCoinsPerLevel: 100,
    countsAsMatch: false,
  };
  const reward = await provider.settleGameReward(request);
  assert.equal(reward.coins, 200);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.total_xp, 200);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.matches_played, 0);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.wins, 0);
  assert.equal((await provider.settleGameReward(request)).duplicate, true);
  const afterLevelReward = await provider.getWalletBalance(slot.id, 'coins');
  const dailyBonus = {
    slotId: slot.id,
    game: 'beast-peggle',
    requestId: 'offline-beast-peggle:daily-first:2026-12-07',
    outcome: 'win' as const,
    coins: 100,
    accountXp: 100,
    levelUpCoinsPerLevel: 0,
    countsAsMatch: false,
  };
  assert.equal((await provider.settleGameReward(dailyBonus)).duplicate, false);
  assert.equal((await provider.settleGameReward(dailyBonus)).duplicate, true);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), afterLevelReward + 100);
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.matches_played, 0);
  database.close();
});

test('minigame answer rewards are atomic, idempotent, and do not count as played matches', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Quiz rewards');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  database.prepare('UPDATE offline_save_slots SET total_xp = 95, level = 1 WHERE id = ?').run(slot.id);

  const request = {
    slotId: slot.id,
    game: 'animal-quiz',
    requestId: 'quiz-run:answer-1',
    coins: 3,
    accountXp: 5,
  };
  const receipt = await provider.awardMinigameReward(request);
  assert.deepEqual(receipt, {
    balance: 103,
    totalXp: 100,
    level: 2,
    coins: 103,
    accountXp: 5,
    levelUpCoins: 100,
    duplicate: false,
  });
  assert.deepEqual(await provider.awardMinigameReward(request), { ...receipt, duplicate: true });
  await assert.rejects(
    provider.awardMinigameReward({ ...request, coins: 4 }),
    /already used for a different result/i,
  );
  const updated = await provider.getActiveSaveSlot(profile.id);
  assert.equal(updated?.total_xp, 100);
  assert.equal(updated?.wins, 0);
  assert.equal(updated?.losses, 0);
  assert.equal(updated?.matches_played, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 103);
  database.close();
});

test('failed minigame coin recording rolls back account XP and its reward receipt', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Quiz rollback');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  database.prepare(
    `INSERT INTO offline_currency_ledger(
      id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
    ) VALUES (?, ?, 'coins', 1, 1, 'existing action', ?, ?)`,
  ).run(
    'prior-minigame-ledger',
    slot.id,
    'minigame:animal-quiz:quiz-run:answer-1:coins',
    '2026-12-07T00:01:00.000Z',
  );
  await assert.rejects(
    provider.awardMinigameReward({
      slotId: slot.id,
      game: 'animal-quiz',
      requestId: 'quiz-run:answer-1',
      coins: 3,
      accountXp: 5,
    }),
  );
  assert.equal((await provider.getActiveSaveSlot(profile.id))?.total_xp, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(
    Number(database.prepare("SELECT COUNT(*) AS count FROM offline_game_results WHERE game = 'minigame:animal-quiz'").get()?.count),
    0,
  );
  database.close();
});

test('offline room raid claims atomically award local pet XP, currencies, pills, and cosmetics once', async () => {
  const { database, provider } = createTestProvider();
  const { profile, slot } = await seedActivePet(provider, database, 'Raid rewards', {});
  const request = {
    slotId: slot.id,
    raidRunId: 'raid-run-1',
    petId: 'pet-1',
    rewards: {
      coins: 2_400,
      accountXp: 2_400,
      petXp: 2_400,
      fusionCells: 2,
      petPills: 10,
      bonusPercent: 20,
      cosmetics: [
        { key: 'dragon-scales', kind: 'border', name: 'Dragon Scales' },
        { key: 'footer-lilac', kind: 'footer_color', name: 'Lilac Footer' },
      ],
    },
  };

  const receipt = await provider.claimOfflineRoomRaidReward(request);
  assert.ok(receipt.coins >= 2_400);
  assert.equal(receipt.coins, 2_400 + receipt.levelUpCoins);
  assert.equal(receipt.accountXp, 2_400);
  assert.equal(receipt.petXp, 2_400);
  assert.equal(receipt.fusionCells, 2);
  assert.equal(receipt.petPills, 10);
  assert.equal(receipt.bonusPercent, 20);
  assert.equal(receipt.cosmetics.length, 2);
  assert.equal(receipt.duplicate, false);
  assert.ok(Number(receipt.pet.data.xp) >= 2_400);

  const retry = await provider.claimOfflineRoomRaidReward(request);
  assert.deepEqual(retry, { ...receipt, duplicate: true });
  await assert.rejects(
    provider.claimOfflineRoomRaidReward({ ...request, rewards: { ...request.rewards, coins: 2_401 } }),
    /different or damaged result/i,
  );
  const inventory = await provider.listInventory(slot.id);
  assert.equal(inventory.find(({ item_id }) => item_id === 'fusion_cells')?.quantity, 2);
  assert.equal(inventory.find(({ item_id }) => item_id === 'pet_pills')?.quantity, 10);
  assert.equal(inventory.find(({ item_id }) => item_id === 'cosmetic:border:dragon-scales')?.quantity, 1);
  assert.equal(inventory.find(({ item_id }) => item_id === 'cosmetic:footer_color:footer-lilac')?.quantity, 1);
  const savedSlot = await provider.getActiveSaveSlot(profile.id);
  assert.equal(savedSlot?.total_xp, 2_400);
  assert.equal(savedSlot?.matches_played, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), receipt.coins);
  database.close();
});

test('local Animal Art Quiz weekly claims award the full top-rank prizes once', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Quiz leaderboard');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const request = {
    slotId: slot.id,
    game: 'animalquiz' as const,
    weekStart: '2026-12-07',
    position: 1,
    score: 42,
  };

  const receipt = await provider.claimOfflineWeeklyLeaderboardReward(request);
  assert.equal(receipt.position, 1);
  assert.equal(receipt.score, 42);
  assert.equal(receipt.coins, 20_000);
  assert.equal(receipt.mythicCards.length, 3);
  assert.ok(receipt.mythicCards.every((card) => String(card.card.rarity).toLowerCase() === 'mythical'));
  assert.equal(receipt.blessedCrates, 1);
  assert.equal(receipt.unownedCard, null);
  assert.equal(receipt.duplicate, false);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 20_000);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'blessed_crates')?.quantity, 1);
  const awardedCards = await provider.listCollectionCards(slot.id);
  assert.equal(awardedCards.length, 1);
  assert.equal(awardedCards[0]?.quantity, 3);
  assert.equal((await provider.listPets(slot.id)).length, 1);

  const retry = await provider.claimOfflineWeeklyLeaderboardReward(request);
  assert.deepEqual(retry, { ...receipt, duplicate: true });
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 20_000);
  assert.equal((await provider.listCollectionCards(slot.id))[0]?.quantity, 3);
  assert.equal((await provider.listPets(slot.id)).length, 1);
  await assert.rejects(
    provider.claimOfflineWeeklyLeaderboardReward({ ...request, position: 2 }),
    /different or damaged result/i,
  );
  await assert.rejects(
    provider.claimOfflineWeeklyLeaderboardReward({ ...request, weekStart: '2026-12-08' }),
    /valid Eastern Monday/i,
  );
  database.close();
});

test('local Animal Art Quiz outside-top-100 consolation awards Coins and one unowned card', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Quiz consolation');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);

  const receipt = await provider.claimOfflineWeeklyLeaderboardReward({
    slotId: slot.id,
    game: 'animalquiz',
    weekStart: '2026-12-07',
    position: 101,
    score: 1,
  });
  assert.equal(receipt.coins, 5_000);
  assert.equal(receipt.mythicCards.length, 0);
  assert.equal(receipt.blessedCrates, 0);
  assert.ok(receipt.unownedCard);
  assert.equal(receipt.unownedCard.quantity, 1);
  assert.equal(receipt.unownedCard.card.category, 'Animal');
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 5_000);
  assert.equal((await provider.listCollectionCards(slot.id)).length, 1);
  assert.equal((await provider.listPets(slot.id)).length, 1);
  await assert.rejects(
    provider.claimOfflineWeeklyLeaderboardReward({
      slotId: slot.id,
      game: 'animalquiz',
      weekStart: '2026-12-07',
      position: 101,
      score: 0,
    }),
    /invalid/i,
  );
  database.close();
});

test('failed weekly prize currency recording rolls back Mythics, card pets, and crate items', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Quiz reward rollback');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  database.prepare(
    `INSERT INTO offline_currency_ledger(
      id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
    ) VALUES (?, ?, 'coins', 1, 1, 'existing action', ?, ?)`,
  ).run(
    'existing-weekly-ledger',
    slot.id,
    'offline-weekly-leaderboard:animalquiz:2026-12-07:coins',
    '2026-12-07T00:01:00.000Z',
  );

  await assert.rejects(provider.claimOfflineWeeklyLeaderboardReward({
    slotId: slot.id,
    game: 'animalquiz',
    weekStart: '2026-12-07',
    position: 1,
    score: 12,
  }));
  assert.equal((await provider.listCollectionCards(slot.id)).length, 0);
  assert.equal((await provider.listPets(slot.id)).length, 0);
  assert.equal((await provider.listInventory(slot.id)).length, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(
    Number(database.prepare("SELECT COUNT(*) AS count FROM offline_game_results WHERE game = 'offline-weekly-leaderboard'").get()?.count),
    0,
  );
  database.close();
});

test('failed raid coin recording rolls back pet XP and every local raid reward', async () => {
  const { database, provider } = createTestProvider();
  const { slot } = await seedActivePet(provider, database, 'Raid rollback', {});
  database.prepare(
    `INSERT INTO offline_currency_ledger(
      id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
    ) VALUES (?, ?, 'coins', 1, 1, 'existing action', ?, ?)`,
  ).run('prior-raid-ledger', slot.id, 'offline-room-raid:raid-fail:coins', '2026-12-07T00:01:00.000Z');
  const petBefore = (await provider.listPets(slot.id))[0]!;

  await assert.rejects(provider.claimOfflineRoomRaidReward({
    slotId: slot.id,
    raidRunId: 'raid-fail',
    petId: 'pet-1',
    rewards: {
      coins: 100,
      accountXp: 200,
      petXp: 300,
      fusionCells: 1,
      petPills: 2,
      bonusPercent: 0,
      cosmetics: [{ key: 'scales', kind: 'border', name: 'Scales' }],
    },
  }));
  assert.deepEqual((await provider.listPets(slot.id))[0], petBefore);
  assert.deepEqual(await provider.listInventory(slot.id), []);
  assert.equal((await provider.getActiveSaveSlot(slot.profile_id))?.total_xp, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(
    Number(database.prepare("SELECT COUNT(*) AS count FROM offline_game_results WHERE game = 'offline-room-raid'").get()?.count),
    0,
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

test('Beast Peggle card targets and collection awards are local and idempotent', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('peggle-target');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
  const expectedAnimal = OFFLINE_ANIMAL_CATALOG[0]!;
  const target = await provider.prepareOfflineBeastPeggleCardTarget(slot.id, 'level-target-1');
  assert.deepEqual(target, {
    catalogCardId: expectedAnimal.id,
    name: expectedAnimal.name,
    rarity: expectedAnimal.rarity,
    element: expectedAnimal.element,
  });
  assert.deepEqual(
    await provider.prepareOfflineBeastPeggleCardTarget(slot.id, 'level-target-1'),
    target,
  );
  const saveClearedCardPeg = async (levelId: string, cardTarget: NonNullable<typeof target>) => {
    const level = createOfflineBeastPeggleLevel({
      id: levelId,
      runId: 'peg-run-target',
      seed: `connected-bricks-v3:${levelId}`,
      levelNumber: 1,
      streak: 0,
      runScore: 0,
      powerup: 'marker',
      cardTarget,
    });
    assert.ok(level.pegs.some((peg) => peg.kind === 'card'));
    await provider.saveGameState(slot.id, 'offline-beast-peggle', 1, {
      level: {
        ...level,
        pegs: level.pegs.map((peg) => peg.kind === 'card' ? { ...peg, cleared: true } : peg),
      },
      best_streak: 0,
      total_wins: 0,
      weekly_best_score: null,
    });
  };
  await saveClearedCardPeg('level-target-1', target!);

  const award = await provider.awardOfflineBeastPeggleCard(slot.id, 'level-target-1', expectedAnimal.id);
  assert.equal(award.duplicate, false);
  assert.equal(award.card?.quantity, 1);
  assert.equal(award.card?.card.source_catalog_id, expectedAnimal.id);
  assert.deepEqual(
    await provider.awardOfflineBeastPeggleCard(slot.id, 'level-target-1', expectedAnimal.id),
    { ...award, duplicate: true },
  );
  assert.equal((await provider.listCollectionCards(slot.id)).filter(
    (card) => card.card.source_catalog_id === expectedAnimal.id,
  ).length, 1);

  const secondTarget = await provider.prepareOfflineBeastPeggleCardTarget(slot.id, 'level-target-2');
  assert.ok(secondTarget);
  await saveClearedCardPeg('level-target-2', secondTarget);
  database.prepare(
    `INSERT INTO offline_graded_card_copies(id, slot_id, card_id, grade, status, updated_at)
    VALUES (?, ?, ?, 9, 'graded', ?)`,
  ).run('graded-peggle-target', slot.id, award.card!.card_id, '2026-12-08T00:00:00.000Z');
  const gradedDuplicate = await provider.awardOfflineBeastPeggleCard(
    slot.id,
    'level-target-2',
    secondTarget.catalogCardId,
  );
  assert.equal(gradedDuplicate.card, null);
  assert.equal(gradedDuplicate.duplicate, false);
  assert.equal((await provider.listCollectionCards(slot.id)).find(
    (card) => card.card.source_catalog_id === expectedAnimal.id,
  )?.quantity, 1);
  database.close();
});

test('Beast Peggle Rainbow rewards are rolled once and can grant a local card', async () => {
  const { database: cardDatabase, provider } = createTestProvider((maxExclusive) => maxExclusive - 1);
  const profile = await provider.createProfile('peggle-rainbow');
  const slot = await provider.getActiveSaveSlot(profile.id);
  assert.ok(slot);
  const level = createOfflineBeastPeggleLevel({
    id: 'rainbow-level-1',
    runId: 'rainbow-run-1',
    seed: 'connected-bricks-v3:rainbow-level-1',
    levelNumber: 1,
    streak: 0,
    runScore: 0,
    powerup: 'marker',
    cardTarget: null,
  });
  await provider.saveGameState(slot.id, 'offline-beast-peggle', 1, {
    level: {
      ...level,
      pegs: [...level.pegs, {
        id: 999,
        x: 500,
        y: 100,
        kind: 'rainbow',
        shape: 'round',
        cleared: true,
      }],
    },
    best_streak: 0,
    total_wins: 0,
    weekly_best_score: null,
  });
  const reward = await provider.prepareOfflineBeastPeggleRainbowReward(slot.id, 'rainbow-level-1');
  assert.equal(reward.kind, 'card');
  assert.equal(reward.coins, 0);
  assert.ok(reward.catalogCardId);
  assert.deepEqual(
    await provider.prepareOfflineBeastPeggleRainbowReward(slot.id, 'rainbow-level-1'),
    reward,
  );
  const card = await provider.awardOfflineBeastPeggleCard(
    slot.id,
    'rainbow-level-1',
    reward.catalogCardId!,
    'rainbow',
  );
  assert.equal(card.card?.card.source_catalog_id, reward.catalogCardId);
  assert.equal(card.card?.quantity, 1);
  cardDatabase.close();

  const { database, provider: coinProvider } = createTestProvider(() => 0);
  const coinProfile = await coinProvider.createProfile('peggle-rainbow-coins');
  const coinSlot = await coinProvider.getActiveSaveSlot(coinProfile.id);
  assert.ok(coinSlot);
  const coinLevel = createOfflineBeastPeggleLevel({
    id: 'rainbow-level-coins',
    runId: 'rainbow-run-coins',
    seed: 'connected-bricks-v3:rainbow-level-coins',
    levelNumber: 1,
    streak: 0,
    runScore: 0,
    powerup: 'marker',
    cardTarget: null,
  });
  await coinProvider.saveGameState(coinSlot.id, 'offline-beast-peggle', 1, {
    level: {
      ...coinLevel,
      pegs: [...coinLevel.pegs, {
        id: 999,
        x: 500,
        y: 100,
        kind: 'rainbow',
        shape: 'round',
        cleared: true,
      }],
    },
    best_streak: 0,
    total_wins: 0,
    weekly_best_score: null,
  });
  const coinReward = await coinProvider.prepareOfflineBeastPeggleRainbowReward(coinSlot.id, 'rainbow-level-coins');
  assert.equal(coinReward.kind, 'coins');
  assert.equal(coinReward.coins, 1_000);
  const firstCredit = await coinProvider.applyCurrencyDelta({
    slotId: coinSlot.id,
    currency: 'coins',
    delta: coinReward.coins,
    reason: 'beast-peggle-rainbow',
    idempotencyKey: 'offline-beast-peggle:rainbow-level-coins:rainbow-coins',
  });
  const secondCredit = await coinProvider.applyCurrencyDelta({
    slotId: coinSlot.id,
    currency: 'coins',
    delta: coinReward.coins,
    reason: 'beast-peggle-rainbow',
    idempotencyKey: 'offline-beast-peggle:rainbow-level-coins:rainbow-coins',
  });
  assert.equal(firstCredit.balance, 1_000);
  assert.equal(secondCredit.balance, 1_000);
  assert.equal(secondCredit.duplicate, true);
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

test('account transfers are atomic and idempotent without storing the source account ID', async () => {
  const { database, provider } = createTestProvider();
  const original = await provider.createProfile('Online player');
  const originalSlot = await provider.getActiveSaveSlot(original.id);
  assert.ok(originalSlot);
  await provider.applyCurrencyDelta({
    slotId: originalSlot.id,
    currency: 'coins',
    delta: 915,
    reason: 'test grant',
    idempotencyKey: 'online-transfer-test',
  });
  const archive = await provider.exportProfile(original.id);
  const transfer = await createOfflineAccountTransfer('source-account-private-id', archive, {
    createId: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    now: () => '2026-12-07T01:00:00.000Z',
  });
  assert.equal(JSON.stringify(transfer).includes('source-account-private-id'), false);

  const [imported, concurrentRetry] = await Promise.all([
    provider.importAccountTransfer(transfer),
    provider.importAccountTransfer(transfer),
  ]);
  const retried = await provider.importAccountTransfer(transfer);
  assert.equal(concurrentRetry.id, imported.id);
  assert.equal(retried.id, imported.id);
  assert.equal(imported.username, 'Online player');
  const importedSlot = await provider.getActiveSaveSlot(imported.id);
  assert.ok(importedSlot);
  assert.equal(await provider.getWalletBalance(importedSlot.id, 'coins'), 915);
  assert.equal((await provider.listProfiles()).length, 2);
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_transfer_receipts').get()?.count),
    1,
  );
  const receipt = database.prepare('SELECT * FROM offline_transfer_receipts').get() as Record<string, unknown>;
  assert.equal(receipt.account_digest, transfer.accountDigest);
  assert.equal(receipt.transfer_id, transfer.transferId);
  assert.equal(JSON.stringify(receipt).includes('source-account-private-id'), false);

  const secondTransfer = await createOfflineAccountTransfer('source-account-private-id', archive, {
    createId: () => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    now: () => '2026-12-07T01:01:00.000Z',
  });
  await assert.rejects(provider.importAccountTransfer(secondTransfer), /already been transferred/i);
  assert.equal((await provider.listProfiles()).length, 2);
  database.close();
});

test('account transfer rejects altered archive data before creating a local profile', async () => {
  const { database, provider } = createTestProvider();
  const original = await provider.createProfile('Transfer integrity');
  const archive = await provider.exportProfile(original.id);
  const transfer = await createOfflineAccountTransfer('source-account-integrity', archive, {
    createId: () => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  });
  const damaged = structuredClone(transfer);
  damaged.archive.profile.username = 'Altered after export';

  await assert.rejects(provider.importAccountTransfer(damaged), /failed its integrity check/i);
  assert.equal((await provider.listProfiles()).length, 1);
  assert.equal(await provider.getActiveProfileId(), original.id);
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_transfer_receipts').get()?.count),
    0,
  );
  database.close();
});

test('local pet feeding spends food and saves pet XP atomically and exactly once', async () => {
  const { database, provider } = createTestProvider();
  await provider.initialize();
  const profile = await provider.createProfile('Local feeder');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const petUpdatedAt = '2026-12-06T22:00:00.000Z';
  database.prepare(
    `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
    VALUES (?, ?, ?, ?)`,
  ).run(slot.id, 'pet-a', JSON.stringify({
    level: 2,
    xp: 870,
    hunger: 65,
    hunger_updated_at: petUpdatedAt,
    last_tick: petUpdatedAt,
  }), petUpdatedAt);
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'food', 10, '{}', ?)`,
  ).run(slot.id, petUpdatedAt);
  await provider.saveGameState(slot.id, 'care-account-state', 1, {
    card_id: 'pet-a',
    exploration: null,
  });

  const request = { slotId: slot.id, petId: 'pet-a', quantity: 5, requestId: 'feed-once' };
  const [first, duplicate] = await Promise.all([
    provider.feedPet(request),
    provider.feedPet(request),
  ]);
  assert.equal(first.duplicate, false);
  assert.equal(first.foodConsumed, 5);
  assert.equal(first.foodRemaining, 5);
  assert.equal(first.feedXp, 22);
  assert.equal(first.passiveXp, 20);
  assert.equal(first.pet.data.xp, 912);
  assert.equal(first.pet.data.hunger, 95);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.pet.data.xp, 912);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(
    Number(database.prepare(
      `SELECT quantity FROM offline_inventory WHERE slot_id = ? AND item_id = 'food'`,
    ).get(slot.id)?.quantity),
    5,
  );
  await assert.rejects(
    provider.feedPet({ ...request, quantity: 1 }),
    /already used for a different action/i,
  );
  database.close();
});

test('failed local feeding leaves food and pet unchanged', async () => {
  const { database, provider } = createTestProvider();
  await provider.initialize();
  const profile = await provider.createProfile('Feed rollback');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const now = '2026-12-07T00:00:00.000Z';
  const originalPet = { level: 1, xp: 5, hunger: 50, last_tick: now, hunger_updated_at: now };
  database.prepare(
    `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
    VALUES (?, ?, ?, ?)`,
  ).run(slot.id, 'pet-a', JSON.stringify(originalPet), now);
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'food', 1, '{}', ?)`,
  ).run(slot.id, now);
  await provider.saveGameState(slot.id, 'care-account-state', 1, {
    card_id: 'pet-a',
    exploration: { id: 'trip-1' },
  });

  await assert.rejects(
    provider.feedPet({ slotId: slot.id, petId: 'pet-a', quantity: 1, requestId: 'blocked-feed' }),
    /active exploration/i,
  );
  assert.deepEqual(
    JSON.parse(String(database.prepare(
      'SELECT data_json FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
    ).get(slot.id, 'pet-a')?.data_json)),
    originalPet,
  );
  assert.equal(
    Number(database.prepare(
      `SELECT quantity FROM offline_inventory WHERE slot_id = ? AND item_id = 'food'`,
    ).get(slot.id)?.quantity),
    1,
  );
  assert.equal(
    Number(database.prepare('SELECT COUNT(*) AS count FROM offline_game_results WHERE game = ?').get('care-feed')?.count),
    0,
  );
  database.close();
});

test('local cleaning grants coins and XP once and enforces its hourly cooldown', async () => {
  const { database, provider } = createTestProvider(() => 0);
  await provider.initialize();
  const profile = await provider.createProfile('Local cleaner');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const petUpdatedAt = '2026-12-06T22:00:00.000Z';
  database.prepare(
    `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
    VALUES (?, ?, ?, ?)`,
  ).run(slot.id, 'pet-clean', JSON.stringify({
    level: 2,
    xp: 870,
    hunger: 50,
    hunger_updated_at: petUpdatedAt,
    last_tick: petUpdatedAt,
  }), petUpdatedAt);
  await provider.saveGameState(slot.id, 'care-account-state', 1, {
    card_id: 'pet-clean',
    exploration: null,
  });

  const request = { slotId: slot.id, petId: 'pet-clean', requestId: 'clean-once' };
  const [first, duplicate] = await Promise.all([
    provider.cleanPet(request),
    provider.cleanPet(request),
  ]);
  assert.equal(first.duplicate, false);
  assert.equal(first.rewardKind, 'coins');
  assert.equal(first.coins, 25);
  assert.equal(first.accountXp, 25);
  assert.equal(first.petXp, 10);
  assert.equal(first.passiveXp, 20);
  assert.equal(first.pet.data.xp, 900);
  assert.equal(first.pet.data.hunger, 30);
  assert.equal(first.totalXp, 25);
  assert.equal(first.level, 1);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.pet.data.xp, 900);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 25);
  assert.equal(
    Number(database.prepare(
      `SELECT COUNT(*) AS count FROM offline_currency_ledger
      WHERE slot_id = ? AND reason = 'Care Den cleaning reward'`,
    ).get(slot.id)?.count),
    1,
  );
  await assert.rejects(
    provider.cleanPet({ ...request, requestId: 'clean-too-soon' }),
    /once per hour/i,
  );
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 25);
  database.close();
});

test('local cleaning can add level-scaled Fusion Cells to inventory', async () => {
  const { database, provider } = createTestProvider(() => 92);
  await provider.initialize();
  const profile = await provider.createProfile('Local cleaner cells');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  const now = '2026-12-07T00:00:00.000Z';
  database.prepare(
    `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
    VALUES (?, ?, ?, ?)`,
  ).run(slot.id, 'pet-cells', JSON.stringify({
    level: 100,
    xp: 0,
    hunger: 100,
    last_tick: now,
    hunger_updated_at: now,
  }), now);
  await provider.saveGameState(slot.id, 'care-account-state', 1, {
    card_id: 'pet-cells',
    exploration: null,
  });

  const result = await provider.cleanPet({
    slotId: slot.id,
    petId: 'pet-cells',
    requestId: 'clean-cells',
  });
  assert.equal(result.rewardKind, 'fusion_cell');
  assert.equal(result.fusionCells, 2);
  assert.equal(result.accountXp, 50);
  assert.equal(result.petXp, 20);
  assert.equal(
    Number(database.prepare(
      `SELECT quantity FROM offline_inventory
      WHERE slot_id = ? AND item_id = 'fusion_cells'`,
    ).get(slot.id)?.quantity),
    2,
  );
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  database.close();
});

test('local exploration taps can finish trips early and settle rewards exactly once', async () => {
  let now = '2026-12-07T00:00:00.000Z';
  const randomInt = (maxExclusive: number) => maxExclusive === 10_000 ? 500 : 0;
  const { database, provider } = createTestProvider(randomInt, () => now);
  await provider.initialize();
  const profile = await provider.createProfile('Local explorer');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
    VALUES (?, ?, ?, ?)`,
  ).run(slot.id, 'pet-explore', JSON.stringify({
    level: 1,
    xp: 5,
    hunger: 80,
    last_tick: now,
    hunger_updated_at: now,
  }), now);
  await provider.saveGameState(slot.id, 'care-account-state', 1, {
    card_id: 'pet-explore',
    exploration: null,
  });
  database.prepare(
    `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
    VALUES (?, ?, 1, ?, ?)`,
  ).run(slot.id, 'animal-1', JSON.stringify({ name: 'Tiger', category: 'Animal' }), now);

  const started = await provider.startPetExploration({
    slotId: slot.id,
    petId: 'pet-explore',
    tier: 'short',
    requestId: 'explore-start',
  });
  assert.equal(started.exploration.minutes, 1);
  assert.equal(started.hungerAfter, 70);
  assert.equal(started.duplicate, false);
  const repeatedStart = await provider.startPetExploration({
    slotId: slot.id,
    petId: 'pet-explore',
    tier: 'short',
    requestId: 'explore-start',
  });
  assert.equal(repeatedStart.duplicate, true);
  await assert.rejects(
    provider.startPetExploration({
      slotId: slot.id,
      petId: 'pet-explore',
      tier: 'long',
      requestId: 'explore-start',
    }),
    /different or damaged action/i,
  );
  await assert.rejects(
    provider.feedPet({
      slotId: slot.id,
      petId: 'pet-explore',
      quantity: 1,
      requestId: 'feed-out-exploring',
    }),
    /active exploration/i,
  );
  await assert.rejects(
    provider.cleanPet({
      slotId: slot.id,
      petId: 'pet-explore',
      requestId: 'clean-out-exploring',
    }),
    /active exploration/i,
  );
  await assert.rejects(
    provider.returnPetExploration({
      slotId: slot.id,
      petId: 'pet-explore',
      explorationId: started.exploration.id,
    }),
    /still exploring/i,
  );

  const taps = await provider.tapPetExploration({
    slotId: slot.id,
    petId: 'pet-explore',
    explorationId: started.exploration.id,
    tapCount: 20,
    requestId: 'explore-taps',
  });
  assert.equal(taps.taps, 20);
  assert.equal(taps.remainingTaps, 0);
  assert.equal(taps.duplicate, false);
  const repeatedTaps = await provider.tapPetExploration({
    slotId: slot.id,
    petId: 'pet-explore',
    explorationId: started.exploration.id,
    tapCount: 20,
    requestId: 'explore-taps',
  });
  assert.equal(repeatedTaps.duplicate, true);
  const request = {
    slotId: slot.id,
    petId: 'pet-explore',
    explorationId: started.exploration.id,
  };
  const [first, duplicate] = await Promise.all([
    provider.returnPetExploration(request),
    provider.returnPetExploration(request),
  ]);
  assert.equal(first.duplicate, false);
  assert.equal(first.rewardKind, 'coins');
  assert.equal(first.coins, 10);
  assert.equal(first.accountXp, 5);
  assert.equal(first.petXp, 5);
  assert.equal(first.pet.data.exploration, null);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.coins, 10);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 10);
  assert.equal((await provider.listSaveSlots(profile.id))[0]?.total_xp, 5);
  assert.equal(
    Number(database.prepare(
      `SELECT COUNT(*) AS count FROM offline_currency_ledger
      WHERE slot_id = ? AND reason = 'Care Den exploration reward'`,
    ).get(slot.id)?.count),
    1,
  );
  assert.equal(
    Number(database.prepare(
      'SELECT COUNT(*) AS count FROM offline_game_results WHERE game = ?',
    ).get('care-explore-return')?.count),
    1,
  );
  database.close();
});

test('exploration card rewards add a bundled animal locally and replay without duplicating it', async () => {
  let now = '2026-12-07T00:00:00.000Z';
  const randomInt = (maxExclusive: number) => maxExclusive === 10_000 ? 9_500 : 0;
  const { database, provider } = createTestProvider(randomInt, () => now);
  await provider.initialize();
  const profile = await provider.createProfile('Catalog explorer');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
    VALUES (?, ?, ?, ?)`,
  ).run(slot.id, 'pet-catalog', JSON.stringify({
    level: 1,
    xp: 0,
    hunger: 80,
    last_tick: now,
    hunger_updated_at: now,
  }), now);
  await provider.saveGameState(slot.id, 'care-account-state', 1, {
    card_id: 'pet-catalog',
    exploration: null,
  });

  const started = await provider.startPetExploration({
    slotId: slot.id,
    petId: 'pet-catalog',
    tier: 'short',
    requestId: 'catalog-explore-start',
  });
  await provider.tapPetExploration({
    slotId: slot.id,
    petId: 'pet-catalog',
    explorationId: started.exploration.id,
    tapCount: 20,
    requestId: 'catalog-explore-taps',
  });
  const result = await provider.returnPetExploration({
    slotId: slot.id,
    petId: 'pet-catalog',
    explorationId: started.exploration.id,
  });
  assert.equal(result.rewardKind, 'animal_card');
  assert.ok(result.card);
  assert.equal(result.card.quantity, 1);
  assert.equal(result.card.card.category, 'Animal');
  assert.equal(typeof result.card.card.source_catalog_id, 'string');
  assert.equal(typeof result.card.card.species, 'string');
  assert.equal(typeof result.card.card.art_seed, 'number');
  assert.equal(result.card.card.image_path, undefined);
  assert.equal(result.companion?.pet_id, result.card.card_id);
  assert.equal(result.companion?.data.level, 1);
  assert.equal(result.companion?.data.hunger, 100);

  const repeated = await provider.returnPetExploration({
    slotId: slot.id,
    petId: 'pet-catalog',
    explorationId: started.exploration.id,
  });
  assert.equal(repeated.duplicate, true);
  assert.equal(repeated.card?.card_id, result.card.card_id);
  assert.equal(repeated.card?.quantity, 1);
  const collection = await provider.listCollectionCards(slot.id);
  assert.equal(collection.filter((entry) => entry.card_id === result.card!.card_id).length, 1);
  assert.equal(collection.find((entry) => entry.card_id === result.card!.card_id)?.quantity, 1);
  assert.ok((await provider.listPets(slot.id)).some((pet) => pet.pet_id === result.card!.card_id));
  database.close();
});

test('pet level rewards grant local inventory once and preserve ready XP for another claim', async () => {
  const { database, provider } = createTestProvider();
  const { profile, slot } = await seedActivePet(provider, database, 'Level reward player', {
    level: 1,
    xp: 2_000,
  });
  const requestId = 'pet-level-claim-1';
  const first = await provider.claimPetLevels(slot.id, 'pet-1', false, requestId);
  assert.equal(first.levelsClaimed, 1);
  assert.equal(first.pet.data.level, 2);
  assert.equal(first.pet.data.xp, 1_200);
  assert.equal(first.moreLevelsReady, true);
  assert.equal(first.rewards[0]?.kind, 'fusion_cell');
  assert.equal(first.fusionCells, 1);
  assert.equal(first.accountXp, 0);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'fusion_cells')?.quantity, 1);

  const duplicate = await provider.claimPetLevels(slot.id, 'pet-1', false, requestId);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.pet.data.level, 2);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'fusion_cells')?.quantity, 1);
  assert.equal((await provider.listSaveSlots(profile.id))[0]?.total_xp, 0);

  const next = await provider.claimPetLevels(slot.id, 'pet-1', true, 'pet-level-claim-2');
  assert.equal(next.levelsClaimed, 1);
  assert.equal(next.pet.data.level, 3);
  assert.equal(next.pet.data.xp, 320);
  assert.equal(next.moreLevelsReady, false);
  database.close();
});

test('pet level claims grant bundled animal cards to local collection', async () => {
  const { database, provider } = createTestProvider(() => 310);
  const { slot } = await seedActivePet(provider, database, 'Card reward player', {
    level: 1,
    xp: 800,
  });
  const receipt = await provider.claimPetLevels(slot.id, 'pet-1', false, 'pet-level-card-1');
  const cardReward = receipt.rewards.find((reward) => reward.kind === 'card');
  assert.ok(cardReward?.card);
  assert.equal(cardReward.card.quantity, 1);
  assert.equal(cardReward.card.card.category, 'Animal');
  assert.equal(typeof cardReward.card.card.source_catalog_id, 'string');
  assert.equal(typeof cardReward.card.card.art_seed, 'number');
  assert.ok((await provider.listCollectionCards(slot.id)).some((entry) => entry.card_id === cardReward.card!.card_id));
  database.close();
});

test('pet level reward batches settle account XP, coins, and unopened local packs', async () => {
  const rolls = [130, 220, 40];
  const randomInt = (maxExclusive: number) => maxExclusive === 400 ? rolls.shift() ?? 0 : 0;
  const { database, provider } = createTestProvider(randomInt);
  const { profile, slot } = await seedActivePet(provider, database, 'Mixed level rewards', {
    level: 1,
    xp: 2_640,
  });
  const receipt = await provider.claimPetLevels(slot.id, 'pet-1', true, 'pet-level-mixed-1');
  assert.equal(receipt.levelsClaimed, 3);
  assert.deepEqual(receipt.rewards.map((reward) => reward.kind), ['account_xp', 'coins', 'crate']);
  assert.equal(receipt.accountXp, 250);
  assert.equal(receipt.coins, 250);
  assert.equal(receipt.totalXp, 250);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 250);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'crate:air')?.quantity, 1);
  assert.equal((await provider.listSaveSlots(profile.id))[0]?.total_xp, 250);
  database.close();
});

test('Pet Pills use progressive level-band costs and retry without double spending', async () => {
  const { database, provider } = createTestProvider();
  const { slot } = await seedActivePet(provider, database, 'Pill cost player', {
    level: 199,
    xp: 4_321,
  });
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'pet_pills', 5, '{}', '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id);

  const requestId = 'pet-pills-cross-band-1';
  const result = await provider.usePetPills(slot.id, 'pet-1', 2, requestId);
  assert.equal(result.pillsUsed, 5);
  assert.equal(result.pillsRemaining, 0);
  assert.equal(result.pet.data.level, 201);
  assert.equal(result.pet.data.xp, 4_321);
  assert.equal((await provider.listInventory(slot.id)).some((item) => item.item_id === 'pet_pills'), false);

  const duplicate = await provider.usePetPills(slot.id, 'pet-1', 2, requestId);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.pet.data.level, 201);
  assert.equal((await provider.listPets(slot.id))[0]?.data.level, 201);
  database.close();
});

test('pet training persists points and applies the Luck limit transactionally', async () => {
  const { database, provider } = createTestProvider();
  const { slot } = await seedActivePet(provider, database, 'Training player', {
    level: 4,
    xp: 0,
    training_stats: { strength: 1, luck: 1, beauty: 0, speed: 0, endurance: 0 },
  });
  await assert.rejects(
    provider.investPetTraining(slot.id, 'pet-1', 'luck', 'training-luck-1'),
    /train another stat/i,
  );
  const requestId = 'training-beauty-1';
  const trained = await provider.investPetTraining(slot.id, 'pet-1', 'beauty', requestId);
  assert.equal(trained.stats.beauty, 1);
  assert.equal(trained.availablePoints, 0);
  assert.equal(trained.pet.data.training_stats && (trained.pet.data.training_stats as Record<string, unknown>).beauty, 1);
  const duplicate = await provider.investPetTraining(slot.id, 'pet-1', 'beauty', requestId);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.stats.beauty, 1);
  await assert.rejects(
    provider.investPetTraining(slot.id, 'pet-1', 'speed', 'training-speed-1'),
    /earn another pet level/i,
  );
  database.close();
});

test('supported offline packs consume one pack and save all local rewards atomically', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Pack opener');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'crate:air', 2, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify({ kind: 'crate', crate_key: 'air', name: 'Air Crate' }));

  const receipt = await provider.openInventoryPack({
    slotId: slot.id,
    packKey: 'air',
    requestId: 'air-pack-once',
  });
  assert.equal(receipt.packName, 'Air Pack');
  assert.equal(receipt.baseCardCount, 3);
  assert.equal(receipt.cards.length, 4);
  assert.equal(receipt.bonusCopyCard?.quantity, 4);
  assert.equal(receipt.cards[0]?.card.element, 'Air');
  assert.equal(receipt.food, 1);
  assert.equal(receipt.fusionCells, 1);
  assert.equal(receipt.coinShields, 1);
  assert.equal(receipt.remainingQuantity, 1);
  assert.equal(receipt.duplicate, false);

  const replay = await provider.openInventoryPack({
    slotId: slot.id,
    packKey: 'air',
    requestId: 'air-pack-once',
  });
  assert.equal(replay.duplicate, true);
  assert.equal(replay.cards.length, 4);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'crate:air')?.quantity, 1);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'food')?.quantity, 1);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'fusion_cells')?.quantity, 1);
  assert.equal((await provider.listInventory(slot.id)).find((item) => item.item_id === 'coin_shields')?.quantity, 1);
  assert.equal((await provider.listCollectionCards(slot.id))[0]?.quantity, 4);
  database.close();
});

test('targeted graded-card packs award one locally graded card and replay without spending another pack', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Graded pack opener');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'graded_card_pack:8', 2, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify({ kind: 'graded_card_pack', grade_target: 8 }));

  const request = {
    slotId: slot.id,
    packKey: 'graded_card_pack:8',
    requestId: 'offline-grade-eight-pack',
  };
  const receipt = await provider.openInventoryPack(request);
  assert.equal(receipt.packName, 'Grade 8 Pack');
  assert.equal(receipt.baseCardCount, 1);
  assert.equal(receipt.cards.length, 1);
  assert.equal(receipt.gradedCard?.grade, 8);
  assert.equal(receipt.gradedCard?.targetGrade, 8);
  assert.equal(receipt.gradedCard?.cardId, receipt.cards[0]?.card_id);

  const copies = await provider.listGradedCardCopies(slot.id);
  assert.equal(copies.length, 1);
  assert.equal(copies[0]?.grade, 8);
  assert.equal(copies[0]?.status, 'graded');
  assert.equal(copies[0]?.regrade_count, 0);
  const replay = await provider.openInventoryPack(request);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.gradedCard?.copyId, receipt.gradedCard?.copyId);
  assert.equal((await provider.listGradedCardCopies(slot.id)).length, 1);
  assert.equal((await provider.listInventory(slot.id)).find(
    (item) => item.item_id === 'graded_card_pack:8',
  )?.quantity, 1);
  database.close();
});

test('untargeted rewarded graded-card packs use a uniform grade and remain local', async () => {
  const { database, provider } = createTestProvider((maxExclusive) => maxExclusive - 1);
  const profile = await provider.createProfile('Untargeted graded reward');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'crate:graded_card', 1, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify({ kind: 'crate', crate_key: 'graded_card' }));

  const receipt = await provider.openInventoryPack({
    slotId: slot.id,
    packKey: 'graded_card',
    requestId: 'offline-untargeted-grade-pack',
  });
  assert.equal(receipt.packName, 'Graded Card Pack');
  assert.equal(receipt.cards.length, 1);
  assert.equal(receipt.gradedCard?.targetGrade, null);
  assert.equal(receipt.gradedCard?.grade, 10);
  assert.equal(receipt.remainingQuantity, 0);
  assert.equal((await provider.listGradedCardCopies(slot.id))[0]?.grade, 10);
  assert.equal((await provider.listInventory(slot.id)).some(
    (item) => item.item_id === 'crate:graded_card',
  ), false);
  database.close();
});

test('targeted graded-card packs roll the boosted grade and select only other grades on a miss', async () => {
  let hundredRolls = 0;
  const { database, provider } = createTestProvider((maxExclusive) => {
    if (maxExclusive === 100) {
      hundredRolls += 1;
      return 99;
    }
    return maxExclusive === 9 ? 0 : 0;
  });
  const profile = await provider.createProfile('Graded pack fallback');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'graded_card_pack:8', 1, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify({ kind: 'graded_card_pack', grade_target: 8 }));

  const receipt = await provider.openInventoryPack({
    slotId: slot.id,
    packKey: 'graded_card_pack:8',
    requestId: 'offline-grade-eight-miss',
  });
  assert.equal(hundredRolls, 2);
  assert.equal(receipt.gradedCard?.targetGrade, 8);
  assert.equal(receipt.gradedCard?.grade, 1);
  assert.notEqual(receipt.gradedCard?.grade, receipt.gradedCard?.targetGrade);
  database.close();
});

test('unsupported offline packs stay in inventory and duplicate-only packs fall back safely', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Unsupported pack');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, ?, 2, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, 'crate:cosmetic', JSON.stringify({ kind: 'crate', crate_key: 'cosmetic' }));
  database.prepare(
    `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
    VALUES (?, 'crate:fusion', 1, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify({ kind: 'crate', crate_key: 'fusion' }));

  await assert.rejects(
    provider.openInventoryPack({ slotId: slot.id, packKey: 'cosmetic', requestId: 'offline-cosmetic' }),
    /cannot be opened offline/i,
  );
  const duplicatePack = await provider.openInventoryPack({
    slotId: slot.id,
    packKey: 'fusion',
    requestId: 'empty-fusion',
  });
  assert.equal(duplicatePack.cards.length, 5);
  assert.equal(duplicatePack.remainingQuantity, 0);
  const inventory = await provider.listInventory(slot.id);
  assert.equal(inventory.find((item) => item.item_id === 'crate:cosmetic')?.quantity, 2);
  assert.equal(inventory.find((item) => item.item_id === 'crate:fusion'), undefined);
  database.close();
});

test('offline Fusion spends locally, consumes one ungraded copy, awards XP, and replays safely', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Local Fusion');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  seedFusionAnimal(database, slot.id, 'animal-air', {
    name: 'Clouded Leopard',
    rarity: 'common',
    element: 'Air',
    discovery_identity: 'clouded-leopard',
    image_path: 'offline-assets/cards/clouded-leopard.webp',
  }, 2);
  seedFusionAnimal(database, slot.id, 'animal-water', {
    name: 'Blue Whistling Thrush',
    rarity: 'rare',
    element: 'Water',
    discovery_identity: 'blue-whistling-thrush',
  }, 2);
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 10_000,
    reason: 'test balance',
    idempotencyKey: 'fusion-test-balance',
  });

  assert.deepEqual(
    (await provider.listFusionIngredients(slot.id)).map(({ card_id, ungradedCopies }) => [card_id, ungradedCopies]),
    [['animal-water', 2], ['animal-air', 2]],
  );
  const request = {
    slotId: slot.id,
    requestId: 'offline-fusion-once',
    parentCardIds: ['animal-air', 'animal-water'],
    element: 'Air',
    secondaryElement: 'Water',
    tertiaryElement: null,
    power: 4,
    mythicUpgrade: false,
    confirmedDuplicate: false,
  };
  const receipt = await provider.createFusion(request);
  assert.equal(receipt.parentCount, 2);
  assert.equal(receipt.rarity, 'common');
  assert.equal(receipt.fusionBonus, 1);
  assert.equal(receipt.coinsSpent, 2_000);
  assert.equal(receipt.accountXp, 80);
  assert.equal(receipt.balance, 8_000);
  assert.equal(receipt.card.card.category, 'Fusion');
  assert.equal(receipt.card.card.image_path, 'offline-assets/cards/clouded-leopard.webp');
  assert.equal(receipt.card.card.fusion_bonus, 1);
  assert.equal(receipt.card.card.complex_ability_id, null);
  assert.deepEqual(receipt.card.card.recipe && (receipt.card.card.recipe as Record<string, unknown>).parents, [
    'animal-air',
    'animal-water',
  ]);

  const replay = await provider.createFusion(request);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.card.card_id, receipt.card.card_id);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 8_000);
  assert.equal(Number(database.prepare('SELECT total_xp FROM offline_save_slots WHERE id = ?').get(slot.id)?.total_xp), 80);
  assert.equal(Number(database.prepare('SELECT COUNT(*) AS count FROM offline_currency_ledger WHERE slot_id = ?').get(slot.id)?.count), 2);
  assert.deepEqual(
    (await provider.listCollectionCards(slot.id)).map(({ card_id, quantity }) => [card_id, quantity]),
    [['animal-air', 1], ['animal-water', 1], [receipt.card.card_id, 1]],
  );
  database.close();
});

test('offline duplicate Fusion recipes require confirmation and then grant the reduced XP', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Duplicate Fusion');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  seedFusionAnimal(database, slot.id, 'animal-a', { name: 'Aster Cat', rarity: 'common', element: 'Air' }, 3);
  seedFusionAnimal(database, slot.id, 'animal-b', { name: 'Blue Moth', rarity: 'uncommon', element: 'Water' }, 3);
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 10_000,
    reason: 'test balance',
    idempotencyKey: 'duplicate-fusion-balance',
  });
  const request = {
    slotId: slot.id,
    parentCardIds: ['animal-a', 'animal-b'],
    element: 'Air',
    secondaryElement: null,
    tertiaryElement: null,
    power: 5,
    mythicUpgrade: false,
    confirmedDuplicate: false,
  };
  const first = await provider.createFusion({ ...request, requestId: 'duplicate-fusion-first' });
  await assert.rejects(
    provider.createFusion({ ...request, requestId: 'duplicate-fusion-second' }),
    (error: unknown) => error instanceof Error && error.name === 'OfflineFusionDuplicateRecipeError',
  );
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 8_000);
  assert.equal(Number(database.prepare('SELECT quantity FROM offline_cards WHERE slot_id = ? AND card_id = ?').get(slot.id, 'animal-a')?.quantity), 2);

  const confirmed = await provider.createFusion({
    ...request,
    requestId: 'duplicate-fusion-confirmed',
    confirmedDuplicate: true,
  });
  assert.equal(confirmed.duplicateRecipe, true);
  assert.equal(confirmed.accountXp, 25);
  assert.equal(confirmed.coinsSpent, 2_000);
  assert.notEqual(confirmed.card.card_id, first.card.card_id);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 6_000);
  assert.equal(Number(database.prepare('SELECT total_xp FROM offline_save_slots WHERE id = ?').get(slot.id)?.total_xp), 105);
  database.close();
});

test('offline Fusion duplicate checks recognize recipes transferred from the online save', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Transferred Fusion');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  seedFusionAnimal(database, slot.id, 'transferred-parent-a', {
    name: 'River Otter',
    rarity: 'rare',
    element: 'Water',
  });
  seedFusionAnimal(database, slot.id, 'transferred-parent-b', {
    name: 'Earth Crane',
    rarity: 'epic',
    element: 'Earth',
  });
  database.prepare(
    `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
    VALUES (?, 'transferred-fusion', 1, ?, '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id, JSON.stringify({
    category: 'Fusion',
    name: 'River Crane',
    recipe: { parents: ['transferred-parent-b', 'transferred-parent-a'] },
  }));

  await assert.rejects(
    provider.createFusion({
      slotId: slot.id,
      requestId: 'transferred-duplicate-blocked',
      parentCardIds: ['transferred-parent-a', 'transferred-parent-b'],
      element: 'Water',
      secondaryElement: 'Earth',
      tertiaryElement: null,
      power: 4,
      mythicUpgrade: false,
      confirmedDuplicate: false,
    }),
    (error: unknown) => error instanceof Error && error.name === 'OfflineFusionDuplicateRecipeError',
  );
  assert.equal(Number(database.prepare('SELECT quantity FROM offline_cards WHERE slot_id = ? AND card_id = ?').get(slot.id, 'transferred-parent-a')?.quantity), 2);
  assert.equal(Number(database.prepare('SELECT COUNT(*) AS count FROM offline_currency_ledger WHERE slot_id = ?').get(slot.id)?.count), 0);
  database.close();
});

test('offline two-ingredient rarity rolls can reach the Mythic tier', async () => {
  const { database, provider } = createTestProvider((maxExclusive) => maxExclusive - 1);
  const profile = await provider.createProfile('Mythic odds');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  seedFusionAnimal(database, slot.id, 'common-a', { name: 'Common Antelope', rarity: 'common', element: 'Air' });
  seedFusionAnimal(database, slot.id, 'common-b', { name: 'Common Badger', rarity: 'common', element: 'Water' });
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 2_000,
    reason: 'test balance',
    idempotencyKey: 'mythic-odds-balance',
  });
  const receipt = await provider.createFusion({
    slotId: slot.id,
    requestId: 'mythic-odds-high-roll',
    parentCardIds: ['common-a', 'common-b'],
    element: 'Air',
    secondaryElement: null,
    tertiaryElement: null,
    power: 3,
    mythicUpgrade: false,
    confirmedDuplicate: false,
  });
  assert.equal(receipt.rarity, 'mythical');
  assert.equal(receipt.fusionBonus, 6);
  database.close();
});

test('offline Mythic upgrades charge the documented premium and triple Mythics set all elements', async () => {
  const { database, provider } = createTestProvider(() => 0);
  const profile = await provider.createProfile('Mythic Fusion');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  seedFusionAnimal(database, slot.id, 'mythic-air', { name: 'Air Lynx', rarity: 'mythical', element: 'Air' }, 3);
  seedFusionAnimal(database, slot.id, 'mythic-water', { name: 'Water Wren', rarity: 'mythical', element: 'Water' }, 3);
  seedFusionAnimal(database, slot.id, 'mythic-earth', { name: 'Earth Tortoise', rarity: 'mythical', element: 'Earth' }, 3);
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 30_000,
    reason: 'test balance',
    idempotencyKey: 'mythic-fusion-balance',
  });

  const guaranteed = await provider.createFusion({
    slotId: slot.id,
    requestId: 'mythic-upgrade-two',
    parentCardIds: ['mythic-air', 'mythic-water'],
    element: 'Air',
    secondaryElement: null,
    tertiaryElement: null,
    power: 7,
    mythicUpgrade: true,
    confirmedDuplicate: false,
  });
  assert.equal(guaranteed.rarity, 'mythical');
  assert.equal(guaranteed.coinsSpent, 7_000);

  const triple = await provider.createFusion({
    slotId: slot.id,
    requestId: 'mythic-triple',
    parentCardIds: ['mythic-air', 'mythic-water', 'mythic-earth'],
    element: 'Water',
    secondaryElement: null,
    tertiaryElement: null,
    power: 9,
    mythicUpgrade: false,
    confirmedDuplicate: false,
  });
  assert.equal(triple.accountXp, 500);
  assert.deepEqual([
    triple.card.card.element,
    triple.card.card.secondary_element,
    triple.card.card.tertiary_element,
  ], ['Air', 'Earth', 'Water']);
  assert.equal(triple.coinsSpent, 3_000);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 20_000);
  assert.equal(Number(database.prepare('SELECT total_xp FROM offline_save_slots WHERE id = ?').get(slot.id)?.total_xp), 580);
  database.close();
});

test('offline Fusion refuses graded, unaffordable, and invalid element inputs without consuming cards', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Fusion validation');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  seedFusionAnimal(database, slot.id, 'animal-air', { name: 'Air Fox', rarity: 'rare', element: 'Air' }, 2);
  seedFusionAnimal(database, slot.id, 'animal-water', { name: 'Water Fox', rarity: 'rare', element: 'Water' }, 2);
  seedFusionAnimal(database, slot.id, 'animal-earth', { name: 'Earth Fox', rarity: 'rare', element: 'Earth' }, 2);
  database.prepare(
    `INSERT INTO offline_graded_card_copies(id, slot_id, card_id, grade, status, updated_at)
    VALUES ('graded-copy-1', ?, 'animal-air', 8, 'graded', '2026-12-07T00:00:00.000Z')`,
  ).run(slot.id);
  assert.deepEqual(
    (await provider.listFusionIngredients(slot.id)).map(({ card_id }) => card_id),
    ['animal-earth', 'animal-water'],
  );
  const baseRequest = {
    slotId: slot.id,
    parentCardIds: ['animal-air', 'animal-water'],
    element: 'Earth',
    secondaryElement: null,
    tertiaryElement: null,
    power: 5,
    mythicUpgrade: false,
    confirmedDuplicate: false,
  };
  await assert.rejects(
    provider.createFusion({ ...baseRequest, requestId: 'fusion-graded' }),
    /two ungraded copies/i,
  );
  await assert.rejects(
    provider.createFusion({
      ...baseRequest,
      parentCardIds: ['animal-water', 'animal-water'],
      requestId: 'fusion-repeated-parent',
    }),
    /different eligible animals/i,
  );
  await assert.rejects(
    provider.createFusion({
      ...baseRequest,
      parentCardIds: ['animal-water', 'animal-earth'],
      element: 'Air',
      requestId: 'fusion-invalid-element',
    }),
    /primary element/i,
  );
  await assert.rejects(
    provider.createFusion({
      ...baseRequest,
      parentCardIds: ['animal-water', 'animal-earth'],
      element: 'Water',
      requestId: 'fusion-insufficient-coins',
    }),
    /not enough local coins/i,
  );
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(Number(database.prepare('SELECT quantity FROM offline_cards WHERE slot_id = ? AND card_id = ?').get(slot.id, 'animal-water')?.quantity), 2);
  assert.equal(Number(database.prepare('SELECT COUNT(*) AS count FROM offline_cards WHERE slot_id = ? AND data_json LIKE ?').get(slot.id, '%"category":"Fusion"%')?.count), 0);
  database.close();
});

test('offline pack purchase atomically charges coins, grants the ten-pack bonus, and replays once', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Pack shop');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 1_000,
    reason: 'test-funding',
    idempotencyKey: 'test-pack-shop-funding',
  });

  const request = {
    slotId: slot.id,
    packKey: 'wild',
    quantity: 10,
    requestId: 'pack-shop-order-1',
  };
  const purchase = await provider.purchaseOfflinePack(request);
  assert.deepEqual({
    coinsSpent: purchase.coinsSpent,
    balance: purchase.balance,
    purchasedQuantity: purchase.purchasedQuantity,
    bonusQuantity: purchase.bonusQuantity,
    receivedQuantity: purchase.receivedQuantity,
    inventoryQuantity: purchase.inventoryQuantity,
    duplicate: purchase.duplicate,
  }, {
    coinsSpent: 1_000,
    balance: 0,
    purchasedQuantity: 10,
    bonusQuantity: 1,
    receivedQuantity: 11,
    inventoryQuantity: 11,
    duplicate: false,
  });

  const replay = await provider.purchaseOfflinePack(request);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.inventoryQuantity, 11);
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 0);
  assert.equal(
    (await provider.listInventory(slot.id)).find((item) => item.item_id === 'crate:wild')?.quantity,
    11,
  );
  assert.equal(
    Number(database.prepare(
      "SELECT COUNT(*) AS count FROM offline_currency_ledger WHERE slot_id = ? AND reason = 'offline-pack-purchase'",
    ).get(slot.id)?.count),
    1,
  );
  await assert.rejects(
    provider.purchaseOfflinePack({ ...request, quantity: 1 }),
    /already used for a different request/i,
  );
  database.close();
});

test('offline pack purchase leaves no charge or pack behind when the player cannot afford it', async () => {
  const { database, provider } = createTestProvider();
  const profile = await provider.createProfile('Pack shop balance');
  const slot = (await provider.listSaveSlots(profile.id))[0]!;
  await provider.applyCurrencyDelta({
    slotId: slot.id,
    currency: 'coins',
    delta: 99,
    reason: 'test-funding',
    idempotencyKey: 'test-pack-shop-insufficient-funding',
  });

  await assert.rejects(
    provider.purchaseOfflinePack({
      slotId: slot.id,
      packKey: 'air',
      quantity: 1,
      requestId: 'pack-shop-insufficient',
    }),
    /not enough local coins/i,
  );
  assert.equal(await provider.getWalletBalance(slot.id, 'coins'), 99);
  assert.equal((await provider.listInventory(slot.id)).length, 0);
  assert.equal(
    Number(database.prepare(
      "SELECT COUNT(*) AS count FROM offline_currency_ledger WHERE slot_id = ? AND reason = 'offline-pack-purchase'",
    ).get(slot.id)?.count),
    0,
  );
  database.close();
});
