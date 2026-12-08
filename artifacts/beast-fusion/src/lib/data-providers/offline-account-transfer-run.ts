import type { SupabaseClient } from '@supabase/supabase-js';
import type { OfflineDataProvider, OfflinePlayerProfile } from './contracts';
import {
  createOfflineAccountTransferFromSnapshot,
  type OfflineAccountTransferResult,
} from './offline-account-archive';
import {
  createSupabaseArtworkDownloader,
  removeStagedOfflineAccountArtwork,
  stageOfflineAccountArtwork,
  type OfflineArtworkStageResult,
} from './offline-artwork-staging';
import {
  readOfflineAccountSourceSnapshot,
  type OfflineAccountSourceSnapshot,
} from './supabase-transfer-source';

export type OfflineAccountTransferRunResult = {
  profile: OfflinePlayerProfile;
  transferId: string;
  omissions: string[];
  artworkManifest: OfflineArtworkStageResult['manifest'];
  credentialsCleared: boolean;
};

type TransferImporter = Pick<OfflineDataProvider, 'importAccountTransfer'>;

export type OfflineAccountTransferRunDependencies = {
  readSnapshot?: (db: SupabaseClient) => Promise<OfflineAccountSourceSnapshot>;
  stageArtwork?: (db: SupabaseClient, paths: string[]) => Promise<OfflineArtworkStageResult>;
  removeArtwork?: (staged: OfflineArtworkStageResult) => Promise<void>;
  createTransfer?: (
    snapshot: OfflineAccountSourceSnapshot,
    stagedArtwork: Record<string, string>,
  ) => Promise<OfflineAccountTransferResult>;
};

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : 'The account transfer could not be completed.';
}

async function stageAccountArtwork(
  db: SupabaseClient,
  paths: string[],
): Promise<OfflineArtworkStageResult> {
  return stageOfflineAccountArtwork(paths, {
    download: createSupabaseArtworkDownloader(db),
  });
}

export async function importOnlineAccountToOffline(
  db: SupabaseClient,
  importer: TransferImporter,
  dependencies: OfflineAccountTransferRunDependencies = {},
): Promise<OfflineAccountTransferRunResult> {
  let staged: OfflineArtworkStageResult | undefined;
  let profile: OfflinePlayerProfile | undefined;
  let transferId = '';
  let omissions: string[] = [];
  let operationFailure: unknown;

  try {
    const snapshot = await (dependencies.readSnapshot ?? readOfflineAccountSourceSnapshot)(db);
    staged = await (dependencies.stageArtwork ?? stageAccountArtwork)(db, snapshot.artworkPaths);
    const transferResult = await (dependencies.createTransfer ?? createOfflineAccountTransferFromSnapshot)(
      snapshot,
      staged.localPathBySourcePath,
    );
    const importedProfile = await importer.importAccountTransfer(transferResult.transfer);
    profile = importedProfile;
    transferId = transferResult.transfer.transferId;
    omissions = transferResult.omissions;
  } catch (cause) {
    operationFailure = cause;
    if (staged) {
      try {
        await (dependencies.removeArtwork ?? removeStagedOfflineAccountArtwork)(staged);
      } catch (cleanupCause) {
        operationFailure = new Error(
          `${errorMessage(cause)} Temporary offline artwork cleanup also failed: ${errorMessage(cleanupCause)}`,
        );
      }
    }
  }

  let credentialsCleared = false;
  try {
    const { error } = await db.auth.signOut({ scope: 'local' });
    if (error) throw error;
    credentialsCleared = true;
  } catch {
    // The transfer client must be created with session persistence disabled.
    // A failed in-memory sign-out must not turn a committed local import into a retry.
  }

  if (operationFailure) {
    const suffix = credentialsCleared ? '' : ' The temporary sign-in could not be cleared from memory.';
    throw new Error(`${errorMessage(operationFailure)}${suffix}`);
  }
  if (!profile || !transferId) throw new Error('The account transfer did not create a local profile.');

  return {
    profile,
    transferId,
    omissions,
    artworkManifest: staged?.manifest ?? [],
    credentialsCleared,
  };
}
