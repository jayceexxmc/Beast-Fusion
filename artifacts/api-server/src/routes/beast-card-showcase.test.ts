import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import router from './beast-card-showcase';
import { logger } from '../lib/logger';

test('Card Showcase signs private card art only for its owner and keeps shared art public', async () => {
  process.env.VITE_SUPABASE_URL = 'https://card-showcase-fixture.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-only';
  const viewerId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';
  const token = 'fixture-access-token';
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === '127.0.0.1') return realFetch(input, init);
    assert.equal(url.hostname, 'card-showcase-fixture.invalid', 'Never contact a real service from this test');
    if (url.pathname === '/auth/v1/user') {
      assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${token}`);
      return new Response(JSON.stringify({ id: viewerId }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      const key = url.pathname.slice('/storage/v1/object/sign/'.length);
      assert.ok(key === `card-art/${viewerId}/private/owner.webp` || key === 'catalog-art/catalog/shared.webp',
        `Unexpected artwork signing request: ${key}`);
      return new Response(JSON.stringify({ signedURL: `/object/sign/${key}?token=test-only` }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    assert.equal(url.pathname, '/rest/v1/rpc/bf_card_showcase_page');
    assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${token}`);
    const card = (id: string, ownerImagePath: string | null, sharedImagePath: string | null) => ({
      id,
      name: id === '33333333-3333-4333-8333-333333333333' ? 'My card' : 'Other card',
      nickname: null,
      species: null,
      scientific_name: null,
      element: 'Air',
      secondary_element: null,
      tertiary_element: null,
      category: 'Animal',
      rarity: 'rare',
      power: 5,
      is_golden: false,
      is_monochrome: false,
      standalone_variant_id: null,
      art_seed: null,
      crop_x: 50,
      crop_y: 50,
      crop_zoom: 1,
      owner_image_path: ownerImagePath,
      shared_image_path: sharedImagePath,
      cosmetics: {},
    });
    const ownCard = card('33333333-3333-4333-8333-333333333333', `${viewerId}/private/owner.webp`, 'catalog/shared.webp');
    return new Response(JSON.stringify({
      entries: [
        { listing_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', owner_id: viewerId, username: 'Owner', listed_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-08T00:00:00Z', likes_count: 1, likes_today: 1, liked_by_me: false, is_mine: true, card: ownCard },
        { listing_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', owner_id: otherId, username: 'Other', listed_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-08T00:00:00Z', likes_count: 1, likes_today: 1, liked_by_me: false, is_mine: false, card: card('44444444-4444-4444-8444-444444444444', `${otherId}/private/other.webp`, 'catalog/shared.webp') },
      ],
      page: 1,
      page_size: 10,
      total_entries: 2,
      total_pages: 1,
      sort: 'most_liked',
      seed: 0,
      my_listing: { listing_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', card_id: '33333333-3333-4333-8333-333333333333', listed_at: '2026-12-01T00:00:00Z', expires_at: '2026-12-08T00:00:00Z', likes_count: 1, likes_today: 1, card: ownCard },
      can_list: false,
      next_listing_at: null,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const app = express();
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  try {
    const response = await realFetch(`http://127.0.0.1:${address.port}/api/beast/card-showcase`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 200);
    const body = await response.json() as {
      entries: { owner_id: string; card: { art_url: string | null; owner_image_path?: string } | null }[];
      my_listing: { card: { art_url: string | null; owner_image_path?: string } | null } | null;
    };
    assert.match(body.entries[0].card?.art_url ?? '', /card-art\/11111111-1111-4111-8111-111111111111\/private\/owner\.webp/);
    assert.equal(body.entries[0].card?.owner_image_path, undefined, 'Raw owner art paths must not be returned');
    assert.match(body.entries[1].card?.art_url ?? '', /catalog-art\/catalog\/shared\.webp/);
    assert.equal(body.entries[1].card?.owner_image_path, undefined, 'Other owners’ private paths must not be returned');
    assert.match(body.my_listing?.card?.art_url ?? '', /card-art\/11111111-1111-4111-8111-111111111111\/private\/owner\.webp/);
  } finally {
    globalThis.fetch = realFetch;
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
