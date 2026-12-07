import type { OfflineSaveSlot } from './contracts';

export const OFFLINE_SAVE_ARCHIVE_FORMAT = 'beast-fusion-offline-save';
export const OFFLINE_SAVE_ARCHIVE_VERSION = 1;
export const MAX_OFFLINE_SAVE_ARCHIVE_BYTES = 20_000_000;

export type SaveArchiveValue = string | number | null;
export type SaveArchiveRow = Record<string, SaveArchiveValue>;

export const OFFLINE_SAVE_TABLES = [
  {
    key: 'wallets',
    table: 'offline_wallets',
    columns: ['currency', 'balance', 'updated_at'],
  },
  {
    key: 'currencyLedger',
    table: 'offline_currency_ledger',
    columns: ['id', 'currency', 'delta', 'balance_after', 'reason', 'idempotency_key', 'created_at'],
  },
  {
    key: 'inventory',
    table: 'offline_inventory',
    columns: ['item_id', 'quantity', 'data_json', 'updated_at'],
  },
  {
    key: 'cards',
    table: 'offline_cards',
    columns: ['card_id', 'quantity', 'data_json', 'updated_at'],
  },
  {
    key: 'gradedCopies',
    table: 'offline_graded_card_copies',
    columns: ['id', 'card_id', 'grade', 'status', 'data_json', 'updated_at'],
  },
  {
    key: 'decks',
    table: 'offline_decks',
    columns: ['deck_id', 'name', 'card_ids_json', 'updated_at'],
  },
  {
    key: 'pets',
    table: 'offline_pets',
    columns: ['pet_id', 'data_json', 'updated_at'],
  },
  {
    key: 'gameResults',
    table: 'offline_game_results',
    columns: ['id', 'game', 'result_json', 'idempotency_key', 'created_at'],
  },
  {
    key: 'raidProgress',
    table: 'offline_raid_progress',
    columns: ['raid_id', 'data_json', 'updated_at'],
  },
  {
    key: 'achievements',
    table: 'offline_achievements',
    columns: ['achievement_id', 'unlocked_at', 'data_json'],
  },
  {
    key: 'cosmetics',
    table: 'offline_cosmetics',
    columns: ['cosmetic_id', 'data_json', 'updated_at'],
  },
  {
    key: 'gameState',
    table: 'offline_game_state',
    columns: ['feature_key', 'version', 'state_json', 'save_kind', 'updated_at'],
  },
  {
    key: 'recoverySnapshots',
    table: 'offline_recovery_snapshots',
    columns: ['id', 'feature_key', 'version', 'state_json', 'save_kind', 'created_at'],
  },
] as const;

export type OfflineSaveTableKey = (typeof OFFLINE_SAVE_TABLES)[number]['key'];

export type OfflineSaveArchive = {
  format: typeof OFFLINE_SAVE_ARCHIVE_FORMAT;
  formatVersion: typeof OFFLINE_SAVE_ARCHIVE_VERSION;
  schemaVersion: number;
  exportedAt: string;
  profile: {
    username: string;
    created_at: string;
    updated_at: string;
  };
  slots: Array<Pick<
    OfflineSaveSlot,
    'label' | 'total_xp' | 'level' | 'wins' | 'losses' | 'matches_played' | 'created_at' | 'updated_at'
  > & {
    tables: Record<OfflineSaveTableKey, SaveArchiveRow[]>;
  }>;
  settings: Array<{
    key: string;
    value_json: string;
    updated_at: string;
  }>;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredText(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength || value.includes('\0')) {
    throw new Error(`The save file has an invalid ${field}.`);
  }
  return value;
}

function timestamp(value: unknown, field: string): string {
  const text = requiredText(value, field, 64);
  if (!Number.isFinite(Date.parse(text))) throw new Error(`The save file has an invalid ${field}.`);
  return text;
}

function nonNegativeInteger(value: unknown, field: string, minimum = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) {
    throw new Error(`The save file has an invalid ${field}.`);
  }
  return value as number;
}

function validateArchiveRow(
  value: unknown,
  columns: readonly string[],
  rowName: string,
): SaveArchiveRow {
  if (!isObject(value)) throw new Error(`The save file contains an invalid ${rowName} record.`);
  const keys = Object.keys(value).sort();
  const expected = [...columns].sort();
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) {
    throw new Error(`The save file contains an incomplete ${rowName} record.`);
  }

  const row: SaveArchiveRow = {};
  for (const column of columns) {
    const entry = value[column];
    if (
      entry !== null &&
      typeof entry !== 'string' &&
      (typeof entry !== 'number' || !Number.isFinite(entry))
    ) {
      throw new Error(`The save file contains an invalid ${rowName} value.`);
    }
    if (typeof entry === 'string' && column.endsWith('_json')) {
      try {
        JSON.parse(entry);
      } catch {
        throw new Error(`The save file contains damaged ${rowName} data.`);
      }
    }
    row[column] = entry as SaveArchiveValue;
  }
  return row;
}

export function parseOfflineSaveArchive(
  input: unknown,
  currentSchemaVersion: number,
): OfflineSaveArchive {
  let inputSize: number;
  try {
    inputSize = new TextEncoder().encode(JSON.stringify(input)).byteLength;
  } catch {
    throw new Error('The save file could not be read.');
  }
  if (inputSize > MAX_OFFLINE_SAVE_ARCHIVE_BYTES) throw new Error('The save file is too large.');
  if (!isObject(input) || input.format !== OFFLINE_SAVE_ARCHIVE_FORMAT) {
    throw new Error('This is not a Beast Fusion offline save file.');
  }
  if (input.formatVersion !== OFFLINE_SAVE_ARCHIVE_VERSION) {
    throw new Error('This save file version is not supported.');
  }
  const schemaVersion = nonNegativeInteger(input.schemaVersion, 'database version', 1);
  if (schemaVersion > currentSchemaVersion) {
    throw new Error('This save was made with a newer version of Beast Fusion.');
  }
  const exportedAt = timestamp(input.exportedAt, 'export date');
  if (!isObject(input.profile)) throw new Error('The save file is missing its player profile.');

  const username = requiredText(input.profile.username, 'player name', 32).trim();
  const profileCreatedAt = timestamp(input.profile.created_at, 'profile date');
  const profileUpdatedAt = timestamp(input.profile.updated_at, 'profile update date');
  if (!Array.isArray(input.slots) || input.slots.length < 1 || input.slots.length > 50) {
    throw new Error('The save file must contain between 1 and 50 save slots.');
  }

  const labels = new Set<string>();
  let totalRows = 0;
  const slots = input.slots.map((rawSlot, slotIndex) => {
    if (!isObject(rawSlot) || !isObject(rawSlot.tables)) {
      throw new Error(`The save file has an invalid save slot at position ${slotIndex + 1}.`);
    }
    const label = requiredText(rawSlot.label, 'save name', 32).trim();
    const normalizedLabel = label.toLocaleLowerCase();
    if (labels.has(normalizedLabel)) throw new Error('The save file has duplicate save names.');
    labels.add(normalizedLabel);
    const slot = {
      label,
      total_xp: nonNegativeInteger(rawSlot.total_xp, 'player XP'),
      level: nonNegativeInteger(rawSlot.level, 'player level', 1),
      wins: nonNegativeInteger(rawSlot.wins, 'win count'),
      losses: nonNegativeInteger(rawSlot.losses, 'loss count'),
      matches_played: nonNegativeInteger(rawSlot.matches_played, 'match count'),
      created_at: timestamp(rawSlot.created_at, 'save creation date'),
      updated_at: timestamp(rawSlot.updated_at, 'save update date'),
      tables: {} as Record<OfflineSaveTableKey, SaveArchiveRow[]>,
    };

    for (const tableSpec of OFFLINE_SAVE_TABLES) {
      const rawRows = rawSlot.tables[tableSpec.key];
      if (!Array.isArray(rawRows) || rawRows.length > 100_000) {
        throw new Error(`The save file has invalid ${tableSpec.key} data.`);
      }
      totalRows += rawRows.length;
      if (totalRows > 250_000) throw new Error('The save file contains too many records.');
      slot.tables[tableSpec.key] = rawRows.map((row) =>
        validateArchiveRow(row, tableSpec.columns, tableSpec.key),
      );
    }
    if (Object.keys(rawSlot.tables).length !== OFFLINE_SAVE_TABLES.length) {
      throw new Error('The save file contains unsupported data.');
    }
    return slot;
  });

  if (!Array.isArray(input.settings) || input.settings.length > 2_000) {
    throw new Error('The save file contains invalid player settings.');
  }
  const settings = input.settings.map((setting) => {
    if (!isObject(setting)) throw new Error('The save file contains an invalid player setting.');
    const record = validateArchiveRow(setting, ['key', 'value_json', 'updated_at'], 'player setting');
    requiredText(record.key, 'setting name', 120);
    requiredText(record.value_json, 'setting data', MAX_OFFLINE_SAVE_ARCHIVE_BYTES);
    timestamp(record.updated_at, 'setting date');
    try {
      JSON.parse(record.value_json as string);
    } catch {
      throw new Error('The save file contains damaged player settings.');
    }
    return {
      key: record.key as string,
      value_json: record.value_json as string,
      updated_at: record.updated_at as string,
    };
  });

  return {
    format: OFFLINE_SAVE_ARCHIVE_FORMAT,
    formatVersion: OFFLINE_SAVE_ARCHIVE_VERSION,
    schemaVersion,
    exportedAt,
    profile: {
      username,
      created_at: profileCreatedAt,
      updated_at: profileUpdatedAt,
    },
    slots,
    settings,
  };
}
