import assert from 'node:assert/strict';
import test from 'node:test';
import { enforceSingleSessionForNonAdmin } from './auth-session-policy';

test('admins keep their other Supabase sessions', async () => {
  let signOutOtherSessionsCalls = 0;
  const result = await enforceSingleSessionForNonAdmin(
    async () => true,
    async () => { signOutOtherSessionsCalls += 1; },
  );

  assert.equal(result, 'admin-multiple-sessions');
  assert.equal(signOutOtherSessionsCalls, 0);
});

test('regular players revoke other sessions and keep the current one', async () => {
  let signOutOtherSessionsCalls = 0;
  const result = await enforceSingleSessionForNonAdmin(
    async () => false,
    async () => { signOutOtherSessionsCalls += 1; },
  );

  assert.equal(result, 'player-single-session');
  assert.equal(signOutOtherSessionsCalls, 1);
});

test('session cleanup does not run when the admin status check fails', async () => {
  let signOutOtherSessionsCalls = 0;
  await assert.rejects(
    enforceSingleSessionForNonAdmin(
      async () => { throw new Error('Admin status unavailable'); },
      async () => { signOutOtherSessionsCalls += 1; },
    ),
    /Admin status unavailable/,
  );

  assert.equal(signOutOtherSessionsCalls, 0);
});

test('session revocation errors are surfaced', async () => {
  await assert.rejects(
    enforceSingleSessionForNonAdmin(
      async () => false,
      async () => { throw new Error('Could not revoke other sessions'); },
    ),
    /Could not revoke other sessions/,
  );
});
