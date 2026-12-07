import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import router from './beast-profile-care-showcase';
import { logger } from '../lib/logger';

test('Care Den showcase accepts Fakimal cards and distinguishes empty data from an unavailable service', async () => {
  process.env.VITE_SUPABASE_URL = 'https://care-showcase-fixture.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-only';
  const profileId = '11111111-1111-4111-8111-111111111111';
  let mode: 'populated' | 'empty' | 'failure' = 'populated';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === '127.0.0.1') return realFetch(input, init);
    assert.equal(url.hostname, 'care-showcase-fixture.invalid', 'Never contact a real service from this test');
    if (url.pathname === '/storage/v1/object/sign/catalog-art/catalog/shared-fakimal.webp') {
      assert.equal(init?.method, 'POST');
      return new Response(JSON.stringify({
        signedURL: '/object/sign/catalog-art/catalog/shared-fakimal.webp?token=test-only',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    assert.equal(url.pathname, '/rest/v1/rpc/bf_profile_care_showcase');
    assert.deepEqual(JSON.parse(String(init?.body)), { p_profile: profileId });
    if (mode === 'failure') throw new Error('fixture network failure');
    const pet = (id: string, name: string, rarity: string, imagePath: string, sharedImagePath: string | null) => ({
      level: 4,
      xp: 280,
      card: {
        id,
        name,
        nickname: null,
        pet_nickname: null,
        element: 'Air',
        secondary_element: null,
        tertiary_element: null,
        power: 5,
        category: 'Fakimal',
        rarity,
        crop_x: 50,
        crop_y: 50,
        cosmetics: {},
      },
      art: { image_path: imagePath, shared_image_path: sharedImagePath },
    });
    const result = mode === 'empty' ? [] : [
      pet('22222222-2222-4222-8222-222222222222', 'Private Fakimal', 'one_of_one', 'owner/private-art.webp', null),
      pet('33333333-3333-4333-8333-333333333333', 'Shared Fakimal', 'rare', 'owner/private-art.webp', 'catalog/shared-fakimal.webp'),
    ];
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const app = express();
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const request = () => realFetch(`http://127.0.0.1:${address.port}/api/beast/profile-care-showcase?profile_id=${profileId}`);
  try {
    const populated = await request();
    assert.equal(populated.status, 200);
    const populatedBody = await populated.json() as { pets: { card: { category: string; name: string; rarity: string }; art_url: string | null }[] };
    assert.equal(populatedBody.pets.length, 2);
    assert.equal(populatedBody.pets[0].card.category, 'Fakimal');
    assert.equal(populatedBody.pets[0].card.rarity, 'one_of_one');
    assert.equal(populatedBody.pets[0].art_url, null, 'Private Fakimal artwork must not be signed into a public profile');
    assert.equal(populatedBody.pets[1].card.name, 'Shared Fakimal');
    assert.match(populatedBody.pets[1].art_url ?? '', /catalog-art\/catalog\/shared-fakimal\.webp/);

    mode = 'empty';
    const empty = await request();
    assert.equal(empty.status, 200);
    assert.deepEqual(await empty.json(), { pets: [] });

    mode = 'failure';
    const failed = await request();
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { error: 'The Care Den profile showcase is temporarily unavailable.' });
  } finally {
    globalThis.fetch = realFetch;
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
