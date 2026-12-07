import type {
  CurrencyDeltaRequest,
  CurrencyDeltaResult,
  GameRewardReceipt,
  GameRewardRequest,
  OfflineDataProvider,
  OfflinePlayerProfile,
  OfflineSaveKind,
  OfflineSaveArchive,
  OfflineSaveSlot,
} from './contracts';
import { OFFLINE_SCHEMA_MIGRATIONS, OFFLINE_SCHEMA_VERSION } from './offline-schema';
import { accountLevelForXp } from '../account-level';
import {
  MAX_OFFLINE_SAVE_ARCHIVE_BYTES,
  OFFLINE_SAVE_ARCHIVE_FORMAT,
  OFFLINE_SAVE_ARCHIVE_VERSION,
  OFFLINE_SAVE_TABLES,
  parseOfflineSaveArchive,
  type OfflineSaveTableKey,
} from './offline-save-archive';

type SqliteQueryResult = { values?: unknown[] };
type SqliteRunResult = { changes?: { changes?: number } };
type SqliteValue = string | number | null;

export interface OfflineSqliteConnection {
  execute(statements: string, transaction?: boolean): Promise<unknown>;
  query(statement: string, values?: SqliteValue[], isSQL92?: boolean): Promise<SqliteQueryResult>;
  run(
    statement: string,
    values?: SqliteValue[],
    transaction?: boolean,
    returnMode?: string,
    isSQL92?: boolean,
  ): Promise<SqliteRunResult>;
  beginTransaction(): Promise<unknown>;
  commitTransaction(): Promise<unknown>;
  rollbackTransaction(): Promise<unknown>;
}

type SqliteRow = Record<string, unknown>;
type ProviderOptions = { createId?: () => string; now?: () => string };
type GameStateRow = {
  version: number;
  state_json: string;
  save_kind: OfflineSaveKind;
};

const MAX_STATE_BYTES = 1_000_000;
const MAX_REASON_LENGTH = 120;
const MAX_IDEMPOTENCY_KEY_LENGTH = 120;
const ACTIVE_PROFILE_KEY = 'active_profile_id';
const ACTIVE_SLOT_KEY = 'active_save_slot_id';

function rows<T extends SqliteRow>(result: SqliteQueryResult): T[] {
  return (result.values ?? []).map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('Local SQLite returned an invalid row.');
    }
    return row as T;
  });
}

function requiredName(value: string, field: string, maxLength: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength || normalized.includes('\0')) {
    throw new Error(`${field} must contain 1 to ${maxLength} characters.`);
  }
  return normalized;
}

function validateCurrency(currency: string): string {
  const normalized = currency.trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{0,35}$/.test(normalized)) {
    throw new Error('Currency identifier is invalid.');
  }
  return normalized;
}

function asNonNegativeInteger(value: unknown, field: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`Local SQLite returned an invalid ${field}.`);
  }
  return number;
}

export class SQLiteDataProvider implements OfflineDataProvider {
  private readonly createId: () => string;
  private readonly now: () => string;
  private writeQueue: Promise<void> = Promise.resolve();
  private initialization?: Promise<void>;

  constructor(
    private readonly database: OfflineSqliteConnection,
    options: ProviderOptions = {},
  ) {
    this.createId = options.createId ?? (() => globalThis.crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  initialize(): Promise<void> {
    if (this.initialization) return this.initialization;
    this.initialization = this.initializeDatabase().catch((error: unknown) => {
      this.initialization = undefined;
      throw error;
    });
    return this.initialization;
  }

  private async initializeDatabase(): Promise<void> {
    await this.database.execute('PRAGMA foreign_keys = ON', false);
    await this.database.execute(
      `CREATE TABLE IF NOT EXISTS offline_schema_migrations (
        version INTEGER PRIMARY KEY NOT NULL,
        applied_at TEXT NOT NULL
      )`,
      true,
    );

    const versionRows = rows<{ version: number }>(
      await this.database.query('SELECT COALESCE(MAX(version), 0) AS version FROM offline_schema_migrations'),
    );
    let currentVersion = asNonNegativeInteger(versionRows[0]?.version ?? 0, 'schema version');
    if (currentVersion > OFFLINE_SCHEMA_VERSION) {
      throw new Error('This save was created by a newer version of Beast Fusion.');
    }

    for (const migration of OFFLINE_SCHEMA_MIGRATIONS) {
      if (migration.version <= currentVersion) continue;
      await this.withWriteTransaction(async () => {
        for (const statement of migration.statements) {
          await this.database.execute(statement, false);
        }
        await this.database.run(
          'INSERT INTO offline_schema_migrations(version, applied_at) VALUES (?, ?)',
          [migration.version, this.now()],
          false,
        );
      });
      currentVersion = migration.version;
    }
  }

  private async withWriteTransaction<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.writeQueue.then(async () => {
      await this.database.beginTransaction();
      try {
        const result = await operation();
        await this.database.commitTransaction();
        return result;
      } catch (error) {
        await this.database.rollbackTransaction().catch(() => undefined);
        throw error;
      }
    });
    this.writeQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async getProfile(id: string): Promise<OfflinePlayerProfile | null> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT p.id, p.username, p.created_at, p.updated_at,
        COALESCE(s.total_xp, 0) AS total_xp,
        COALESCE(s.level, 1) AS level,
        COALESCE(s.wins, 0) AS wins,
        COALESCE(s.losses, 0) AS losses,
        COALESCE(s.matches_played, 0) AS matches_played
      FROM offline_profiles p
      LEFT JOIN offline_save_slots s
        ON s.profile_id = p.id
        AND s.id = (SELECT value FROM offline_app_state WHERE key = ?)
      WHERE p.id = ?`,
      [ACTIVE_SLOT_KEY, id],
    );
    const profile = rows<OfflinePlayerProfile>(result)[0];
    return profile ? { ...profile, avatar_url: null } : null;
  }

  async listProfiles(): Promise<OfflinePlayerProfile[]> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT p.id, p.username, p.created_at, p.updated_at,
        COALESCE(s.total_xp, 0) AS total_xp,
        COALESCE(s.level, 1) AS level,
        COALESCE(s.wins, 0) AS wins,
        COALESCE(s.losses, 0) AS losses,
        COALESCE(s.matches_played, 0) AS matches_played
      FROM offline_profiles p
      LEFT JOIN offline_save_slots s
        ON s.profile_id = p.id
        AND s.id = (SELECT value FROM offline_app_state WHERE key = ?)
      ORDER BY p.created_at, p.id`,
      [ACTIVE_SLOT_KEY],
    );
    return rows<Omit<OfflinePlayerProfile, 'avatar_url'>>(result)
      .map((profile) => ({ ...profile, avatar_url: null }));
  }

  async createProfile(username: string): Promise<OfflinePlayerProfile> {
    await this.initialize();
    const normalizedUsername = requiredName(username, 'Player name', 32);
    const profileId = this.createId();
    const slotId = this.createId();
    const timestamp = this.now();

    await this.withWriteTransaction(async () => {
      await this.database.run(
        'INSERT INTO offline_profiles(id, username, created_at, updated_at) VALUES (?, ?, ?, ?)',
        [profileId, normalizedUsername, timestamp, timestamp],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_save_slots(
          id, profile_id, label, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?)`,
        [slotId, profileId, 'Main save', timestamp, timestamp],
        false,
      );
      await this.setAppState(ACTIVE_PROFILE_KEY, profileId);
      await this.setAppState(ACTIVE_SLOT_KEY, slotId);
    });

    const profile = await this.getProfile(profileId);
    if (!profile) throw new Error('The local profile could not be read after creation.');
    return profile;
  }

  async getActiveProfileId(): Promise<string | null> {
    await this.initialize();
    const result = await this.database.query(
      'SELECT value FROM offline_app_state WHERE key = ?',
      [ACTIVE_PROFILE_KEY],
    );
    return rows<{ value: string }>(result)[0]?.value ?? null;
  }

  async listSaveSlots(profileId: string): Promise<OfflineSaveSlot[]> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT id, profile_id, label, created_at, updated_at,
        total_xp, level, wins, losses, matches_played
      FROM offline_save_slots
      WHERE profile_id = ?
      ORDER BY created_at, id`,
      [profileId],
    );
    return rows<OfflineSaveSlot>(result);
  }

  async createSaveSlot(profileId: string, label: string): Promise<OfflineSaveSlot> {
    await this.initialize();
    const normalizedLabel = requiredName(label, 'Save name', 32);
    const slotId = this.createId();
    const timestamp = this.now();
    await this.withWriteTransaction(async () => {
      const profile = rows<{ id: string }>(
        await this.database.query('SELECT id FROM offline_profiles WHERE id = ?', [profileId]),
      )[0];
      if (!profile) throw new Error('That local profile no longer exists.');
      const duplicate = rows<{ id: string }>(
        await this.database.query(
          'SELECT id FROM offline_save_slots WHERE profile_id = ? AND label = ?',
          [profileId, normalizedLabel],
        ),
      )[0];
      if (duplicate) throw new Error('A save slot with that name already exists.');
      await this.database.run(
        `INSERT INTO offline_save_slots(
          id, profile_id, label, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?)`,
        [slotId, profileId, normalizedLabel, timestamp, timestamp],
        false,
      );
    });
    const slot = (await this.listSaveSlots(profileId)).find((item) => item.id === slotId);
    if (!slot) throw new Error('The save slot could not be read after creation.');
    return slot;
  }

  async getActiveSaveSlot(profileId: string): Promise<OfflineSaveSlot | null> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT s.id, s.profile_id, s.label, s.created_at, s.updated_at,
        s.total_xp, s.level, s.wins, s.losses, s.matches_played
      FROM offline_save_slots s
      JOIN offline_app_state active_profile
        ON active_profile.key = ?
        AND active_profile.value = s.profile_id
      JOIN offline_app_state active_slot
        ON active_slot.key = ?
        AND active_slot.value = s.id
      WHERE s.profile_id = ?`,
      [ACTIVE_PROFILE_KEY, ACTIVE_SLOT_KEY, profileId],
    );
    return rows<OfflineSaveSlot>(result)[0] ?? null;
  }

  async selectSaveSlot(profileId: string, slotId: string): Promise<void> {
    await this.initialize();
    await this.withWriteTransaction(async () => {
      const slot = rows<{ id: string }>(
        await this.database.query(
          'SELECT id FROM offline_save_slots WHERE id = ? AND profile_id = ?',
          [slotId, profileId],
        ),
      )[0];
      if (!slot) throw new Error('That save slot does not belong to this local profile.');
      await this.setAppState(ACTIVE_PROFILE_KEY, profileId);
      await this.setAppState(ACTIVE_SLOT_KEY, slotId);
    });
  }

  async exportProfile(profileId: string): Promise<OfflineSaveArchive> {
    await this.initialize();
    const profile = rows<{ username: string; created_at: string; updated_at: string }>(
      await this.database.query(
        'SELECT username, created_at, updated_at FROM offline_profiles WHERE id = ?',
        [profileId],
      ),
    )[0];
    if (!profile) throw new Error('That local profile no longer exists.');
    const slots = rows<OfflineSaveSlot & { profile_id: string }>(
      await this.database.query(
        `SELECT id, profile_id, label, created_at, updated_at,
          total_xp, level, wins, losses, matches_played
        FROM offline_save_slots
        WHERE profile_id = ?
        ORDER BY created_at, id`,
        [profileId],
      ),
    );
    if (!slots.length) throw new Error('That local profile has no save slots to export.');

    const archiveSlots: OfflineSaveArchive['slots'] = [];
    for (const slot of slots) {
      const tables = {} as Record<OfflineSaveTableKey, Array<Record<string, string | number | null>>>;
      for (const tableSpec of OFFLINE_SAVE_TABLES) {
        const selectedColumns = tableSpec.columns.join(', ');
        const result = await this.database.query(
          `SELECT ${selectedColumns} FROM ${tableSpec.table} WHERE slot_id = ?`,
          [slot.id],
        );
        tables[tableSpec.key] = rows(result) as Array<Record<string, string | number | null>>;
      }
      archiveSlots.push({
        label: slot.label,
        total_xp: slot.total_xp,
        level: slot.level,
        wins: slot.wins,
        losses: slot.losses,
        matches_played: slot.matches_played,
        created_at: slot.created_at,
        updated_at: slot.updated_at,
        tables,
      });
    }

    const settingRows = rows<{ key: string; value_json: string; updated_at: string }>(
      await this.database.query(
        'SELECT key, value_json, updated_at FROM offline_settings WHERE profile_id = ? ORDER BY key',
        [profileId],
      ),
    );
    const archive: OfflineSaveArchive = {
      format: OFFLINE_SAVE_ARCHIVE_FORMAT,
      formatVersion: OFFLINE_SAVE_ARCHIVE_VERSION,
      schemaVersion: OFFLINE_SCHEMA_VERSION,
      exportedAt: this.now(),
      profile,
      slots: archiveSlots,
      settings: settingRows,
    };
    if (new TextEncoder().encode(JSON.stringify(archive)).byteLength > MAX_OFFLINE_SAVE_ARCHIVE_BYTES) {
      throw new Error('This local profile is too large to export as one save file.');
    }
    return archive;
  }

  async importProfile(input: unknown): Promise<OfflinePlayerProfile> {
    await this.initialize();
    const archive = parseOfflineSaveArchive(input, OFFLINE_SCHEMA_VERSION);
    const profileId = this.createId();
    const slotIds = archive.slots.map(() => this.createId());
    const timestamp = this.now();

    await this.withWriteTransaction(async () => {
      await this.database.run(
        'INSERT INTO offline_profiles(id, username, created_at, updated_at) VALUES (?, ?, ?, ?)',
        [profileId, archive.profile.username, archive.profile.created_at, timestamp],
        false,
      );

      for (const [index, slot] of archive.slots.entries()) {
        const slotId = slotIds[index]!;
        await this.database.run(
          `INSERT INTO offline_save_slots(
            id, profile_id, label, total_xp, level, wins, losses, matches_played, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            slotId,
            profileId,
            slot.label,
            slot.total_xp,
            slot.level,
            slot.wins,
            slot.losses,
            slot.matches_played,
            slot.created_at,
            slot.updated_at,
          ],
          false,
        );

        for (const tableSpec of OFFLINE_SAVE_TABLES) {
          const insertColumns = ['slot_id', ...tableSpec.columns];
          const statement = `INSERT INTO ${tableSpec.table}(${insertColumns.join(', ')}) VALUES (${
            insertColumns.map(() => '?').join(', ')
          })`;
          for (const row of slot.tables[tableSpec.key]) {
            const values = tableSpec.columns.map((column) => {
              if (column === 'id') return this.createId();
              return row[column];
            });
            await this.database.run(statement, [slotId, ...values], false);
          }
        }
      }

      for (const setting of archive.settings) {
        await this.database.run(
          `INSERT INTO offline_settings(profile_id, key, value_json, updated_at)
          VALUES (?, ?, ?, ?)`,
          [profileId, setting.key, setting.value_json, setting.updated_at],
          false,
        );
      }
      await this.setAppState(ACTIVE_PROFILE_KEY, profileId);
      await this.setAppState(ACTIVE_SLOT_KEY, slotIds[0]!);
    });

    const profile = await this.getProfile(profileId);
    if (!profile) throw new Error('The imported local profile could not be read.');
    return profile;
  }

  async getWalletBalance(slotId: string, currency: string): Promise<number> {
    await this.initialize();
    const normalizedCurrency = validateCurrency(currency);
    const result = await this.database.query(
      'SELECT balance FROM offline_wallets WHERE slot_id = ? AND currency = ?',
      [slotId, normalizedCurrency],
    );
    const row = rows<{ balance: number }>(result)[0];
    return row ? asNonNegativeInteger(row.balance, 'wallet balance') : 0;
  }

  async applyCurrencyDelta(request: CurrencyDeltaRequest): Promise<CurrencyDeltaResult> {
    await this.initialize();
    const currency = validateCurrency(request.currency);
    const reason = requiredName(request.reason, 'Transaction reason', MAX_REASON_LENGTH);
    const idempotencyKey = requiredName(
      request.idempotencyKey,
      'Transaction idempotency key',
      MAX_IDEMPOTENCY_KEY_LENGTH,
    );
    if (!Number.isSafeInteger(request.delta) || request.delta === 0) {
      throw new Error('Currency changes must be non-zero safe integers.');
    }

    return this.withWriteTransaction(async () => {
      const existing = rows<{ currency: string; delta: number; balance_after: number; reason: string }>(
        await this.database.query(
          `SELECT currency, delta, balance_after, reason
          FROM offline_currency_ledger
          WHERE slot_id = ? AND idempotency_key = ?`,
          [request.slotId, idempotencyKey],
        ),
      )[0];
      if (existing) {
        if (existing.currency !== currency || existing.delta !== request.delta || existing.reason !== reason) {
          throw new Error('That transaction key was already used for a different local action.');
        }
        return { balance: asNonNegativeInteger(existing.balance_after, 'ledger balance'), duplicate: true };
      }

      const currentBalance = await this.getWalletBalance(request.slotId, currency);
      const nextBalance = currentBalance + request.delta;
      if (!Number.isSafeInteger(nextBalance) || nextBalance < 0) {
        throw new Error('There are not enough local funds for that action.');
      }
      const timestamp = this.now();
      await this.database.run(
        `INSERT INTO offline_currency_ledger(
          id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          this.createId(),
          request.slotId,
          currency,
          request.delta,
          nextBalance,
          reason,
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(slot_id, currency)
        DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
        [request.slotId, currency, nextBalance, timestamp],
        false,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, request.slotId],
        false,
      );
      return { balance: nextBalance, duplicate: false };
    });
  }

  async settleGameReward(request: GameRewardRequest): Promise<GameRewardReceipt> {
    await this.initialize();
    const game = requiredName(request.game, 'Game', 80);
    const requestId = requiredName(request.requestId, 'Game reward request ID', MAX_IDEMPOTENCY_KEY_LENGTH);
    if (!['win', 'loss', 'draw', 'resigned'].includes(request.outcome)) {
      throw new Error('Game result is invalid.');
    }
    if (
      !Number.isSafeInteger(request.coins) ||
      request.coins < 0 ||
      !Number.isSafeInteger(request.accountXp) ||
      request.accountXp < 0 ||
      (request.outcome === 'resigned' && (request.coins !== 0 || request.accountXp !== 0))
    ) {
      throw new Error('Game rewards must be non-negative safe integers.');
    }

    return this.withWriteTransaction(async () => {
      const existing = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [request.slotId, requestId],
        ),
      )[0];
      if (existing) {
        let previous: { outcome?: string; coins?: number; accountXp?: number; balance?: number; totalXp?: number; level?: number };
        try {
          previous = JSON.parse(existing.result_json) as typeof previous;
        } catch {
          throw new Error('The saved game reward receipt is damaged.');
        }
        if (
          existing.game !== game ||
          previous.outcome !== request.outcome ||
          previous.coins !== request.coins ||
          previous.accountXp !== request.accountXp
        ) {
          throw new Error('That game reward key was already used for a different result.');
        }
        return {
          balance: asNonNegativeInteger(previous.balance, 'reward balance'),
          totalXp: asNonNegativeInteger(previous.totalXp, 'reward XP'),
          level: asNonNegativeInteger(previous.level, 'reward level'),
          coins: request.coins,
          accountXp: request.accountXp,
          duplicate: true,
        };
      }

      const slot = rows<{
        id: string;
        total_xp: number;
        level: number;
        wins: number;
        losses: number;
        matches_played: number;
      }>(
        await this.database.query(
          `SELECT id, total_xp, level, wins, losses, matches_played
          FROM offline_save_slots WHERE id = ?`,
          [request.slotId],
        ),
      )[0];
      if (!slot) throw new Error('That local save slot no longer exists.');
      const currentXp = asNonNegativeInteger(slot.total_xp, 'player XP');
      const nextXp = currentXp + request.accountXp;
      if (!Number.isSafeInteger(nextXp)) throw new Error('The game reward exceeds the local XP limit.');
      const nextLevel = accountLevelForXp(nextXp);
      const currentBalance = await this.getWalletBalance(request.slotId, 'coins');
      const nextBalance = currentBalance + request.coins;
      if (!Number.isSafeInteger(nextBalance)) throw new Error('The game reward exceeds the local coin limit.');
      const timestamp = this.now();

      if (request.coins > 0) {
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, ?, ?, ?)`,
          [
            this.createId(),
            request.slotId,
            request.coins,
            nextBalance,
            `${game} ${request.outcome} reward`,
            `${requestId}:coins`,
            timestamp,
          ],
          false,
        );
        await this.database.run(
          `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
          VALUES (?, 'coins', ?, ?)
          ON CONFLICT(slot_id, currency)
          DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
          [request.slotId, nextBalance, timestamp],
          false,
        );
      }

      const wins = asNonNegativeInteger(slot.wins, 'win count') + Number(request.outcome === 'win');
      const losses = asNonNegativeInteger(slot.losses, 'loss count')
        + Number(request.outcome === 'loss' || request.outcome === 'resigned');
      const matchesPlayed = asNonNegativeInteger(slot.matches_played, 'match count') + 1;
      await this.database.run(
        `UPDATE offline_save_slots
        SET total_xp = ?, level = ?, wins = ?, losses = ?, matches_played = ?, updated_at = ?
        WHERE id = ?`,
        [nextXp, nextLevel, wins, losses, matchesPlayed, timestamp, request.slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`,
        [
          this.createId(),
          request.slotId,
          game,
          JSON.stringify({
            outcome: request.outcome,
            coins: request.coins,
            accountXp: request.accountXp,
            balance: nextBalance,
            totalXp: nextXp,
            level: nextLevel,
          }),
          requestId,
          timestamp,
        ],
        false,
      );

      return {
        balance: nextBalance,
        totalXp: nextXp,
        level: nextLevel,
        coins: request.coins,
        accountXp: request.accountXp,
        duplicate: false,
      };
    });
  }

  async saveGameState<T>(
    slotId: string,
    featureKey: string,
    version: number,
    state: T,
    saveKind: OfflineSaveKind = 'automatic',
  ): Promise<void> {
    await this.initialize();
    const normalizedFeatureKey = requiredName(featureKey, 'Save feature', 80);
    if (!Number.isSafeInteger(version) || version < 1) throw new Error('Save version must be a positive integer.');
    if (saveKind !== 'automatic' && saveKind !== 'manual') throw new Error('Save type is invalid.');
    const stateJson = JSON.stringify(state);
    if (typeof stateJson !== 'string' || new TextEncoder().encode(stateJson).byteLength > MAX_STATE_BYTES) {
      throw new Error('This local save is too large.');
    }

    await this.withWriteTransaction(async () => {
      const current = rows<GameStateRow>(
        await this.database.query(
          `SELECT version, state_json, save_kind
          FROM offline_game_state
          WHERE slot_id = ? AND feature_key = ?`,
          [slotId, normalizedFeatureKey],
        ),
      )[0];
      const timestamp = this.now();
      if (current) {
        await this.database.run(
          `INSERT INTO offline_recovery_snapshots(
            id, slot_id, feature_key, version, state_json, save_kind, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            this.createId(),
            slotId,
            normalizedFeatureKey,
            current.version,
            current.state_json,
            current.save_kind,
            timestamp,
          ],
          false,
        );
        await this.database.run(
          `DELETE FROM offline_recovery_snapshots
          WHERE slot_id = ? AND feature_key = ?
            AND id NOT IN (
              SELECT id FROM offline_recovery_snapshots
              WHERE slot_id = ? AND feature_key = ?
              ORDER BY created_at DESC, id DESC
              LIMIT 5
            )`,
          [slotId, normalizedFeatureKey, slotId, normalizedFeatureKey],
          false,
        );
      }
      await this.database.run(
        `INSERT INTO offline_game_state(
          slot_id, feature_key, version, state_json, save_kind, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(slot_id, feature_key)
        DO UPDATE SET
          version = excluded.version,
          state_json = excluded.state_json,
          save_kind = excluded.save_kind,
          updated_at = excluded.updated_at`,
        [slotId, normalizedFeatureKey, version, stateJson, saveKind, timestamp],
        false,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
    });
  }

  async loadGameState<T>(slotId: string, featureKey: string): Promise<T | null> {
    await this.initialize();
    const normalizedFeatureKey = requiredName(featureKey, 'Save feature', 80);
    const current = rows<GameStateRow>(
      await this.database.query(
        `SELECT version, state_json, save_kind
        FROM offline_game_state
        WHERE slot_id = ? AND feature_key = ?`,
        [slotId, normalizedFeatureKey],
      ),
    )[0];
    if (!current) return null;
    try {
      return JSON.parse(current.state_json) as T;
    } catch {
      const recovered = rows<GameStateRow>(
        await this.database.query(
          `SELECT version, state_json, save_kind
          FROM offline_recovery_snapshots
          WHERE slot_id = ? AND feature_key = ?
          ORDER BY created_at DESC, id DESC`,
          [slotId, normalizedFeatureKey],
        ),
      );
      for (const snapshot of recovered) {
        try {
          const state = JSON.parse(snapshot.state_json) as T;
          await this.saveGameState(slotId, normalizedFeatureKey, snapshot.version, state, snapshot.save_kind);
          return state;
        } catch {
          // Keep trying older snapshots; malformed recovery data is not trusted.
        }
      }
      throw new Error('The local save is damaged and no valid recovery copy exists.');
    }
  }

  private async setAppState(key: string, value: string): Promise<void> {
    await this.database.run(
      `INSERT INTO offline_app_state(key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key)
      DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, value, this.now()],
      false,
    );
  }
}

