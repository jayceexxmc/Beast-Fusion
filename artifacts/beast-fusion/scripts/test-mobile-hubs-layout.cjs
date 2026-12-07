// Isolated signed-in viewport audit; no application authentication bypass.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const root = path.resolve(__dirname, '../../..');
const { Client } = require(path.resolve(root, 'node_modules/.pnpm',
  fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@')), 'node_modules/pg'));
const routes = ['/', '/collection', '/fusion', '/shop', '/store', '/trading-market',
  '/play', '/decks', '/online', '/online/join', '/minigames', '/minigames/join',
  '/minigames/chess', '/minigames/checkers', '/minigames/beastdoku', '/minigames/animal-quiz',
  '/minigames/care', '/minigames/youknow-leaderboard', '/minigames/leaderboard/blackjack',
  '/bible', '/raid', '/raids', '/bestiary', '/profile', '/history', '/settings',
  '/inbox', '/announcements', '/feedback', '/friends', '/avatar-styles', '/levels', '/odds'];
async function main() {
  const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL,
    ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true } });
  const out = root + '/generated-artifacts/mobile-hubs-layout';
  fs.mkdirSync(out, { recursive: true });
  let user, b, socket, cmd, context;
  const roomIds = [];
  try {
    await db.connect();
    const email = `mobile-layout-${crypto.randomBytes(7).toString('hex')}@example.test`;
    const password = crypto.randomBytes(24).toString('base64url');
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true,
      user_metadata: { username: 'MobileLayoutQA' } });
    if (made.error) throw made.error;
    user = made.data.user;
    const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    const initialized = await client.rpc('initialize_profile');
    if (initialized.error) throw initialized.error;
    const version = await (await fetch('http://127.0.0.1:9230/json/version')).json();
    socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
    let seq = 0; const pending = new Map();
    socket.addEventListener('message', e => {
      const m = JSON.parse(String(e.data)), p = pending.get(m.id);
      if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
    });
    cmd = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
    });
    context = (await cmd('Target.createBrowserContext')).browserContextId;
    b = await browserTab((await cmd('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, 9230);
    await b.cmd('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
    await b.navigate('/');
    await b.wait("!!document.querySelector('[data-testid=input-email]')");
    await b.fill('[data-testid=input-email]', email); await b.fill('[data-testid=input-password]', password);
    await b.click('[data-testid=button-auth-submit]');
    await b.wait("!!document.querySelector('[data-testid=link-home-minigames]')", 45000);
    await sleep(900);
    const nav = await b.evaluate(`(()=>{
      const n=document.querySelector('.mobile-nav'),r=n.getBoundingClientRect();
      return {count:n.querySelectorAll('a').length,slides:n.scrollWidth>n.clientWidth,
        primary:[...n.querySelectorAll('.mobile-nav-primary')].every(e=>{
          const a=e.getBoundingClientRect();return a.left>=r.left-1&&a.right<=r.right+1;
        })};
    })()`);
    assert(nav.count >= 14 && nav.slides && nav.primary, JSON.stringify(nav));
    const failures = [];
    const auditedRoutes = process.env.LEVEL_POPUP_ONLY || process.env.DESKTOP_ONLY || process.env.GAME_LAYOUT_ONLY ? [] : routes;
    for (const route of auditedRoutes) {
      await b.navigate(route);
      await b.wait("!!document.querySelector('.mobile-nav')&&!!document.querySelector('main h1,main h2')", 45000);
      await sleep(1000);
      const check = await b.evaluate(`({
        width:innerWidth,documentWidth:document.documentElement.scrollWidth,
        error:document.querySelector('main')?.innerText.includes('Something went wrong')??false
      })`);
      if (check.documentWidth > check.width + 1 || check.error) {
        failures.push({ route, ...check });
        fs.writeFileSync(out + '/' + route.replaceAll('/', '_') + '.png', Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      }
    }
    assert.deepEqual(failures, [], 'Hub route overflow or render error');
    if (process.env.GAME_LAYOUT_ONLY) console.log('PASS focused live-game layout checks at 360×740.');
    else console.log(`PASS ${auditedRoutes.length} signed-in hub and minigame-entry routes at ${process.env.DESKTOP_ONLY ? '1440px desktop' : '360px mobile'} with no document-width overflow or render errors.`);
    if (!process.env.LEVEL_POPUP_ONLY && !process.env.GAME_LAYOUT_ONLY) {
      await b.cmd('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      const desktopFailures = [];
      for (const route of routes) {
        console.log('Desktop route', route);
        await b.navigate(route);
        await b.wait(`location.pathname===${JSON.stringify(route)}`, 15000);
        await b.wait("!!document.querySelector('main h1,main h2,main [role=alert]')", 45000);
        await sleep(400);
        const check = await b.evaluate(`(()=>{
          const clipped=[...document.querySelectorAll('.sidebar,.mobile-top,.mobile-nav,[role="dialog"]')].filter(e=>{
            const s=getComputedStyle(e),r=e.getBoundingClientRect();
            return s.display!=='none'&&s.visibility!=='hidden'&&r.width>0&&s.position==='fixed'&&
              (r.left < -1 || r.top < -1 || r.right > innerWidth+1 || r.bottom > innerHeight+1);
          }).map(e=>({selector:e.className||e.getAttribute('role'),rect:(()=>{const r=e.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom}})()}));
          const main=document.querySelector('main'),text=main?.innerText||'';
          return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,
            error:!!main?.querySelector('[role="alert"]')||text.includes('Something went wrong'),
            hasContent:!!text.trim(),clipped};
        })()`);
        if (check.documentWidth > check.width + 1 || check.error || !check.hasContent || check.clipped.length) {
          desktopFailures.push({ route, ...check });
          fs.writeFileSync(`${out}/desktop-${route.replaceAll('/', '_') || 'home'}.png`,
            Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
        }
      }
      assert.deepEqual(desktopFailures, [], 'Desktop hub overflow, render error, or fixed content clipped by viewport');
      console.log(`PASS ${routes.length} signed-in hub and minigame-entry routes at 1440×900 with no horizontal overflow, render errors, or clipped fixed controls.`);
      await b.cmd('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
    }
    await b.navigate('/settings');
    await b.wait("!!document.querySelector('.mobile-nav [data-mobile-nav-href=\"/settings\"][aria-current=\"page\"]')");
    await sleep(900);
    assert(await b.evaluate(`(()=>{
      const n=document.querySelector('.mobile-nav'),a=n.querySelector('[aria-current=page]');
      const r=n.getBoundingClientRect(),q=a.getBoundingClientRect();
      return n.scrollLeft>0&&q.left>=r.left-1&&q.right<=r.right+1;
    })()`), 'Active secondary hub must scroll into view');
    if (!process.env.MINIGAME_LAYOUT_ONLY && !process.env.GAME_LAYOUT_ONLY) {
    await b.navigate('/');
    await b.wait("!!document.querySelector('[data-testid=link-home-minigames]')");
    // A visible static Home link can precede the initial profile load. Observe
    // the real profile before granting XP, or its first read becomes the baseline.
    await b.wait("document.querySelector('.user-mini .row-title')?.textContent==='MobileLayoutQA'", 45000);
    const baseline = (await db.query('select total_xp from public.profiles where id=$1', [user.id])).rows[0];
    const accountLevelForXp = (xp) => xp >= 252450 ? 100 + Math.floor((xp - 252450) / 5000) : (() => {
      let level = 1, remaining = Math.max(0, xp);
      while (remaining >= Math.min(5000, 100 + (level - 1) * 50)) { remaining -= Math.min(5000, 100 + (level - 1) * 50); level++; }
      return level;
    })();
    const accountXpBeforeLevel = (level) => level <= 100
      ? 100 * (level - 1) + 25 * (level - 1) * (level - 2)
      : 252450 + (level - 100) * 5000;
    const level = accountLevelForXp(Number(baseline.total_xp));
    await sleep(600);
    let targetLevel = level + 1;
    while (![10, 20, 30, 40].includes(targetLevel % 50)) targetLevel++;
    const targetXp = accountXpBeforeLevel(targetLevel);
    await db.query('update public.profiles set total_xp=$2 where id=$1', [user.id, targetXp]);
    await b.evaluate("window.dispatchEvent(new Event('beast:completion-card'))");
    try { await b.wait("!!document.querySelector('[data-testid=dialog-account-level-up]')", 45000); }
    catch (error) {
      const after = (await db.query('select level,total_xp from public.profiles where id=$1', [user.id])).rows[0];
      const display = await b.evaluate("({name:document.querySelector('.user-mini .row-title')?.textContent,level:document.querySelector('[data-testid=link-sidebar-level]')?.textContent,xp:document.querySelector('[data-testid=link-home-lifetime-xp]')?.textContent})");
      throw new Error(`${error.message}; profile ${JSON.stringify(after)}; displayed ${JSON.stringify(display)}`);
    }
    const rewardSummary = await b.evaluate("document.querySelector('[data-testid=level-up-rewards]')?.innerText || ''");
    assert(/coins/i.test(rewardSummary), `Level-up bonus missing from popup: ${rewardSummary}`);
    assert(/avatar cosmetic/i.test(rewardSummary), `Avatar milestone missing from popup: ${rewardSummary}`);
    assert(/card/i.test(rewardSummary), `Card milestone missing from popup: ${rewardSummary}`);
    for (const [width, height] of [[320, 568], [360, 740], [390, 844], [844, 390]]) {
      await b.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await sleep(1000);
      const box = await b.evaluate(`(()=>{
        const d=document.querySelector('[data-testid=dialog-account-level-up]'),r=d.getBoundingClientRect();
        const button=d.querySelector('[data-testid=button-level-up-continue]');
        button.scrollIntoView({block:'nearest'});
        const q=button.getBoundingClientRect();
        return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
          buttonTop:q.top,buttonBottom:q.bottom,scrollWidth:d.scrollWidth,clientWidth:d.clientWidth,scrollHeight:d.scrollHeight,clientHeight:d.clientHeight};
      })()`);
      assert(box.left >= 0 && box.right <= width + 1 && box.top >= 0 && box.bottom <= height + 1, `${width}x${height}: ${JSON.stringify(box)}`);
      assert(box.buttonTop >= box.top && box.buttonBottom <= box.bottom + 1 && box.scrollWidth <= box.clientWidth + 1, `Continue clipped: ${JSON.stringify(box)}`);
      assert(box.scrollHeight <= box.clientHeight + 1, `Level celebration should fit without scrolling: ${JSON.stringify(box)}`);
      fs.writeFileSync(`${out}/level-popup-${width}x${height}.png`, Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    await b.click('[data-testid=button-level-up-continue]');
    await b.wait("!document.querySelector('[data-testid=dialog-account-level-up]')");
    }
    await b.cmd('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
    const api = async (action, body) => {
      const response = await fetch(`http://127.0.0.1:80/api/beast/minigames/${action}`, {
        method: 'POST', headers: { Authorization: 'Bearer ' + signed.data.session.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Minigame ${action} failed`);
      return result;
    };
    for (const game of ['youknow', 'blackjack']) {
      // Leaving the preceding test table can charge its losing hand. Fund each
      // independent layout fixture; do not let it inherit another game's wallet.
      await db.query('update public.bf_wallets set balance=10000 where user_id=$1', [user.id]);
      const created = await api('create', { game, private: true, capacity: 4, mode: 'solo', coin_multiplier: 1 });
      const roomId = created.room.id;
      roomIds.push(roomId);
      try {
        await api('ready', { room_id: roomId, ...(game === 'blackjack' ? { bet: 10 } : {}) });
        await api('fill_bots', { room_id: roomId });
        await api('start', { room_id: roomId });
        await b.navigate('/minigames/room/' + roomId);
        await b.wait(game === 'youknow' ? "!!document.querySelector('[data-testid=text-youknow-turn-progress]')" : "!!document.querySelector('.mg-bj')", 45000);
        await sleep(1200);
        assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'), false, game + ' overflow');
        if (game === 'youknow') {
          assert((await b.evaluate("document.querySelector('[data-testid=text-youknow-turn-progress]').textContent")).includes('/ 60'));
          await b.evaluate("document.querySelector('.ykat-hand-panel')?.scrollIntoView({block:'end'})");
          await sleep(250);
          const handLayout = await b.evaluate(`(()=>{
            const panel=document.querySelector('.ykat-hand-panel'),field=document.querySelector('.ykat-ring'),nav=document.querySelector('.mobile-nav');
            if(!panel||!field||!nav)return {missing:true,panel:!!panel,field:!!field,nav:!!nav};
            const p=panel.getBoundingClientRect(),f=field.getBoundingClientRect();
            return {panel:{left:p.left,top:p.top,right:p.right,bottom:p.bottom},field:{top:f.top,bottom:f.bottom},
              viewport:[innerWidth,innerHeight],navDisplay:getComputedStyle(nav).display};
          })()`);
          assert(!handLayout.missing, `YouKnow hand, play field and mobile navigation should render: ${JSON.stringify(handLayout)}`);
          assert.equal(handLayout.navDisplay, 'none', 'Active YouKnow play should not let the mobile navigation cover the hand');
          assert(handLayout.panel.left >= 0 && handLayout.panel.right <= handLayout.viewport[0] + 1 && handLayout.panel.top >= 0 && handLayout.panel.bottom <= handLayout.viewport[1] + 1,
            `YouKnow hand controls must scroll fully above the viewport edge: ${JSON.stringify(handLayout)}`);
          assert(handLayout.panel.top >= handLayout.field.bottom - 1, `YouKnow hand must not cover the play field: ${JSON.stringify(handLayout)}`);
        }
        else assert(await b.evaluate("[...document.querySelectorAll('.mg-bj-players .bj-username')].every(e=>e.getBoundingClientRect().width>=40)"), 'Opponent names squeezed into single-letter columns');
        fs.writeFileSync(`${out}/${game}-360x740.png`, Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      } finally { await api('leave', { room_id: roomId }); }
    }
    console.log(`PASS ${auditedRoutes.length} signed-in hub/game-entry routes; mobile navigation and active-tab scrolling; ${process.env.MINIGAME_LAYOUT_ONLY || process.env.GAME_LAYOUT_ONLY ? 'level popup omitted' : 'level popup at four portrait/landscape viewports'}; live YouKnow hand/navigation bounds and Blackjack layouts at 360px.`);
  } finally {
    b?.close();
    if (context) await cmd('Target.disposeBrowserContext', { browserContextId: context });
    socket?.close();
    // Auth deletion nulls room/seat references instead of removing tables; clear
    // only this test account's tracked rooms before it is deleted.
    if (user && roomIds.length) await db.query('delete from public.bf_mini_rooms where id=any($1::uuid[]) and host_id=$2', [roomIds, user.id]);
    await db.end().catch(() => {});
    if (user) {
      const removed = await admin.auth.admin.deleteUser(user.id);
      if (removed.error) throw removed.error;
    }
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
