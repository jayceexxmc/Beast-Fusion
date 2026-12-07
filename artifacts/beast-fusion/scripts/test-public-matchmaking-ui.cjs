// Two real authenticated browser sessions against native transaction-isolated RPCs.
// The controller below projects the existing server engine, not mocked match data.
// No test lobbies are published to other players. Native SQL separately checks concurrency.
const fs = require('node:fs'), crypto = require('node:crypto');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const { startGame, projectGame } = require('/tmp/beast-ui-engine.cjs');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const root = require('node:path').resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(`${root}/node_modules/.pnpm`).find(n => n.startsWith('pg@'));
const { Client } = require(`${root}/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main() {
 const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
 const users = [], browsers = []; let db, transaction = false, serial = Promise.resolve();
 const run = fn => { const result = serial.then(fn); serial = result.catch(() => {}); return result; };
 try {
  for (let i = 0; i < 2; i++) {
   const email = `public-${crypto.randomBytes(5).toString('hex')}@example.test`, password = crypto.randomBytes(24).toString('base64url');
   const u = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `PublicQA${crypto.randomBytes(3).toString('hex')}` } }); if (u.error) throw u.error;
   users.push({ uid: u.data.user.id, email, password });
   const c = await service.from('cards').insert(Array.from({ length: 12 }, (_, n) => ({ owner_id: u.data.user.id, name: `Lobby QA ${n}`, element: ['Air', 'Water', 'Earth'][n % 3], power: n % 11, category: 'Animal', description: 'Temporary browser fixture' }))).select('id'); if (c.error) throw c.error;
   const d = await service.from('decks').insert({ owner_id: u.data.user.id, name: 'Lobby QA', card_ids: c.data.map(x => x.id) }); if (d.error) throw d.error;
  }
  const url = new URL(process.env.SUPABASE_DATABASE_URL); for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(k);
  db = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } }); await db.connect();
  for (const u of users) await db.query("select public.bf_credit_coins($1,'public-ui-qa','admin',500,'{}')", [u.uid]);
  await db.query('begin'); transaction = true;
  // Each target's own localStorage authenticates its real account independently.
  for (const port of [9228, 9229]) {
   const existing = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
   browsers.push(await browserTab(existing.find(t => t.type === 'page').id, port));
  }
  const native = async (uid, action) => { await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]); return action(); };
  const miniature = async (id, uid) => {
   let r = (await db.query('select public.bf_mini_load($1,$2) r', [id, uid])).rows[0].r;
   if (r.room.kind === 'quick' && r.room.status === 'waiting') { await db.query('select public.bf_mini_quick_start($1,false)', [id]); r = (await db.query('select public.bf_mini_load($1,$2) r', [id, uid])).rows[0].r; }
   if (r.room.status === 'preparing') {
    const animals = (await db.query('select public.bf_mini_animals() a')).rows[0].a;
    const st = startGame(r.room.game, r.seats, animals, { mode: r.room.mode, reward_version: r.room.reward_version });
    await db.query('select public.bf_mini_commit($1,$2,$3::jsonb)', [id, r.room.version, JSON.stringify(st)]);
    r = (await db.query('select public.bf_mini_load($1,$2) r', [id, uid])).rows[0].r;
   }
   const { state, ...room } = r.room, self = r.seats.find(s => s.user_id === uid)?.seat ?? null;
   return { room, version: room.version, self_seat: self, seats: r.seats.map(s => ({ ...s, connected: true })), state: state ? projectGame(state, self) : null };
  };
  for (let i = 0; i < 2; i++) {
   const b = browsers[i], u = users[i];
   b.route(p => {
    if (p.request.method === 'OPTIONS') { void b.cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
    void run(() => native(u.uid, async () => {
     let data; const body = JSON.parse(p.request.postData || '{}');
     await db.query('savepoint browser_rpc');
     try {
      if (p.request.url.includes('/rest/v1/rpc/')) {
       const fn = new URL(p.request.url).pathname.split('/').pop();
       if (fn === 'bf_online_action') data = (await db.query('select public.bf_online_action($1,$2::jsonb) r', [body.p_action, JSON.stringify(body.p_payload)])).rows[0].r;
       else if (fn === 'bf_online_state') data = (await db.query('select public.bf_online_state($1) r', [body.p_room_id || null])).rows[0].r;
       else data = (await db.query('select public.bf_public_lobbies($1) r', [body.p_game || null])).rows[0].r;
      } else {
       const request = new URL(p.request.url), action = request.pathname.split('/').pop();
       if (action === 'current') {
        const r = await db.query("select r.id,r.game,r.status from public.bf_mini_rooms r join public.bf_mini_seats s on s.room_id=r.id where s.user_id=$1 and not s.forfeited and r.status in('waiting','preparing','active') and r.expires_at>clock_timestamp() order by r.created_at desc limit 1", [u.uid]); data = { room: r.rows[0] || null };
       } else if (action === 'state') data = await miniature(request.searchParams.get('room_id'), u.uid);
       else {
        const id = (await db.query('select public.bf_mini_lobby($1,$2::jsonb) id', [action, JSON.stringify(body)])).rows[0].id;
        data = action === 'leave' ? { room: { id }, seats: [], state: null, self_seat: null, version: 999 } : await miniature(id, u.uid);
       }
      }
      await db.query('release savepoint browser_rpc');
      await b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify(data)).toString('base64') });
     } catch (e) {
      await db.query('rollback to savepoint browser_rpc');
      console.error('Isolated UI RPC:', e.message);
      await b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 400, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify({ error: e.message, message: e.message })).toString('base64') });
     }
    }));
   });
   await b.cmd('Fetch.enable', { patterns: ['bf_online_action', 'bf_online_state', 'bf_public_lobbies'].map(fn => ({ urlPattern: `*/rest/v1/rpc/${fn}`, requestStage: 'Request' })).concat({ urlPattern: '*/api/beast/minigames/*', requestStage: 'Request' }) });
   await b.evaluate("if(location.origin!=='null')localStorage.clear()");
   await b.navigate('/online'); await b.wait("!!document.querySelector('input[type=email]')");
   await b.fill('input[type=email]', u.email); await b.fill('input[type=password]', u.password);
   await b.evaluate("Array.from(document.querySelectorAll('button')).find(x=>x.textContent.includes('Sign in')).click()");
   await b.wait("!!document.querySelector('[data-testid=tab-public]')");
  }
  const [a, b] = browsers;
  await a.click('[data-testid=tab-public]'); await a.click('[data-testid=button-submit-public]');
  await a.wait("location.pathname.startsWith('/online/room/')");
  const arena = await a.evaluate("location.pathname.split('/').pop()");
  await b.wait(`!!document.querySelector('[data-testid=arena-join-${arena}]')`);
  await b.click(`[data-testid=arena-join-${arena}]`); await b.wait(`location.pathname.endsWith('${arena}')`);
  console.log('PASS: two authenticated mobile sessions create/find/join the same public arena without a code.');
  await run(async () => { await db.query('delete from public.bf_activity where room_id=$1', [arena]); await db.query("update public.bf_rooms set status='closed' where id=$1", [arena]); });
  for (const tab of browsers) { await tab.navigate('/minigames'); await tab.wait("!!document.querySelector('[data-testid=button-public-youknow]')"); }
  await a.click('[data-testid=button-public-youknow]'); await a.wait("location.pathname.startsWith('/minigames/room/')");
  const mini = await a.evaluate("location.pathname.split('/').pop()");
  await b.wait(`!!document.querySelector('[data-testid=youknow-join-${mini}]')`); await b.click(`[data-testid=youknow-join-${mini}]`);
  await b.wait(`location.pathname.endsWith('${mini}')`);
  console.log('PASS: public YouKnow table appears beside start controls and the second account joins code-free.');
   for (const tab of browsers) {
    const topLeave = await tab.evaluate("(()=>{const b=document.querySelector('.mg-roomhead [data-testid=button-leave]');return !!b&&b.textContent.toLowerCase().includes('leave table')})()");
    if (!topLeave) throw new Error('Waiting public lobby does not show Leave table at the top.');
   }
   await a.click('.mg-roomhead [data-testid=button-leave]');
   await a.wait("location.pathname==='/minigames'");
   const afterWaitingLeave = await run(() => db.query(
    `select r.status,r.host_id,
       count(s.user_id) filter(where s.user_id=$2)::int as remaining_player,
       count(s.user_id) filter(where s.user_id=$3)::int as leaving_player
     from public.bf_mini_rooms r left join public.bf_mini_seats s on s.room_id=r.id
     where r.id=$1 group by r.id`,
    [mini, users[1].uid, users[0].uid],
   ));
   if (afterWaitingLeave.rows[0]?.status !== 'waiting'
      || afterWaitingLeave.rows[0]?.host_id !== users[1].uid
      || afterWaitingLeave.rows[0]?.remaining_player !== 1
      || afterWaitingLeave.rows[0]?.leaving_player !== 0) {
    throw new Error('Leaving a waiting lobby changed the other player or closed the public room.');
   }
   await b.click('.mg-roomhead [data-testid=button-leave]');
   await b.wait("location.pathname==='/minigames'");
   const afterLastLeave = await run(() => db.query(
    `select r.status,count(s.user_id)::int as seats
     from public.bf_mini_rooms r left join public.bf_mini_seats s on s.room_id=r.id
     where r.id=$1 group by r.id`,
    [mini],
   ));
   if (afterLastLeave.rows[0]?.status !== 'closed' || afterLastLeave.rows[0]?.seats !== 0) {
    throw new Error('The final waiting player did not close the empty room.');
   }
   console.log('PASS: top Leave table removes only the current waiting seat and closes an empty room.');
  for (const u of users) await run(() => native(u.uid, () => db.query("select public.bf_mini_lobby('leave',$1::jsonb)", [JSON.stringify({ room_id: mini })])));
  for (const game of ['youknow', 'blackjack']) {
   for (const tab of browsers) {
    await tab.navigate('/minigames'); await tab.wait(`!!document.querySelector('[data-testid=button-quickmatch-${game}]')`);
    await tab.evaluate(`Array.from(document.querySelectorAll('.g-${game} button')).find(x=>x.textContent.trim()==='2 seats').click()`);
    if (game === 'blackjack') await tab.fill('[data-testid=input-quick-bet-blackjack]', '25');
   }
   await a.click(`[data-testid=button-quickmatch-${game}]`); await a.wait("!!document.querySelector('[data-testid=mini-quick-lobby]')");
   const room = await a.evaluate("location.pathname.split('/').pop()");
   await b.click(`[data-testid=button-quickmatch-${game}]`); await b.wait(`location.pathname.endsWith('${room}')`);
   for (const tab of browsers) await tab.wait("!!document.querySelector('.mg-table')");
   const seats = await run(() => db.query('select count(*)::int n from public.bf_mini_seats where room_id=$1 and not is_bot and user_id=any($2::uuid[])', [room, users.map(u => u.uid)]));
   if (seats.rows[0].n !== 2) throw new Error('Queue did not match two humans');
   const shot = await a.cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`/tmp/beast-public-${game}.png`, Buffer.from(shot.data, 'base64'));
   console.log(`PASS: ${game} Quick Match finds the other searching account and starts a shared human game.`);
    if (game === 'youknow') {
     await b.navigate(`/minigames/room/${room}`);
     await b.wait("!!document.querySelector('.mg-roomhead [data-testid=button-leave-active]')");
     const topActiveLeave = await b.evaluate("(()=>{const b=document.querySelector('.mg-roomhead [data-testid=button-leave-active]');return !!b&&b.textContent.toLowerCase().includes('leave table')})()");
     if (!topActiveLeave) throw new Error('Reconnected active lobby does not show Leave table at the top.');
     await b.click('.mg-roomhead [data-testid=button-leave-active]');
     await b.wait("!!document.querySelector('[data-testid=button-confirm-leave]')");
     await b.click('[data-testid=button-confirm-leave]');
     await b.wait("location.pathname==='/minigames'");
     const activeLeave = await run(() => db.query(
      `select r.status,
         bool_or(s.forfeited and s.control_bot) filter(where s.user_id=$2) as leaver_forfeited,
         bool_or(not s.forfeited and not s.control_bot) filter(where s.user_id=$3) as other_unchanged
       from public.bf_mini_rooms r join public.bf_mini_seats s on s.room_id=r.id
       where r.id=$1 group by r.status`,
      [room, users[1].uid, users[0].uid],
     ));
     if (activeLeave.rows[0]?.status !== 'active'
        || activeLeave.rows[0]?.leaver_forfeited !== true
        || activeLeave.rows[0]?.other_unchanged !== true) {
      throw new Error('Leaving the reconnected active game changed the other player’s seat or match.');
     }
     console.log('PASS: after reconnect, active Leave table forfeits only the leaver and preserves the opponent.');
    }
   for (const u of users) await run(() => native(u.uid, () => db.query("select public.bf_mini_lobby('leave',$1::jsonb)", [JSON.stringify({ room_id: room })])));
  }
  for (const tab of browsers) if (await tab.evaluate('document.documentElement.scrollWidth>innerWidth+2')) throw new Error('Mobile overflow');
 } finally {
  await Promise.race([serial, sleep(1500)]);
  for (const tab of browsers) tab.close();
  if (db) { if (transaction) await db.query('rollback').catch(() => {}); await db.end(); }
  for (const u of users) { const r = await service.auth.admin.deleteUser(u.uid); if (r.error) console.error('Account cleanup:', r.error.message); }
  console.log('Transaction-isolated public lobbies rolled back; synthetic browser accounts removed.');
 }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
