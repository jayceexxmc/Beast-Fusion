import type {
  CurrencyDeltaRequest,
  CurrencyDeltaResult,
  GameRewardReceipt,
  GameRewardRequest,
  OfflineMinigameRewardReceipt,
  OfflineMinigameRewardRequest,
  OfflineRoomRaidClaimReceipt,
  OfflineRoomRaidClaimRequest,
  OfflineRoomRaidCosmetic,
  OfflineBeastPeggleCardRewardReceipt,
  OfflineBeastPeggleCardTarget,
  OfflineBeastPeggleRainbowReward,
  OfflineWeeklyLeaderboardClaimReceipt,
  OfflineWeeklyLeaderboardClaimRequest,
  OfflinePetLevelClaimReceipt,
  OfflinePetLevelReward,
  OfflinePetCleanReceipt,
  OfflinePetCleanRequest,
  OfflinePetExplorationReturnReceipt,
  OfflinePetExplorationReturnRequest,
  OfflinePetExplorationStartReceipt,
  OfflinePetExplorationStartRequest,
  OfflinePetExplorationTapReceipt,
  OfflinePetExplorationTapRequest,
  OfflineDataProvider,
  OfflineCardGradeReceipt,
  OfflineCardGradeRequest,
  OfflineCollectionCard,
  OfflineDeck,
  OfflineDeckSaveRequest,
  OfflineFusionCreateReceipt,
  OfflineFusionCreateRequest,
  OfflineFusionIngredient,
  OfflineGradedCardCopy,
  OfflineInventoryItem,
  OfflinePetCompanion,
  OfflinePetFeedReceipt,
  OfflinePetFeedRequest,
  OfflinePetPillUseReceipt,
  OfflinePetTrainingReceipt,
  OfflinePetTrainingStat,
  OfflinePlayerProfile,
  OfflinePackOpenRequest,
  OfflinePackOpeningReceipt,
  OfflinePackPurchaseRequest,
  OfflinePackPurchaseReceipt,
  OfflineSaveKind,
  OfflineSaveArchive,
  OfflineSaveSlot,
} from './contracts';
import { OFFLINE_SCHEMA_MIGRATIONS, OFFLINE_SCHEMA_VERSION } from './offline-schema';
import { accountLevelForXp } from '../account-level';
import { validateDeck, type RuleCard } from '../deck-rules';
import {
  OFFLINE_STARTER_ARENA_CARDS,
  OFFLINE_STARTER_ARENA_DECK_IDEMPOTENCY_KEY,
  OFFLINE_STARTER_ARENA_DECK_NAME,
} from './offline-starter-arena-deck';
import {
  MAX_OFFLINE_SAVE_ARCHIVE_BYTES,
  OFFLINE_SAVE_ARCHIVE_FORMAT,
  OFFLINE_SAVE_ARCHIVE_VERSION,
  OFFLINE_SAVE_TABLES,
  parseOfflineSaveArchive,
  type OfflineSaveTableKey,
} from './offline-save-archive';
import { verifyOfflineAccountTransfer } from './offline-account-transfer';
import {
  resolveOfflineCareClean,
  resolveOfflineCareFeed,
  resolveOfflinePetCareTick,
} from '../offline-care-feeding';
import {
  petPillCostForLevels,
  petPillMaxLevelsAffordable,
  resolveOfflinePetLevelClaims,
  resolveOfflinePetTrainingInvestment,
} from '../offline-pet-progression';
import { OFFLINE_LEVEL_REWARD_CRATES } from './offline-level-reward-crates';
import {
  OFFLINE_PACK_BY_KEY,
  OFFLINE_GRADED_CARD_PACK_DEFINITION,
  offlineGradedCardPackTarget,
  resolveOfflineGradedCardPackOpening,
  resolveOfflinePackOpening,
  type OfflineGradedPackResolution,
} from './offline-pack-opening';
import { quoteOfflinePackPurchase } from './offline-pack-shop';
import {
  resolveOfflineExplorationTap,
  resolveOfflineExplorationReturn,
  resolveOfflineExplorationStart,
} from '../offline-care-exploration';
import {
  isOfflineFusionIngredientEligible,
  OfflineFusionDuplicateRecipeError,
  offlineFusionRecipeIdentity,
  resolveOfflineFusion,
} from './offline-fusion';
import {
  OFFLINE_QUIZ_BOARD_MAX_SCORE,
  advanceOfflineQuizWeeklyBoard,
  isOfflineQuizWeeklyBoard,
  markOfflineQuizBoardRewardClaimed,
  offlineEasternWeekStart,
  offlineWeeklyGameBoardReward,
  recordOfflineWeeklyBoardScore,
  recordOfflineWeeklyBoardWin,
  OFFLINE_WEEKLY_BOARD_MAX_SCORE,
  type OfflineQuizWeeklyBoard,
  type OfflineWeeklyBoardKey,
} from '../offline-weekly-leaderboard';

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
type ProviderOptions = {
  createId?: () => string;
  now?: () => string;
  randomInt?: (maxExclusive: number) => number;
};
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

function parseStoredRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'string') throw new Error(`Local SQLite returned invalid ${label} data.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error(`Local SQLite returned unreadable ${label} data.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Local SQLite returned invalid ${label} data.`);
  }
  return parsed as Record<string, unknown>;
}

function parseOfflineGradedCardCopy(row: {
  id: string;
  card_id: string;
  grade: number | null;
  status: string;
  data_json: string;
  updated_at: string;
}): OfflineGradedCardCopy {
  const data = parseStoredRecord(row.data_json, 'graded card copy');
  const grade = row.grade == null ? null : asNonNegativeInteger(row.grade, 'card grade');
  if (grade !== null && (grade < 1 || grade > 10)) {
    throw new Error('Local SQLite returned an invalid card grade.');
  }
  if (row.status !== 'pending' && row.status !== 'graded') {
    throw new Error('Local SQLite returned an invalid grading status.');
  }
  const resultDueAt = data.result_due_at == null ? null : data.result_due_at;
  if (resultDueAt !== null && (typeof resultDueAt !== 'string' || !Number.isFinite(Date.parse(resultDueAt)))) {
    throw new Error('Local SQLite returned an invalid grading result date.');
  }
  const pendingRegrade = data.pending_regrade === true;
  const regradeCount = asNonNegativeInteger(data.regrade_count ?? 0, 'regrade count');
  if (regradeCount > 1 || (pendingRegrade && (row.status !== 'pending' || grade === null || regradeCount !== 1))) {
    throw new Error('Local SQLite returned invalid regrade state.');
  }
  const history = data.grade_history == null ? [] : data.grade_history;
  if (!Array.isArray(history) || history.some((entry) => !Number.isSafeInteger(entry) || Number(entry) < 1 || Number(entry) > 10)) {
    throw new Error('Local SQLite returned invalid card grade history.');
  }
  const previousGrade = pendingRegrade ? grade : null;
  return {
    id: requiredName(row.id, 'Graded copy ID', 128),
    card_id: requiredName(row.card_id, 'Card ID', 128),
    grade,
    status: row.status,
    result_due_at: resultDueAt as string | null,
    pending_regrade: pendingRegrade,
    regrade_count: regradeCount,
    previous_grade: previousGrade,
    grade_history: history.map(Number),
    created_at: typeof data.created_at === 'string' && Number.isFinite(Date.parse(data.created_at))
      ? data.created_at
      : row.updated_at,
    updated_at: row.updated_at,
  };
}

function parseOfflineCollectionCard(value: unknown): OfflineCollectionCard | null {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The saved exploration card receipt is damaged.');
  }
  const record = value as Record<string, unknown>;
  const quantity = asNonNegativeInteger(record.quantity, 'exploration card quantity');
  if (quantity < 1 || !record.card || typeof record.card !== 'object' || Array.isArray(record.card)) {
    throw new Error('The saved exploration card receipt is damaged.');
  }
  return {
    card_id: requiredName(String(record.card_id ?? ''), 'Card ID', 128),
    quantity,
    card: record.card as Record<string, unknown>,
    updated_at: requiredName(String(record.updated_at ?? ''), 'Card update date', 64),
  };
}

function parseOfflinePetCompanion(value: unknown): OfflinePetCompanion | null {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The saved exploration companion receipt is damaged.');
  }
  const record = value as Record<string, unknown>;
  if (!record.data || typeof record.data !== 'object' || Array.isArray(record.data)) {
    throw new Error('The saved exploration companion receipt is damaged.');
  }
  return {
    pet_id: requiredName(String(record.pet_id ?? ''), 'Pet ID', 128),
    data: record.data as Record<string, unknown>,
    updated_at: requiredName(String(record.updated_at ?? ''), 'Pet update date', 64),
  };
}

function secureRandomInt(maxExclusive: number): number {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 0x1_0000_0000) {
    throw new Error('The local reward range is invalid.');
  }
  const range = 0x1_0000_0000;
  const limit = range - (range % maxExclusive);
  const sample = new Uint32Array(1);
  let value: number;
  do {
    globalThis.crypto.getRandomValues(sample);
    value = sample[0]!;
  } while (value >= limit);
  return value % maxExclusive;
}

function parseStoredStringArray(value: unknown, label: string): string[] {
  if (typeof value !== 'string') throw new Error(`Local SQLite returned invalid ${label} data.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error(`Local SQLite returned unreadable ${label} data.`);
  }
  if (!Array.isArray(parsed) || parsed.length > 512 || parsed.some((entry) => typeof entry !== 'string')) {
    throw new Error(`Local SQLite returned invalid ${label} data.`);
  }
  return parsed;
}

export class SQLiteDataProvider implements OfflineDataProvider {
  private readonly createId: () => string;
  private readonly now: () => string;
  private readonly randomInt: (maxExclusive: number) => number;
  private writeQueue: Promise<void> = Promise.resolve();
  private initialization?: Promise<void>;

  constructor(
    private readonly database: OfflineSqliteConnection,
    options: ProviderOptions = {},
  ) {
    this.createId = options.createId ?? (() => globalThis.crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
    this.randomInt = options.randomInt ?? secureRandomInt;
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

  private async settleDueOfflineCardGrades(slotId: string, timestamp: string): Promise<void> {
    const pendingCopies = rows<{
      id: string;
      grade: number | null;
      data_json: string;
    }>(
      await this.database.query(
        `SELECT id, grade, data_json
        FROM offline_graded_card_copies
        WHERE slot_id = ? AND status = 'pending'`,
        [slotId],
      ),
    );
    for (const copy of pendingCopies) {
      const data = parseStoredRecord(copy.data_json, 'pending graded copy');
      const dueAt = data.result_due_at;
      if (typeof dueAt !== 'string' || !Number.isFinite(Date.parse(dueAt))) {
        throw new Error('A pending card grade has no valid result date.');
      }
      if (Date.parse(dueAt) > Date.parse(timestamp)) continue;
      const roll = this.randomInt(10);
      if (!Number.isSafeInteger(roll) || roll < 0 || roll >= 10) {
        throw new Error('The local grade roll is invalid.');
      }
      const grade = roll + 1;
      const history = data.grade_history == null
        ? []
        : Array.isArray(data.grade_history)
          ? data.grade_history.map((entry) => {
            if (typeof entry !== 'number' || !Number.isSafeInteger(entry) || entry < 1 || entry > 10) {
              throw new Error('A saved card grade history entry is invalid.');
            }
            return entry;
          })
          : (() => { throw new Error('A saved card grade history is invalid.'); })();
      const pendingRegrade = data.pending_regrade === true;
      if (pendingRegrade && copy.grade != null) {
        history.push(asNonNegativeInteger(copy.grade, 'previous card grade'));
      }
      await this.database.run(
        `UPDATE offline_graded_card_copies
        SET grade = ?, status = 'graded', data_json = ?, updated_at = ?
        WHERE id = ? AND slot_id = ? AND status = 'pending'`,
        [
          grade,
          JSON.stringify({
            ...data,
            result_due_at: null,
            pending_regrade: false,
            previous_grade: null,
            grade_history: history,
          }),
          timestamp,
          copy.id,
          slotId,
        ],
        false,
      );
    }
  }

  private async saveGameStateInTransaction<T>(
    slotId: string,
    featureKey: string,
    version: number,
    state: T,
    saveKind: OfflineSaveKind,
    timestamp: string,
    updateSlotTimestamp = false,
  ): Promise<void> {
    const normalizedFeatureKey = requiredName(featureKey, 'Save feature', 80);
    const stateJson = JSON.stringify(state);
    if (typeof stateJson !== 'string' || new TextEncoder().encode(stateJson).byteLength > MAX_STATE_BYTES) {
      throw new Error('This local save is too large.');
    }
    const current = rows<GameStateRow>(
      await this.database.query(
        `SELECT version, state_json, save_kind FROM offline_game_state
        WHERE slot_id = ? AND feature_key = ?`,
        [slotId, normalizedFeatureKey],
      ),
    )[0];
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
      DO UPDATE SET version = excluded.version, state_json = excluded.state_json,
        save_kind = excluded.save_kind, updated_at = excluded.updated_at`,
      [slotId, normalizedFeatureKey, version, stateJson, saveKind, timestamp],
      false,
    );
    if (updateSlotTimestamp) {
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
    }
  }

  private async recordOfflineWeeklyBoardWinInTransaction(
    slotId: string,
    boardKey: OfflineWeeklyBoardKey,
    timestamp: string,
    scoreDelta = 1,
  ): Promise<void> {
    const featureKey = `offline-weekly-board:${boardKey}`;
    const stateRow = rows<{ state_json: string }>(
      await this.database.query(
        `SELECT state_json FROM offline_game_state
        WHERE slot_id = ? AND feature_key = ?`,
        [slotId, featureKey],
      ),
    )[0];
    let savedBoard: OfflineQuizWeeklyBoard | null = null;
    if (stateRow) {
      try {
        const parsed: unknown = JSON.parse(stateRow.state_json);
        if (!isOfflineQuizWeeklyBoard(parsed) || parsed.boardKey !== boardKey) throw new Error();
        savedBoard = parsed;
      } catch {
        throw new Error('The local weekly leaderboard save is damaged.');
      }
    }
    const now = new Date(timestamp);
    const advancedBoard = advanceOfflineQuizWeeklyBoard(savedBoard, now, boardKey);
    const nextBoard = scoreDelta === 1
      ? recordOfflineWeeklyBoardWin(advancedBoard, now)
      : recordOfflineWeeklyBoardScore(advancedBoard, scoreDelta, now);
    await this.saveGameStateInTransaction(
      slotId,
      featureKey,
      1,
      nextBoard,
      'automatic',
      timestamp,
    );
  }

  private async readActivePetForCare(
    slotId: string,
    petId: string,
    action: string,
  ): Promise<{ careState: Record<string, unknown>; petData: Record<string, unknown>; updatedAt: string }> {
    const careStateRow = rows<{ state_json: string }>(
      await this.database.query(
        `SELECT state_json FROM offline_game_state
        WHERE slot_id = ? AND feature_key = 'care-account-state'`,
        [slotId],
      ),
    )[0];
    if (!careStateRow) throw new Error(`Choose an active companion before ${action}.`);
    const careState = parseStoredRecord(careStateRow.state_json, 'active Care Den');
    if (careState.card_id !== petId) {
      throw new Error(`Only the active companion can be ${action} here.`);
    }
    const petRow = rows<{ data_json: string; updated_at: string }>(
      await this.database.query(
        'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
        [slotId, petId],
      ),
    )[0];
    if (!petRow) throw new Error('That companion is not saved in this local collection.');
    return {
      careState,
      petData: parseStoredRecord(petRow.data_json, 'companion'),
      updatedAt: requiredName(petRow.updated_at, 'Pet update date', 64),
    };
  }

  private async readCareActionReceipt(
    slotId: string,
    idempotencyKey: string,
    game: string,
    request: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    const previous = rows<{ game: string; result_json: string }>(
      await this.database.query(
        'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
        [slotId, idempotencyKey],
      ),
    )[0];
    if (!previous) return null;
    if (previous.game !== game) {
      throw new Error('That local action key was already used for a different activity.');
    }
    const stored = parseStoredRecord(previous.result_json, `${game} receipt`);
    const storedRequest = stored.request;
    if (
      !storedRequest
      || typeof storedRequest !== 'object'
      || Array.isArray(storedRequest)
      || JSON.stringify(storedRequest) !== JSON.stringify(request)
    ) {
      throw new Error('That local action key was already used for a different request.');
    }
    if (!stored.receipt || typeof stored.receipt !== 'object' || Array.isArray(stored.receipt)) {
      throw new Error(`The saved ${game} receipt is damaged.`);
    }
    return stored.receipt as Record<string, unknown>;
  }

  private async saveCareActionReceipt(
    slotId: string,
    idempotencyKey: string,
    game: string,
    request: Record<string, unknown>,
    receipt: Record<string, unknown>,
    timestamp: string,
  ): Promise<void> {
    await this.database.run(
      `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [
        this.createId(),
        slotId,
        game,
        JSON.stringify({ request, receipt }),
        idempotencyKey,
        timestamp,
      ],
      false,
    );
  }

  private async saveCarePet(
    slotId: string,
    pet: OfflinePetCompanion,
  ): Promise<void> {
    const updated = await this.database.run(
      `UPDATE offline_pets SET data_json = ?, updated_at = ?
      WHERE slot_id = ? AND pet_id = ?`,
      [JSON.stringify(pet.data), pet.updated_at, slotId, pet.pet_id],
      false,
    );
    if (updated.changes?.changes !== 1) {
      throw new Error('The companion changed before this Care Den action could be saved.');
    }
  }

  private async addCareInventory(
    slotId: string,
    itemId: string,
    quantity: number,
    data: Record<string, unknown>,
    timestamp: string,
  ): Promise<void> {
    const current = rows<{ quantity: number }>(
      await this.database.query(
        'SELECT quantity FROM offline_inventory WHERE slot_id = ? AND item_id = ?',
        [slotId, itemId],
      ),
    )[0];
    const nextQuantity = asNonNegativeInteger(current?.quantity ?? 0, `${itemId} inventory`)
      + quantity;
    if (!Number.isSafeInteger(nextQuantity)) {
      throw new Error(`${itemId.replaceAll('_', ' ')} exceeds the local save limit.`);
    }
    await this.database.run(
      `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(slot_id, item_id)
      DO UPDATE SET quantity = excluded.quantity, data_json = excluded.data_json, updated_at = excluded.updated_at`,
      [slotId, itemId, nextQuantity, JSON.stringify(data), timestamp],
      false,
    );
  }

  private randomBelow(maxExclusive: number): number {
    const value = this.randomInt(maxExclusive);
    if (!Number.isSafeInteger(value) || value < 0 || value >= maxExclusive) {
      throw new Error('The local Care Den reward roll is invalid.');
    }
    return value;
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

  async listCollectionCards(slotId: string): Promise<OfflineCollectionCard[]> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT card_id, quantity, data_json, updated_at
       FROM offline_cards
       WHERE slot_id = ? AND quantity > 0
       ORDER BY card_id`,
      [slotId],
    );
    return rows<{
      card_id: string;
      quantity: number;
      data_json: string;
      updated_at: string;
    }>(result).map((row) => ({
      card_id: requiredName(row.card_id, 'Card ID', 128),
      quantity: asNonNegativeInteger(row.quantity, 'card quantity'),
      card: parseStoredRecord(row.data_json, 'card'),
      updated_at: requiredName(row.updated_at, 'Card update date', 64),
    }));
  }

  async listGradedCardCopies(slotIdValue: string): Promise<OfflineGradedCardCopy[]> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    return this.withWriteTransaction(async () => {
      const timestamp = this.now();
      await this.settleDueOfflineCardGrades(slotId, timestamp);
      const result = await this.database.query(
        `SELECT id, card_id, grade, status, data_json, updated_at
        FROM offline_graded_card_copies
        WHERE slot_id = ?
        ORDER BY updated_at DESC, id`,
        [slotId],
      );
      return rows<{
        id: string;
        card_id: string;
        grade: number | null;
        status: string;
        data_json: string;
        updated_at: string;
      }>(result).map(parseOfflineGradedCardCopy);
    });
  }

  async listFusionIngredients(slotIdValue: string): Promise<OfflineFusionIngredient[]> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const [cardResult, gradedResult] = await Promise.all([
      this.database.query(
        `SELECT card_id, quantity, data_json, updated_at
        FROM offline_cards
        WHERE slot_id = ? AND quantity > 0
        ORDER BY card_id`,
        [slotId],
      ),
      this.database.query(
        `SELECT card_id, COUNT(*) AS graded_count
        FROM offline_graded_card_copies
        WHERE slot_id = ? AND status IN ('pending', 'graded')
        GROUP BY card_id`,
        [slotId],
      ),
    ]);
    const gradedCopies = new Map(
      rows<{ card_id: string; graded_count: number }>(gradedResult).map((row) => [
        requiredName(row.card_id, 'Graded card ID', 128),
        asNonNegativeInteger(row.graded_count, 'graded copy count'),
      ]),
    );
    return rows<{
      card_id: string;
      quantity: number;
      data_json: string;
      updated_at: string;
    }>(cardResult).map((row) => {
      const cardId = requiredName(row.card_id, 'Card ID', 128);
      const quantity = asNonNegativeInteger(row.quantity, 'card quantity');
      const card = parseStoredRecord(row.data_json, 'card');
      return {
        card_id: cardId,
        quantity,
        card,
        updated_at: requiredName(row.updated_at, 'Card update date', 64),
        ungradedCopies: Math.max(0, quantity - (gradedCopies.get(cardId) ?? 0)),
      };
    }).filter(isOfflineFusionIngredientEligible)
      .sort((left, right) => String(left.card.name ?? '').localeCompare(String(right.card.name ?? '')));
  }

  async listInventory(slotId: string): Promise<OfflineInventoryItem[]> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT item_id, quantity, data_json, updated_at
       FROM offline_inventory
       WHERE slot_id = ? AND quantity > 0
       ORDER BY item_id`,
      [slotId],
    );
    return rows<{
      item_id: string;
      quantity: number;
      data_json: string;
      updated_at: string;
    }>(result).map((row) => ({
      item_id: requiredName(row.item_id, 'Inventory item ID', 256),
      quantity: asNonNegativeInteger(row.quantity, 'inventory quantity'),
      data: parseStoredRecord(row.data_json, 'inventory'),
      updated_at: requiredName(row.updated_at, 'Inventory update date', 64),
    }));
  }

  async openInventoryPack(
    requestValue: OfflinePackOpenRequest,
  ): Promise<OfflinePackOpeningReceipt> {
    await this.initialize();
    const slotId = requiredName(requestValue.slotId, 'Save slot ID', 128);
    const packKey = requiredName(requestValue.packKey, 'Pack type', 128);
    const requestId = requiredName(requestValue.requestId, 'Pack opening request ID', 100);
    const gradedTarget = offlineGradedCardPackTarget(packKey);
    const isGradedPack = gradedTarget !== undefined;
    const pack = isGradedPack
      ? OFFLINE_GRADED_CARD_PACK_DEFINITION
      : OFFLINE_PACK_BY_KEY.get(packKey);
    if (!pack) {
      throw new Error('This pack is preserved in your save, but this type cannot be opened offline yet.');
    }
    const game = 'offline-pack-open';
    const request = { packKey };
    const idempotencyKey = `${game}:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = await this.readCareActionReceipt(slotId, idempotencyKey, game, request);
      if (previous) {
        return { ...previous, duplicate: true } as unknown as OfflinePackOpeningReceipt;
      }

      const inventoryItemId = isGradedPack && gradedTarget !== null
        ? packKey
        : `crate:${packKey}`;
      const inventoryRow = rows<{ quantity: number; data_json: string }>(
        await this.database.query(
          'SELECT quantity, data_json FROM offline_inventory WHERE slot_id = ? AND item_id = ?',
          [slotId, inventoryItemId],
        ),
      )[0];
      const packQuantity = asNonNegativeInteger(inventoryRow?.quantity ?? 0, 'pack inventory');
      if (packQuantity < 1) throw new Error(`No ${pack.name.toLowerCase()} is available in this save.`);
      if (isGradedPack && gradedTarget !== null) {
        const inventoryData = parseStoredRecord(inventoryRow?.data_json, 'graded pack inventory');
        if (inventoryData.kind !== 'graded_card_pack' || inventoryData.grade_target !== gradedTarget) {
          throw new Error('The saved target grade for this pack is unavailable.');
        }
      }

      const ownedRows = rows<{
        card_id: string;
        quantity: number;
        data_json: string;
        updated_at: string;
      }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json, updated_at
          FROM offline_cards
          WHERE slot_id = ? AND quantity > 0
          ORDER BY card_id`,
          [slotId],
        ),
      );
      const ownedCards: OfflineCollectionCard[] = ownedRows.map((row) => ({
        card_id: requiredName(row.card_id, 'Card ID', 128),
        quantity: asNonNegativeInteger(row.quantity, 'card quantity'),
        card: parseStoredRecord(row.data_json, 'card'),
        updated_at: requiredName(row.updated_at, 'Card update date', 64),
      }));
      const gradedCardIds = new Set(
        rows<{ card_id: string }>(
          await this.database.query(
            `SELECT DISTINCT card_id FROM offline_graded_card_copies
            WHERE slot_id = ? AND status IN ('pending', 'graded')`,
            [slotId],
          ),
        ).map((row) => requiredName(row.card_id, 'Graded card ID', 128)),
      );
      const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
      const timestamp = this.now();
      const packInput = {
        catalog: OFFLINE_ANIMAL_CATALOG,
        ownedCards,
        gradedCardIds,
        timestamp,
        randomBelow: (limit: number) => this.randomBelow(limit),
        createId: () => this.createId(),
      };
      const resolved = isGradedPack
        ? resolveOfflineGradedCardPackOpening({ ...packInput, targetGrade: gradedTarget ?? null })
        : resolveOfflinePackOpening({ ...packInput, pack });
      const remainingQuantity = packQuantity - 1;

      for (const card of resolved.changedCards) {
        await this.database.run(
          `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(slot_id, card_id)
          DO UPDATE SET
            quantity = excluded.quantity,
            data_json = excluded.data_json,
            updated_at = excluded.updated_at`,
          [
            slotId,
            card.card_id,
            card.quantity,
            JSON.stringify(card.card),
            timestamp,
          ],
          false,
        );
      }

      if (remainingQuantity === 0) {
        await this.database.run(
          'DELETE FROM offline_inventory WHERE slot_id = ? AND item_id = ?',
          [slotId, inventoryItemId],
          false,
        );
      } else {
        await this.database.run(
          'UPDATE offline_inventory SET quantity = ?, updated_at = ? WHERE slot_id = ? AND item_id = ?',
          [remainingQuantity, timestamp, slotId, inventoryItemId],
          false,
        );
      }
      if (resolved.food > 0) {
        await this.addCareInventory(slotId, 'food', resolved.food, {}, timestamp);
      }
      if (resolved.fusionCells > 0) {
        await this.addCareInventory(slotId, 'fusion_cells', resolved.fusionCells, {}, timestamp);
      }
      if (resolved.coinShields > 0) {
        await this.addCareInventory(slotId, 'coin_shields', resolved.coinShields, {}, timestamp);
      }
      let gradedCard: OfflinePackOpeningReceipt['gradedCard'];
      if (isGradedPack) {
        const gradedResolution = resolved as OfflineGradedPackResolution;
        const rewardedCard = gradedResolution.cards[0];
        if (!rewardedCard || gradedResolution.cards.length !== 1) {
          throw new Error('A Graded Card pack must award exactly one card.');
        }
        const copyId = this.createId();
        await this.database.run(
          `INSERT INTO offline_graded_card_copies(
            id, slot_id, card_id, grade, status, data_json, updated_at
          ) VALUES (?, ?, ?, ?, 'graded', ?, ?)`,
          [
            copyId,
            slotId,
            rewardedCard.card_id,
            gradedResolution.grade,
            JSON.stringify({
              created_at: timestamp,
              grade_history: [],
              pending_regrade: false,
              previous_grade: null,
              regrade_count: 0,
              result_due_at: null,
              source: 'graded_card_pack',
              target_grade: gradedResolution.targetGrade,
            }),
            timestamp,
          ],
          false,
        );
        gradedCard = {
          copyId,
          cardId: rewardedCard.card_id,
          grade: gradedResolution.grade,
          targetGrade: gradedResolution.targetGrade,
        };
      }

      const receipt: OfflinePackOpeningReceipt = {
        packKey,
        packName: isGradedPack && gradedTarget !== null
          ? `Grade ${gradedTarget} Pack`
          : pack.name,
        baseCardCount: pack.cardCount,
        cards: resolved.cards,
        bonusCopyCard: resolved.bonusCopyCard,
        food: resolved.food,
        fusionCells: resolved.fusionCells,
        coinShields: resolved.coinShields,
        remainingQuantity,
        ...(gradedCard ? { gradedCard } : {}),
        duplicate: false,
      };
      await this.saveCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request,
        receipt as unknown as Record<string, unknown>,
        timestamp,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      return receipt;
    });
  }

  async createFusion(requestValue: OfflineFusionCreateRequest): Promise<OfflineFusionCreateReceipt> {
    await this.initialize();
    const slotId = requiredName(requestValue.slotId, 'Save slot ID', 128);
    const requestId = requiredName(requestValue.requestId, 'Fusion request ID', 80);
    if (
      !Array.isArray(requestValue.parentCardIds)
      || (requestValue.parentCardIds.length !== 2 && requestValue.parentCardIds.length !== 3)
    ) {
      throw new Error('Choose two or three animals for a Fusion.');
    }
    const parentCardIds = requestValue.parentCardIds.map((cardId) => (
      requiredName(cardId, 'Ingredient card ID', 128)
    ));
    if (new Set(parentCardIds).size !== parentCardIds.length) {
      throw new Error('Choose different eligible animals from this local collection.');
    }
    const request: OfflineFusionCreateRequest = {
      slotId,
      requestId,
      parentCardIds,
      element: requestValue.element,
      secondaryElement: requestValue.secondaryElement,
      tertiaryElement: requestValue.tertiaryElement,
      power: requestValue.power,
      mythicUpgrade: requestValue.mythicUpgrade,
      confirmedDuplicate: requestValue.confirmedDuplicate,
    };
    const game = 'offline-fusion-create';
    const idempotencyKey = `${game}:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = await this.readCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request as unknown as Record<string, unknown>,
      );
      if (previous) return { ...previous, duplicate: true } as unknown as OfflineFusionCreateReceipt;

      const slot = rows<{ total_xp: number }>(
        await this.database.query(
          'SELECT total_xp FROM offline_save_slots WHERE id = ?',
          [slotId],
        ),
      )[0];
      if (!slot) throw new Error('That local save slot no longer exists.');

      const placeholders = parentCardIds.map(() => '?').join(', ');
      const cardRows = rows<{
        card_id: string;
        quantity: number;
        data_json: string;
        updated_at: string;
      }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json, updated_at
          FROM offline_cards
          WHERE slot_id = ? AND quantity > 0 AND card_id IN (${placeholders})
          ORDER BY card_id`,
          [slotId, ...parentCardIds],
        ),
      );
      if (cardRows.length !== parentCardIds.length) {
        throw new Error('Every ingredient must be owned in this local save.');
      }
      const gradedRows = rows<{ card_id: string; graded_count: number }>(
        await this.database.query(
          `SELECT card_id, COUNT(*) AS graded_count
          FROM offline_graded_card_copies
          WHERE slot_id = ? AND status IN ('pending', 'graded') AND card_id IN (${placeholders})
          GROUP BY card_id`,
          [slotId, ...parentCardIds],
        ),
      );
      const gradedCopies = new Map(gradedRows.map((row) => [
        requiredName(row.card_id, 'Graded card ID', 128),
        asNonNegativeInteger(row.graded_count, 'graded copy count'),
      ]));
      const ingredientsById = new Map(cardRows.map((row) => {
        const cardId = requiredName(row.card_id, 'Card ID', 128);
        const quantity = asNonNegativeInteger(row.quantity, 'card quantity');
        const ingredient: OfflineFusionIngredient = {
          card_id: cardId,
          quantity,
          card: parseStoredRecord(row.data_json, 'card'),
          updated_at: requiredName(row.updated_at, 'Card update date', 64),
          ungradedCopies: Math.max(0, quantity - (gradedCopies.get(cardId) ?? 0)),
        };
        return [cardId, ingredient] as const;
      }));
      const ingredients = parentCardIds.map((cardId) => ingredientsById.get(cardId)!);
      const recipeIdentity = offlineFusionRecipeIdentity(ingredients);
      const sortedRequestedParents = [...parentCardIds].sort();
      const existingCardRows = rows<{ data_json: string }>(
        await this.database.query(
          `SELECT data_json FROM offline_cards
          WHERE slot_id = ? AND quantity > 0`,
          [slotId],
        ),
      );
      const duplicateRecipe = existingCardRows.some(({ data_json }) => {
        const card = parseStoredRecord(data_json, 'card');
        if (card.category !== 'Fusion') return false;
        if (card.offline_recipe_identity === recipeIdentity) return true;
        if (!card.recipe || typeof card.recipe !== 'object' || Array.isArray(card.recipe)) return false;
        const parents = (card.recipe as Record<string, unknown>).parents;
        return Array.isArray(parents)
          && parents.every((parent): parent is string => typeof parent === 'string')
          && JSON.stringify([...parents].sort()) === JSON.stringify(sortedRequestedParents);
      });
      if (duplicateRecipe && !request.confirmedDuplicate) {
        throw new OfflineFusionDuplicateRecipeError();
      }

      const timestamp = this.now();
      const resolved = resolveOfflineFusion(request, ingredients, {
        duplicateRecipe,
        timestamp,
        createId: () => this.createId(),
        randomBelow: (limit) => this.randomBelow(limit),
      });
      const currentBalance = await this.getWalletBalance(slotId, 'coins');
      if (currentBalance < resolved.coinsSpent) {
        throw new Error('There are not enough local coins for this Fusion.');
      }
      const nextBalance = currentBalance - resolved.coinsSpent;
      const currentXp = asNonNegativeInteger(slot.total_xp, 'player XP');
      const nextXp = currentXp + resolved.accountXp;
      if (!Number.isSafeInteger(nextXp)) throw new Error('The Fusion exceeds the local XP limit.');
      const nextLevel = accountLevelForXp(nextXp);

      for (const ingredient of ingredients) {
        const nextQuantity = ingredient.quantity - 1;
        const nextCard = { ...ingredient.card, copies: nextQuantity };
        const update = await this.database.run(
          `UPDATE offline_cards
          SET quantity = ?, data_json = ?, updated_at = ?
          WHERE slot_id = ? AND card_id = ? AND quantity = ?`,
          [
            nextQuantity,
            JSON.stringify(nextCard),
            timestamp,
            slotId,
            ingredient.card_id,
            ingredient.quantity,
          ],
          false,
        );
        if (update.changes?.changes !== 1) {
          throw new Error('An ingredient changed before the Fusion could be saved. Nothing was spent.');
        }
      }

      await this.database.run(
        `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
        VALUES (?, ?, 1, ?, ?)`,
        [slotId, resolved.cardId, JSON.stringify(resolved.cardData), timestamp],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_currency_ledger(
          id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
        ) VALUES (?, ?, 'coins', ?, ?, ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          -resolved.coinsSpent,
          nextBalance,
          'Offline Fusion creation',
          `${idempotencyKey}:coins`,
          timestamp,
        ],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
        VALUES (?, 'coins', ?, ?)
        ON CONFLICT(slot_id, currency)
        DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
        [slotId, nextBalance, timestamp],
        false,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET total_xp = ?, level = ?, updated_at = ? WHERE id = ?',
        [nextXp, nextLevel, timestamp, slotId],
        false,
      );

      const receipt: OfflineFusionCreateReceipt = {
        card: {
          card_id: resolved.cardId,
          quantity: 1,
          card: resolved.cardData,
          updated_at: timestamp,
        },
        parentCount: resolved.parentCount,
        rarity: resolved.rarity,
        fusionBonus: resolved.fusionBonus,
        coinsSpent: resolved.coinsSpent,
        accountXp: resolved.accountXp,
        balance: nextBalance,
        totalXp: nextXp,
        level: nextLevel,
        duplicateRecipe: resolved.duplicateRecipe,
        duplicate: false,
      };
      await this.saveCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request as unknown as Record<string, unknown>,
        receipt as unknown as Record<string, unknown>,
        timestamp,
      );
      return receipt;
    });
  }

  async listDecks(slotId: string): Promise<OfflineDeck[]> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT deck_id, name, card_ids_json, updated_at
       FROM offline_decks
       WHERE slot_id = ?
       ORDER BY name COLLATE NOCASE, deck_id`,
      [slotId],
    );
    return rows<{
      deck_id: string;
      name: string;
      card_ids_json: string;
      updated_at: string;
    }>(result).map((row) => ({
      deck_id: requiredName(row.deck_id, 'Deck ID', 128),
      name: requiredName(row.name, 'Deck name', 80),
      card_ids: parseStoredStringArray(row.card_ids_json, 'deck'),
      updated_at: requiredName(row.updated_at, 'Deck update date', 64),
    }));
  }

  async saveDeck(request: OfflineDeckSaveRequest): Promise<OfflineDeck> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const name = requiredName(request.name, 'Deck name', 40);
    if (!Array.isArray(request.cardIds) || request.cardIds.length !== 12) {
      throw new Error('A deck must contain exactly 12 cards.');
    }
    const cardIds = request.cardIds.map((cardId) => requiredName(cardId, 'Deck card ID', 128));
    const deckId = request.deckId == null
      ? null
      : requiredName(request.deckId, 'Deck ID', 128);
    const uniqueCardIds = [...new Set(cardIds)];
    const placeholders = uniqueCardIds.map(() => '?').join(', ');
    const timestamp = this.now();

    return this.withWriteTransaction(async () => {
      const slot = rows<{ id: string }>(
        await this.database.query('SELECT id FROM offline_save_slots WHERE id = ?', [slotId]),
      )[0];
      if (!slot) throw new Error('That local save slot no longer exists.');

      const cardRows = rows<{
        card_id: string;
        quantity: number;
        data_json: string;
      }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json
          FROM offline_cards
          WHERE slot_id = ? AND quantity > 0 AND card_id IN (${placeholders})`,
          [slotId, ...uniqueCardIds],
        ),
      );
      const ruleCards: RuleCard[] = [];
      for (const row of cardRows) {
        const cardId = requiredName(row.card_id, 'Card ID', 128);
        const quantity = asNonNegativeInteger(row.quantity, 'card quantity');
        const card = parseStoredRecord(row.data_json, 'card');
        const power = Number(card.power);
        if (!Number.isSafeInteger(power) || power < 0 || power > 10) continue;
        ruleCards.push({
          id: cardId,
          name: typeof card.shared_name === 'string'
            ? card.shared_name
            : typeof card.name === 'string' ? card.name : 'Card',
          power,
          copies: quantity,
          rarity: typeof card.rarity === 'string' ? card.rarity : null,
          tertiary_element: typeof card.tertiary_element === 'string' ? card.tertiary_element : null,
        });
      }
      const validation = validateDeck(cardIds, ruleCards);
      if (!validation.valid) throw new Error(validation.issues.join(' '));

      const savedDeckId = deckId ?? this.createId();
      if (deckId === null) {
        await this.database.run(
          `INSERT INTO offline_decks(slot_id, deck_id, name, card_ids_json, updated_at)
          VALUES (?, ?, ?, ?, ?)`,
          [slotId, savedDeckId, name, JSON.stringify(cardIds), timestamp],
          false,
        );
      } else {
        const update = await this.database.run(
          `UPDATE offline_decks
          SET name = ?, card_ids_json = ?, updated_at = ?
          WHERE slot_id = ? AND deck_id = ?`,
          [name, JSON.stringify(cardIds), timestamp, slotId, deckId],
          false,
        );
        if (update.changes?.changes !== 1) throw new Error('That saved deck could not be found in this local save.');
      }
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      return { deck_id: savedDeckId, name, card_ids: cardIds, updated_at: timestamp };
    });
  }

  async deleteDeck(slotIdValue: string, deckIdValue: string): Promise<void> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const deckId = requiredName(deckIdValue, 'Deck ID', 128);
    const timestamp = this.now();
    await this.withWriteTransaction(async () => {
      const result = await this.database.run(
        'DELETE FROM offline_decks WHERE slot_id = ? AND deck_id = ?',
        [slotId, deckId],
        false,
      );
      if (result.changes?.changes !== 1) {
        throw new Error('That saved deck could not be found in this local save.');
      }
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
    });
  }

  async claimStarterArenaDeck(slotIdValue: string): Promise<OfflineDeck> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const timestamp = this.now();
    return this.withWriteTransaction(async () => {
      const slot = rows<{ id: string }>(
        await this.database.query('SELECT id FROM offline_save_slots WHERE id = ?', [slotId]),
      )[0];
      if (!slot) throw new Error('That local save slot no longer exists.');

      const priorClaim = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, OFFLINE_STARTER_ARENA_DECK_IDEMPOTENCY_KEY],
        ),
      )[0];
      let deckId = this.createId();
      if (priorClaim) {
        if (priorClaim.game !== 'arena-starter-deck') {
          throw new Error('The local starter-deck receipt belongs to a different activity.');
        }
        const receipt = parseStoredRecord(priorClaim.result_json, 'starter deck receipt');
        if (typeof receipt.deckId !== 'string' || !Array.isArray(receipt.cardIds)) {
          throw new Error('The saved local starter-deck receipt is damaged.');
        }
        deckId = requiredName(receipt.deckId, 'Starter deck ID', 128);
        const receiptCardIds = receipt.cardIds;
        if (receiptCardIds.length !== OFFLINE_STARTER_ARENA_CARDS.length
          || !OFFLINE_STARTER_ARENA_CARDS.every((card, index) => receiptCardIds[index] === card.id)) {
          throw new Error('The saved local starter-deck receipt is damaged.');
        }
      }

      const cardIds = OFFLINE_STARTER_ARENA_CARDS.map((card) => card.id);
      for (const card of OFFLINE_STARTER_ARENA_CARDS) {
        const existing = rows<{ quantity: number; data_json: string }>(
          await this.database.query(
            'SELECT quantity, data_json FROM offline_cards WHERE slot_id = ? AND card_id = ?',
            [slotId, card.id],
          ),
        )[0];
        if (!existing) {
          if (priorClaim) {
            throw new Error('A card from the already-claimed starter deck is missing from this save.');
          }
          await this.database.run(
            `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
            VALUES (?, ?, 1, ?, ?)`,
            [
              slotId,
              card.id,
              JSON.stringify({
                category: 'Animal',
                name: card.name,
                species: card.name,
                element: card.element,
                power: card.power,
                rarity: 'common',
                copies: 1,
                description: card.description,
              }),
              timestamp,
            ],
            false,
          );
        } else {
          const data = parseStoredRecord(existing.data_json, 'starter animal');
          if (data.name !== card.name || data.element !== card.element || data.power !== card.power
            || data.category !== 'Animal') {
            throw new Error('A local starter card conflicts with the bundled starter set.');
          }
          if (asNonNegativeInteger(existing.quantity, 'starter card quantity') < 1) {
            if (priorClaim) {
              throw new Error('A card from the already-claimed starter deck is no longer owned.');
            }
            await this.database.run(
              'UPDATE offline_cards SET quantity = 1, updated_at = ? WHERE slot_id = ? AND card_id = ?',
              [timestamp, slotId, card.id],
              false,
            );
          }
        }
      }

      const existingDeck = rows<{
        name: string;
        card_ids_json: string;
        updated_at: string;
      }>(
        await this.database.query(
          'SELECT name, card_ids_json, updated_at FROM offline_decks WHERE slot_id = ? AND deck_id = ?',
          [slotId, deckId],
        ),
      )[0];
      if (existingDeck) {
        const parsedIds = parseStoredStringArray(existingDeck.card_ids_json, 'starter deck card list');
        if (parsedIds.length !== cardIds.length || !cardIds.every((id, index) => id === parsedIds[index])) {
          throw new Error('The saved local starter deck does not match its card receipt.');
        }
        return {
          deck_id: deckId,
          name: existingDeck.name,
          card_ids: parsedIds,
          updated_at: existingDeck.updated_at,
        };
      }

      await this.database.run(
        `INSERT INTO offline_decks(slot_id, deck_id, name, card_ids_json, updated_at)
        VALUES (?, ?, ?, ?, ?)`,
        [slotId, deckId, OFFLINE_STARTER_ARENA_DECK_NAME, JSON.stringify(cardIds), timestamp],
        false,
      );
      if (!priorClaim) {
        await this.database.run(
          `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
          VALUES (?, ?, 'arena-starter-deck', ?, ?, ?)`,
          [
            this.createId(),
            slotId,
            JSON.stringify({ deckId, cardIds }),
            OFFLINE_STARTER_ARENA_DECK_IDEMPOTENCY_KEY,
            timestamp,
          ],
          false,
        );
      }
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      return {
        deck_id: deckId,
        name: OFFLINE_STARTER_ARENA_DECK_NAME,
        card_ids: cardIds,
        updated_at: timestamp,
      };
    });
  }

  async listPets(slotId: string): Promise<OfflinePetCompanion[]> {
    await this.initialize();
    const result = await this.database.query(
      `SELECT pet_id, data_json, updated_at
       FROM offline_pets
       WHERE slot_id = ?
       ORDER BY pet_id`,
      [slotId],
    );
    return rows<{
      pet_id: string;
      data_json: string;
      updated_at: string;
    }>(result).map((row) => ({
      pet_id: requiredName(row.pet_id, 'Pet ID', 128),
      data: parseStoredRecord(row.data_json, 'pet'),
      updated_at: requiredName(row.updated_at, 'Pet update date', 64),
    }));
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
      await this.insertArchive(profileId, slotIds, archive, timestamp);
      await this.setAppState(ACTIVE_PROFILE_KEY, profileId);
      await this.setAppState(ACTIVE_SLOT_KEY, slotIds[0]!);
    });

    const profile = await this.getProfile(profileId);
    if (!profile) throw new Error('The imported local profile could not be read.');
    return profile;
  }

  async importAccountTransfer(input: unknown): Promise<OfflinePlayerProfile> {
    await this.initialize();
    const transfer = await verifyOfflineAccountTransfer(input);
    const existingReceipt = rows<{
      profile_id: string;
      transfer_id: string;
      archive_sha256: string;
    }>(
      await this.database.query(
        `SELECT profile_id, transfer_id, archive_sha256
        FROM offline_transfer_receipts WHERE account_digest = ?`,
        [transfer.accountDigest],
      ),
    )[0];
    if (existingReceipt) {
      if (
        existingReceipt.transfer_id !== transfer.transferId ||
        existingReceipt.archive_sha256 !== transfer.archiveSha256
      ) {
        throw new Error('This online account has already been transferred to this device.');
      }
      const existingProfile = await this.getProfile(existingReceipt.profile_id);
      if (!existingProfile) throw new Error('The previous transfer receipt is incomplete.');
      return existingProfile;
    }

    const profileId = this.createId();
    const slotIds = transfer.archive.slots.map(() => this.createId());
    const timestamp = this.now();
    const resolvedProfileId = await this.withWriteTransaction(async () => {
      const racedReceipt = rows<{
        profile_id: string;
        transfer_id: string;
        archive_sha256: string;
      }>(
        await this.database.query(
          `SELECT profile_id, transfer_id, archive_sha256
          FROM offline_transfer_receipts WHERE account_digest = ?`,
          [transfer.accountDigest],
        ),
      )[0];
      if (racedReceipt) {
        if (
          racedReceipt.transfer_id === transfer.transferId &&
          racedReceipt.archive_sha256 === transfer.archiveSha256
        ) {
          return racedReceipt.profile_id;
        }
        throw new Error('This online account has already been transferred to this device.');
      }

      await this.insertArchive(profileId, slotIds, transfer.archive, timestamp);
      await this.database.run(
        `INSERT INTO offline_transfer_receipts(
          account_digest, transfer_id, archive_sha256, profile_id, imported_at
        ) VALUES (?, ?, ?, ?, ?)`,
        [
          transfer.accountDigest,
          transfer.transferId,
          transfer.archiveSha256,
          profileId,
          timestamp,
        ],
        false,
      );
      await this.setAppState(ACTIVE_PROFILE_KEY, profileId);
      await this.setAppState(ACTIVE_SLOT_KEY, slotIds[0]!);
      return profileId;
    });

    const profile = await this.getProfile(resolvedProfileId);
    if (!profile) throw new Error('The transferred local profile could not be read.');
    return profile;
  }

  private async insertArchive(
    profileId: string,
    slotIds: string[],
    archive: OfflineSaveArchive,
    timestamp: string,
  ): Promise<void> {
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
  }

  async submitCardGrade(request: OfflineCardGradeRequest): Promise<OfflineCardGradeReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const cardId = requiredName(request.cardId, 'Card ID', 128);
    const requestId = requiredName(request.requestId, 'Grading request ID', 96);
    const idempotencyKey = `card-grade:${requestId}`;
    const regradeCopyId = request.regradeCopyId == null
      ? null
      : requiredName(request.regradeCopyId, 'Graded copy ID', 128);
    const expedited = request.expedite === true;
    const coinsSpent = 1_000 + (expedited ? 1_000 : 0);

    return this.withWriteTransaction(async () => {
      const timestamp = this.now();
      const timestampMs = Date.parse(timestamp);
      if (!Number.isFinite(timestampMs)) throw new Error('The local grading clock is unavailable.');
      await this.settleDueOfflineCardGrades(slotId, timestamp);

      const prior = rows<{ game: string; result_json: string }>(
        await this.database.query(
          `SELECT game, result_json FROM offline_game_results
          WHERE slot_id = ? AND idempotency_key = ?`,
          [slotId, idempotencyKey],
        ),
      )[0];
      if (prior) {
        const saved = parseStoredRecord(prior.result_json, 'card grading receipt');
        if (prior.game !== 'offline-card-grade'
          || saved.card_id !== cardId
          || saved.regrade_copy_id !== regradeCopyId
          || saved.expedited !== expedited
          || saved.coins_spent !== coinsSpent
          || typeof saved.copy_id !== 'string') {
          throw new Error('That grading request was already used for a different card action.');
        }
        const copyRow = rows<{
          id: string;
          card_id: string;
          grade: number | null;
          status: string;
          data_json: string;
          updated_at: string;
        }>(
          await this.database.query(
            `SELECT id, card_id, grade, status, data_json, updated_at
            FROM offline_graded_card_copies
            WHERE slot_id = ? AND id = ?`,
            [slotId, saved.copy_id],
          ),
        )[0];
        if (!copyRow) throw new Error('The saved graded copy could not be recovered.');
        return {
          copy: parseOfflineGradedCardCopy(copyRow),
          coinsSpent,
          duplicate: true,
        };
      }

      const card = rows<{ quantity: number }>(
        await this.database.query(
          `SELECT quantity FROM offline_cards
          WHERE slot_id = ? AND card_id = ? AND quantity > 0`,
          [slotId, cardId],
        ),
      )[0];
      if (!card) throw new Error('You no longer own this local card.');

      let existingCopy: {
        id: string;
        grade: number | null;
        status: string;
        data_json: string;
        updated_at: string;
      } | null = null;
      if (regradeCopyId) {
        existingCopy = rows<{
          id: string;
          grade: number | null;
          status: string;
          data_json: string;
          updated_at: string;
        }>(
          await this.database.query(
            `SELECT id, grade, status, data_json, updated_at
            FROM offline_graded_card_copies
            WHERE slot_id = ? AND card_id = ? AND id = ?`,
            [slotId, cardId, regradeCopyId],
          ),
        )[0] ?? null;
        if (!existingCopy) throw new Error('This local graded copy is no longer available.');
        if (existingCopy.status === 'pending') throw new Error('This card copy already has a pending grade.');
        if (existingCopy.status !== 'graded' || existingCopy.grade == null) {
          throw new Error('This card copy does not have a completed grade to regrade.');
        }
        const existingData = parseStoredRecord(existingCopy.data_json, 'graded card copy');
        if (asNonNegativeInteger(existingData.regrade_count ?? 0, 'regrade count') >= 1) {
          throw new Error('This card copy has already used its one regrade.');
        }
      } else {
        const count = rows<{ graded_count: number }>(
          await this.database.query(
            `SELECT COUNT(*) AS graded_count FROM offline_graded_card_copies
            WHERE slot_id = ? AND card_id = ? AND status IN ('pending', 'graded')`,
            [slotId, cardId],
          ),
        )[0];
        if (asNonNegativeInteger(card.quantity, 'card quantity')
          <= asNonNegativeInteger(count?.graded_count ?? 0, 'graded copy count')) {
          throw new Error('There are no ungraded copies of this card left.');
        }
      }

      const currentBalance = await this.getWalletBalance(slotId, 'coins');
      if (currentBalance < coinsSpent) {
        throw new Error(expedited
          ? 'Immediate grading costs 2,000 coins. Your local balance is too low.'
          : 'Card grading costs 1,000 coins. Your local balance is too low.');
      }
      const balanceAfter = currentBalance - coinsSpent;
      const dueAt = new Date(timestampMs + (expedited ? 0 : 24 * 60 * 60 * 1000)).toISOString();
      const copyId = regradeCopyId ?? this.createId();
      let gradeData: Record<string, unknown>;
      if (existingCopy) {
        gradeData = {
          ...parseStoredRecord(existingCopy.data_json, 'graded card copy'),
          result_due_at: dueAt,
          pending_regrade: true,
          previous_grade: existingCopy.grade,
          regrade_count: 1,
          created_at: parseStoredRecord(existingCopy.data_json, 'graded card copy').created_at ?? existingCopy.updated_at,
        };
        await this.database.run(
          `UPDATE offline_graded_card_copies
          SET status = 'pending', data_json = ?, updated_at = ?
          WHERE slot_id = ? AND card_id = ? AND id = ? AND status = 'graded'`,
          [JSON.stringify(gradeData), timestamp, slotId, cardId, copyId],
          false,
        );
      } else {
        gradeData = {
          result_due_at: dueAt,
          pending_regrade: false,
          previous_grade: null,
          regrade_count: 0,
          grade_history: [],
          created_at: timestamp,
        };
        await this.database.run(
          `INSERT INTO offline_graded_card_copies(id, slot_id, card_id, grade, status, data_json, updated_at)
          VALUES (?, ?, ?, NULL, 'pending', ?, ?)`,
          [copyId, slotId, cardId, JSON.stringify(gradeData), timestamp],
          false,
        );
      }
      await this.database.run(
        `INSERT INTO offline_currency_ledger(
          id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
        ) VALUES (?, ?, 'coins', ?, ?, ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          -coinsSpent,
          balanceAfter,
          regradeCopyId ? 'card regrading' : 'card grading',
          `${idempotencyKey}:coins`,
          timestamp,
        ],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
        VALUES (?, 'coins', ?, ?)
        ON CONFLICT(slot_id, currency)
        DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
        [slotId, balanceAfter, timestamp],
        false,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'offline-card-grade', ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          JSON.stringify({
            card_id: cardId,
            copy_id: copyId,
            regrade_copy_id: regradeCopyId,
            expedited,
            coins_spent: coinsSpent,
          }),
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      if (expedited) await this.settleDueOfflineCardGrades(slotId, timestamp);
      const resultRow = rows<{
        id: string;
        card_id: string;
        grade: number | null;
        status: string;
        data_json: string;
        updated_at: string;
      }>(
        await this.database.query(
          `SELECT id, card_id, grade, status, data_json, updated_at
          FROM offline_graded_card_copies
          WHERE slot_id = ? AND id = ?`,
          [slotId, copyId],
        ),
      )[0];
      if (!resultRow) throw new Error('The local grading result could not be saved.');
      return {
        copy: parseOfflineGradedCardCopy(resultRow),
        coinsSpent,
        duplicate: false,
      };
    });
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

  async purchaseOfflinePack(
    requestValue: OfflinePackPurchaseRequest,
  ): Promise<OfflinePackPurchaseReceipt> {
    await this.initialize();
    const slotId = requiredName(requestValue.slotId, 'Save slot ID', 128);
    const requestId = requiredName(requestValue.requestId, 'Pack purchase request ID', MAX_IDEMPOTENCY_KEY_LENGTH);
    const quote = quoteOfflinePackPurchase(requestValue.packKey, requestValue.quantity);
    const game = 'offline-pack-purchase';
    const request = { packKey: quote.packKey, quantity: quote.purchasedQuantity };
    const idempotencyKey = `${game}:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = await this.readCareActionReceipt(slotId, idempotencyKey, game, request);
      if (previous) return { ...previous, duplicate: true } as unknown as OfflinePackPurchaseReceipt;

      const balance = await this.getWalletBalance(slotId, 'coins');
      const nextBalance = balance - quote.coinsSpent;
      if (!Number.isSafeInteger(nextBalance) || nextBalance < 0) {
        throw new Error('There are not enough local coins for that pack order.');
      }

      const timestamp = this.now();
      const inventoryItemId = `crate:${quote.packKey}`;
      const currentInventoryQuantity = rows<{ quantity: number }>(
        await this.database.query(
          'SELECT quantity FROM offline_inventory WHERE slot_id = ? AND item_id = ?',
          [slotId, inventoryItemId],
        ),
      )[0]?.quantity ?? 0;
      const nextInventoryQuantity = asNonNegativeInteger(currentInventoryQuantity, 'pack inventory')
        + quote.receivedQuantity;
      if (!Number.isSafeInteger(nextInventoryQuantity)) {
        throw new Error('That pack order exceeds the local inventory limit.');
      }

      await this.database.run(
        `INSERT INTO offline_currency_ledger(
          id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
        ) VALUES (?, ?, 'coins', ?, ?, 'offline-pack-purchase', ?, ?)`,
        [
          this.createId(),
          slotId,
          -quote.coinsSpent,
          nextBalance,
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
        VALUES (?, 'coins', ?, ?)
        ON CONFLICT(slot_id, currency)
        DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
        [slotId, nextBalance, timestamp],
        false,
      );
      await this.addCareInventory(
        slotId,
        inventoryItemId,
        quote.receivedQuantity,
        { kind: 'pack', pack_key: quote.packKey },
        timestamp,
      );

      const receipt: OfflinePackPurchaseReceipt = {
        ...quote,
        balance: nextBalance,
        inventoryQuantity: nextInventoryQuantity,
        duplicate: false,
      };
      await this.saveCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request,
        receipt as unknown as Record<string, unknown>,
        timestamp,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      return receipt;
    });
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
    let weeklyBoardKey: OfflineWeeklyBoardKey | undefined;
    if (!['win', 'loss', 'draw', 'resigned'].includes(request.outcome)) {
      throw new Error('Game result is invalid.');
    }
    if (request.countsAsMatch === false && game !== 'beastdoku' && game !== 'beast-peggle') {
      throw new Error('Only puzzle and Peggle rewards may skip match statistics.');
    }
    if (request.weeklyBoard) {
      const { game: boardGame, difficulty } = request.weeklyBoard;
      if (request.outcome !== 'win' || boardGame !== game) {
        throw new Error('The weekly board can only be updated by a matching solo-game win.');
      }
      if (boardGame === 'blackjack') {
        if (
          difficulty != null ||
          !Number.isSafeInteger(request.weeklyBoard.scoreDelta) ||
          request.weeklyBoard.scoreDelta !== request.coins ||
          request.weeklyBoard.scoreDelta! < 1
        ) {
          throw new Error('Blackjack weekly scores must match the positive Coins payout.');
        }
        weeklyBoardKey = 'blackjack';
      } else if (boardGame === 'beastdoku') {
        if (
          !['easiest', 'easy', 'normal'].includes(difficulty ?? '') ||
          request.weeklyBoard.scoreDelta != null
        ) {
          throw new Error('The Beastdoku weekly difficulty is invalid.');
        }
        weeklyBoardKey = `beastdoku_${difficulty}` as OfflineWeeklyBoardKey;
      } else {
        if (
          !['chess', 'checkers', 'connect_four'].includes(boardGame) ||
          !['easy', 'normal', 'hard'].includes(difficulty ?? '') ||
          request.weeklyBoard.scoreDelta != null
        ) {
          throw new Error('The weekly board difficulty is invalid.');
        }
        weeklyBoardKey = `${boardGame}_${difficulty}` as OfflineWeeklyBoardKey;
      }
    }
    if (
      !Number.isSafeInteger(request.coins) ||
      request.coins < 0 ||
      !Number.isSafeInteger(request.accountXp) ||
      request.accountXp < 0 ||
      (request.levelUpCoinsPerLevel != null
        && (!Number.isSafeInteger(request.levelUpCoinsPerLevel) || request.levelUpCoinsPerLevel < 0)) ||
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
        let previous: {
          outcome?: string;
          coins?: number;
          accountXp?: number;
          levelUpCoinsPerLevel?: number;
          levelUpCoins?: number;
          countsAsMatch?: boolean;
          balance?: number;
          totalXp?: number;
          level?: number;
          weeklyBoard?: GameRewardRequest['weeklyBoard'];
        };
        try {
          previous = JSON.parse(existing.result_json) as typeof previous;
        } catch {
          throw new Error('The saved game reward receipt is damaged.');
        }
        if (
          existing.game !== game ||
          previous.outcome !== request.outcome ||
          previous.coins !== request.coins ||
          previous.accountXp !== request.accountXp ||
          (previous.levelUpCoinsPerLevel ?? 0) !== (request.levelUpCoinsPerLevel ?? 0) ||
          (previous.countsAsMatch ?? true) !== (request.countsAsMatch ?? true)
        ) {
          throw new Error('That game reward key was already used for a different result.');
        }
        if (JSON.stringify(previous.weeklyBoard ?? null) !== JSON.stringify(request.weeklyBoard ?? null)) {
          if (
            weeklyBoardKey &&
            previous.weeklyBoard == null &&
            request.weeklyBoard &&
            request.outcome === 'win'
          ) {
            await this.recordOfflineWeeklyBoardWinInTransaction(
              request.slotId,
              weeklyBoardKey,
              this.now(),
              request.weeklyBoard.scoreDelta ?? 1,
            );
            previous.weeklyBoard = request.weeklyBoard;
            await this.database.run(
              `UPDATE offline_game_results SET result_json = ?
              WHERE slot_id = ? AND idempotency_key = ?`,
              [JSON.stringify(previous), request.slotId, requestId],
              false,
            );
          } else {
            throw new Error('That game reward key was already used for a different result.');
          }
        }
        return {
          balance: asNonNegativeInteger(previous.balance, 'reward balance'),
          totalXp: asNonNegativeInteger(previous.totalXp, 'reward XP'),
          level: asNonNegativeInteger(previous.level, 'reward level'),
          coins: request.coins,
          accountXp: request.accountXp,
          ...(previous.levelUpCoins != null
            ? { levelUpCoins: asNonNegativeInteger(previous.levelUpCoins, 'level-up Coins') }
            : {}),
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
      const levelUpCoins = (request.levelUpCoinsPerLevel ?? 0) * Math.max(0, nextLevel - slot.level);
      if (!Number.isSafeInteger(levelUpCoins)) throw new Error('The level-up reward exceeds the local coin limit.');
      const currentBalance = await this.getWalletBalance(request.slotId, 'coins');
      const nextBalance = currentBalance + request.coins + levelUpCoins;
      if (!Number.isSafeInteger(nextBalance)) throw new Error('The game reward exceeds the local coin limit.');
      const timestamp = this.now();

      if (request.coins + levelUpCoins > 0) {
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, ?, ?, ?)`,
          [
            this.createId(),
            request.slotId,
            request.coins + levelUpCoins,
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

      const countsAsMatch = request.countsAsMatch !== false;
      const wins = asNonNegativeInteger(slot.wins, 'win count')
        + Number(countsAsMatch && request.outcome === 'win');
      const losses = asNonNegativeInteger(slot.losses, 'loss count')
        + Number(countsAsMatch && request.outcome === 'loss');
      const matchesPlayed = asNonNegativeInteger(slot.matches_played, 'match count')
        + Number(countsAsMatch);
      await this.database.run(
        `UPDATE offline_save_slots
        SET total_xp = ?, level = ?, wins = ?, losses = ?, matches_played = ?, updated_at = ?
        WHERE id = ?`,
        [nextXp, nextLevel, wins, losses, matchesPlayed, timestamp, request.slotId],
        false,
      );
      if (weeklyBoardKey) {
        await this.recordOfflineWeeklyBoardWinInTransaction(
          request.slotId,
          weeklyBoardKey,
          timestamp,
          request.weeklyBoard?.scoreDelta ?? 1,
        );
      }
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
            weeklyBoard: request.weeklyBoard ?? null,
            ...(request.levelUpCoinsPerLevel != null
              ? { levelUpCoinsPerLevel: request.levelUpCoinsPerLevel, levelUpCoins }
              : {}),
            ...(request.countsAsMatch === false ? { countsAsMatch: false } : {}),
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
        ...(request.levelUpCoinsPerLevel != null ? { levelUpCoins } : {}),
        duplicate: false,
      };
    });
  }

  async awardMinigameReward(
    request: OfflineMinigameRewardRequest,
  ): Promise<OfflineMinigameRewardReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const game = requiredName(request.game, 'Minigame', 80);
    const requestId = requiredName(request.requestId, 'Minigame reward request ID', 100);
    const idempotencyKey = `minigame:${game}:${requestId}`;
    const resultGame = `minigame:${game}`;
    if (!Number.isSafeInteger(request.coins) || request.coins < 0
      || !Number.isSafeInteger(request.accountXp) || request.accountXp < 0) {
      throw new Error('Minigame rewards must be non-negative safe integers.');
    }
    const baseCoins = request.coins;
    const accountXp = request.accountXp;

    return this.withWriteTransaction(async () => {
      const existing = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (existing) {
        const previous = parseStoredRecord(existing.result_json, 'minigame reward receipt');
        if (
          existing.game !== resultGame
          || previous.baseCoins !== baseCoins
          || previous.accountXp !== accountXp
        ) {
          throw new Error('That local minigame reward key was already used for a different result.');
        }
        return {
          balance: asNonNegativeInteger(previous.balance, 'minigame reward balance'),
          totalXp: asNonNegativeInteger(previous.totalXp, 'minigame total XP'),
          level: asNonNegativeInteger(previous.level, 'minigame account level'),
          coins: asNonNegativeInteger(previous.coins, 'minigame credited Coins'),
          accountXp,
          levelUpCoins: asNonNegativeInteger(previous.levelUpCoins, 'minigame level-up Coins'),
          duplicate: true,
        };
      }

      const slot = rows<{ total_xp: number }>(
        await this.database.query(
          'SELECT total_xp FROM offline_save_slots WHERE id = ?',
          [slotId],
        ),
      )[0];
      if (!slot) throw new Error('That local save slot no longer exists.');
      const currentXp = asNonNegativeInteger(slot.total_xp, 'account XP total');
      const currentLevel = accountLevelForXp(currentXp);
      const totalXp = currentXp + accountXp;
      if (!Number.isSafeInteger(totalXp)) throw new Error('The minigame reward exceeds the local XP limit.');
      const level = accountLevelForXp(totalXp);
      const levelUpCoins = Math.max(0, level - currentLevel) * 100;
      const coins = baseCoins + levelUpCoins;
      if (!Number.isSafeInteger(coins)) throw new Error('The minigame reward exceeds the local coin limit.');
      const balance = await this.getWalletBalance(slotId, 'coins') + coins;
      if (!Number.isSafeInteger(balance)) throw new Error('The minigame reward exceeds the local wallet limit.');
      const timestamp = this.now();

      if (coins > 0) {
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, ?, ?, ?)`,
          [
            this.createId(),
            slotId,
            coins,
            balance,
            `${game} answer reward`,
            `${idempotencyKey}:coins`,
            timestamp,
          ],
          false,
        );
        await this.database.run(
          `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
          VALUES (?, 'coins', ?, ?)
          ON CONFLICT(slot_id, currency)
          DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
          [slotId, balance, timestamp],
          false,
        );
      }
      await this.database.run(
        'UPDATE offline_save_slots SET total_xp = ?, level = ?, updated_at = ? WHERE id = ?',
        [totalXp, level, timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          resultGame,
          JSON.stringify({ baseCoins, coins, accountXp, levelUpCoins, balance, totalXp, level }),
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      return {
        balance,
        totalXp,
        level,
        coins,
        accountXp,
        levelUpCoins,
        duplicate: false,
      };
    });
  }

  async claimOfflineRoomRaidReward(
    request: OfflineRoomRaidClaimRequest,
  ): Promise<OfflineRoomRaidClaimReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const raidRunId = requiredName(request.raidRunId, 'Local raid ID', 100);
    const petId = requiredName(request.petId, 'Raid pet ID', 128);
    const reward = request.rewards;
    const rewardAmounts = [
      reward.coins,
      reward.accountXp,
      reward.petXp,
      reward.fusionCells,
      reward.petPills,
      reward.bonusPercent,
    ];
    if (rewardAmounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)) {
      throw new Error('Raid rewards must be non-negative safe integers.');
    }
    if (!Array.isArray(reward.cosmetics)) throw new Error('Raid cosmetics are invalid.');
    const cosmetics: OfflineRoomRaidCosmetic[] = reward.cosmetics.map((cosmetic) => ({
      key: requiredName(cosmetic.key, 'Raid cosmetic key', 64),
      kind: requiredName(cosmetic.kind, 'Raid cosmetic type', 32),
      name: requiredName(cosmetic.name, 'Raid cosmetic name', 120),
    }));
    if (new Set(cosmetics.map(({ key, kind }) => `${kind}:${key}`)).size !== cosmetics.length) {
      throw new Error('Raid cosmetics must be distinct.');
    }
    const idempotencyKey = `offline-room-raid:${raidRunId}`;
    const rewardSignature = JSON.stringify({
      petId,
      coins: reward.coins,
      accountXp: reward.accountXp,
      petXp: reward.petXp,
      fusionCells: reward.fusionCells,
      petPills: reward.petPills,
      bonusPercent: reward.bonusPercent,
      cosmetics,
    });

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        const saved = parseStoredRecord(previous.result_json, 'local raid reward receipt');
        const savedPet = parseOfflinePetCompanion(saved.pet);
        if (previous.game !== 'offline-room-raid'
          || saved.rewardSignature !== rewardSignature
          || !savedPet
          || savedPet.pet_id !== petId
          || !Array.isArray(saved.cosmetics)) {
          throw new Error('That local raid reward key was already used for a different or damaged result.');
        }
        return {
          pet: savedPet,
          balance: asNonNegativeInteger(saved.balance, 'raid reward balance'),
          totalXp: asNonNegativeInteger(saved.totalXp, 'raid account XP'),
          accountLevel: asNonNegativeInteger(saved.accountLevel, 'raid account level'),
          coins: asNonNegativeInteger(saved.coins, 'raid Coins'),
          accountXp: asNonNegativeInteger(saved.accountXp, 'raid account XP reward'),
          petXp: asNonNegativeInteger(saved.petXp, 'raid pet XP'),
          fusionCells: asNonNegativeInteger(saved.fusionCells, 'raid Fusion Cells'),
          petPills: asNonNegativeInteger(saved.petPills, 'raid Pet Pills'),
          levelUpCoins: asNonNegativeInteger(saved.levelUpCoins, 'raid level-up Coins'),
          bonusPercent: asNonNegativeInteger(saved.bonusPercent, 'raid reward bonus'),
          cosmetics: saved.cosmetics.map((value) => {
            if (!value || typeof value !== 'object' || Array.isArray(value)) {
              throw new Error('The saved raid cosmetic receipt is damaged.');
            }
            const cosmetic = value as Record<string, unknown>;
            return {
              key: requiredName(String(cosmetic.key ?? ''), 'Raid cosmetic key', 64),
              kind: requiredName(String(cosmetic.kind ?? ''), 'Raid cosmetic type', 32),
              name: requiredName(String(cosmetic.name ?? ''), 'Raid cosmetic name', 120),
            };
          }),
          duplicate: true,
        };
      }

      const petRow = rows<{ data_json: string; updated_at: string }>(
        await this.database.query(
          'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
          [slotId, petId],
        ),
      )[0];
      if (!petRow) throw new Error('That local companion is not available to receive raid XP.');
      const currentPet = parseStoredRecord(petRow.data_json, 'raid companion');
      const timestamp = this.now();
      const careTick = resolveOfflinePetCareTick(
        currentPet,
        requiredName(petRow.updated_at, 'Pet update date', 64),
        timestamp,
      );
      const currentPetXp = asNonNegativeInteger(careTick.petData.xp ?? 0, 'pet XP');
      const petXp = reward.petXp;
      const nextPetXp = currentPetXp + petXp;
      if (!Number.isSafeInteger(nextPetXp)) throw new Error('Raid pet XP exceeds the local save limit.');
      const pet: OfflinePetCompanion = {
        pet_id: petId,
        data: { ...careTick.petData, xp: nextPetXp },
        updated_at: timestamp,
      };

      const saveRow = rows<{ total_xp: number }>(
        await this.database.query(
          'SELECT total_xp FROM offline_save_slots WHERE id = ?',
          [slotId],
        ),
      )[0];
      if (!saveRow) throw new Error('That local save slot no longer exists.');
      const currentTotalXp = asNonNegativeInteger(saveRow.total_xp, 'account XP total');
      const totalXp = currentTotalXp + reward.accountXp;
      if (!Number.isSafeInteger(totalXp)) throw new Error('Raid account XP exceeds the local save limit.');
      const currentLevel = accountLevelForXp(currentTotalXp);
      const accountLevel = accountLevelForXp(totalXp);
      const levelUpCoins = Math.max(0, accountLevel - currentLevel) * 100;
      const coins = reward.coins + levelUpCoins;
      if (!Number.isSafeInteger(coins)) throw new Error('Raid Coins exceed the local save limit.');
      const balance = await this.getWalletBalance(slotId, 'coins') + coins;
      if (!Number.isSafeInteger(balance)) throw new Error('Raid wallet balance exceeds the local save limit.');

      const petUpdate = await this.database.run(
        `UPDATE offline_pets SET data_json = ?, updated_at = ?
        WHERE slot_id = ? AND pet_id = ?`,
        [JSON.stringify(pet.data), timestamp, slotId, petId],
        false,
      );
      if (petUpdate.changes?.changes !== 1) {
        throw new Error('The raid companion changed before its reward could be saved.');
      }
      if (coins > 0) {
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, 'Offline room raid reward', ?, ?)`,
          [this.createId(), slotId, coins, balance, `${idempotencyKey}:coins`, timestamp],
          false,
        );
        await this.database.run(
          `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
          VALUES (?, 'coins', ?, ?)
          ON CONFLICT(slot_id, currency)
          DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
          [slotId, balance, timestamp],
          false,
        );
      }

      const addInventory = async (itemId: string, quantity: number, data: Record<string, unknown> = {}) => {
        if (quantity <= 0) return;
        const item = rows<{ quantity: number; data_json: string }>(
          await this.database.query(
            'SELECT quantity, data_json FROM offline_inventory WHERE slot_id = ? AND item_id = ?',
            [slotId, itemId],
          ),
        )[0];
        const nextQuantity = asNonNegativeInteger(item?.quantity ?? 0, `${itemId} inventory`) + quantity;
        if (!Number.isSafeInteger(nextQuantity)) throw new Error(`${itemId} inventory exceeds the local save limit.`);
        const existingData = item ? parseStoredRecord(item.data_json, `${itemId} inventory`) : {};
        await this.database.run(
          `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(slot_id, item_id)
          DO UPDATE SET quantity = excluded.quantity, data_json = excluded.data_json, updated_at = excluded.updated_at`,
          [slotId, itemId, nextQuantity, JSON.stringify({ ...existingData, ...data }), timestamp],
          false,
        );
      };
      await addInventory('fusion_cells', reward.fusionCells);
      await addInventory('pet_pills', reward.petPills);
      for (const cosmetic of cosmetics) {
        await addInventory(`cosmetic:${cosmetic.kind}:${cosmetic.key}`, 1, {
          kind: cosmetic.kind,
          key: cosmetic.key,
          name: cosmetic.name,
          source: 'offline_room_raid',
          raidRunId,
        });
      }
      await this.database.run(
        'UPDATE offline_save_slots SET total_xp = ?, level = ?, updated_at = ? WHERE id = ?',
        [totalXp, accountLevel, timestamp, slotId],
        false,
      );

      const receipt: Omit<OfflineRoomRaidClaimReceipt, 'duplicate'> = {
        pet,
        balance,
        totalXp,
        accountLevel,
        coins,
        accountXp: reward.accountXp,
        petXp,
        fusionCells: reward.fusionCells,
        petPills: reward.petPills,
        levelUpCoins,
        bonusPercent: reward.bonusPercent,
        cosmetics,
      };
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'offline-room-raid', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify({ ...receipt, rewardSignature }), idempotencyKey, timestamp],
        false,
      );
      return { ...receipt, duplicate: false };
    });
  }

  async claimOfflineWeeklyLeaderboardReward(
    request: OfflineWeeklyLeaderboardClaimRequest,
  ): Promise<OfflineWeeklyLeaderboardClaimReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    if (!['animalquiz', 'blackjack', 'beastdoku', 'chess', 'checkers', 'connect_four'].includes(request.game)) {
      throw new Error('That local leaderboard reward is not supported.');
    }
    let boardKey: OfflineWeeklyBoardKey = 'animalquiz';
    if (request.game === 'animalquiz') {
      if (request.difficulty != null) throw new Error('The Animal Art Quiz board has no difficulty tier.');
    } else if (request.game === 'blackjack') {
      if (request.difficulty != null) throw new Error('The Blackjack board has no difficulty tier.');
      boardKey = 'blackjack';
    } else if (request.game === 'beastdoku') {
      if (!['easiest', 'easy', 'normal'].includes(request.difficulty ?? '')) {
        throw new Error('Choose a Beastdoku difficulty leaderboard.');
      }
      boardKey = `beastdoku_${request.difficulty}` as OfflineWeeklyBoardKey;
    } else {
      if (!['easy', 'normal', 'hard'].includes(request.difficulty ?? '')) {
        throw new Error('Choose a valid difficulty leaderboard.');
      }
      boardKey = `${request.game}_${request.difficulty}` as OfflineWeeklyBoardKey;
    }
    const weekStart = requiredName(request.weekStart, 'Leaderboard week', 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)
      || offlineEasternWeekStart(new Date(`${weekStart}T12:00:00Z`)) !== weekStart) {
      throw new Error('The saved leaderboard week is not a valid Eastern Monday.');
    }
    if (!Number.isSafeInteger(request.position) || request.position < 1 || request.position > 101
      || !Number.isSafeInteger(request.score) || request.score < 1
      || request.score > (request.game === 'animalquiz' ? OFFLINE_QUIZ_BOARD_MAX_SCORE : OFFLINE_WEEKLY_BOARD_MAX_SCORE)) {
      throw new Error('The saved weekly leaderboard result is invalid.');
    }
    const reward = offlineWeeklyGameBoardReward(request.position, request.score, boardKey);
    if (!reward) throw new Error('This weekly leaderboard result has no reward.');
    const idempotencyKey = request.game === 'animalquiz'
      ? `offline-weekly-leaderboard:${request.game}:${weekStart}`
      : request.game === 'blackjack'
        ? `offline-weekly-leaderboard:blackjack:${weekStart}`
      : `offline-weekly-leaderboard:${request.game}:${request.difficulty}:${weekStart}`;
    const rewardSignature = JSON.stringify({
      game: request.game,
      ...(request.difficulty ? { difficulty: request.difficulty } : {}),
      weekStart,
      position: request.position,
      score: request.score,
      ...reward,
    });

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          `SELECT game, result_json FROM offline_game_results
          WHERE slot_id = ? AND idempotency_key = ?`,
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        const saved = parseStoredRecord(previous.result_json, 'weekly leaderboard reward receipt');
        if (previous.game !== 'offline-weekly-leaderboard' || saved.rewardSignature !== rewardSignature
          || !Array.isArray(saved.mythicCards)) {
          throw new Error('That weekly reward key was already used for a different or damaged result.');
        }
        return {
          game: request.game,
          ...(request.difficulty ? { difficulty: request.difficulty } : {}),
          weekStart,
          position: asNonNegativeInteger(saved.position, 'leaderboard position'),
          score: asNonNegativeInteger(saved.score, 'leaderboard score'),
          coins: asNonNegativeInteger(saved.coins, 'weekly Coins'),
          balance: asNonNegativeInteger(saved.balance, 'weekly reward balance'),
          mythicCards: saved.mythicCards.map((card) => {
            const parsed = parseOfflineCollectionCard(card);
            if (!parsed) throw new Error('The saved Mythic reward card is damaged.');
            return parsed;
          }),
          blessedCrates: asNonNegativeInteger(saved.blessedCrates, 'Blessed Crates'),
          unownedCard: parseOfflineCollectionCard(saved.unownedCard),
          duplicate: true,
        };
      }

      let gameBoardForClaim: OfflineQuizWeeklyBoard | null = null;
      let gameBoardFeatureKey: string | null = null;
      if (request.game !== 'animalquiz') {
        gameBoardFeatureKey = `offline-weekly-board:${boardKey}`;
        const boardRow = rows<{ state_json: string }>(
          await this.database.query(
            `SELECT state_json FROM offline_game_state
            WHERE slot_id = ? AND feature_key = ?`,
            [slotId, gameBoardFeatureKey],
          ),
        )[0];
        if (!boardRow) throw new Error('That weekly game result is not saved in this local profile.');
        try {
          const parsed: unknown = JSON.parse(boardRow.state_json);
          if (!isOfflineQuizWeeklyBoard(parsed) || parsed.boardKey !== boardKey) throw new Error();
          gameBoardForClaim = parsed;
        } catch {
          throw new Error('The local weekly game leaderboard save is damaged.');
        }
        const historyEntry = gameBoardForClaim.history.find((entry) => entry.weekStart === weekStart);
        const currentTime = new Date(this.now());
        const easternHour = Number(new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          hour: '2-digit',
          hourCycle: 'h23',
        }).format(currentTime));
        if (
          !historyEntry ||
          historyEntry.claimed ||
          historyEntry.position !== request.position ||
          historyEntry.score !== request.score ||
          offlineEasternWeekStart(currentTime) === weekStart ||
          easternHour < 1
        ) {
          throw new Error('That weekly game reward is not available to claim.');
        }
      }

      const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
      const cardRows = rows<{ card_id: string; quantity: number; data_json: string }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json FROM offline_cards
          WHERE slot_id = ? AND quantity > 0`,
          [slotId],
        ),
      );
      const ownedBySource = new Map<string, { cardId: string; quantity: number; card: Record<string, unknown> }>();
      for (const row of cardRows) {
        const card = parseStoredRecord(row.data_json, 'collection card');
        if (String(card.category ?? '').toLowerCase() !== 'animal') continue;
        const sourceId = typeof card.source_catalog_id === 'string'
          ? card.source_catalog_id
          : typeof card.discovery_identity === 'string' && card.discovery_identity.startsWith('animal:')
            ? card.discovery_identity.slice('animal:'.length)
            : row.card_id;
        const previousOwned = ownedBySource.get(sourceId);
        const quantity = asNonNegativeInteger(row.quantity, 'card quantity');
        if (!previousOwned || (previousOwned.quantity >= 99 && quantity < 99)) {
          ownedBySource.set(sourceId, { cardId: row.card_id, quantity, card });
        }
      }

      const timestamp = this.now();
      const balanceBefore = await this.getWalletBalance(slotId, 'coins');
      const balance = balanceBefore + reward.coins;
      if (!Number.isSafeInteger(balance)) throw new Error('Weekly reward Coins exceed the local save limit.');
      const mythicCards: OfflineCollectionCard[] = [];
      let unownedCard: OfflineCollectionCard | null = null;

      const choose = <T,>(values: T[], label: string): T => {
        if (!values.length) throw new Error(`No eligible ${label} are available for this weekly reward.`);
        const index = this.randomInt(values.length);
        if (!Number.isSafeInteger(index) || index < 0 || index >= values.length) {
          throw new Error('The local weekly reward roll is invalid.');
        }
        return values[index]!;
      };
      const addCatalogCard = async (animal: (typeof OFFLINE_ANIMAL_CATALOG)[number]) => {
        const existing = ownedBySource.get(animal.id);
        if (existing && existing.quantity >= 99) throw new Error('The selected reward card reached its copy limit.');
        const cardId = existing?.cardId ?? this.createId();
        const quantity = (existing?.quantity ?? 0) + 1;
        const cardData = existing?.card ?? {
          id: cardId,
          name: animal.name,
          shared_name: animal.name,
          category: 'Animal',
          element: animal.element,
          power: animal.power,
          rarity: animal.rarity,
          species: animal.species,
          art_seed: animal.art_seed,
          source_catalog_id: animal.id,
          discovery_identity: `animal:${animal.id}`,
          description: `A ${animal.rarity} ${animal.name} awarded for a local weekly leaderboard result.`,
        };
        const savedCard: OfflineCollectionCard = {
          card_id: cardId,
          quantity,
          card: cardData,
          updated_at: timestamp,
        };
        if (existing) {
          const updated = await this.database.run(
            `UPDATE offline_cards SET quantity = ?, updated_at = ?
            WHERE slot_id = ? AND card_id = ? AND quantity = ?`,
            [quantity, timestamp, slotId, cardId, existing.quantity],
            false,
          );
          if (updated.changes?.changes !== 1) {
            throw new Error('The collection changed before the weekly card reward could be saved.');
          }
        } else {
          await this.database.run(
            `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
            VALUES (?, ?, ?, ?, ?)`,
            [slotId, cardId, quantity, JSON.stringify(cardData), timestamp],
            false,
          );
        }
        ownedBySource.set(animal.id, { cardId, quantity, card: cardData });
        const petRow = rows<{ pet_id: string }>(
          await this.database.query(
            'SELECT pet_id FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
            [slotId, cardId],
          ),
        )[0];
        if (!petRow) {
          await this.database.run(
            `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
            VALUES (?, ?, ?, ?)`,
            [slotId, cardId, JSON.stringify({
              level: 1,
              xp: 0,
              hunger: 100,
              last_tick: timestamp,
              hunger_updated_at: timestamp,
            }), timestamp],
            false,
          );
        }
        return savedCard;
      };

      const mythicPool = OFFLINE_ANIMAL_CATALOG.filter((animal) => animal.rarity.toLowerCase() === 'mythical');
      for (let index = 0; index < reward.mythics; index += 1) {
        const eligible = mythicPool.filter((animal) => (ownedBySource.get(animal.id)?.quantity ?? 0) < 99);
        mythicCards.push(await addCatalogCard(choose(eligible, 'Mythical animals')));
      }
      if (reward.unownedCards > 0) {
        const eligible = OFFLINE_ANIMAL_CATALOG.filter((animal) => !ownedBySource.has(animal.id));
        unownedCard = await addCatalogCard(choose(eligible, 'unowned standard animals'));
      }

      await this.database.run(
        `INSERT INTO offline_currency_ledger(
          id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
        ) VALUES (?, ?, 'coins', ?, ?, 'Offline weekly leaderboard reward', ?, ?)`,
        [this.createId(), slotId, reward.coins, balance, `${idempotencyKey}:coins`, timestamp],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
        VALUES (?, 'coins', ?, ?)
        ON CONFLICT(slot_id, currency)
        DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
        [slotId, balance, timestamp],
        false,
      );
      if (reward.blessedCrates > 0) {
        const itemId = 'blessed_crates';
        const existing = rows<{ quantity: number; data_json: string }>(
          await this.database.query(
            'SELECT quantity, data_json FROM offline_inventory WHERE slot_id = ? AND item_id = ?',
            [slotId, itemId],
          ),
        )[0];
        const nextQuantity = asNonNegativeInteger(existing?.quantity ?? 0, 'Blessed Crate balance') + reward.blessedCrates;
        if (!Number.isSafeInteger(nextQuantity)) throw new Error('Blessed Crate balance exceeds the local save limit.');
        const metadata = existing ? parseStoredRecord(existing.data_json, 'Blessed Crate inventory') : {};
        await this.database.run(
          `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(slot_id, item_id)
          DO UPDATE SET quantity = excluded.quantity, data_json = excluded.data_json, updated_at = excluded.updated_at`,
          [slotId, itemId, nextQuantity, JSON.stringify({
            ...metadata,
            name: 'Blessed Crates',
            kind: 'crate',
            source: 'animalquiz_weekly',
          }), timestamp],
          false,
        );
      }
      const receipt: Omit<OfflineWeeklyLeaderboardClaimReceipt, 'duplicate'> = {
        game: request.game,
        ...(request.difficulty ? { difficulty: request.difficulty } : {}),
        weekStart,
        position: request.position,
        score: request.score,
        coins: reward.coins,
        balance,
        mythicCards,
        blessedCrates: reward.blessedCrates,
        unownedCard,
      };
      if (gameBoardForClaim && gameBoardFeatureKey) {
        const claimedBoard = markOfflineQuizBoardRewardClaimed(
          gameBoardForClaim,
          weekStart,
          receipt as unknown as Record<string, unknown>,
        );
        await this.saveGameStateInTransaction(
          slotId,
          gameBoardFeatureKey,
          1,
          claimedBoard,
          'automatic',
          timestamp,
        );
      }
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'offline-weekly-leaderboard', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify({ ...receipt, rewardSignature }), idempotencyKey, timestamp],
        false,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      return { ...receipt, duplicate: false };
    });
  }

  async prepareOfflineBeastPeggleCardTarget(
    slotIdValue: string,
    levelIdValue: string,
  ): Promise<OfflineBeastPeggleCardTarget | null> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const levelId = requiredName(levelIdValue, 'Peggle level ID', 128);
    const idempotencyKey = `offline-beast-peggle:${levelId}:card-target`;
    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        const saved = parseStoredRecord(previous.result_json, 'Peggle card-target receipt');
        if (previous.game !== 'beast-peggle-card-target') {
          throw new Error('That Peggle card-target key was used for a different game result.');
        }
        if (saved.target == null) return null;
        if (!saved.target || typeof saved.target !== 'object' || Array.isArray(saved.target)) {
          throw new Error('The saved Peggle card target is damaged.');
        }
        const target = saved.target as Record<string, unknown>;
        return {
          catalogCardId: requiredName(String(target.catalogCardId ?? ''), 'Catalog card ID', 128),
          name: requiredName(String(target.name ?? ''), 'Card name', 120),
          rarity: requiredName(String(target.rarity ?? ''), 'Card rarity', 40),
          element: requiredName(String(target.element ?? ''), 'Card element', 40),
        };
      }

      const roll = this.randomInt(20);
      if (!Number.isSafeInteger(roll) || roll < 0 || roll >= 20) {
        throw new Error('The local Peggle card-target roll is invalid.');
      }
      const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
      const target: OfflineBeastPeggleCardTarget | null = roll !== 0
        ? null
        : await (async () => {
            const ownedRows = rows<{ card_id: string; quantity: number; data_json: string }>(
              await this.database.query(
                'SELECT card_id, quantity, data_json FROM offline_cards WHERE slot_id = ? AND quantity > 0',
                [slotId],
              ),
            );
            const gradedRows = rows<{ card_id: string }>(
              await this.database.query(
                `SELECT DISTINCT graded.card_id
                FROM offline_graded_card_copies graded
                JOIN offline_cards cards ON cards.slot_id = graded.slot_id AND cards.card_id = graded.card_id
                WHERE graded.slot_id = ? AND graded.status IN ('pending', 'graded')`,
                [slotId],
              ),
            );
            const gradedCardIds = new Set(gradedRows.map((row) => requiredName(row.card_id, 'Graded card ID', 128)));
            const ownedBySource = new Map<string, { quantity: number; graded: boolean }>();
            for (const row of ownedRows) {
              const data = parseStoredRecord(row.data_json, 'collection card');
              if (String(data.category ?? '').toLowerCase() !== 'animal') continue;
              const sourceId = typeof data.source_catalog_id === 'string'
                ? data.source_catalog_id
                : typeof data.discovery_identity === 'string' && data.discovery_identity.startsWith('animal:')
                  ? data.discovery_identity.slice('animal:'.length)
                  : '';
              if (!sourceId) continue;
              ownedBySource.set(sourceId, {
                quantity: asNonNegativeInteger(row.quantity, 'card quantity'),
                graded: gradedCardIds.has(row.card_id),
              });
            }
            const eligible = OFFLINE_ANIMAL_CATALOG.filter((animal) => {
              const owned = ownedBySource.get(animal.id);
              return !owned || (owned.quantity < 99 && !owned.graded);
            });
            if (!eligible.length) return null;
            const index = this.randomInt(eligible.length);
            if (!Number.isSafeInteger(index) || index < 0 || index >= eligible.length) {
              throw new Error('The local Peggle card-target selection is invalid.');
            }
            const animal = eligible[index]!;
            return {
              catalogCardId: animal.id,
              name: animal.name,
              rarity: animal.rarity,
              element: animal.element,
            };
          })();
      const timestamp = this.now();
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'beast-peggle-card-target', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify({ target }), idempotencyKey, timestamp],
        false,
      );
      return target;
    });
  }

  async prepareOfflineBeastPeggleRainbowReward(
    slotIdValue: string,
    levelIdValue: string,
  ): Promise<OfflineBeastPeggleRainbowReward> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const levelId = requiredName(levelIdValue, 'Peggle level ID', 128);
    const idempotencyKey = `offline-beast-peggle:${levelId}:rainbow-roll`;
    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        const saved = parseStoredRecord(previous.result_json, 'Peggle Rainbow reward');
        if (previous.game !== 'beast-peggle-rainbow-roll'
          || !['coins', 'card'].includes(String(saved.kind))
          || !Number.isSafeInteger(saved.coins) || Number(saved.coins) < 0) {
          throw new Error('The saved Peggle Rainbow reward is damaged.');
        }
        return {
          kind: saved.kind as OfflineBeastPeggleRainbowReward['kind'],
          name: requiredName(String(saved.name ?? ''), 'Rainbow reward name', 120),
          coins: Number(saved.coins),
          catalogCardId: saved.catalogCardId == null
            ? null
            : requiredName(String(saved.catalogCardId), 'Catalog card ID', 128),
        };
      }

      const savedStateRow = rows<{ state_json: string }>(
        await this.database.query(
          `SELECT state_json FROM offline_game_state
          WHERE slot_id = ? AND feature_key = 'offline-beast-peggle'`,
          [slotId],
        ),
      )[0];
      if (!savedStateRow) throw new Error('The saved Peggle level is unavailable for its Rainbow reward.');
      const savedState = parseStoredRecord(savedStateRow.state_json, 'Peggle game state');
      const savedLevel = savedState.level && typeof savedState.level === 'object' && !Array.isArray(savedState.level)
        ? savedState.level as Record<string, unknown>
        : null;
      if (savedLevel?.id !== levelId || !Array.isArray(savedLevel.pegs)
        || !savedLevel.pegs.some((peg) => peg && typeof peg === 'object' && !Array.isArray(peg)
          && (peg as Record<string, unknown>).kind === 'rainbow'
          && (peg as Record<string, unknown>).cleared === true)) {
        throw new Error('A Rainbow Peggle peg must be cleared before its reward is rolled.');
      }

      const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
      const ownedRows = rows<{ data_json: string }>(
        await this.database.query(
          'SELECT data_json FROM offline_cards WHERE slot_id = ? AND quantity > 0',
          [slotId],
        ),
      );
      const ownedSources = new Set<string>();
      for (const row of ownedRows) {
        const data = parseStoredRecord(row.data_json, 'collection card');
        if (String(data.category ?? '').toLowerCase() !== 'animal') continue;
        if (typeof data.source_catalog_id === 'string') ownedSources.add(data.source_catalog_id);
        else if (typeof data.discovery_identity === 'string' && data.discovery_identity.startsWith('animal:')) {
          ownedSources.add(data.discovery_identity.slice('animal:'.length));
        }
      }
      const unowned = OFFLINE_ANIMAL_CATALOG.filter((animal) => !ownedSources.has(animal.id));
      let reward: OfflineBeastPeggleRainbowReward = {
        kind: 'coins',
        name: '1,000 coins',
        coins: 1_000,
        catalogCardId: null,
      };
      if (unowned.length) {
        const kindRoll = this.randomInt(2);
        if (!Number.isSafeInteger(kindRoll) || kindRoll < 0 || kindRoll > 1) {
          throw new Error('The local Rainbow reward roll is invalid.');
        }
        if (kindRoll === 1) {
          const cardIndex = this.randomInt(unowned.length);
          if (!Number.isSafeInteger(cardIndex) || cardIndex < 0 || cardIndex >= unowned.length) {
            throw new Error('The local Rainbow card selection is invalid.');
          }
          const animal = unowned[cardIndex]!;
          reward = {
            kind: 'card',
            name: animal.name,
            coins: 0,
            catalogCardId: animal.id,
          };
        }
      }
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'beast-peggle-rainbow-roll', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify(reward), idempotencyKey, this.now()],
        false,
      );
      return reward;
    });
  }

  async awardOfflineBeastPeggleCard(
    slotIdValue: string,
    levelIdValue: string,
    catalogCardIdValue: string,
    source: 'target' | 'rainbow' = 'target',
  ): Promise<OfflineBeastPeggleCardRewardReceipt> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const levelId = requiredName(levelIdValue, 'Peggle level ID', 128);
    const catalogCardId = requiredName(catalogCardIdValue, 'Catalog card ID', 128);
    const idempotencyKey = `offline-beast-peggle:${levelId}:${source}-card-award`;
    const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
    const animal = OFFLINE_ANIMAL_CATALOG.find((entry) => entry.id === catalogCardId);
    if (!animal) throw new Error('That Peggle card target is not in the bundled animal catalog.');

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        const saved = parseStoredRecord(previous.result_json, 'Peggle card reward receipt');
        if (previous.game !== 'beast-peggle-card-award' || saved.catalogCardId !== catalogCardId) {
          throw new Error('That Peggle card reward key was used for a different result.');
        }
        return { card: parseOfflineCollectionCard(saved.card), duplicate: true };
      }

      const savedStateRow = rows<{ state_json: string }>(
        await this.database.query(
          `SELECT state_json FROM offline_game_state
          WHERE slot_id = ? AND feature_key = 'offline-beast-peggle'`,
          [slotId],
        ),
      )[0];
      if (!savedStateRow) throw new Error('The saved Peggle level is unavailable for its card reward.');
      const savedState = parseStoredRecord(savedStateRow.state_json, 'Peggle game state');
      if (!savedState.level || typeof savedState.level !== 'object' || Array.isArray(savedState.level)) {
        throw new Error('The saved Peggle level is damaged.');
      }
      const level = savedState.level as Record<string, unknown>;
      if (level.id !== levelId || !Array.isArray(level.pegs)) {
        throw new Error('The saved Peggle level does not match this card reward.');
      }
      const rewardPegKind = source === 'rainbow' ? 'rainbow' : 'card';
      if (!level.pegs.some((peg) => peg && typeof peg === 'object' && !Array.isArray(peg)
        && (peg as Record<string, unknown>).kind === rewardPegKind
        && (peg as Record<string, unknown>).cleared === true)) {
        throw new Error('The matching Peggle reward peg has not been cleared.');
      }
      if (source === 'target' && (!level.card_target || typeof level.card_target !== 'object'
        || Array.isArray(level.card_target)
        || (level.card_target as Record<string, unknown>).catalogCardId !== catalogCardId)) {
        throw new Error('This card was not the prepared target for the saved Peggle level.');
      }
      const requiredTargetKey = source === 'rainbow'
        ? `offline-beast-peggle:${levelId}:rainbow-roll`
        : `offline-beast-peggle:${levelId}:card-target`;
      const targetReceipt = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, requiredTargetKey],
        ),
      )[0];
      if (!targetReceipt) throw new Error('The Peggle card reward was not prepared for this level.');
      const prepared = parseStoredRecord(targetReceipt.result_json, 'Peggle prepared card reward');
      const preparedCatalogCardId = source === 'rainbow'
        ? prepared.catalogCardId
        : prepared.target && typeof prepared.target === 'object' && !Array.isArray(prepared.target)
          ? (prepared.target as Record<string, unknown>).catalogCardId
          : null;
      const preparedGame = source === 'rainbow' ? 'beast-peggle-rainbow-roll' : 'beast-peggle-card-target';
      if (targetReceipt.game !== preparedGame || preparedCatalogCardId !== catalogCardId) {
        throw new Error('The Peggle card does not match this level’s prepared reward.');
      }

      const cardRows = rows<{ card_id: string; quantity: number; data_json: string }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json FROM offline_cards
          WHERE slot_id = ? AND quantity > 0`,
          [slotId],
        ),
      );
      let existing: { cardId: string; quantity: number; card: Record<string, unknown> } | null = null;
      for (const row of cardRows) {
        const card = parseStoredRecord(row.data_json, 'collection card');
        const sourceId = typeof card.source_catalog_id === 'string'
          ? card.source_catalog_id
          : typeof card.discovery_identity === 'string' && card.discovery_identity.startsWith('animal:')
            ? card.discovery_identity.slice('animal:'.length)
            : '';
        if (sourceId !== catalogCardId) continue;
        existing = {
          cardId: requiredName(row.card_id, 'Card ID', 128),
          quantity: asNonNegativeInteger(row.quantity, 'card quantity'),
          card,
        };
        break;
      }
      const graded = existing
        ? rows<{ card_id: string }>(
            await this.database.query(
              `SELECT card_id FROM offline_graded_card_copies
              WHERE slot_id = ? AND card_id = ? AND status IN ('pending', 'graded') LIMIT 1`,
              [slotId, existing.cardId],
            ),
          ).length > 0
        : false;
      let card: OfflineCollectionCard | null = null;
      const timestamp = this.now();
      if (!graded && (!existing || existing.quantity < 99)) {
        const cardId = existing?.cardId ?? this.createId();
        const quantity = (existing?.quantity ?? 0) + 1;
        const data = existing?.card ?? {
          id: cardId,
          name: animal.name,
          shared_name: animal.name,
          category: 'Animal',
          element: animal.element,
          power: animal.power,
          rarity: animal.rarity,
          species: animal.species,
          art_seed: animal.art_seed,
          source_catalog_id: animal.id,
          discovery_identity: `animal:${animal.id}`,
          description: `A ${animal.rarity} ${animal.name} awarded for clearing a local Beast Peggle card peg.`,
        };
        if (existing) {
          const result = await this.database.run(
            `UPDATE offline_cards SET quantity = ?, updated_at = ?
            WHERE slot_id = ? AND card_id = ? AND quantity = ?`,
            [quantity, timestamp, slotId, cardId, existing.quantity],
            false,
          );
          if (result.changes?.changes !== 1) {
            throw new Error('The collection changed before the Peggle card reward could be saved.');
          }
        } else {
          await this.database.run(
            `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
            VALUES (?, ?, ?, ?, ?)`,
            [slotId, cardId, quantity, JSON.stringify(data), timestamp],
            false,
          );
        }
        card = { card_id: cardId, quantity, card: data, updated_at: timestamp };
      }
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'beast-peggle-card-award', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify({ catalogCardId, card }), idempotencyKey, timestamp],
        false,
      );
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      return { card, duplicate: false };
    });
  }

  async feedPet(request: OfflinePetFeedRequest): Promise<OfflinePetFeedReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const petId = requiredName(request.petId, 'Pet ID', 128);
    const requestId = requiredName(request.requestId, 'Care feed request ID', 100);
    const quantity = asNonNegativeInteger(request.quantity, 'food quantity');
    if (quantity < 1) throw new Error('Choose at least one food item.');
    const idempotencyKey = `care-feed:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        if (previous.game !== 'care-feed') {
          throw new Error('That local action key was already used for a different activity.');
        }
        const receiptData = parseStoredRecord(previous.result_json, 'Care Den feed receipt');
        const savedPet = receiptData.pet;
        if (!savedPet || typeof savedPet !== 'object' || Array.isArray(savedPet)) {
          throw new Error('The saved Care Den feed receipt is damaged.');
        }
        const petRecord = savedPet as Record<string, unknown>;
        if (
          petRecord.pet_id !== petId ||
          receiptData.foodConsumed !== quantity ||
          typeof petRecord.updated_at !== 'string' ||
          !petRecord.data ||
          typeof petRecord.data !== 'object' ||
          Array.isArray(petRecord.data)
        ) {
          throw new Error('That care feed request key was already used for a different action.');
        }
        return {
          pet: {
            pet_id: requiredName(String(petRecord.pet_id), 'Pet ID', 128),
            data: petRecord.data as Record<string, unknown>,
            updated_at: requiredName(String(petRecord.updated_at), 'Pet update date', 64),
          },
          foodConsumed: asNonNegativeInteger(receiptData.foodConsumed, 'fed food quantity'),
          foodRemaining: asNonNegativeInteger(receiptData.foodRemaining, 'remaining food'),
          feedXp: asNonNegativeInteger(receiptData.feedXp, 'feed XP'),
          passiveXp: asNonNegativeInteger(receiptData.passiveXp, 'passive Pet XP'),
          duplicate: true,
        };
      }

      const careStateRow = rows<{ state_json: string }>(
        await this.database.query(
          `SELECT state_json FROM offline_game_state
          WHERE slot_id = ? AND feature_key = 'care-account-state'`,
          [slotId],
        ),
      )[0];
      if (!careStateRow) throw new Error('Choose an active companion before feeding.');
      const careState = parseStoredRecord(careStateRow.state_json, 'active Care Den');
      if (careState.card_id !== petId) {
        throw new Error('Only the active companion can be fed here.');
      }

      const petRow = rows<{ data_json: string; updated_at: string }>(
        await this.database.query(
          'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
          [slotId, petId],
        ),
      )[0];
      if (!petRow) throw new Error('That companion is not saved in this local collection.');
      const currentPet = parseStoredRecord(petRow.data_json, 'companion');
      const foodRow = rows<{ quantity: number }>(
        await this.database.query(
          `SELECT quantity FROM offline_inventory
          WHERE slot_id = ? AND item_id = 'food'`,
          [slotId],
        ),
      )[0];
      const currentFood = asNonNegativeInteger(foodRow?.quantity ?? 0, 'food balance');
      const timestamp = this.now();
      const feed = resolveOfflineCareFeed(
        currentPet,
        requiredName(petRow.updated_at, 'Pet update date', 64),
        quantity,
        currentFood,
        timestamp,
        careState.exploration != null || currentPet.exploration != null,
      );
      const pet: OfflinePetCompanion = {
        pet_id: petId,
        data: feed.petData,
        updated_at: timestamp,
      };
      const receipt: OfflinePetFeedReceipt = {
        pet,
        foodConsumed: feed.foodConsumed,
        foodRemaining: currentFood - feed.foodConsumed,
        feedXp: feed.feedXp,
        passiveXp: feed.passiveXp,
        duplicate: false,
      };

      const petUpdate = await this.database.run(
        `UPDATE offline_pets SET data_json = ?, updated_at = ?
        WHERE slot_id = ? AND pet_id = ?`,
        [JSON.stringify(pet.data), timestamp, slotId, petId],
        false,
      );
      if (petUpdate.changes?.changes !== 1) {
        throw new Error('The companion changed before the local feed could be saved.');
      }
      const inventoryUpdate = await this.database.run(
        `UPDATE offline_inventory SET quantity = ?, updated_at = ?
        WHERE slot_id = ? AND item_id = 'food'`,
        [receipt.foodRemaining, timestamp, slotId],
        false,
      );
      if (inventoryUpdate.changes?.changes !== 1) {
        throw new Error('The food inventory changed before the local feed could be saved.');
      }
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'care-feed', ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          JSON.stringify({ ...receipt, duplicate: undefined }),
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      return receipt;
    });
  }

  async startPetExploration(
    request: OfflinePetExplorationStartRequest,
  ): Promise<OfflinePetExplorationStartReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const petId = requiredName(request.petId, 'Pet ID', 128);
    const requestId = requiredName(request.requestId, 'Exploration request ID', 100);
    const idempotencyKey = `care-explore-start:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        if (previous.game !== 'care-explore-start') {
          throw new Error('That local action key was already used for a different activity.');
        }
        const receiptData = parseStoredRecord(previous.result_json, 'exploration start receipt');
        const savedPet = receiptData.pet;
        const trip = receiptData.exploration;
        if (
          !savedPet || typeof savedPet !== 'object' || Array.isArray(savedPet)
          || !trip || typeof trip !== 'object' || Array.isArray(trip)
        ) {
          throw new Error('The saved exploration start receipt is damaged.');
        }
        const petRecord = savedPet as Record<string, unknown>;
        const tripRecord = trip as Record<string, unknown>;
        if (
          petRecord.pet_id !== petId
          || tripRecord.tier !== request.tier
          || typeof petRecord.updated_at !== 'string'
          || !petRecord.data || typeof petRecord.data !== 'object' || Array.isArray(petRecord.data)
          || typeof tripRecord.id !== 'string'
          || typeof tripRecord.minutes !== 'number'
          || typeof tripRecord.startedAt !== 'string'
          || typeof tripRecord.endsAt !== 'string'
        ) {
          throw new Error('That exploration request key was already used for a different or damaged action.');
        }
        return {
          pet: {
            pet_id: requiredName(String(petRecord.pet_id), 'Pet ID', 128),
            data: petRecord.data as Record<string, unknown>,
            updated_at: requiredName(petRecord.updated_at, 'Pet update date', 64),
          },
          exploration: tripRecord as unknown as OfflinePetExplorationStartReceipt['exploration'],
          hungerAfter: asNonNegativeInteger(receiptData.hungerAfter, 'exploration hunger'),
          passiveXp: asNonNegativeInteger(receiptData.passiveXp, 'passive Pet XP'),
          duplicate: true,
        };
      }

      const careStateRow = rows<{ state_json: string }>(
        await this.database.query(
          `SELECT state_json FROM offline_game_state
          WHERE slot_id = ? AND feature_key = 'care-account-state'`,
          [slotId],
        ),
      )[0];
      if (!careStateRow) throw new Error('Choose an active companion before exploring.');
      const careState = parseStoredRecord(careStateRow.state_json, 'active Care Den');
      if (careState.card_id !== petId) {
        throw new Error('Only the active companion can start an exploration.');
      }
      if (careState.exploration != null) {
        throw new Error('Return the transferred exploration before starting another trip.');
      }

      const petRow = rows<{ data_json: string; updated_at: string }>(
        await this.database.query(
          'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
          [slotId, petId],
        ),
      )[0];
      if (!petRow) throw new Error('That companion is not saved in this local collection.');
      const timestamp = this.now();
      const started = resolveOfflineExplorationStart(
        parseStoredRecord(petRow.data_json, 'companion'),
        requiredName(petRow.updated_at, 'Pet update date', 64),
        request.tier,
        timestamp,
        this.createId(),
        false,
        this.randomInt,
      );
      const pet: OfflinePetCompanion = {
        pet_id: petId,
        data: started.petData,
        updated_at: timestamp,
      };
      const receipt: OfflinePetExplorationStartReceipt = {
        pet,
        exploration: started.exploration,
        hungerAfter: started.hungerAfter,
        passiveXp: started.passiveXp,
        duplicate: false,
      };

      const update = await this.database.run(
        `UPDATE offline_pets SET data_json = ?, updated_at = ?
        WHERE slot_id = ? AND pet_id = ?`,
        [JSON.stringify(pet.data), timestamp, slotId, petId],
        false,
      );
      if (update.changes?.changes !== 1) {
        throw new Error('The companion changed before the exploration could be saved.');
      }
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'care-explore-start', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify({ ...receipt, duplicate: undefined }), idempotencyKey, timestamp],
        false,
      );
      return receipt;
    });
  }

  async tapPetExploration(
    request: OfflinePetExplorationTapRequest,
  ): Promise<OfflinePetExplorationTapReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const petId = requiredName(request.petId, 'Pet ID', 128);
    const explorationId = requiredName(request.explorationId, 'Exploration ID', 128);
    const requestId = requiredName(request.requestId, 'Exploration tap request ID', 100);
    const tapCount = asNonNegativeInteger(request.tapCount, 'exploration taps');
    const idempotencyKey = `care-explore-tap:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        if (previous.game !== 'care-explore-tap') {
          throw new Error('That local action key was already used for a different activity.');
        }
        const receiptData = parseStoredRecord(previous.result_json, 'exploration tap receipt');
        const savedPet = receiptData.pet;
        if (
          receiptData.explorationId !== explorationId
          || receiptData.requestedTapCount !== tapCount
          || !savedPet || typeof savedPet !== 'object' || Array.isArray(savedPet)
        ) {
          throw new Error('That exploration tap request key was already used for a different action.');
        }
        const petRecord = savedPet as Record<string, unknown>;
        if (
          petRecord.pet_id !== petId
          || typeof petRecord.updated_at !== 'string'
          || !petRecord.data || typeof petRecord.data !== 'object' || Array.isArray(petRecord.data)
        ) {
          throw new Error('The saved exploration tap receipt is damaged.');
        }
        return {
          pet: {
            pet_id: requiredName(String(petRecord.pet_id), 'Pet ID', 128),
            data: petRecord.data as Record<string, unknown>,
            updated_at: requiredName(petRecord.updated_at, 'Pet update date', 64),
          },
          taps: asNonNegativeInteger(receiptData.taps, 'saved exploration taps'),
          requiredTaps: asNonNegativeInteger(receiptData.requiredTaps, 'required exploration taps'),
          remainingTaps: asNonNegativeInteger(receiptData.remainingTaps, 'remaining exploration taps'),
          duplicate: true,
        };
      }

      const petRow = rows<{ data_json: string; updated_at: string }>(
        await this.database.query(
          'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
          [slotId, petId],
        ),
      )[0];
      if (!petRow) throw new Error('That companion is not saved in this local collection.');
      const currentPet = parseStoredRecord(petRow.data_json, 'companion');
      const updated = resolveOfflineExplorationTap(currentPet, explorationId, tapCount);
      const timestamp = this.now();
      const pet: OfflinePetCompanion = {
        pet_id: petId,
        data: updated.petData,
        updated_at: timestamp,
      };
      const receipt: OfflinePetExplorationTapReceipt = {
        pet,
        taps: updated.exploration.taps,
        requiredTaps: updated.exploration.requiredTaps,
        remainingTaps: updated.exploration.requiredTaps - updated.exploration.taps,
        duplicate: false,
      };
      const petUpdate = await this.database.run(
        `UPDATE offline_pets SET data_json = ?, updated_at = ?
        WHERE slot_id = ? AND pet_id = ?`,
        [JSON.stringify(pet.data), timestamp, slotId, petId],
        false,
      );
      if (petUpdate.changes?.changes !== 1) {
        throw new Error('The companion changed before the exploration tap could be saved.');
      }
      await this.database.run(
        'UPDATE offline_save_slots SET updated_at = ? WHERE id = ?',
        [timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'care-explore-tap', ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          JSON.stringify({
            ...receipt,
            duplicate: undefined,
            explorationId,
            requestedTapCount: tapCount,
          }),
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      return receipt;
    });
  }

  async returnPetExploration(
    request: OfflinePetExplorationReturnRequest,
  ): Promise<OfflinePetExplorationReturnReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const petId = requiredName(request.petId, 'Pet ID', 128);
    const explorationId = requiredName(request.explorationId, 'Exploration ID', 128);
    const idempotencyKey = `care-explore-return:${explorationId}`;

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        if (previous.game !== 'care-explore-return') {
          throw new Error('That local action key was already used for a different activity.');
        }
        const receiptData = parseStoredRecord(previous.result_json, 'exploration return receipt');
        const savedPet = receiptData.pet;
        if (
          !savedPet || typeof savedPet !== 'object' || Array.isArray(savedPet)
        ) {
          throw new Error('The saved exploration return receipt is damaged.');
        }
        const petRecord = savedPet as Record<string, unknown>;
        if (
          petRecord.pet_id !== petId
          || typeof petRecord.updated_at !== 'string'
          || !petRecord.data || typeof petRecord.data !== 'object' || Array.isArray(petRecord.data)
        ) {
          throw new Error('That exploration request key was already used for a different or damaged action.');
        }
        const rewardKind = String(receiptData.rewardKind) as OfflinePetExplorationReturnReceipt['rewardKind'];
        if (!['coins', 'food', 'pet_xp', 'animal_card', 'injury', 'card_pool_unavailable'].includes(rewardKind)) {
          throw new Error('The saved exploration return receipt has an invalid reward.');
        }
        return {
          pet: {
            pet_id: requiredName(String(petRecord.pet_id), 'Pet ID', 128),
            data: petRecord.data as Record<string, unknown>,
            updated_at: requiredName(petRecord.updated_at, 'Pet update date', 64),
          },
          rewardKind,
          coins: asNonNegativeInteger(receiptData.coins, 'exploration coins'),
          food: asNonNegativeInteger(receiptData.food, 'exploration food'),
          foodRemaining: asNonNegativeInteger(receiptData.foodRemaining, 'remaining food'),
          petXp: asNonNegativeInteger(receiptData.petXp, 'exploration Pet XP'),
          passiveXp: asNonNegativeInteger(receiptData.passiveXp, 'passive Pet XP'),
          hungerAfter: asNonNegativeInteger(receiptData.hungerAfter, 'exploration hunger'),
          accountXp: asNonNegativeInteger(receiptData.accountXp, 'exploration account XP'),
          totalXp: asNonNegativeInteger(receiptData.totalXp, 'account XP total'),
          level: asNonNegativeInteger(receiptData.level, 'account level'),
          cardId: typeof receiptData.cardId === 'string' ? receiptData.cardId : null,
          cardName: typeof receiptData.cardName === 'string' ? receiptData.cardName : null,
          card: parseOfflineCollectionCard(receiptData.card),
          companion: parseOfflinePetCompanion(receiptData.companion),
          injuryUntil: typeof receiptData.injuryUntil === 'string' ? receiptData.injuryUntil : null,
          duplicate: true,
        };
      }

      const petRow = rows<{ data_json: string; updated_at: string }>(
        await this.database.query(
          'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
          [slotId, petId],
        ),
      )[0];
      if (!petRow) throw new Error('That companion is not saved in this local collection.');
      const currentPet = parseStoredRecord(petRow.data_json, 'companion');
      const savedExploration = currentPet.exploration;
      if (!savedExploration || typeof savedExploration !== 'object' || Array.isArray(savedExploration)) {
        throw new Error('This companion is not out exploring.');
      }
      if ((savedExploration as Record<string, unknown>).id !== explorationId) {
        throw new Error('That exploration is no longer active for this companion.');
      }

      const savedCards = rows<{ card_id: string; quantity: number; data_json: string }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json FROM offline_cards
          WHERE slot_id = ? AND quantity > 0
          ORDER BY card_id`,
          [slotId],
        ),
      );
      const animalCardsBySource = new Map<string, {
        cardId: string;
        quantity: number;
        card: Record<string, unknown>;
      }>();
      for (const row of savedCards) {
        const card = parseStoredRecord(row.data_json, 'card');
        if (String(card.category ?? '').toLowerCase() !== 'animal') continue;
        const sourceId = typeof card.source_catalog_id === 'string'
          ? card.source_catalog_id
          : typeof card.discovery_identity === 'string' && card.discovery_identity.startsWith('animal:')
            ? card.discovery_identity.slice('animal:'.length)
            : null;
        if (!sourceId) continue;
        const quantity = asNonNegativeInteger(row.quantity, 'card quantity');
        const previousOwned = animalCardsBySource.get(sourceId);
        if (!previousOwned || (previousOwned.quantity >= 99 && quantity < 99)) {
          animalCardsBySource.set(sourceId, {
            cardId: requiredName(row.card_id, 'Card ID', 128),
            quantity,
            card,
          });
        }
      }
      const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
      const rewardPool = OFFLINE_ANIMAL_CATALOG
        .filter((animal) => (animalCardsBySource.get(animal.id)?.quantity ?? 0) < 99)
        .map((animal) => ({
          cardId: animal.id,
          name: animal.name,
          element: animal.element,
          power: animal.power,
          rarity: animal.rarity,
          species: animal.species,
          art_seed: animal.art_seed,
        }));
      const timestamp = this.now();
      const outcome = resolveOfflineExplorationReturn(
        currentPet,
        requiredName(petRow.updated_at, 'Pet update date', 64),
        timestamp,
        this.randomInt,
        rewardPool,
      );
      const saveRow = rows<{ total_xp: number }>(
        await this.database.query('SELECT total_xp FROM offline_save_slots WHERE id = ?', [slotId]),
      )[0];
      if (!saveRow) throw new Error('That local save slot no longer exists.');
      const currentTotalXp = asNonNegativeInteger(saveRow.total_xp, 'account XP total');
      const totalXp = currentTotalXp + outcome.accountXp;
      if (!Number.isSafeInteger(totalXp)) throw new Error('Account XP exceeds the local save limit.');
      const level = accountLevelForXp(totalXp);

      let nextCoins = 0;
      if (outcome.coins > 0) {
        nextCoins = await this.getWalletBalance(slotId, 'coins') + outcome.coins;
        if (!Number.isSafeInteger(nextCoins)) throw new Error('Coins exceed the local save limit.');
      }
      const foodRow = rows<{ quantity: number }>(
        await this.database.query(
          `SELECT quantity FROM offline_inventory WHERE slot_id = ? AND item_id = 'food'`,
          [slotId],
        ),
      )[0];
      const currentFood = asNonNegativeInteger(foodRow?.quantity ?? 0, 'food balance');
      const foodRemaining = currentFood + outcome.food;
      if (!Number.isSafeInteger(foodRemaining)) throw new Error('Food exceeds the local save limit.');
      const pet: OfflinePetCompanion = { pet_id: petId, data: outcome.petData, updated_at: timestamp };
      let awardedCard: OfflineCollectionCard | null = null;
      if (outcome.card) {
        const existing = animalCardsBySource.get(outcome.card.cardId);
        const cardId = existing?.cardId ?? this.createId();
        const quantity = existing ? existing.quantity + 1 : 1;
        const cardData = existing?.card ?? {
          id: cardId,
          name: outcome.card.name,
          shared_name: outcome.card.name,
          category: 'Animal',
          element: outcome.card.element,
          power: outcome.card.power,
          rarity: outcome.card.rarity,
          species: outcome.card.species,
          art_seed: outcome.card.art_seed,
          source_catalog_id: outcome.card.cardId,
          discovery_identity: `animal:${outcome.card.cardId}`,
          description: `A wild ${outcome.card.name} discovered during Care Den exploration. Rarity is cosmetic; Power never scales with rarity or level.`,
        };
        awardedCard = {
          card_id: cardId,
          quantity,
          card: cardData,
          updated_at: timestamp,
        };
      }
      let awardedCompanion: OfflinePetCompanion | null = null;
      if (awardedCard) {
        const existingCompanion = rows<{ pet_id: string }>(
          await this.database.query(
            'SELECT pet_id FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
            [slotId, awardedCard.card_id],
          ),
        )[0];
        if (!existingCompanion) {
          awardedCompanion = {
            pet_id: awardedCard.card_id,
            data: {
              level: 1,
              xp: 0,
              hunger: 100,
              last_tick: timestamp,
              hunger_updated_at: timestamp,
            },
            updated_at: timestamp,
          };
        }
      }
      const receipt: OfflinePetExplorationReturnReceipt = {
        pet,
        rewardKind: outcome.rewardKind,
        coins: outcome.coins,
        food: outcome.food,
        foodRemaining,
        petXp: outcome.petXp,
        passiveXp: outcome.passiveXp,
        hungerAfter: outcome.hungerAfter,
        accountXp: outcome.accountXp,
        totalXp,
        level,
        cardId: awardedCard?.card_id ?? null,
        cardName: outcome.card?.name ?? null,
        card: awardedCard,
        companion: awardedCompanion,
        injuryUntil: outcome.injuryUntil,
        duplicate: false,
      };

      const petUpdate = await this.database.run(
        `UPDATE offline_pets SET data_json = ?, updated_at = ?
        WHERE slot_id = ? AND pet_id = ?`,
        [JSON.stringify(pet.data), timestamp, slotId, petId],
        false,
      );
      if (petUpdate.changes?.changes !== 1) {
        throw new Error('The companion changed before the return could be saved.');
      }

      if (outcome.coins > 0) {
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, 'Care Den exploration reward', ?, ?)`,
          [this.createId(), slotId, outcome.coins, nextCoins, `${idempotencyKey}:coins`, timestamp],
          false,
        );
        await this.database.run(
          `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
          VALUES (?, 'coins', ?, ?)
          ON CONFLICT(slot_id, currency)
          DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
          [slotId, nextCoins, timestamp],
          false,
        );
      }
      if (outcome.food > 0) {
        await this.database.run(
          `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
          VALUES (?, 'food', ?, '{}', ?)
          ON CONFLICT(slot_id, item_id)
          DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`,
          [slotId, foodRemaining, timestamp],
          false,
        );
      }
      if (awardedCard) {
        if (animalCardsBySource.has(outcome.card!.cardId)) {
          const cardUpdate = await this.database.run(
            `UPDATE offline_cards SET quantity = ?, updated_at = ?
            WHERE slot_id = ? AND card_id = ? AND quantity < 99`,
            [awardedCard.quantity, timestamp, slotId, awardedCard.card_id],
            false,
          );
          if (cardUpdate.changes?.changes !== 1) {
            throw new Error('The local card changed before the exploration reward could be saved.');
          }
        } else {
          await this.database.run(
            `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
            VALUES (?, ?, ?, ?, ?)`,
            [slotId, awardedCard.card_id, awardedCard.quantity, JSON.stringify(awardedCard.card), timestamp],
            false,
          );
        }
      }
      if (awardedCompanion) {
        await this.database.run(
          `INSERT INTO offline_pets(slot_id, pet_id, data_json, updated_at)
          VALUES (?, ?, ?, ?)`,
          [slotId, awardedCompanion.pet_id, JSON.stringify(awardedCompanion.data), timestamp],
          false,
        );
      }
      await this.database.run(
        `UPDATE offline_save_slots SET total_xp = ?, level = ?, updated_at = ? WHERE id = ?`,
        [totalXp, level, timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'care-explore-return', ?, ?, ?)`,
        [this.createId(), slotId, JSON.stringify({ ...receipt, duplicate: undefined }), idempotencyKey, timestamp],
        false,
      );
      return receipt;
    });
  }

  async cleanPet(request: OfflinePetCleanRequest): Promise<OfflinePetCleanReceipt> {
    await this.initialize();
    const slotId = requiredName(request.slotId, 'Save slot ID', 128);
    const petId = requiredName(request.petId, 'Pet ID', 128);
    const requestId = requiredName(request.requestId, 'Care clean request ID', 100);
    const idempotencyKey = `care-clean:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = rows<{ game: string; result_json: string }>(
        await this.database.query(
          'SELECT game, result_json FROM offline_game_results WHERE slot_id = ? AND idempotency_key = ?',
          [slotId, idempotencyKey],
        ),
      )[0];
      if (previous) {
        if (previous.game !== 'care-clean') {
          throw new Error('That local action key was already used for a different activity.');
        }
        const receiptData = parseStoredRecord(previous.result_json, 'Care Den clean receipt');
        const savedPet = receiptData.pet;
        if (!savedPet || typeof savedPet !== 'object' || Array.isArray(savedPet)) {
          throw new Error('The saved Care Den clean receipt is damaged.');
        }
        const petRecord = savedPet as Record<string, unknown>;
        if (
          petRecord.pet_id !== petId ||
          typeof petRecord.updated_at !== 'string' ||
          !petRecord.data ||
          typeof petRecord.data !== 'object' ||
          Array.isArray(petRecord.data) ||
          !['coins', 'fusion_cell', 'extra_xp'].includes(String(receiptData.rewardKind)) ||
          typeof receiptData.nextCleanAt !== 'string'
        ) {
          throw new Error('That care clean request key was already used for a different or damaged action.');
        }
        return {
          pet: {
            pet_id: requiredName(petRecord.pet_id as string, 'Pet ID', 128),
            data: petRecord.data as Record<string, unknown>,
            updated_at: requiredName(petRecord.updated_at, 'Pet update date', 64),
          },
          rewardKind: receiptData.rewardKind as OfflinePetCleanReceipt['rewardKind'],
          coins: asNonNegativeInteger(receiptData.coins, 'cleaning coin reward'),
          fusionCells: asNonNegativeInteger(receiptData.fusionCells, 'cleaning Fusion Cell reward'),
          accountXp: asNonNegativeInteger(receiptData.accountXp, 'cleaning account XP'),
          petXp: asNonNegativeInteger(receiptData.petXp, 'cleaning Pet XP'),
          passiveXp: asNonNegativeInteger(receiptData.passiveXp, 'passive Pet XP'),
          totalXp: asNonNegativeInteger(receiptData.totalXp, 'account XP total'),
          level: asNonNegativeInteger(receiptData.level, 'account level'),
          nextCleanAt: requiredName(receiptData.nextCleanAt, 'Next cleaning time', 64),
          duplicate: true,
        };
      }

      const careStateRow = rows<{ state_json: string }>(
        await this.database.query(
          `SELECT state_json FROM offline_game_state
          WHERE slot_id = ? AND feature_key = 'care-account-state'`,
          [slotId],
        ),
      )[0];
      if (!careStateRow) throw new Error('Choose an active companion before cleaning.');
      const careState = parseStoredRecord(careStateRow.state_json, 'active Care Den');
      if (careState.card_id !== petId) {
        throw new Error('Only the active companion can be cleaned here.');
      }

      const petRow = rows<{ data_json: string; updated_at: string }>(
        await this.database.query(
          'SELECT data_json, updated_at FROM offline_pets WHERE slot_id = ? AND pet_id = ?',
          [slotId, petId],
        ),
      )[0];
      if (!petRow) throw new Error('That companion is not saved in this local collection.');
      const currentPet = parseStoredRecord(petRow.data_json, 'companion');
      const timestamp = this.now();
      const cleaning = resolveOfflineCareClean(
        currentPet,
        requiredName(petRow.updated_at, 'Pet update date', 64),
        timestamp,
        careState.exploration != null || currentPet.exploration != null,
        this.randomInt,
      );

      const saveRow = rows<{ total_xp: number }>(
        await this.database.query(
          'SELECT total_xp FROM offline_save_slots WHERE id = ?',
          [slotId],
        ),
      )[0];
      if (!saveRow) throw new Error('That local save slot no longer exists.');
      const currentTotalXp = asNonNegativeInteger(saveRow.total_xp, 'account XP total');
      const totalXp = currentTotalXp + cleaning.accountXp;
      if (!Number.isSafeInteger(totalXp)) throw new Error('Account XP exceeds the local save limit.');
      const level = accountLevelForXp(totalXp);

      let nextCoins = 0;
      if (cleaning.coins > 0) {
        const currentCoins = await this.getWalletBalance(slotId, 'coins');
        nextCoins = currentCoins + cleaning.coins;
        if (!Number.isSafeInteger(nextCoins)) throw new Error('Coins exceed the local save limit.');
      }

      const nextCleanAt = new Date(Date.parse(timestamp) + 60 * 60 * 1000).toISOString();
      const pet: OfflinePetCompanion = {
        pet_id: petId,
        data: cleaning.petData,
        updated_at: timestamp,
      };
      const receipt: OfflinePetCleanReceipt = {
        pet,
        rewardKind: cleaning.rewardKind,
        coins: cleaning.coins,
        fusionCells: cleaning.fusionCells,
        accountXp: cleaning.accountXp,
        petXp: cleaning.petXp,
        passiveXp: cleaning.passiveXp,
        totalXp,
        level,
        nextCleanAt,
        duplicate: false,
      };

      const petUpdate = await this.database.run(
        `UPDATE offline_pets SET data_json = ?, updated_at = ?
        WHERE slot_id = ? AND pet_id = ?`,
        [JSON.stringify(pet.data), timestamp, slotId, petId],
        false,
      );
      if (petUpdate.changes?.changes !== 1) {
        throw new Error('The companion changed before cleaning could be saved.');
      }

      if (cleaning.coins > 0) {
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, 'Care Den cleaning reward', ?, ?)`,
          [
            this.createId(),
            slotId,
            cleaning.coins,
            nextCoins,
            `${idempotencyKey}:coins`,
            timestamp,
          ],
          false,
        );
        await this.database.run(
          `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
          VALUES (?, 'coins', ?, ?)
          ON CONFLICT(slot_id, currency)
          DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
          [slotId, nextCoins, timestamp],
          false,
        );
      }

      if (cleaning.fusionCells > 0) {
        const cellsRow = rows<{ quantity: number }>(
          await this.database.query(
            `SELECT quantity FROM offline_inventory
            WHERE slot_id = ? AND item_id = 'fusion_cells'`,
            [slotId],
          ),
        )[0];
        const nextCells = asNonNegativeInteger(cellsRow?.quantity ?? 0, 'Fusion Cell inventory')
          + cleaning.fusionCells;
        if (!Number.isSafeInteger(nextCells)) throw new Error('Fusion Cells exceed the local save limit.');
        await this.database.run(
          `INSERT INTO offline_inventory(slot_id, item_id, quantity, data_json, updated_at)
          VALUES (?, 'fusion_cells', ?, '{}', ?)
          ON CONFLICT(slot_id, item_id)
          DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`,
          [slotId, nextCells, timestamp],
          false,
        );
      }

      await this.database.run(
        `UPDATE offline_save_slots SET total_xp = ?, level = ?, updated_at = ?
        WHERE id = ?`,
        [totalXp, level, timestamp, slotId],
        false,
      );
      await this.database.run(
        `INSERT INTO offline_game_results(id, slot_id, game, result_json, idempotency_key, created_at)
        VALUES (?, ?, 'care-clean', ?, ?, ?)`,
        [
          this.createId(),
          slotId,
          JSON.stringify({ ...receipt, duplicate: undefined }),
          idempotencyKey,
          timestamp,
        ],
        false,
      );
      return receipt;
    });
  }

  async claimPetLevels(
    slotIdValue: string,
    petIdValue: string,
    claimAll: boolean,
    requestIdValue: string,
  ): Promise<OfflinePetLevelClaimReceipt> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const petId = requiredName(petIdValue, 'Pet ID', 128);
    const requestId = requiredName(requestIdValue, 'Pet level claim request ID', 100);
    if (typeof claimAll !== 'boolean') throw new Error('Choose one level or all ready levels.');
    const game = 'care-level-claim';
    const request = { petId, claimAll };
    const idempotencyKey = `${game}:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = await this.readCareActionReceipt(slotId, idempotencyKey, game, request);
      if (previous) {
        const pet = parseOfflinePetCompanion(previous.pet);
        if (!pet || !Array.isArray(previous.rewards)) {
          throw new Error('The saved pet level claim receipt is damaged.');
        }
        return { ...previous, pet, duplicate: true } as unknown as OfflinePetLevelClaimReceipt;
      }

      const active = await this.readActivePetForCare(slotId, petId, 'claiming a level');
      const timestamp = this.now();
      const tick = resolveOfflinePetCareTick(active.petData, active.updatedAt, timestamp);
      const claim = resolveOfflinePetLevelClaims(tick.petData, claimAll);
      const pet: OfflinePetCompanion = { pet_id: petId, data: claim.petData, updated_at: timestamp };
      const rewardItems = new Map<string, { quantity: number; data: Record<string, unknown> }>();
      const rewards: OfflinePetLevelReward[] = [];
      const cardRows = rows<{ card_id: string; quantity: number; data_json: string }>(
        await this.database.query(
          `SELECT card_id, quantity, data_json FROM offline_cards
          WHERE slot_id = ? AND quantity > 0 ORDER BY card_id`,
          [slotId],
        ),
      );
      const cardBySource = new Map<string, {
        cardId: string;
        quantity: number;
        card: Record<string, unknown>;
        isNew: boolean;
        changed: boolean;
      }>();
      for (const row of cardRows) {
        const card = parseStoredRecord(row.data_json, 'card');
        if (String(card.category ?? '').toLowerCase() !== 'animal') continue;
        const sourceId = typeof card.source_catalog_id === 'string'
          ? card.source_catalog_id
          : typeof card.discovery_identity === 'string' && card.discovery_identity.startsWith('animal:')
            ? card.discovery_identity.slice('animal:'.length)
            : null;
        if (!sourceId) continue;
        cardBySource.set(sourceId, {
          cardId: requiredName(row.card_id, 'Card ID', 128),
          quantity: asNonNegativeInteger(row.quantity, 'card quantity'),
          card,
          isNew: false,
          changed: false,
        });
      }

      let accountXp = 0;
      let coins = 0;
      let fusionCells = 0;
      let animalCatalog: readonly {
        id: string;
        name: string;
        element: string;
        power: number;
        rarity: string;
        species: string;
        art_seed: number;
      }[] | null = null;
      const rewardCatalog = async () => {
        if (!animalCatalog) {
          const { OFFLINE_ANIMAL_CATALOG } = await import('./offline-animal-catalog');
          animalCatalog = OFFLINE_ANIMAL_CATALOG;
        }
        return animalCatalog;
      };

      for (const level of claim.claimedLevels) {
        const roll = this.randomBelow(400);
        if (roll < 40) {
          fusionCells += 1;
          rewards.push({ level, kind: 'fusion_cell', amount: 1, name: '1 Fusion Cell' });
          continue;
        }
        if (roll < 130) {
          const crate = OFFLINE_LEVEL_REWARD_CRATES[
            this.randomBelow(OFFLINE_LEVEL_REWARD_CRATES.length)
          ]!;
          const itemId = `crate:${crate.key}`;
          const current = rewardItems.get(itemId);
          rewardItems.set(itemId, {
            quantity: (current?.quantity ?? 0) + 1,
            data: { kind: 'crate', crate_key: crate.key, name: crate.name },
          });
          rewards.push({
            level,
            kind: 'crate',
            amount: 1,
            name: `${crate.name} (unopened)`,
            crateKey: crate.key,
          });
          continue;
        }
        if (roll < 220) {
          accountXp += 250;
          rewards.push({ level, kind: 'account_xp', amount: 250, name: '250 account XP' });
          continue;
        }
        if (roll < 310) {
          coins += 250;
          rewards.push({ level, kind: 'coins', amount: 250, name: '250 coins' });
          continue;
        }

        const catalog = await rewardCatalog();
        if (catalog.length === 0) {
          coins += 250;
          rewards.push({
            level,
            kind: 'coins',
            amount: 250,
            name: '250 coins (no animal cards are bundled)',
          });
          continue;
        }
        const animal = catalog[this.randomBelow(catalog.length)]!;
        const existing = cardBySource.get(animal.id);
        const cardId = existing?.cardId ?? this.createId();
        const quantity = (existing?.quantity ?? 0) + 1;
        const card = existing?.card ?? {
          id: cardId,
          name: animal.name,
          shared_name: animal.name,
          category: 'Animal',
          element: animal.element,
          power: animal.power,
          rarity: animal.rarity,
          species: animal.species,
          art_seed: animal.art_seed,
          source_catalog_id: animal.id,
          discovery_identity: `animal:${animal.id}`,
          description: 'Earned through an offline Care Den level reward.',
        };
        cardBySource.set(animal.id, {
          cardId,
          quantity,
          card,
          isNew: existing?.isNew ?? true,
          changed: true,
        });
        const awardedCard: OfflineCollectionCard = {
          card_id: cardId,
          quantity,
          card,
          updated_at: timestamp,
        };
        rewards.push({
          level,
          kind: 'card',
          amount: 1,
          name: animal.name,
          card: awardedCard,
        });
      }

      if (fusionCells > 0) {
        const current = rewardItems.get('fusion_cells');
        rewardItems.set('fusion_cells', {
          quantity: (current?.quantity ?? 0) + fusionCells,
          data: {},
        });
      }
      for (const [itemId, item] of rewardItems) {
        await this.addCareInventory(slotId, itemId, item.quantity, item.data, timestamp);
      }

      for (const entry of cardBySource.values()) {
        if (!entry.changed) continue;
        if (entry.isNew) {
          await this.database.run(
            `INSERT INTO offline_cards(slot_id, card_id, quantity, data_json, updated_at)
            VALUES (?, ?, ?, ?, ?)`,
            [slotId, entry.cardId, entry.quantity, JSON.stringify(entry.card), timestamp],
            false,
          );
        } else {
          await this.database.run(
            `UPDATE offline_cards SET quantity = ?, data_json = ?, updated_at = ?
            WHERE slot_id = ? AND card_id = ?`,
            [entry.quantity, JSON.stringify(entry.card), timestamp, slotId, entry.cardId],
            false,
          );
        }
      }

      const saveRow = rows<{ total_xp: number }>(
        await this.database.query('SELECT total_xp FROM offline_save_slots WHERE id = ?', [slotId]),
      )[0];
      if (!saveRow) throw new Error('That local save slot no longer exists.');
      const totalXp = asNonNegativeInteger(saveRow.total_xp, 'account XP total') + accountXp;
      if (!Number.isSafeInteger(totalXp)) throw new Error('Account XP exceeds the local save limit.');
      const accountLevel = accountLevelForXp(totalXp);

      if (coins > 0) {
        const balance = await this.getWalletBalance(slotId, 'coins');
        const nextCoins = balance + coins;
        if (!Number.isSafeInteger(nextCoins)) throw new Error('Coins exceed the local save limit.');
        await this.database.run(
          `INSERT INTO offline_currency_ledger(
            id, slot_id, currency, delta, balance_after, reason, idempotency_key, created_at
          ) VALUES (?, ?, 'coins', ?, ?, 'Pet level reward', ?, ?)`,
          [this.createId(), slotId, coins, nextCoins, `${idempotencyKey}:coins`, timestamp],
          false,
        );
        await this.database.run(
          `INSERT INTO offline_wallets(slot_id, currency, balance, updated_at)
          VALUES (?, 'coins', ?, ?)
          ON CONFLICT(slot_id, currency)
          DO UPDATE SET balance = excluded.balance, updated_at = excluded.updated_at`,
          [slotId, nextCoins, timestamp],
          false,
        );
      }

      await this.saveCarePet(slotId, pet);
      await this.database.run(
        'UPDATE offline_save_slots SET total_xp = ?, level = ?, updated_at = ? WHERE id = ?',
        [totalXp, accountLevel, timestamp, slotId],
        false,
      );
      const receipt: OfflinePetLevelClaimReceipt = {
        pet,
        rewards,
        levelsClaimed: claim.claimedLevels.length,
        moreLevelsReady: claim.moreLevelsReady,
        accountXp,
        totalXp,
        accountLevel,
        coins,
        fusionCells,
        duplicate: false,
      };
      await this.saveCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request,
        receipt as unknown as Record<string, unknown>,
        timestamp,
      );
      return receipt;
    });
  }

  async usePetPills(
    slotIdValue: string,
    petIdValue: string,
    quantityValue: number,
    requestIdValue: string,
  ): Promise<OfflinePetPillUseReceipt> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const petId = requiredName(petIdValue, 'Pet ID', 128);
    const requestId = requiredName(requestIdValue, 'Pet Pill request ID', 100);
    const quantity = asNonNegativeInteger(quantityValue, 'Pet Pill level quantity');
    if (quantity < 1 || quantity > 100_000) throw new Error('Choose between 1 and 100,000 pet levels.');
    const game = 'care-pet-pills';
    const request = { petId, quantity };
    const idempotencyKey = `${game}:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = await this.readCareActionReceipt(slotId, idempotencyKey, game, request);
      if (previous) {
        const pet = parseOfflinePetCompanion(previous.pet);
        if (!pet) throw new Error('The saved Pet Pill receipt is damaged.');
        return { ...previous, pet, duplicate: true } as unknown as OfflinePetPillUseReceipt;
      }

      const active = await this.readActivePetForCare(slotId, petId, 'using Pet Pills');
      const timestamp = this.now();
      const tick = resolveOfflinePetCareTick(active.petData, active.updatedAt, timestamp);
      const level = asNonNegativeInteger(tick.petData.level, 'pet level');
      if (level < 1) throw new Error('The saved companion has an invalid level.');
      const pillsRow = rows<{ quantity: number }>(
        await this.database.query(
          `SELECT quantity FROM offline_inventory
          WHERE slot_id = ? AND item_id = 'pet_pills'`,
          [slotId],
        ),
      )[0];
      const pillsAvailable = asNonNegativeInteger(pillsRow?.quantity ?? 0, 'Pet Pill inventory');
      const pillsUsed = petPillCostForLevels(level, quantity);
      if (!Number.isSafeInteger(pillsUsed)) {
        throw new Error('That level increase requires more Pet Pills than this save can hold.');
      }
      const affordable = petPillMaxLevelsAffordable(level, pillsAvailable);
      if (quantity > affordable || pillsUsed > pillsAvailable) {
        const nextCost = petPillCostForLevels(level, 1);
        throw new Error(pillsAvailable === 0
          ? 'No Pet Pills are available in this save.'
          : `Not enough Pet Pills. The next level costs ${nextCost.toLocaleString()}; you can afford ${affordable.toLocaleString()} level${affordable === 1 ? '' : 's'}.`);
      }
      const nextLevel = level + quantity;
      if (!Number.isSafeInteger(nextLevel)) throw new Error('This level increase exceeds the local save limit.');
      const pet: OfflinePetCompanion = {
        pet_id: petId,
        data: { ...tick.petData, level: nextLevel },
        updated_at: timestamp,
      };
      const pillsRemaining = pillsAvailable - pillsUsed;
      await this.saveCarePet(slotId, pet);
      if (pillsRemaining === 0) {
        await this.database.run(
          `DELETE FROM offline_inventory WHERE slot_id = ? AND item_id = 'pet_pills'`,
          [slotId],
          false,
        );
      } else {
        await this.database.run(
          `UPDATE offline_inventory SET quantity = ?, data_json = '{}', updated_at = ?
          WHERE slot_id = ? AND item_id = 'pet_pills'`,
          [pillsRemaining, timestamp, slotId],
          false,
        );
      }
      const receipt: OfflinePetPillUseReceipt = {
        pet,
        quantity,
        pillsUsed,
        pillsRemaining,
        duplicate: false,
      };
      await this.saveCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request,
        receipt as unknown as Record<string, unknown>,
        timestamp,
      );
      return receipt;
    });
  }

  async investPetTraining(
    slotIdValue: string,
    petIdValue: string,
    stat: OfflinePetTrainingStat,
    requestIdValue: string,
  ): Promise<OfflinePetTrainingReceipt> {
    await this.initialize();
    const slotId = requiredName(slotIdValue, 'Save slot ID', 128);
    const petId = requiredName(petIdValue, 'Pet ID', 128);
    const requestId = requiredName(requestIdValue, 'Pet training request ID', 100);
    const game = 'care-pet-training';
    const request = { petId, stat };
    const idempotencyKey = `${game}:${requestId}`;

    return this.withWriteTransaction(async () => {
      const previous = await this.readCareActionReceipt(slotId, idempotencyKey, game, request);
      if (previous) {
        const pet = parseOfflinePetCompanion(previous.pet);
        if (!pet) throw new Error('The saved pet training receipt is damaged.');
        return { ...previous, pet, duplicate: true } as unknown as OfflinePetTrainingReceipt;
      }

      const active = await this.readActivePetForCare(slotId, petId, 'training');
      const trained = resolveOfflinePetTrainingInvestment(active.petData, stat);
      const timestamp = this.now();
      const pet: OfflinePetCompanion = { pet_id: petId, data: trained.petData, updated_at: timestamp };
      await this.saveCarePet(slotId, pet);
      const receipt: OfflinePetTrainingReceipt = {
        pet,
        level: trained.level,
        earnedPoints: trained.earnedPoints,
        spentPoints: trained.spentPoints,
        availablePoints: trained.availablePoints,
        stats: trained.stats,
        stat,
        duplicate: false,
      };
      await this.saveCareActionReceipt(
        slotId,
        idempotencyKey,
        game,
        request,
        receipt as unknown as Record<string, unknown>,
        timestamp,
      );
      return receipt;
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

    await this.withWriteTransaction(async () => {
      const timestamp = this.now();
      await this.saveGameStateInTransaction(
        slotId,
        normalizedFeatureKey,
        version,
        state,
        saveKind,
        timestamp,
        true,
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

