// Real Auth + two isolated browser contexts + real private-room API.
// Run with the development app/API running and Chromium CDP on BROWSER_PORT
// (default 9231). Requires existing Supabase secrets and SUPABASE_CA_FILE
// (default /tmp/supabase-ca.crt, official public CA). Never target production.
// SQL only seeds/deletes the exact private fixture owned by disposable users.
// No reward/configuration writes, finished games, auth bypass or mocked responses.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const root = path.resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('pg@'));
const { Client } = require(path.join(root, `node_modules/.pnpm/${pgDir}/node_modules/pg`));
const out = path.join(root, 'generated-artifacts/youknow-motion-sessions');
const testId = crypto.randomBytes(6).toString('hex');
const testCard = (id, color = 'red', value = '5') => ({
  id: `motion-${testId}-${id}`, name: `Motion QA ${id}`, element: 'Water',
  art_seed: 1, rank: 5, label: value, color, value,
  image_path: null, shared_image_path: null,
});

async function trustedClick(b, selector) {
  await b.wait(`!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`);
  if (selector.includes('card-mini-'))
    await b.wait(`document.querySelector(${JSON.stringify(selector)})?.closest('.ykat-slot')?.classList.contains('is-playable')`);
  await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',inline:'center',behavior:'instant'})`);
  await sleep(180); // finish the slot's own/waiting position transition
  const point = await b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  assert(await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).contains(document.elementFromPoint(${point.x},${point.y}))`), `Click is obscured: ${selector}`);
  await b.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
  await b.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
}

async function main() {
  assert.notEqual(process.env.REPLIT_DEPLOYMENT, '1', 'Development-only regression');
  const users = [], browsers = [], contexts = [], rooms = new Set();
  const errors = [], pendingBodies = new Set();
  let db, socket, command, rid, original, privacyFixture, activeMode, step = 100;
  const captured = new Set();
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false }, global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(20000) }) },
  });
  async function api(action, body, user = users[0]) {
    const r = await fetch(`http://127.0.0.1:80/api/beast/minigames/${action}`, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await r.json();
    assert(r.ok, `${action.split('?')[0]} failed (${r.status}): ${data.error || 'unexpected response'}`);
    return data;
  }
  async function current() {
    return (await db.query('select state from public.bf_mini_rooms where id=$1', [rid])).rows[0].state;
  }
  async function observe(b) {
    await b.evaluate(`(()=>{
      clearInterval(window.__motionRecorder);
      window.__motionSamples=[];
      window.__motionRecorder=setInterval(()=>{
        const nodes=Array.from(document.querySelectorAll('.ykat-moving-card'));
        if(!nodes.length)return;
        window.__motionSamples.push(nodes.map(e=>{
          const c=e.querySelector('.mg-card'),r=c.getBoundingClientRect(),s=getComputedStyle(e);
          return {testid:e.dataset.testid,back:c.classList.contains('back'),text:c.textContent,
            label:e.querySelector('.ykat-motion-label').textContent,animation:s.animationName,
            x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight,opacity:Number(s.opacity),
            trail:Array.from(document.querySelectorAll('.ykat-flight-trail')).some(t=>Number(getComputedStyle(t).opacity)>.1)};
        }));
        if(window.__motionSamples.length>300)window.__motionSamples.shift();
      },30);
    })()`);
  }
  async function seed(options = {}) {
    // All synthetic cards/turn changes are in our exact private room only.
    const st = structuredClone(original);
    st.step = step += 20; st.current_seat = options.turn ?? 0;
    st.active_color = 'red'; st.discard = [testCard('top', 'red', '3')];
    st.deadline = new Date(Date.now() + 3600000).toISOString();
    for (const p of st.players) {
      p.hand = options.hands?.[p.seat] || [
        testCard(`seat-${p.seat}-a`), testCard(`seat-${p.seat}-b`, 'blue', '9'),
        testCard(`seat-${p.seat}-c`, 'green', '8'),
      ];
      delete p.last_played; delete p.last_action;
    }
    st.deck = Array.from({ length: 32 }, (_, i) => testCard(`secret-deck-${step}-${i}`, 'blue', '8'));
    delete st.results; delete st.reveal_until; delete st.drawn_id; delete st.turn_event;
    // Give seeded bot turns a short future reveal so both clients get a baseline.
    if (options.bot) st.reveal_until = new Date(Date.now() + 6500).toISOString();
    st.message = 'Disposable motion regression';
    privacyFixture = st;
    const result = await db.query(`update public.bf_mini_rooms set state=$2::jsonb,version=version+1
      where id=$1 and host_id=$3 and kind='private' and status='active'`, [rid, JSON.stringify(st), users[0].uid]);
    assert.equal(result.rowCount, 1, 'Fixture write must affect only our active private room');
    await Promise.all(browsers.map(b => b.wait(`document.querySelector('.mg-status')?.textContent.includes('Step ${step}')`)));
    await sleep(250);
    await Promise.all(browsers.map(observe));
    return st;
  }
  async function checkCues(b, kind, seat, count = 1, reduced = false) {
    const id = `fx-yk-${kind}-${seat}`;
    // Bot turns include the seeded review plus the real worker/Auth gateway.
    await b.wait(`window.__motionSamples.some(s=>s.filter(e=>e.testid===${JSON.stringify(id)}).length===${count})`, seat >= 2 ? 25000 : 12000);
    await sleep(reduced ? 200 : 550);
    const samples = (await b.evaluate('window.__motionSamples')).flatMap(s => s.filter(e => e.testid === id));
    assert(samples.every(e => e.label === (kind === 'draw' ? 'DRAWN' : 'PLAYED')));
    assert(samples.some(e => e.opacity > .2 && e.w >= 65 && e.trail), 'Visible card, readable label and route');
    assert(samples.some(e => e.opacity > .2 && e.x >= -1 && e.y >= -1 && e.x + e.w <= e.vw + 1 && e.y + e.h <= e.vh + 1), 'A visible cue fits the actual viewport');
    if (kind === 'draw') {
      assert(samples.every(e => e.back), 'Every drawn card is face-down in both sessions');
      assert(samples.every(e => !e.text.includes('Motion QA') && !e.text.includes('secret-deck')), 'No private identity in flight');
    }
    if (reduced) assert(samples.every(e => e.animation === 'none'), 'Reduced-motion cue is static');
    else {
      assert(samples.every(e => e.animation === 'ykatCardFlight'));
      const one = samples[0];
      assert(samples.some(e => Math.hypot(e.x - one.x, e.y - one.y) > 20), 'Actual card travel');
    }
    if (b === browsers[0] && kind === 'play' && seat === 0 && activeMode && !captured.has(activeMode)) {
      captured.add(activeMode);
      fs.writeFileSync(path.join(out, `${activeMode}-live-cue.png`), Buffer.from((await b.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
  }
  async function cleaned() {
    await Promise.all(browsers.map(b => b.wait("!document.querySelector('.ykat-moving-card')&&!document.querySelector('.ykat-flight-trail')", 7000)));
  }
  async function play(seat, card, wild = false) {
    await trustedClick(browsers[seat], `[data-testid=card-mini-${card.id}]`);
    if (wild) await trustedClick(browsers[seat], '[data-testid=button-wild-red]');
    await Promise.all(browsers.map(b => b.wait(`Number(document.querySelector('.mg-status')?.textContent.match(/Step (\\d+)/)?.[1])>=${step + 1}`)));
  }
  try {
    fs.mkdirSync(out, { recursive: true });
    db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL, connectionTimeoutMillis: 15000, query_timeout: 20000,
      ssl: { ca: fs.readFileSync(process.env.SUPABASE_CA_FILE || '/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true } });
    await db.connect();
    for (let i = 0; i < 2; i++) {
      const email = `motion-${testId}-${i}@example.test`, password = crypto.randomBytes(24).toString('base64url');
      const c = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `MotionQA${testId}${i}` } });
      if (c.error) throw new Error(`Disposable account creation failed: ${c.error.status || 'Auth unavailable'}`);
      const u = { uid: c.data.user.id, email, password };
      users.push(u); // Track immediately, even if sign-in fails.
      u.client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
      const auth = await u.client.auth.signInWithPassword({ email, password });
      if (auth.error) throw new Error(`Disposable sign-in failed: ${auth.error.status}`);
      u.token = auth.data.session.access_token;
      const init = await u.client.rpc('initialize_profile');
      if (init.error) throw new Error('Disposable profile initialization failed');
    }
    assert.notEqual(users[0].uid, users[1].uid);
    const created = await api('create', { game: 'youknow', capacity: 4, private: true, mode: 'solo' });
    rid = created.room.id; rooms.add(rid);
    await api('join', { code: created.room.code }, users[1]);
    await api('ready', { room_id: rid }); await api('ready', { room_id: rid }, users[1]);
    await api('fill_bots', { room_id: rid }); await api('start', { room_id: rid });
    original = await current();
    assert.equal(original.players.filter(p => p.is_bot).length, 2);
    // Signing into the full app lazily creates an empty wallet; null and zero
    // both mean no coins. Compare credited values, not wallet row existence.
    const economySql = 'select p.id,p.total_xp,coalesce(w.balance,0) as balance from public.profiles p left join public.bf_wallets w on w.user_id=p.id where p.id=any($1::uuid[]) order by p.id';
    const before = (await db.query(economySql, [users.map(u => u.uid)])).rows;
    const port = Number(process.env.BROWSER_PORT || 9231);
    const meta = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    socket = new WebSocket(meta.webSocketDebuggerUrl);
    await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
    let sequence = 0; const pending = new Map();
    socket.onmessage = e => {
      const m = JSON.parse(e.data), p = pending.get(m.id);
      if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
    };
    command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
    });
    for (let i = 0; i < 2; i++) {
      const context = (await command('Target.createBrowserContext')).browserContextId;
      contexts.push(context);
      const b = await browserTab((await command('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, port);
      browsers.push(b);
      await b.cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
      await b.navigate(`/minigames/room/${rid}`); await b.wait("!!document.querySelector('[data-testid=input-email]')");
      await b.fill('[data-testid=input-email]', users[i].email);
      await b.fill('[data-testid=input-password]', users[i].password);
      await trustedClick(b, '[data-testid=button-auth-submit]');
      await b.wait("!!document.querySelector('.mg-status')");
      await b.wait("!!document.querySelector('[data-testid=yk-avatar-table]')");
      // Inspect the actual responses delivered to each browser, not just Node API reads.
      const requests = new Set();
      b.stopAudit = b.onEvent(m => {
        if (m.method === 'Network.responseReceived' && /\/minigames\/(state|play)(\?|$)/.test(m.params.response.url))
          requests.add(m.params.requestId);
        if (m.method === 'Network.loadingFinished' && requests.delete(m.params.requestId)) {
          const job = b.cmd('Network.getResponseBody', { requestId: m.params.requestId }).then(r => {
            const data = JSON.parse(r.base64Encoded ? Buffer.from(r.body, 'base64').toString() : r.body);
            if (!data.state) return;
            assert.equal(data.self_seat, i, 'Isolated browser must keep its own authenticated seat');
            for (const p of data.state.players) assert(!('hand' in p) && !('cards' in p), 'Never deliver hidden player hands');
            assert(!('deck' in data.state) && !('state' in data.room), 'Never deliver raw room or deck');
            for (const c of data.state.self_hand) assert(!c.id.includes(`seat-${1 - i}-`), 'Opponent hand never becomes self hand');
            if (privacyFixture && data.state.step >= privacyFixture.step) {
              const allowed = new Set([
                ...data.state.self_hand, ...data.state.discard,
                ...data.state.players.flatMap(p => p.last_played ? [p.last_played.card] : []),
              ].map(c => c.id));
              const json = JSON.stringify(data);
              const hidden = [...privacyFixture.deck, ...privacyFixture.players.filter(p => p.seat !== i).flatMap(p => p.hand)];
              for (const card of hidden.filter(c => !allowed.has(c.id)))
                assert(!json.includes(card.id) && !json.includes(card.name), 'No private identities anywhere in delivered response');
            }
            users[i].responses = (users[i].responses || 0) + 1;
            users[i].lastResponse = data;
          }).catch(e => errors.push(e.message)).finally(() => pendingBodies.delete(job));
          pendingBodies.add(job);
        }
      });
      await b.cmd('Network.enable');
    }
    for (const mode of ['portrait', 'landscape-fullscreen', 'desktop', 'reduced-motion']) {
      activeMode = mode;
      const reduced = mode === 'reduced-motion', desktop = mode === 'desktop' || reduced;
      for (const b of browsers) {
        await b.cmd('Emulation.setDeviceMetricsOverride', { width: desktop ? 1280 : mode === 'portrait' ? 390 : 844,
          height: desktop ? 900 : mode === 'portrait' ? 844 : 390, deviceScaleFactor: 1, mobile: !desktop });
        await b.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
        if (mode === 'landscape-fullscreen') {
          await trustedClick(b, '[data-testid=button-youknow-fullscreen]');
          await b.wait("!!document.fullscreenElement && !!document.querySelector('[data-testid=fullscreen-youknow]')");
        }
      }
      for (const seat of [0, 1]) {
        console.log(`Checking ${mode}: human ${seat}`);
        const c = testCard(`human-${mode}-${seat}`);
        await seed({ turn: seat, hands: { [seat]: [c, testCard('spare-a'), testCard('spare-b')] } });
        await play(seat, c);
        assert.equal((await current()).players[seat].last_played.card.id, c.id, 'Real click committed the human play');
        await Promise.all(browsers.map(b => checkCues(b, 'play', seat, 1, reduced)));
        await cleaned();
      }
      await seed();
      console.log(`Checking ${mode}: human draw`);
      await trustedClick(browsers[0], '[data-testid=button-avatar-draw-pile]');
      await Promise.all(browsers.map(b => checkCues(b, 'draw', 0, 1, reduced)));
      assert.equal((await current()).players[0].hand.length, 4);
      await cleaned();
      for (const value of ['draw2', 'draw4', 'missed-call']) {
        console.log(`Checking ${mode}: ${value}`);
        const c = testCard(`penalty-${mode}-${value}`, value === 'draw4' ? 'wild' : 'red', value === 'missed-call' ? '5' : value);
        const st = await seed({ hands: { 0: value === 'draw4' ? [c, testCard('off-a','green'),testCard('off-b','blue')]
          : value === 'missed-call' ? [c, testCard('last')] : [c, testCard('spare-a'),testCard('spare-b')] } });
        await play(0, c, value === 'draw4');
        const target = value === 'missed-call' ? 0 : 1, count = value === 'draw4' ? 4 : 2;
        const after = await current();
        assert.equal(after.players[target].hand.length, st.players[target].hand.length + count - (target === 0 ? 1 : 0));
        await Promise.all(browsers.map(async b => {
          await checkCues(b, 'play', 0, 1, reduced);
          await checkCues(b, 'draw', target, count, reduced);
        }));
        await cleaned();
      }
      await seed({ turn: 2, bot: true });
      console.log(`Checking ${mode}: bot play`);
      await Promise.all(browsers.map(b => checkCues(b, 'play', 2, 1, reduced)));
      assert((await current()).players[2].last_played, 'Real server worker played the bot card');
      await cleaned();
      await seed({ turn: 2, bot: true, hands: { 2: [testCard('blocked-bot-a','yellow','7'),testCard('blocked-bot-b','green','9'),testCard('blocked-bot-c','yellow','6')] } });
      await Promise.all(browsers.map(b => checkCues(b, 'draw', 2, 1, reduced)));
      assert.equal((await current()).players[2].hand.length, 4, 'Real bot draw, not renderer injection');
      await cleaned();
      fs.writeFileSync(path.join(out, `${mode}.png`), Buffer.from((await browsers[0].cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      console.log(`PASS ${mode}: both human seats, human/bot draws, bot play, +2/+4/missed-call, private backs, visible/static cues and cleanup`);
      if (mode === 'landscape-fullscreen') for (const b of browsers) {
        await trustedClick(b, '[data-testid=button-youknow-exit-fullscreen]');
        await b.wait('!document.fullscreenElement');
      }
    }
    // Hold only observer state requests BEFORE the server sees them. Real actions
    // and real responses remain unchanged; its next poll receives two plays together.
    for (const b of browsers) await b.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const a = testCard('batch-a'), c = testCard('batch-b');
    await seed({ hands: { 0: [a,testCard('batch-spare0'),testCard('batch-spare1')], 1: [c,testCard('batch-spare2'),testCard('batch-spare3')] } });
    const observer = browsers[1], held = [];
    observer.route(p => held.push(p.requestId));
    await observer.cmd('Fetch.enable', { patterns: [{ urlPattern: '*api/beast/minigames/state?*', requestStage: 'Request' }] });
    await trustedClick(browsers[0], `[data-testid=card-mini-${a.id}]`);
    await browsers[0].wait(`document.querySelector('.mg-status')?.textContent.includes('Step ${step+1}')`);
    await sleep(2100); // respect server movement hold
    const actionState = await api(`state?room_id=${rid}`, undefined, users[1]);
    assert.equal(actionState.state.current_seat, 1);
    // Same authenticated client method used by UI; observer intentionally has an old
    // visual snapshot, so give the action the current server step, never patch React.
    await observer.evaluate(`(async()=>{const {miniPlay}=await import('/src/lib/minigames-db.ts');await miniPlay(${JSON.stringify(rid)},${actionState.state.step},'play',{card_id:${JSON.stringify(c.id)}});})()`);
    const bundled = await current();
    assert.equal(bundled.players[0].last_played.card.id, a.id);
    assert.equal(bundled.players[1].last_played.card.id, c.id);
    for (const requestId of held) await observer.cmd('Fetch.continueRequest', { requestId });
    observer.route(p => observer.cmd('Fetch.continueRequest', { requestId: p.requestId }));
    await observer.cmd('Fetch.disable');
    await observer.wait("window.__motionSamples.some(s=>s.some(e=>e.testid==='fx-yk-play-0')&&s.some(e=>e.testid==='fx-yk-play-1'))");
    await Promise.all([checkCues(observer, 'play', 0), checkCues(observer, 'play', 1)]);
    await cleaned();
    console.log('PASS consecutive authoritative events in one observer update retain both human plays');
    await seed();
    await trustedClick(browsers[0], '[data-testid=card-mini-' + (await current()).players[0].hand[0].id + ']');
    await browsers[1].wait("!!document.querySelector('.ykat-moving-card')");
    // CDP discards old-document response bodies on navigation. Finish auditing
    // those delivered responses before replacing the document, rather than
    // mistaking a discarded body for a privacy assertion failure.
    for (const b of browsers) b.stopAudit();
    await Promise.all([...pendingBodies]);
    // Unmount mid-flight using normal navigation, then remount/refresh: no stale FX.
    await browsers[1].navigate('/minigames');
    await browsers[1].wait("!document.querySelector('[data-testid=yk-avatar-table]')");
    await browsers[1].navigate(`/minigames/room/${rid}`);
    await browsers[1].wait("!!document.querySelector('[data-testid=yk-avatar-table]')");
    assert.equal(await browsers[1].evaluate("document.querySelectorAll('.ykat-moving-card').length"), 0);
    await browsers[1].evaluate('window.__oldMotionDocument=true');
    await browsers[1].cmd('Page.reload');
    await browsers[1].wait("!window.__oldMotionDocument&&!!document.querySelector('[data-testid=yk-avatar-table]')");
    assert.equal(await browsers[1].evaluate("document.querySelectorAll('.ykat-moving-card').length"), 0);
    await Promise.all([...pendingBodies]);
    assert.deepEqual(errors, [], 'Delivered game payloads are private and valid');
    for (let i = 0; i < 2; i++) {
      assert(users[i].responses > 20, 'Privacy checks cover many actual browser responses');
      const visible = await api(`state?room_id=${rid}`, undefined, users[i]);
      const raw = await current(), json = JSON.stringify(visible);
      for (const p of raw.players.filter(p => p.seat !== i))
        for (const card of p.hand) assert(!json.includes(card.id) && !json.includes(card.name), 'No private opponent identity anywhere in API response');
    }
    assert.equal((await current()).results, undefined, 'Regression never completes or settles a game');
    assert.deepEqual((await db.query(economySql, [users.map(u => u.uid)])).rows, before, 'No rewards/economy changes');
    console.log('PASS normal navigation/reload removes in-flight overlays without replay; no private identities or reward changes');
  } catch (e) {
    for (let i = 0; i < browsers.length; i++) {
      try {
        if (await browsers[i].evaluate("!!document.querySelector('[data-testid=yk-avatar-table]')"))
          fs.writeFileSync(path.join(out, `failure-${i}.png`), Buffer.from((await browsers[i].cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      } catch { /* Cleanup must still run if the browser crashed. */ }
    }
    throw e;
  } finally {
    // Attempt every cleanup even after a failed assertion, never broadly delete.
    const cleanup = [];
    for (const b of browsers) b.close();
    for (const context of contexts) try { await command('Target.disposeBrowserContext', { browserContextId: context }); } catch { cleanup.push('browser context'); }
    socket?.close();
    if (db) {
      for (const id of rooms) try {
        await db.query("delete from public.bf_mini_rooms where id=$1 and host_id=$2 and kind='private'", [id, users[0].uid]);
        assert.equal((await db.query('select id from public.bf_mini_rooms where id=$1', [id])).rowCount, 0);
      } catch { cleanup.push('private fixture room'); }
    }
    for (const u of users) {
      try { await u.client?.auth.signOut(); } catch { cleanup.push('sign out'); }
      try { const r = await service.auth.admin.deleteUser(u.uid); if (r.error) throw r.error; } catch { cleanup.push('disposable Auth user'); }
    }
    if (db) {
      if (users.length) try {
        assert.equal((await db.query('select id from public.profiles where id=any($1::uuid[])', [users.map(u => u.uid)])).rowCount, 0);
      } catch { cleanup.push('disposable profiles'); }
      await db.end();
    }
    assert.deepEqual(cleanup, [], 'Disposable cleanup failed; retry cleanup before rerunning');
    console.log('PASS disposable rooms/accounts/browser contexts cleaned');
  }
}
main().catch(e => { console.error(e.stack || e.message); process.exitCode = 1; });
