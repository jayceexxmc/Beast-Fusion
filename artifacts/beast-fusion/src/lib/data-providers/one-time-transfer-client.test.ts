import assert from 'node:assert/strict';
import test from 'node:test';
import { ONE_TIME_TRANSFER_AUTH_OPTIONS } from './one-time-transfer-client';

test('one-time transfer sessions are never persisted or refreshed', () => {
  assert.deepEqual(ONE_TIME_TRANSFER_AUTH_OPTIONS.auth, {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  });
});
