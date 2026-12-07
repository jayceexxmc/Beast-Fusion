const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);

(async () => {
  let browser, target;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('#root input[type=password]')");
    await browser.evaluate(`(async () => {
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const dom = await import('/node_modules/.vite/deps/react-dom_client.js');
      const { createRoot } = dom.default ?? dom;
      const { useLocation, useSearch } = await import('/node_modules/.vite/deps/wouter.js');
      const { requireDb } = await import('/src/lib/beast-db.ts');
      const { MinigameLeaderboardPage } = await import('/src/pages/minigame-leaderboard.tsx');
      const { YouKnowLeaderboardPage } = await import('/src/pages/youknow-leaderboard.tsx');
      const { FriendProfilePage } = await import('/src/pages/friends.tsx');
      const alice = '22222222-2222-4222-8222-222222222222';
      const bob = '33333333-3333-4333-8333-333333333333';
      const image = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#1b705b"/><circle cx="50" cy="40" r="22" fill="#f5dc8a"/><path d="M14 100q0-50 36-40 36-10 36 40" fill="#f5dc8a"/></svg>');
      window.leaderQa = { alice, bob, errors: [], avatars: [], profiles: [], rpcs: [], signs: 0, empty: false, failAvatar: false, failProfile: false };
      window.addEventListener('error', e => leaderQa.errors.push(e.message));
      window.addEventListener('unhandledrejection', e => leaderQa.errors.push(String(e.reason)));
      const db = requireDb();
      db.auth.getSession = async () => ({ data: { session: { access_token: 'fixture-session' } }, error: null });
      db.from = () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) });
      db.storage.from = () => ({ createSignedUrl: async () => { leaderQa.signs++; return { data: { signedUrl: image }, error: null }; } });
      const entries = [
        { user_id: alice, username: 'River Explorer', position: 1, wins: 12, score: 12, won_coins: 250, reward: { coins: 1000, mythics: 1 }, username_effect: null },
        { user_id: bob, username: 'No Photo Player', position: 2, wins: 9, score: 9, won_coins: 150, reward: { coins: 500, mythics: 1 }, username_effect: null },
      ];
      const publicProfile = id => ({ user_id: id, username: id === alice ? 'River Explorer' : 'No Photo Player',
        level: 12, total_xp: 4500, wins: 20, losses: 5, matches_played: 25,
        avatar_url: id === alice ? image : null, avatar_border: null, avatar_hat: null });
      db.rpc = async (name, args = {}) => {
        leaderQa.rpcs.push({ name, args });
        if (name === 'bf_friend_profile') return { data: { ...publicProfile(args.p_friend), avatar_url: 'fixture-avatar', collection_size: 17 }, error: null };
        if (name !== 'bf_minigame_weekly_state' && name !== 'bf_youknow_weekly_state') throw new Error('Unexpected fixture RPC: ' + name);
        const week = args.p_week || '2026-10-12';
        return { data: { game: args.p_game, week_start: week,
          week_end: new Date(Date.parse(week + 'T04:00:00Z') + 7 * 86400000).toISOString(),
          server_time: new Date().toISOString(), standings_updated_at: new Date().toISOString(), settled: week === '2026-10-05',
          weeks: [{ week_start: '2026-10-12', settled: false }, { week_start: '2026-10-05', settled: true }],
          leaderboard: leaderQa.empty ? [] : entries, own: { position: null, wins: 0, score: 0, won_coins: 0, reward: null, prize: null }, mythic_pool_size: 10,
        }, error: null };
      };
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = new URL(String(input), location.origin);
        const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
        if (url.pathname === '/api/beast/player-avatars') {
          const args = Object.fromEntries(url.searchParams);
          leaderQa.avatars.push(args);
          if (!['blackjack','chess','checkers','beastdoku','animalquiz','youknow'].includes(args.game) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(args.week)) throw new Error('Malformed leaderboard avatar request');
          if (leaderQa.failAvatar) return json({ error: 'Fixture unavailable' }, 503);
          return json({ avatars: [{ user_id: alice, avatar_url: image, avatar_border: null, avatar_hat: null },
            { user_id: bob, avatar_url: null, avatar_border: null, avatar_hat: null }] });
        }
        if (url.pathname === '/api/beast/player-profile') {
          leaderQa.profiles.push(Object.fromEntries(url.searchParams));
          return leaderQa.failProfile ? json({ error: 'This player is not on the selected leaderboard' }, 404)
            : json({ profile: publicProfile(url.searchParams.get('user_id')) });
        }
        if (url.pathname === '/api/beast/profile-care-showcase') return json({ profile_id: url.searchParams.get('profile_id'), pets: [{
          level: 5, xp: 90, art_url: image, card: { id: 'pet-card', name: 'Care Companion', element: 'Earth', power: 3,
            category: 'Animal', rarity: 'rare', crop_x: 50, crop_y: 50 },
        }] });
        return realFetch(input, init);
      };
      function Screen() {
        const [path] = useLocation();
        const search = useSearch();
        const key = path + '?' + search;
        if (path.startsWith('/players/')) return React.createElement(FriendProfilePage, { key, friendId: path.split('/').pop(), publicProfile: true });
        if (path.startsWith('/friends/profile/')) return React.createElement(FriendProfilePage, { key, friendId: path.split('/').pop() });
        return path === '/minigames/youknow-leaderboard' ? React.createElement(YouKnowLeaderboardPage, { key })
          : React.createElement(MinigameLeaderboardPage, { key, game: path.split('/').pop() });
      }
      const host = document.createElement('main');
      host.style.cssText = 'max-width:1100px;margin:auto;padding:12px';
      document.body.replaceChildren(host);
      const root = createRoot(host);
      leaderQa.go = path => { history.pushState(null, '', path); window.dispatchEvent(new PopStateEvent('popstate')); root.render(React.createElement(Screen)); };
      leaderQa.go('/minigames/leaderboard/chess');
    })()`);
    fs.mkdirSync('generated-artifacts/leaderboard-profiles', { recursive: true });
    const snapshot = async name => {
      await browser.evaluate('window.scrollTo(0,0);new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
      const width = await browser.evaluate('innerWidth');
      const height = await browser.evaluate('Math.min(document.documentElement.scrollHeight,1800)');
      const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
      fs.writeFileSync(`generated-artifacts/leaderboard-profiles/${name}.jpg`, Buffer.from(shot.data, 'base64'));
    };
    for (const game of ['chess', 'blackjack', 'checkers', 'beastdoku', 'animalquiz', 'youknow']) {
      await browser.evaluate(`leaderQa.go('${game === 'youknow' ? '/minigames/youknow-leaderboard' : `/minigames/leaderboard/${game}`}')`);
      await browser.wait("document.querySelectorAll('.ykl-podium a.leaderboard-profile-link').length === 2 && document.querySelector('.ykl-podium img')?.naturalWidth > 0");
      const state = await browser.evaluate(`({
        last: leaderQa.avatars.at(-1),
        links: Array.from(document.querySelectorAll('a.leaderboard-profile-link')).map(a => a.getAttribute('href')),
        photos: document.querySelectorAll('.ykl-row .player-avatar img').length,
        fallback: Array.from(document.querySelectorAll('.ykl-row .player-avatar-photo')).some(e => e.textContent === 'NP')
      })`);
      assert.equal(state.last.game, game);
      assert.equal(state.last.week, '2026-10-12');
      assert.equal(state.links.length, 4, 'Both podium and table identities are clickable');
      assert(state.links.every(href => href.startsWith('/players/') && href.includes(`game=${game}`) && href.includes('week=2026-10-12')));
      assert.equal(state.photos, 1);
      assert.equal(state.fallback, true);
      if (game === 'chess' || game === 'youknow') for (const width of [390, 1280]) {
        await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
        assert(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
        await snapshot(`${game}-${width}`);
      }
      await browser.click('a.leaderboard-profile-link');
      await browser.wait("document.querySelector('.friend-profile-page h1')?.textContent === 'River Explorer' && document.querySelector('.friend-profile-identity img')?.naturalWidth > 0");
      await browser.wait("!!document.querySelector('[data-testid=profile-care-pet-1]')");
      assert.equal(await browser.evaluate('leaderQa.profiles.at(-1).game'), game);
      assert.equal(await browser.evaluate('leaderQa.signs'), 0, 'Already signed public avatar URLs must not be signed again as storage paths');
      if (game === 'chess') for (const width of [390, 1280]) {
        await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
        assert(await browser.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Public profile fits phone and desktop');
        await snapshot(`public-profile-${width}`);
      }
      await browser.click('.friends-heading a');
      await browser.wait("document.querySelectorAll('a.leaderboard-profile-link').length === 4");
    }
    await browser.evaluate("leaderQa.go('/minigames/leaderboard/chess?week=2026-10-05')");
    await browser.wait("document.querySelector('a.leaderboard-profile-link')?.getAttribute('href').includes('week=2026-10-05')");
    await browser.click('a.leaderboard-profile-link');
    await browser.wait("!!document.querySelector('.friend-profile-page')");
    await browser.click('.friends-heading a');
    await browser.wait("document.querySelector('a.leaderboard-profile-link')?.getAttribute('href').includes('week=2026-10-05')");
    await browser.evaluate("leaderQa.failAvatar = true;leaderQa.go('/minigames/leaderboard/chess?fallback=1')");
    await browser.wait("document.querySelectorAll('a.leaderboard-profile-link').length === 4");
    assert.equal(await browser.evaluate("document.querySelectorAll('.ykl-row .player-avatar img').length"), 0, 'Missing avatar service preserves initials and profile links');
    await browser.evaluate("leaderQa.failProfile = true");
    await browser.click('a.leaderboard-profile-link');
    await browser.wait("document.querySelector('h1')?.textContent === 'Profile unavailable'");
    await browser.evaluate("leaderQa.failProfile = false;leaderQa.go('/friends/profile/' + leaderQa.alice)");
    await browser.wait("document.querySelector('.friend-profile-page')?.textContent.includes('17')");
    assert(await browser.evaluate("leaderQa.rpcs.some(call => call.name === 'bf_friend_profile')"), 'Existing friends-only profile path remains intact');
    await browser.evaluate("leaderQa.empty = true;leaderQa.go('/minigames/leaderboard/chess?empty=1')");
    await browser.wait("!!document.querySelector('[data-testid=empty-minigame-weekly]')");
    assert.deepEqual(await browser.evaluate('leaderQa.errors'), []);
    console.log('PASS real weekly boards: all five minigames + YouKnow, loaded avatars/initial fallback, podium/table profile links, public game stats/pets, archived-week return, unavailable profile, private friend route, empty board, mobile/desktop.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
