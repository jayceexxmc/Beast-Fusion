import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import router from './beast-catalog-memory';
import { logger } from '../lib/logger';

test('catalog action failures return claim-specific and saved-opening recovery guidance', async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const originalSessionSecret = process.env.SESSION_SECRET;
  const realFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://catalog-action-errors.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-only';
  delete process.env.SESSION_SECRET;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === '127.0.0.1') return realFetch(input, init);
    assert.equal(url.hostname, 'catalog-action-errors.invalid', 'Never contact a real service from this test');
    assert.equal(url.pathname, '/auth/v1/user');
    return new Response(JSON.stringify({ id: '11111111-1111-4111-8111-111111111111' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const request = (rpc: string, args: Record<string, unknown>) => realFetch(
    `http://127.0.0.1:${address.port}/api/beast/catalog/action`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ rpc, args }),
    },
  );

  try {
    const claim = await request('bf_care_claim_levels', {
      p_action: 'claim_level',
      p_payload: { request_id: 'c2500000-0000-0000-0000-000000000001', level: 1 },
    });
    assert.equal(claim.status, 503);
    const claimBody = await claim.json() as { error: string };
    assert.match(claimBody.error, /level claim/i);
    assert.match(claimBody.error, /will not award the same level twice/i);
    assert.doesNotMatch(claimBody.error, /opening/i);

    const opening = await request('bf_open_crate_inventory_item', {
      p_request: 'c2500000-0000-0000-0000-000000000002',
      p_crate: 'standard',
      p_include_state: false,
    });
    assert.equal(opening.status, 503);
    const openingBody = await opening.json() as { error: string };
    assert.equal(
      openingBody.error,
      'The catalog service is temporarily unavailable. Your saved opening can be resumed safely.',
    );
  } finally {
    globalThis.fetch = realFetch;
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
    if (originalSessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSessionSecret;
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
