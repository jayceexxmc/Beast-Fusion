import type { OfflineDataProvider, OfflinePlayerProfile } from './contracts';
import { OFFLINE_ACCOUNT_TRANSFER_FORMAT } from './offline-account-transfer';

export type OfflineProfileImporter = Pick<
  OfflineDataProvider,
  'importProfile' | 'importAccountTransfer'
>;

export function importOfflineProfile(
  importer: OfflineProfileImporter,
  input: unknown,
): Promise<OfflinePlayerProfile> {
  const isAccountTransfer = Boolean(
    input
    && typeof input === 'object'
    && !Array.isArray(input)
    && 'format' in input
    && input.format === OFFLINE_ACCOUNT_TRANSFER_FORMAT,
  );
  return isAccountTransfer
    ? importer.importAccountTransfer(input)
    : importer.importProfile(input);
}
