// Optional browser check. Start Chromium with --remote-debugging-port=9228 first.
// Background edits run inside ROLLBACK; cloud uploads and the synthetic user are cleaned up.
const fs = require('node:fs');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const root = require('node:path').resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(`${root}/node_modules/.pnpm`).find(n => n.startsWith('pg@'));
const { Client } = require(`${root}/node_modules/.pnpm/${pgDir}/node_modules/pg`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function testPng() {
  const crc = b => { let c = 0xffffffff; for (const v of b) { c ^= v; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0); } return (c ^ 0xffffffff) >>> 0; };
  const chunk = (name, data) => { const n = Buffer.from(name), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([n, data]))); return Buffer.concat([len, n, data, sum]); };
  const raw = Buffer.alloc(200 * 201);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 50; x++) {
    const o = y * 201 + 1 + x * 4; raw[o] = 30 + y; raw[o + 1] = 140; raw[o + 2] = 200; raw[o + 3] = 255;
  }
  const ih = Buffer.alloc(13); ih.writeUInt32BE(50); ih.writeUInt32BE(200, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function main() {
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let uid, db, ws, transaction = false;
  const images = new Set();
  try {
    const email = `background-${crypto.randomBytes(5).toString('hex')}@example.test`, password = crypto.randomBytes(24).toString('base64url');
    const made = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `BackgroundQA${crypto.randomBytes(3).toString('hex')}` } });
    if (made.error) throw made.error;
    uid = made.data.user.id;
    const anon = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const auth = await anon.auth.signInWithPassword({ email, password }); if (auth.error) throw auth.error;
    const url = new URL(process.env.SUPABASE_DATABASE_URL);
    for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(k);
    db = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } });
    await db.connect();
    await db.query('insert into public.bf_admin_users(user_id) values($1)', [uid]);
    await db.query("select public.bf_credit_coins($1,'background-qa','admin',500,'{}')", [uid]);
    await db.query('begin'); transaction = true;
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    fs.writeFileSync('/tmp/beast-test-background.png', testPng());
    const tabs = await (await fetch('http://127.0.0.1:9228/json/list')).json();
    ws = new WebSocket(tabs[0].webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 0; const pending = new Map();
    const cmd = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = async ev => {
      const m = JSON.parse(ev.data);
      if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } return; }
      if (m.method !== 'Fetch.requestPaused') return;
      const p = m.params;
      // Do not replace CORS preflight responses: Supabase handles those normally.
      if (p.request.method !== 'POST') { await cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
      try {
        const body = JSON.parse(p.request.postData || '{}'); let data;
        await db.query('savepoint ui_rpc');
        try {
          if (p.request.url.endsWith('/bf_backgrounds')) data = (await db.query('select public.bf_backgrounds() data')).rows[0].data;
          else {
            if (body.p_payload?.image_path) images.add(body.p_payload.image_path);
            data = (await db.query('select public.bf_admin_background($1,$2::jsonb) data', [body.p_action, JSON.stringify(body.p_payload)])).rows[0].data;
          }
          await db.query('release savepoint ui_rpc');
        } catch (e) { await db.query('rollback to savepoint ui_rpc'); throw e; }
        await cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify(data)).toString('base64') });
      } catch (e) { console.error('Isolated RPC:', e.message); await cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 400, body: Buffer.from(JSON.stringify({ message: e.message })).toString('base64') }); }
    };
    const evaluate = async expression => { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text); return r.result.value; };
    const wait = async (expression, ms = 20000) => { const start = Date.now(); while (Date.now() - start < ms) { if (await evaluate(expression)) return; await sleep(250); } throw new Error(`Browser condition timed out: ${expression.slice(0, 100)}`); };
    const click = async selector => { await wait(`!!document.querySelector(${JSON.stringify(selector)})`); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); };
    const fill = (selector, value) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    const shot = async name => { await sleep(600); const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`/tmp/beast-bg-${name}.png`, Buffer.from(r.data, 'base64')); };
    await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('DOM.enable');
    await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await evaluate("if(location.origin!=='null')localStorage.clear()");
    await cmd('Fetch.enable', { patterns: [{ urlPattern: '*/rest/v1/rpc/bf_backgrounds', requestStage: 'Request' }, { urlPattern: '*/rest/v1/rpc/bf_admin_background', requestStage: 'Request' }] });
    await cmd('Page.navigate', { url: 'http://127.0.0.1:80/admin' });
    await wait("!!document.querySelector('input[type=email]')");
    await fill('input[type=email]', email); await fill('input[type=password]', password);
    await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Sign in')).click()");
    await click('[data-testid=admin-tab-backgrounds]'); await wait("!!document.querySelector('[data-testid=section-bg-arena_air]')");
    for (const [i,target] of ['arena_air', 'arena_water', 'arena_earth', 'youknow', 'blackjack', 'arena_air', 'arena_water', 'arena_earth'].entries()) {
      await click(`[data-testid=button-bg-add-${target}]`);
      await wait("!!document.querySelector('[data-testid=input-bg-file]')");
      const rootNode = await cmd('DOM.getDocument'), n = await cmd('DOM.querySelector', { nodeId: rootNode.root.nodeId, selector: '[data-testid=input-bg-file]' });
      await cmd('DOM.setFileInputFiles', { nodeId: n.nodeId, files: ['/tmp/beast-test-background.png'] });
      await fill('[data-testid=input-bg-name]', `QA ${target} ${i}`); await click('[data-testid=button-bg-save]');
      await wait("!document.querySelector('[data-testid=button-bg-save]')");
    }
    await shot('admin');
    if ((await db.query('select count(*) n from public.bf_game_backgrounds where updated_by=$1',[uid])).rows[0].n !== '8') throw new Error('Expected eight independently saved backgrounds');
    await cmd('Page.reload'); await sleep(1500); await click('[data-testid=admin-tab-backgrounds]');
    await wait("document.querySelector('[data-testid=section-bg-youknow]')?.textContent.includes('QA youknow')");
    for(const target of ['arena_air','arena_water','arena_earth']){
      if((await db.query('select count(*) n from public.bf_game_backgrounds where updated_by=$1 and target=$2',[uid,target])).rows[0].n!=='2')throw Error('Arena pool failed: '+target);
    }
    console.log('PASS: mobile sign-in, eight cloud uploads/native saves, two images per element, reload and responsive layout in isolated transaction.');
    const api = async (action, body) => {
      const r = await fetch(`http://127.0.0.1:8080/api/beast/minigames/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.data.session.access_token}` }, body: JSON.stringify(body) });
      const v = await r.json(); if (!r.ok) throw new Error(`Mini ${action}: ${v.error || r.status}`); return v;
    };
    for (const game of ['youknow', 'blackjack']) {
      const created = await api('create', { game, capacity: 2, private: true, mode: 'solo' }), room = created.room.id;
      await api('fill_bots', { room_id: room }); await api('ready', { room_id: room, ...(game === 'blackjack' ? { bet: 10 } : {}) }); await api('start', { room_id: room });
      await cmd('Page.navigate', { url: `http://127.0.0.1:80/minigames/room/${room}` });
      await wait(`!!document.querySelector('[data-testid=backdrop-${game}] img.on')`);
      const src = await evaluate(`document.querySelector('[data-testid=backdrop-${game}] img').src`); await sleep(2200);
      if (src !== await evaluate(`document.querySelector('[data-testid=backdrop-${game}] img').src`)) throw new Error('Background rerolled during polling');
      await shot(game); await api('leave', { room_id: room });
      console.log(`PASS: live ${game} table loads signed image and keeps it through polling.`);
    }
    // Only this disposable account receives these fixtures. No global schedule,
    // catalog, odds or shared player data is changed.
    const cardFixtures = await service.from('cards').insert(Array.from({ length: 12 }, (_, i) => ({
      owner_id: uid, name: `Backdrop QA ${i}`, element: ['Air', 'Water', 'Earth'][i % 3],
      power: i % 11, category: 'Animal', rarity: 'common', description: 'Temporary browser test card',
    }))).select('id');
    if (cardFixtures.error) throw cardFixtures.error;
    const deck = await anon.from('decks').insert({ owner_id: uid, name: 'Background QA', card_ids: cardFixtures.data.map(c => c.id) }).select('id').single();
    if (deck.error) throw deck.error;
    const started = await anon.rpc('start_match', { p_mode: '1v1', p_difficulty: 'easy', p_deck_id: deck.data.id });
    if (started.error) throw started.error;
    const mid = typeof started.data === 'string' ? started.data : started.data.match_id || started.data.id;
    const schedule = ['Air', 'Water', 'Earth', 'Air', 'Water', 'Earth'].map(biome => ({ biome, rank: 'Highest' }));
    const setSchedule = await service.from('matches').update({ schedule }).eq('id', mid).eq('owner_id', uid);
    if (setSchedule.error) throw setSchedule.error;
    const snap = await anon.from('matches').select('deck_snapshot').eq('id', mid).single();
    if (snap.error) throw snap.error;
    const humanDeck = snap.data.deck_snapshot.participants.find(p => p.seat === 0).deck;
    for (let turn = 0; turn < 3; turn++) {
      const target = `arena_${schedule[turn].biome.toLowerCase()}`;
      await cmd('Page.navigate', { url: `http://127.0.0.1:80/battle?match=${mid}` });
      await wait(`!!document.querySelector('[data-testid=backdrop-${target}] img.on')`);
      await shot(target);
      if (turn < 2) {
        const played = await anon.rpc('play_match_turn', { p_match_id: mid, p_human_card_id: humanDeck[turn].id, p_bot_choices: null, p_expected_turn: turn + 1 });
        if (played.error) throw played.error;
      }
    }
    console.log('PASS: real solo arena follows Air, Water and Earth after authoritative turn transitions.');
    if (await evaluate('document.documentElement.scrollWidth>window.innerWidth+2')) throw new Error('Horizontal overflow');
    await cmd('Fetch.disable'); ws.close();
  } finally {
    if (ws?.readyState === 1) ws.close();
    if (db) { if (transaction) await db.query('rollback').catch(() => {}); await db.end(); }
    if (images.size) { const r = await service.storage.from('catalog-art').remove([...images]); if (r.error) console.error('Storage cleanup:', r.error.message); }
    if (uid) { const r = await service.auth.admin.deleteUser(uid); if (r.error) console.error('Account cleanup:', r.error.message); }
    fs.rmSync('/tmp/beast-test-background.png', { force: true });
    console.log('Temporary background rows rolled back; cloud objects and synthetic account removed.');
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
