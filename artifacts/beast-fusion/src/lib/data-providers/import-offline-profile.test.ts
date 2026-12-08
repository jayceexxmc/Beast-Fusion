import assert from 'node:assert/strict';
import test from 'node:test';
import type { OfflinePlayerProfile } from './contracts';
import { OFFLINE_ACCOUNT_TRANSFER_FORMAT } from './offline-account-transfer';
import { importOfflineProfile } from './import-offline-profile';

const profile: OfflinePlayerProfile = {
  id: 'local-player',
  username: 'Player',
  avatar_url: null,
  total_xp: 0,
  level: 1,
  wins: 0,
  losses: 0,
  matches_played: 0,
  created_at: '2026-12-07T00:00:00.000Z',
  updated_at: '2026-12-07T00:00:00.000Z',
};

function createImporter() {
  const calls: string[] = [];
  return {
    calls,
    importer: {
      importProfile: async () => {
        calls.push('save');
        return profile;
      },
      importAccountTransfer: async () => {
        calls.push('account-transfer');
        return profile;
      },
    },
  };
}

test('account transfer packages use the one-time transfer importer', async () => {
  const { calls, importer } = createImporter();
  const result = await importOfflineProfile(importer, { format: OFFLINE_ACCOUNT_TRANSFER_FORMAT });
  assert.equal(result, profile);
  assert.deepEqual(calls, ['account-transfer']);
});

test('ordinary local save archives use the regular save importer', async () => {
  const { calls, importer } = createImporter();
  const result = await importOfflineProfile(importer, { format: 'beast-fusion-offline-save' });
  assert.equal(result, profile);
  assert.deepEqual(calls, ['save']);
});

test('unrecognized input is passed to archive validation without treating it as a transfer', async () => {
  const { calls, importer } = createImporter();
  await importOfflineProfile(importer, null);
  assert.deepEqual(calls, ['save']);
});
