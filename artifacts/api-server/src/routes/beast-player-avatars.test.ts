import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import router from './beast-player-avatars';
import { logger } from '../lib/logger';
import type { LeaderboardProfileResponse } from '@workspace/api-zod';

test('leaderboard avatars and public profiles keep game/week scope and private account data protected', async () => {
  process.env.VITE_SUPABASE_URL = 'https://leaderboard-fixture.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-only';
  const viewer = '11111111-1111-4111-8111-111111111111';
  const alice = '22222222-2222-4222-8222-222222222222';
  const bob = '33333333-3333-4333-8333-333333333333';
  const photo = '44444444-4444-4444-8444-444444444444';
  const upstream: { path: string; body: Record<string, unknown> }[] = [];
  let privateAvatar = false, profileUnavailable = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === '127.0.0.1') return realFetch(input, init);
    assert.equal(url.hostname, 'leaderboard-fixture.invalid', 'Never contact a real service from this test');
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    upstream.push({ path: url.pathname, body });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/auth/v1/user') return json({ id: viewer });
    if (url.pathname.endsWith('/bf_ranked_state') || url.pathname.endsWith('/bf_youknow_weekly_state') || url.pathname.endsWith('/bf_minigame_weekly_state')) {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-viewer', 'Leaderboard SQL requires the viewer identity, not a service-role-only session');
    }
    if (url.pathname.endsWith('/bf_trade_market_state')) {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-viewer', 'Market visibility must use the viewer identity');
      return json({ listings: [{ seller_id: alice }, { seller_id: null }] });
    }
    if (url.pathname.endsWith('/bf_ranked_state') || url.pathname.endsWith('/bf_youknow_weekly_state')) return json({ leaderboard: [{ user_id: alice }] });
    if (url.pathname.endsWith('/bf_minigame_weekly_state')) return json({
      leaderboard: [{ user_id: body.p_game === 'blackjack' || body.p_week === '2026-10-05' ? bob : alice }],
    });
    if (url.pathname.endsWith('/bf_online_avatar_players')) {
      assert.equal(body.p_viewer, viewer);
      return json([viewer, alice]);
    }
    if (url.pathname.endsWith('/bf_profile_bfa_showcase_visible')) {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer unit-test-only', 'Only the server-side public-profile path may load selected BFA showcases');
      return json([{
        grade_copy_id: photo, grade: 10,
        card: {
          id: '55555555-5555-4555-8555-555555555555', name: 'Public Graded Card',
          species: null, art_seed: null, element: 'Earth', secondary_element: null,
          category: 'Animal', shared_image_path: 'catalog/public-card.webp', crop_x: 50, crop_y: 50,
        },
        crop: { x: 50, y: 50, zoom: 1 },
      }]);
    }
    if (url.pathname.endsWith('/bf_profile_fakimal_showcase_visible')) {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer unit-test-only');
      return json([{
        card: {
          id: '66666666-6666-4666-8666-666666666666', name: 'Public Fakimal',
          species: 'fox', art_seed: 42, element: 'Air', secondary_element: null, tertiary_element: null,
          power: 5, category: 'Fakimal', rarity: 'rare', shared_image_path: 'catalog/public-fakimal.webp',
          crop_x: 50, crop_y: 50, crop_zoom: 1, is_golden: true, is_monochrome: false,
          cosmetics: { border: 'gold', sticker: 'star' },
        },
      }]);
    }
    if (url.pathname.endsWith('/bf_player_avatar_profiles')) return json((body.p_user_ids as string[]).map(user_id => ({
      user_id, avatar_path: privateAvatar ? `${user_id}/cards/private.png` : `${user_id}/avatars/${photo}.jpg`,
      avatar_border: 'gold', avatar_hat: 'cowboy',
    })));
    if (url.pathname.startsWith('/storage/v1/object/sign/card-art/')) {
      const objectPath = decodeURIComponent(url.pathname.slice('/storage/v1/object/sign/card-art/'.length));
      return json({ signedURL: `/object/sign/card-art/${objectPath}?token=test-only` });
    }
    if (url.pathname === '/rest/v1/profiles') {
      if (url.searchParams.get('select') === 'id,username') {
        const ids = (url.searchParams.get('id') ?? '').match(/\((.*)\)/)?.[1]?.split(',') ?? [];
        return json(ids.map(id => ({ id, username: id === alice ? 'Alice' : 'Joel' })));
      }
      assert.equal(url.searchParams.get('select'), 'id,username,level,total_xp,wins,losses,matches_played');
      assert.equal(url.searchParams.get('limit'), '1');
      if (profileUnavailable) return json({ error: 'fixture failure' }, 503);
      return json([{ id: url.searchParams.get('id')!.slice(3), username: 'Alice', level: 4, total_xp: 900,
        wins: 8, losses: 2, matches_played: 10, email: 'never-return', coins: 999, private_art: 'never-return' }]);
    }
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  };
  const app = express();
  app.use((req, _res, next) => { req.log = logger; next(); });
  app.use('/api', router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/beast`;
  const get = (path: string, authenticated = true) => realFetch(`${base}${path}`, { headers: authenticated ? { Authorization: 'Bearer fixture-viewer' } : {} });
  try {
    for (const game of ['ranked', 'youknow', 'blackjack', 'chess', 'checkers', 'beastdoku', 'animalquiz']) {
      const id = game === 'blackjack' ? bob : alice;
      const response = await get(`/player-avatars?ids=${id}&game=${game}&week=2026-10-12`);
      assert.equal(response.status, 200, game);
      const data = await response.json() as { avatars: { user_id: string; avatar_url: string; avatar_hat: string }[] };
      assert.equal(data.avatars[0].user_id, id);
      assert(data.avatars[0].avatar_url.includes('/avatars/'));
      assert.equal(data.avatars[0].avatar_hat, 'cowboy');
    }
    const marketAvatarResponse = await get(`/player-avatars?ids=${alice}&scope=market`);
    assert.equal(marketAvatarResponse.status, 200, 'Active listing sellers may show their profile avatars');
    const marketAvatars = await marketAvatarResponse.json() as { avatars: { user_id: string; avatar_url: string | null }[] };
    assert.equal(marketAvatars.avatars[0].user_id, alice);
    assert(marketAvatars.avatars[0].avatar_url?.includes('/avatars/'));
    const ownAvatarResponse = await get(`/player-avatars?ids=${viewer}&scope=self`);
    assert.equal(ownAvatarResponse.status, 200, 'Players may load their own avatar without a server match');
    assert.equal((await ownAvatarResponse.json() as { avatars: { user_id: string }[] }).avatars[0].user_id, viewer);
    assert.equal((await get(`/player-avatars?ids=${alice}&scope=self`)).status, 400, 'Self-only lookup cannot expose another player');
    assert.equal((await get(`/player-avatars?ids=${viewer}&scope=self&match_id=55555555-5555-4555-8555-555555555555`)).status, 400,
      'Self-only lookup cannot be expanded with match scope');
    const matchAvatarResponse = await get('/player-avatars?ids=22222222-2222-4222-8222-222222222222&match_id=55555555-5555-4555-8555-555555555555');
    assert.equal(matchAvatarResponse.status, 200);
    const matchAvatars = await matchAvatarResponse.json() as { avatars: { user_id: string; username?: string; avatar_url: string | null }[] };
    assert.equal(matchAvatars.avatars[0].username, 'Alice');
    assert(matchAvatars.avatars[0].avatar_url?.includes('/avatars/'));
    assert.deepEqual(Object.keys(matchAvatars.avatars[0]).sort(), ['user_id', 'username', 'avatar_url', 'avatar_border', 'avatar_hat'].sort());
    assert.equal((await get('/player-avatars?ids=33333333-3333-4333-8333-333333333333&match_id=55555555-5555-4555-8555-555555555555')).status, 400,
      'Match names and avatars remain limited to the participants');
    assert.equal((await get(`/player-avatars?ids=${viewer}&scope=market`)).status, 200, 'Players may see their own listing avatar');
    const avatarProfilesBeforeInvalidMarketLookup = upstream.filter(call => call.path.endsWith('/bf_player_avatar_profiles')).length;
    assert.equal((await get(`/player-avatars?ids=${bob}&scope=market`)).status, 400, 'Unlisted players are not visible through market scope');
    assert.equal(upstream.filter(call => call.path.endsWith('/bf_player_avatar_profiles')).length, avatarProfilesBeforeInvalidMarketLookup,
      'Reject unrelated sellers before reading profile avatar data');
    assert.equal((await get(`/player-avatars?ids=${alice}&scope=market&game=chess`)).status, 400);
    assert.equal((await get(`/player-avatars?ids=${alice}&game=blackjack&week=2026-10-12`)).status, 400, 'Different boards must not share visibility caches');
    assert.equal((await get(`/player-avatars?ids=${bob}&game=chess&week=2026-10-05`)).status, 200, 'Archived board is scoped to its own week');
    assert.equal((await get(`/player-avatars?ids=${alice}&game=chess&week=2026-10-05`)).status, 400);
    for (const suffix of ['&week=chess:2026-10-12', '&week=2026-02-30', '&game=unknown']) {
      assert.equal((await get(`/player-avatars?ids=${alice}${suffix}`)).status, 400);
    }
    assert.equal((await get(`/player-avatars?ids=${alice}`, false)).status, 401);
    const profilesBefore = upstream.filter(call => call.path === '/rest/v1/profiles').length;
    assert.equal((await get(`/player-profile?user_id=${bob}&game=chess&week=2026-10-12`)).status, 404);
    assert.equal(upstream.filter(call => call.path === '/rest/v1/profiles').length, profilesBefore, 'Reject an unrelated player before reading profile data');
    assert.equal((await get(`/player-profile?user_id=${alice}&game=chess`, false)).status, 401);
    const profileResponse = await get(`/player-profile?user_id=${alice}&game=chess&week=2026-10-12`);
    assert.equal(profileResponse.status, 200);
    const { profile } = await profileResponse.json() as LeaderboardProfileResponse;
    assert.deepEqual(Object.keys(profile).sort(), ['user_id', 'username', 'level', 'total_xp', 'wins', 'losses', 'matches_played', 'avatar_url', 'avatar_border', 'avatar_hat', 'bfa_graded_cards', 'fakimal_showcase'].sort());
    assert.equal(profile.username, 'Alice');
    assert.equal(profile.wins, 8);
    assert.equal(profile.bfa_graded_cards.length, 1);
    assert.equal(profile.bfa_graded_cards[0].grade, 10);
    assert.equal(profile.bfa_graded_cards[0].card.shared_image_path, 'catalog/public-card.webp');
    assert.equal(profile.fakimal_showcase.length, 1);
    assert.equal(profile.fakimal_showcase[0].card.category, 'Fakimal');
    assert.equal(profile.fakimal_showcase[0].card.shared_image_path, 'catalog/public-fakimal.webp');
    assert.equal(profile.fakimal_showcase[0].card.is_golden, true);
    assert.deepEqual(profile.fakimal_showcase[0].card.cosmetics, { border: 'gold', sticker: 'star' });
    assert.equal((await get(`/player-profile?user_id=${viewer}&game=chess`)).status, 200, 'Own profile is safe outside the top 100');
    assert.equal((await get(`/player-profile?user_id=${alice}`)).status, 400);
    assert.equal((await get('/player-profile?user_id=not-a-uuid&game=chess')).status, 400);
    privateAvatar = true;
    const privateAvatarResponse = await (await get(`/player-profile?user_id=${alice}&game=chess`)).json() as LeaderboardProfileResponse;
    assert.equal(privateAvatarResponse.profile.avatar_url, null, 'Private card art must never be signed as a public avatar');
    privateAvatar = false;
    profileUnavailable = true;
    assert.equal((await get(`/player-profile?user_id=${alice}&game=chess`)).status, 503);
    const before = upstream.filter(call => call.path.endsWith('/bf_minigame_weekly_state') && call.body.p_week === '2026-09-28').length;
    const concurrent = await Promise.all(Array.from({ length: 6 }, () => get(`/player-avatars?ids=${alice}&game=chess&week=2026-09-28`)));
    assert(concurrent.every(response => response.status === 200));
    assert.equal(upstream.filter(call => call.path.endsWith('/bf_minigame_weekly_state') && call.body.p_week === '2026-09-28').length - before, 1, 'Share concurrent standings lookups');
  } finally {
    globalThis.fetch = realFetch;
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
