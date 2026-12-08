import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OfflinePlayerProfile } from './contracts';
import type { OfflineAccountTransferResult } from './offline-account-archive';
import type { OfflineArtworkStageResult } from './offline-artwork-staging';
import type { OfflineAccountSourceSnapshot } from './supabase-transfer-source';
import { importOnlineAccountToOffline } from './offline-account-transfer-run';

function createSnapshot(): OfflineAccountSourceSnapshot {
  return {
    sourceAccountId: 'online-only-in-memory',
    capturedAt: '2026-12-07T12:00:00.000Z',
    profile: { username: 'Player' },
    cards: [],
    gradedCopies: [],
    gradedCopiesExcludedInTrade: 0,
    decks: [],
    coinWallet: null,
    careWallet: null,
    companions: [],
    petSlots: [],
    activeCare: null,
    careBreeding: null,
    inventory: {
      crate_items: [],
      ranked_items: {},
      graded_packs: [],
      treasures: [],
      treasure_favorites: [],
    },
    cosmeticItems: [],
    freeOutlineAssignments: [],
    borderlessCardIds: [],
    ownedVariants: [],
    equippedVariants: [],
    questAssignments: [],
    lifetimeQuestProgress: [],
    questClaims: [],
    questStateCapturedAt: '2026-12-07T12:00:00.000Z',
    trophyWars: { ownedTrophies: [], progress: [], teams: [] },
    artworkPaths: ['cards/example.webp'],
    omissions: [],
  };
}

function createDb(signOut: () => Promise<{ error: Error | null }>) {
  return { auth: { signOut } } as unknown as SupabaseClient;
}

function createStage(): OfflineArtworkStageResult {
  return {
    namespace: 'transfer-12345678',
    localPathBySourcePath: { 'cards/example.webp': 'offline-assets/transfer-12345678/example.webp' },
    manifest: [{
      sourcePath: 'cards/example.webp',
      localPath: 'offline-assets/transfer-12345678/example.webp',
      format: 'webp',
      mimeType: 'image/webp',
      sourceBytes: 12,
      storedBytes: 12,
      sha256: 'a'.repeat(64),
      optimized: false,
    }],
    totalSourceBytes: 12,
    totalStoredBytes: 12,
  };
}

function createTransferResult(): OfflineAccountTransferResult {
  return {
    transfer: {
      format: 'beast-fusion-account-transfer',
      formatVersion: 1,
      accountDigest: 'b'.repeat(64),
      transferId: 'c3d15170-74d8-4d34-a56e-e1a3bd428e61',
      exportedAt: '2026-12-07T12:00:00.000Z',
      archiveSha256: 'd'.repeat(64),
      archive: {} as OfflineAccountTransferResult['transfer']['archive'],
    },
    omissions: ['mode-specific progress is not included'],
  };
}

const profile: OfflinePlayerProfile = {
  id: 'offline-profile',
  username: 'Player',
  created_at: '2026-12-07T12:00:00.000Z',
  updated_at: '2026-12-07T12:00:00.000Z',
  total_xp: 0,
  level: 1,
  wins: 0,
  losses: 0,
  matches_played: 0,
  avatar_url: null,
};

test('one-time account transfer stages art, imports locally, and clears temporary auth', async () => {
  const calls: string[] = [];
  const result = await importOnlineAccountToOffline(
    createDb(async () => {
      calls.push('sign-out');
      return { error: null };
    }),
    {
      importAccountTransfer: async (transfer) => {
        calls.push('import');
        assert.equal(transfer.transferId, 'c3d15170-74d8-4d34-a56e-e1a3bd428e61');
        return profile;
      },
    },
    {
      readSnapshot: async () => {
        calls.push('read');
        return createSnapshot();
      },
      stageArtwork: async (_db, paths) => {
        calls.push('stage');
        assert.deepEqual(paths, ['cards/example.webp']);
        return createStage();
      },
      createTransfer: async (_snapshot, artwork) => {
        calls.push('create');
        assert.equal(artwork['cards/example.webp'], createStage().manifest[0]?.localPath);
        return createTransferResult();
      },
    },
  );

  assert.deepEqual(calls, ['read', 'stage', 'create', 'import', 'sign-out']);
  assert.equal(result.profile.id, 'offline-profile');
  assert.equal(result.credentialsCleared, true);
  assert.deepEqual(result.omissions, ['mode-specific progress is not included']);
  assert.equal(result.artworkManifest.length, 1);
});

test('failed local import removes staged art and still clears temporary auth', async () => {
  const calls: string[] = [];
  await assert.rejects(
    importOnlineAccountToOffline(
      createDb(async () => {
        calls.push('sign-out');
        return { error: null };
      }),
      {
        importAccountTransfer: async () => {
          calls.push('import');
          throw new Error('SQLite is unavailable.');
        },
      },
      {
        readSnapshot: async () => createSnapshot(),
        stageArtwork: async () => createStage(),
        createTransfer: async () => createTransferResult(),
        removeArtwork: async (staged) => {
          calls.push('remove-artwork');
          assert.equal(staged.manifest.length, 1);
        },
      },
    ),
    /SQLite is unavailable/i,
  );

  assert.deepEqual(calls, ['import', 'remove-artwork', 'sign-out']);
});

test('a completed local transfer is not repeated when temporary sign-out fails', async () => {
  let importCount = 0;
  const result = await importOnlineAccountToOffline(
    createDb(async () => ({ error: new Error('No network available.') })),
    {
      importAccountTransfer: async () => {
        importCount += 1;
        return profile;
      },
    },
    {
      readSnapshot: async () => createSnapshot(),
      stageArtwork: async () => createStage(),
      createTransfer: async () => createTransferResult(),
    },
  );

  assert.equal(importCount, 1);
  assert.equal(result.credentialsCleared, false);
});
