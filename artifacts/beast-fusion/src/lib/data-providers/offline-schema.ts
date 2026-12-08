export type OfflineSchemaMigration = {
  version: number;
  statements: string[];
};

export const OFFLINE_SCHEMA_VERSION = 2;

export const OFFLINE_SCHEMA_MIGRATIONS: OfflineSchemaMigration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE offline_profiles (
        id TEXT PRIMARY KEY NOT NULL,
        username TEXT NOT NULL CHECK(length(trim(username)) BETWEEN 1 AND 32),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE offline_save_slots (
        id TEXT PRIMARY KEY NOT NULL,
        profile_id TEXT NOT NULL REFERENCES offline_profiles(id) ON DELETE CASCADE,
        label TEXT NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 32),
        total_xp INTEGER NOT NULL DEFAULT 0 CHECK(total_xp >= 0),
        level INTEGER NOT NULL DEFAULT 1 CHECK(level >= 1),
        wins INTEGER NOT NULL DEFAULT 0 CHECK(wins >= 0),
        losses INTEGER NOT NULL DEFAULT 0 CHECK(losses >= 0),
        matches_played INTEGER NOT NULL DEFAULT 0 CHECK(matches_played >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(profile_id, label)
      )`,
      'CREATE INDEX offline_save_slots_by_profile ON offline_save_slots(profile_id, created_at)',
      `CREATE TABLE offline_app_state (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE offline_wallets (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        currency TEXT NOT NULL,
        balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, currency)
      )`,
      `CREATE TABLE offline_currency_ledger (
        id TEXT PRIMARY KEY NOT NULL,
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        currency TEXT NOT NULL,
        delta INTEGER NOT NULL CHECK(delta <> 0),
        balance_after INTEGER NOT NULL CHECK(balance_after >= 0),
        reason TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(slot_id, idempotency_key)
      )`,
      'CREATE INDEX offline_currency_ledger_by_slot ON offline_currency_ledger(slot_id, created_at)',
      `CREATE TABLE offline_inventory (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        item_id TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, item_id)
      )`,
      `CREATE TABLE offline_cards (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        card_id TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, card_id)
      )`,
      `CREATE TABLE offline_graded_card_copies (
        id TEXT PRIMARY KEY NOT NULL,
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        card_id TEXT NOT NULL,
        grade INTEGER CHECK(grade IS NULL OR grade BETWEEN 1 AND 10),
        status TEXT NOT NULL CHECK(status IN ('pending', 'graded')),
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      )`,
      'CREATE INDEX offline_graded_copies_by_card ON offline_graded_card_copies(slot_id, card_id)',
      `CREATE TABLE offline_decks (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        deck_id TEXT NOT NULL,
        name TEXT NOT NULL,
        card_ids_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, deck_id)
      )`,
      `CREATE TABLE offline_pets (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        pet_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, pet_id)
      )`,
      `CREATE TABLE offline_game_results (
        id TEXT PRIMARY KEY NOT NULL,
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        game TEXT NOT NULL,
        result_json TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(slot_id, idempotency_key)
      )`,
      `CREATE TABLE offline_raid_progress (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        raid_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, raid_id)
      )`,
      `CREATE TABLE offline_achievements (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        achievement_id TEXT NOT NULL,
        unlocked_at TEXT,
        data_json TEXT NOT NULL DEFAULT '{}',
        PRIMARY KEY(slot_id, achievement_id)
      )`,
      `CREATE TABLE offline_cosmetics (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        cosmetic_id TEXT NOT NULL,
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, cosmetic_id)
      )`,
      `CREATE TABLE offline_settings (
        profile_id TEXT NOT NULL REFERENCES offline_profiles(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY(profile_id, key)
      )`,
      `CREATE TABLE offline_content_packs (
        pack_id TEXT PRIMARY KEY NOT NULL,
        version TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('bundled', 'installed', 'available')),
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE offline_game_state (
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        feature_key TEXT NOT NULL,
        version INTEGER NOT NULL CHECK(version >= 1),
        state_json TEXT NOT NULL,
        save_kind TEXT NOT NULL CHECK(save_kind IN ('automatic', 'manual')),
        updated_at TEXT NOT NULL,
        PRIMARY KEY(slot_id, feature_key)
      )`,
      `CREATE TABLE offline_recovery_snapshots (
        id TEXT PRIMARY KEY NOT NULL,
        slot_id TEXT NOT NULL REFERENCES offline_save_slots(id) ON DELETE CASCADE,
        feature_key TEXT NOT NULL,
        version INTEGER NOT NULL CHECK(version >= 1),
        state_json TEXT NOT NULL,
        save_kind TEXT NOT NULL CHECK(save_kind IN ('automatic', 'manual')),
        created_at TEXT NOT NULL
      )`,
      'CREATE INDEX offline_recovery_by_feature ON offline_recovery_snapshots(slot_id, feature_key, created_at DESC)',
    ],
  },
  {
    version: 2,
    statements: [
      `CREATE TABLE offline_transfer_receipts (
        account_digest TEXT PRIMARY KEY NOT NULL CHECK(length(account_digest) = 64),
        transfer_id TEXT NOT NULL,
        archive_sha256 TEXT NOT NULL CHECK(length(archive_sha256) = 64),
        profile_id TEXT NOT NULL UNIQUE REFERENCES offline_profiles(id) ON DELETE CASCADE,
        imported_at TEXT NOT NULL
      )`,
    ],
  },
];
