// Isolated, disposable player. Never completes a rewarded game or changes global settings.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');
const root = path.resolve(__dirname, '../../..');
const { Client } = require(path.join(root, 'node_modules/.pnpm',
  fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('pg@')), 'node_modules/pg'));
const authOptions = { auth: { persistSession: false }, global: { fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(25000) }) } };
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, authOptions);
const player = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, authOptions);
const url = new URL(process.env.SUPABASE_DATABASE_URL);
for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
const db = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 15000,
  ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt'), rejectUnauthorized: true } });
let uid, browser, target;
const runtimeErrors = [];
const output = path.join(root, 'generated-artifacts/arena-qa');
fs.mkdirSync(output, { recursive: true });
let phase = 'initialization';
async function click(selector) {
  await browser.wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`);
  const point = await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error('Control is obscured: '+${JSON.stringify(selector)});return{x,y}})()`);
  await browser.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await browser.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
async function screenshot(name) {
  await browser.sleep(500);
  await browser.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
  const shot = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  fs.writeFileSync(path.join(output, name + '.jpg'), Buffer.from(shot.data, 'base64'));
}
async function viewport(width, height) {
  await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
  await browser.sleep(200);
}
async function assertWholeArt() {
  await browser.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  assert(await browser.evaluate(`(()=>[...document.querySelectorAll('.bt-card-art img')].every(image=>{
    const card=image.closest('.bt-card'),rect=image.getBoundingClientRect(),stats=card.querySelector('.bt-card-stats').getBoundingClientRect();
    const effects=card.querySelector(':scope > .cfx'),stage=card.closest('.bt-stage');
    return image.naturalWidth>0 && getComputedStyle(image).objectFit==='cover'
      && Math.abs(rect.width-rect.height)<1
      && stats.top>=rect.bottom-1 && !card.querySelector('.bt-card-art .cos-sticker')
      && (!stage||!card.closest('.reveal')||rect.bottom<=stage.getBoundingClientRect().bottom+1)
      && (!effects || parseFloat(getComputedStyle(effects).clipPath.slice(6))>=card.querySelector('.bt-card-art').offsetHeight-1);
  }))()`), 'Uniform square artwork frames, with badges, stickers and rarity effects below the image');
}
async function verifyUntimedBotRoom(deckId) {
  phase = 'Untimed bot-only Arena room';
  const created = await player.rpc('bf_online_action', { p_action: 'create_room', p_payload: {
    mode: '1v1', ranked: false, deck_id: deckId, auto_fill: false,
    wait_seconds: 180, turn_seconds: 10, grace_seconds: 15,
  } });
  if (created.error) throw created.error;
  const roomId = created.data.room.id;
  try {
    const started = await player.rpc('bf_online_action', { p_action: 'start_with_bots', p_payload: { room_id: roomId } });
    if (started.error) throw started.error;
    assert.equal(started.data.match.turn_timed, false);
    assert.equal(started.data.match.deadline, 'infinity');
    if (process.env.ARENA_QA_HANDOFF_RPC_ONLY) {
      const prepared = await player.rpc('bf_online_bot_offline_prepare', { p_room_id: roomId });
      if (prepared.error) throw new Error(`${prepared.error.code}: ${prepared.error.message}`);
      assert.equal(prepared.data.bot_choices.length, 6);
      return;
    }
    await viewport(390, 844);
    await browser.navigate('/online/room/' + roomId);
    const localUi = `location.pathname==='/battle'&&!!new URLSearchParams(location.search).get('offline_session')
      &&!!document.querySelector('[data-testid=notice-offline-arena]')&&!document.querySelector('.ol-timebar')`;
    try { await browser.wait(localUi); }
    catch (error) {
      const probe = await player.rpc('bf_online_bot_offline_prepare', { p_room_id: roomId });
      if (probe.error) console.error('Authenticated handoff RPC:', probe.error.code, probe.error.message);
      console.error('Handoff screen:', await browser.evaluate("document.querySelector('[data-testid=panel-offline-handoff]')?.textContent||document.body.innerText.slice(-1400)"));
      await screenshot('bot-room-handoff-failure'); throw error;
    }
    const localHref = await browser.evaluate('location.pathname+location.search');
    const localId = await browser.evaluate("new URLSearchParams(location.search).get('match')");
    assert.equal((await db.query('select status from public.bf_rooms where id=$1', [roomId])).rows[0].status, 'closed');
    const prepared = (await db.query('select s.bot_plan,m.owner_id,m.current_turn from public.bf_solo_offline_sessions s join public.matches m on m.id=s.match_id where m.id=$1', [localId])).rows[0];
    assert.equal(prepared.owner_id, uid); assert.equal(prepared.bot_plan.length, 6);
    await screenshot('bot-room-local-390');
    await browser.sleep(11500); // Beyond this room's former ten-second deadline.
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-turn]').textContent"), 'Turn 1/6');
    assert.equal((await db.query('select current_turn from public.matches where id=$1', [localId])).rows[0].current_turn, 0);
    await browser.navigate(localHref);
    await browser.wait(localUi);
    await click('[data-testid^="button-hand-"]');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-lock-in]').disabled"), false);
    console.log('PASS live signed-in bot-room handoff: real RPC creates a private six-turn bot plan, closes the online room without forfeiting, navigates to local play on phone, has no turn deadline or server turn advancement, and restores the same local match after a fresh page load.');
  } finally {
    await removeFixtureRoom(roomId);
  }
}
async function removeFixtureRoom(roomId) {
  await db.query('begin');
  try {
    await db.query("set local lock_timeout='5s'; set local statement_timeout='15s'");
    const owned = await db.query('select id from public.bf_rooms where id=$1 and host_id=$2 for update', [roomId, uid]);
    assert.equal(owned.rowCount, 1, 'Cleanup must target only this isolated player room');
    for (const table of ['bf_turns', 'bf_submissions', 'bf_rewards']) {
      await db.query(`delete from public.${table} where match_id in (select id from public.bf_matches where room_id=$1)`, [roomId]);
    }
    await db.query('delete from public.bf_matches where room_id=$1', [roomId]);
    await db.query('delete from public.bf_events where room_id=$1', [roomId]);
    await db.query('delete from public.bf_rooms where id=$1 and host_id=$2', [roomId, uid]);
    await db.query('commit');
  } catch (error) { await db.query('rollback'); throw error; }
}
async function verifyDeckShortcut(deckId, ids) {
  phase = 'Selected deck edit shortcut';
  const second = await player.rpc('save_deck', { p_name: 'Second shortcut deck', p_card_ids: ids, p_deck_id: null });
  if (second.error) throw second.error;
  for (const [width, height, ranked] of [[390, 844, false], [1400, 900, true]]) {
    await viewport(width, height);
    await browser.navigate('/play' + (ranked ? '?ranked=1' : ''));
    await browser.wait("!!document.querySelector('[data-testid=select-deck-solo]')");
    await browser.evaluate(`(()=>{
      const select=document.querySelector('[data-testid=select-deck-solo]');
      select.value=${JSON.stringify(second.data.id)};select.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);
    await browser.wait(`document.querySelector('[data-testid=button-edit-selected-deck]')?.getAttribute('href').includes(${JSON.stringify(second.data.id)})`);
    await click('[data-testid=button-edit-selected-deck]');
    await browser.wait("document.querySelector('[data-testid=input-deck-name]')?.value==='Second shortcut deck'");
    await screenshot('deck-shortcut-' + width);
    await click('[data-testid=button-close-deck-editor]');
    await browser.wait("!document.querySelector('[data-testid=input-deck-name]')");
    // Data refresh must not reopen a consumed edit request.
    await browser.sleep(300);
    await click('[data-testid=link-decks-battle]');
    await browser.wait(`document.querySelector('[data-testid=select-deck-solo]')?.value===${JSON.stringify(second.data.id)}`);
    assert.equal(await browser.evaluate("new URLSearchParams(location.search).get('ranked')==='1'"), ranked);
    assert(await browser.evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  }
  await viewport(390, 844);
  await browser.navigate('/play?deck=' + deckId);
  await browser.wait(`document.querySelector('[data-testid=select-deck-solo]')?.value===${JSON.stringify(deckId)}`);
  assert(await browser.evaluate(`document.querySelector('[data-testid=button-edit-selected-deck]').getAttribute('href').includes(${JSON.stringify(deckId)})`));
  console.log('PASS phone and desktop: choose a nondefault deck, open that exact deck editor, close without reopening, return to the same selected deck and ranked/casual mode; no page overflow.');
}
async function verifyArenaControls(deckId) {
  phase = 'Arena forfeit and point controls';
  const started = await player.rpc('start_match', { p_mode: '1v1', p_difficulty: 'normal', p_deck_id: deckId });
  if (started.error) throw started.error;
  let forfeitRequests = 0;
  await browser.cmd('Network.enable');
  browser.onEvent(event => {
    if (event.method === 'Network.requestWillBeSent' && event.params.request.url.endsWith('/rpc/bf_solo_forfeit')) forfeitRequests++;
  });
  await browser.navigate(`/battle?match=${started.data.id}`);
  await browser.wait("document.querySelectorAll('.bt-hand .arena-card-estimate').length===5");
  for (const [width, height] of [[390,844],[844,390],[1400,900]]) {
    await viewport(width, height);
    assert(await browser.evaluate(`(()=>{
      const button=document.querySelector('[data-testid="button-solo-forfeit"]'),header=button.closest('.bt-top');
      const hint=document.querySelector('[data-testid="hint-arena-double-tap"]'),card=document.querySelector('.arena-card-estimate b');
      const meter=document.querySelector('[data-testid="arena-hand-meter"]'),slider=document.querySelector('[data-testid="slider-arena-hand"]');
      return !!header && document.querySelectorAll('[data-testid="button-solo-forfeit"]').length===1
        && button.getBoundingClientRect().bottom<=header.getBoundingClientRect().bottom
        && hint.getBoundingClientRect().top<document.querySelector('.bt-hand').getBoundingClientRect().top
        && getComputedStyle(card).color==='rgb(255, 225, 122)' && parseFloat(getComputedStyle(card).fontSize)>=15
        && !!meter && getComputedStyle(meter).visibility==='visible' && slider.getBoundingClientRect().height>=32
        && slider.disabled===(document.querySelector('.bt-hand').scrollWidth-document.querySelector('.bt-hand').clientWidth<=1)
        && document.documentElement.scrollWidth<=innerWidth+1;
    })()`), 'Top forfeit, prominent gold forecasts, visible hint before hand, and no page overflow');
    await screenshot(`controls-${width}`);
    await click('[data-testid=button-solo-forfeit]');
    await browser.wait("!!document.querySelector('[data-testid=dialog-arena-forfeit]')");
    assert(await browser.evaluate(`(()=>{
      const dialog=document.querySelector('[data-testid="dialog-arena-forfeit"]'),r=dialog.getBoundingClientRect();
      return dialog.textContent.includes('no rewards') && r.top>=0 && r.bottom<=innerHeight+1
        && document.activeElement?.dataset.testid==='button-cancel-arena-forfeit';
    })()`), 'Forfeit confirmation is visible, warns about rewards and focuses the safe choice');
    await screenshot(`forfeit-${width}`);
    await click('[data-testid=button-cancel-arena-forfeit]');
    await browser.wait("!document.querySelector('[data-testid=dialog-arena-forfeit]')");
    assert.equal(forfeitRequests, 0, 'Cancel must not send a forfeit');
  }
  await click('[data-testid=button-solo-forfeit]');
  await browser.wait("!!document.querySelector('[data-testid=dialog-arena-forfeit]')");
  await browser.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await browser.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await browser.wait("!document.querySelector('[data-testid=dialog-arena-forfeit]')");
  assert.equal(forfeitRequests, 0, 'Escape must not send a forfeit');
  const resources = async () => {
    const economy = await player.rpc('bf_economy_state');
    if (economy.error) throw economy.error;
    const coins = economy.data.balance;
    assert.equal(typeof coins, 'number', 'Economy balance must be available');
    const profile = (await db.query('select total_xp from public.profiles where id=$1', [uid])).rows[0];
    const cards = (await db.query('select count(*) as cards,coalesce(sum(copies),0) as copies from public.cards where owner_id=$1', [uid])).rows[0];
    return { coins, ...profile, ...cards };
  };
  const before = await resources();
  await click('[data-testid=button-solo-forfeit]');
  await browser.wait("!!document.querySelector('[data-testid=dialog-arena-forfeit]')");
  await browser.evaluate(`(()=>{const button=document.querySelector('[data-testid="button-confirm-arena-forfeit"]');button.click();button.click()})()`);
  await browser.wait("location.pathname==='/results'");
  assert.equal(forfeitRequests, 1, 'Double confirmation must issue one forfeit');
  const result = await player.rpc('finish_match', { p_match_id: started.data.id });
  if (result.error) throw result.error;
  assert.equal(result.data.forfeited, true);
  assert.equal(result.data.xp, 0);
  assert.deepEqual(await resources(), before, 'Forfeiting and retrying settlement must grant no coins, XP or cards');
  assert.deepEqual(runtimeErrors, []);
  console.log('PASS actual Arena header at phone, landscape and desktop sizes; gold point estimates; double-tap hint; safe focused confirmation; cancel and Escape cause no writes; double confirmation sends one request; live forfeiture and repeated finish grant no coins, XP or cards.');
}
async function run() {
  try {
    await db.connect();
    const email = `arena-${crypto.randomBytes(8).toString('hex')}@example.test`;
    const password = crypto.randomBytes(24).toString('base64url');
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true,
      user_metadata: { username: 'ArenaQA' + crypto.randomBytes(3).toString('hex') } });
    if (created.error) throw created.error;
    uid = created.data.user.id;
    const login = await player.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    const init = await player.rpc('initialize_profile'); if (init.error) throw init.error;
    await db.query(`with numbered as(select id,row_number() over(order by id)-1 n from public.cards where owner_id=$1)
      update public.cards c set power=(n.n%6)::integer,copies=2,element=(array['Air','Water','Earth'])[1+(n.n%3)::integer],rarity='common'
      from numbered n where c.id=n.id`, [uid]);
    const photo = (await db.query("select image_path from public.bf_shared_defaults where image_path is not null limit 1")).rows[0];
    if (photo) await db.query('update public.cards set image_path=$2 where owner_id=$1', [uid, 'shared:' + photo.image_path]);
    const ids = (await db.query('select id from public.cards where owner_id=$1 order by id limit 12', [uid])).rows.map(card => card.id);
    assert.equal(ids.length, 12);
    const saved = await player.rpc('save_deck', { p_name: 'Arena verification', p_card_ids: ids, p_deck_id: null });
    if (saved.error) throw saved.error;
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    browser.onEvent(event => { if (event.method === 'Runtime.exceptionThrown') runtimeErrors.push(event.params.exceptionDetails.text); });
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.fill('[data-testid=input-email]', email);
    await browser.fill('[data-testid=input-password]', password);
    await click('[data-testid=button-auth-submit]');
    await browser.wait("!document.querySelector('[data-testid=input-email]')");
    if (process.env.ARENA_QA_BOT_HANDOFF_ONLY) {
      await verifyUntimedBotRoom(saved.data.id);
      return;
    }
    if (process.env.ARENA_QA_LAYOUT_ONLY) {
      await require('./test-arena-layout.cjs')({ browser, click, viewport, screenshot });
      return;
    }
    if (process.env.ARENA_QA_OFFLINE_PLAY) {
      await require('./test-offline-arena-browser.cjs')({ browser, click, viewport, screenshot, uid, player });
      return;
    }
    if (process.env.ARENA_QA_DECK_SHORTCUT_ONLY) {
      await verifyDeckShortcut(saved.data.id, ids);
      return;
    }
    if (process.env.ARENA_QA_CONTROLS_ONLY) {
      await verifyArenaControls(saved.data.id);
      await verifyUntimedBotRoom(saved.data.id);
      return;
    }
    for (const [width, height] of (process.env.ARENA_QA_TUTORIAL_ONLY ? [] : [[1400, 900], [390, 844], [844, 390]])) {
      phase = `mode choices at ${width}x${height}`;
      await viewport(width, height);
      await browser.navigate('/play');
      await browser.wait("location.pathname==='/play'&&!!document.querySelector('[data-testid=arena-mode-1v1]')");
      await browser.sleep(450);
      for (const mode of ['2v2', 'battle-royale', '1v1']) {
        await browser.evaluate("window.qaClicks=[];document.addEventListener('click',e=>window.qaClicks.push(e.target.closest('button')?.getAttribute('data-testid')),{once:true,capture:true})");
        await click(`[data-testid=arena-mode-${mode}]`);
        await browser.sleep(250);
        if (!(await browser.evaluate(`document.querySelector('[data-testid=arena-mode-${mode}]').getAttribute('aria-pressed')==='true'`))) {
          await screenshot('mode-selection-failure');
          console.log('Mode diagnostic', await browser.evaluate("({clicks:window.qaClicks,selected:[...document.querySelectorAll('.choice')].map(e=>({text:e.textContent,pressed:e.getAttribute('aria-pressed')})),url:location.pathname})"));
        }
        await browser.wait(`document.querySelector('[data-testid=arena-mode-${mode}]').getAttribute('aria-pressed')==='true'`);
      }
      await browser.navigate('/decks');
      await browser.wait("!!document.querySelector('[data-testid^=button-edit-deck-]')");
      await click('[data-testid^=button-edit-deck-]');
      await browser.wait("!!document.querySelector('[data-testid=deck-card-list]')");
      await click('[data-testid=button-toggle-filters]');
      phase = `deck filter/footer bounds at ${width}x${height}`;
      const rect = await browser.evaluate(`(()=>{const e=document.querySelector('[data-testid=button-save-deck]'),r=e.getBoundingClientRect();return{top:r.top,bottom:r.bottom,height:innerHeight,width:innerWidth,scroll:document.documentElement.scrollWidth}})()`);
      assert(rect.top >= 0 && rect.bottom <= height + 1, `Save outside viewport: ${JSON.stringify(rect)}`);
      assert(rect.scroll <= width + 2, 'Unexpected horizontal page overflow');
      await browser.fill('[data-testid=input-deck-name]', `Arena verified ${width}`);
      await click('[data-testid=button-cancel-deck]');
      await browser.wait("!!document.querySelector('[data-testid=dialog-unsaved-changes]')");
      await click('[data-testid=button-stay-editing]');
      await browser.fill('[data-testid=input-filter-search]', 'Water');
      await click('[data-testid=filter-element-Water]');
      await browser.wait("document.querySelectorAll('[data-testid^=status-membership-]').length===4");
      await screenshot(`deck-filters-${width}`);
      await click('[data-testid=button-clear-filters]');
      await click('[data-testid=button-done-filters]');
      await click(`[data-testid=button-view-art-${ids[0]}]`);
      await browser.wait("!!document.querySelector('[data-testid=deck-art-viewer]')");
      await browser.wait("document.querySelector('[data-testid=deck-art-viewer] img')?.naturalWidth>0", 30000);
      assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('[data-testid=deck-art-viewer] img')).objectFit"), 'contain');
      await screenshot(`deck-art-${width}`);
      await click('[data-testid=button-close-art]');
      await click('[data-testid=button-toggle-filters]');
      await click('[data-testid=button-save-deck]');
      await browser.wait("!document.querySelector('[data-testid=deck-card-list]')");
      assert.equal((await db.query('select name from public.decks where owner_id=$1', [uid])).rows[0].name, `Arena verified ${width}`);
      console.log(`Mode choices, filter search, full art, dirty prompt and unobscured save passed at ${width}x${height}.`);
    }
    phase = 'battle artwork, rarity and custom borders';
    const match = await player.rpc('start_match', { p_mode: '1v1', p_difficulty: 'normal', p_deck_id: saved.data.id });
    if (match.error) throw match.error;
    await db.query(`update public.matches set deck_snapshot=jsonb_set(deck_snapshot,'{participants,0,deck,0,cosmetics}','{"border":"duo-stripe-rose-gold"}') where id=$1 and owner_id=$2`, [match.data.id, uid]);
    await viewport(390, 844);
    await browser.navigate(`/battle?match=${match.data.id}`);
    await browser.wait("document.querySelectorAll('.bt-hand button.bt-card').length===5");
    await browser.wait("document.querySelectorAll('.bt-hand .bt-card img').length===5&&[...document.querySelectorAll('.bt-hand .bt-card img')].every(e=>e.naturalWidth>0)");
    assert.equal(await browser.evaluate("document.querySelectorAll('.bt-hand .arena-card-estimate').length"), 5);
    assert(await browser.evaluate("[...document.querySelectorAll('.arena-card-estimate')].every(e=>e.getBoundingClientRect().bottom<=e.closest('.bt-card').getBoundingClientRect().bottom)"), 'Point preview must not be clipped');
    assert(await browser.evaluate("[...document.querySelectorAll('.bt-hand .bt-card-art img')].every(e=>getComputedStyle(e).objectFit==='contain'&&Math.abs(e.clientWidth/e.clientHeight-e.naturalWidth/e.naturalHeight)<.04)"), 'Battle art must show the whole image without cropping');
    assert(await browser.evaluate("!!document.querySelector('.bt-hand .cos-b-duo-stripe-rose-gold')"), 'Snapshot custom border must render');
    assert(await browser.evaluate("[...document.querySelectorAll('.bt-hand .bt-card:not(.cos-border)')].every(e=>getComputedStyle(e).borderTopWidth==='3px')"), 'Rarity borders must remain visible');
    await screenshot('battle-mobile');
    for (const [width, height] of [[390, 844], [844, 390], [1440, 1000]]) {
      await viewport(width, height); await assertWholeArt();
    }
    // Remove only this disposable player's unfinished fixture; do not finalize it
    // or grant rewards merely to bypass the one-active-match guard.
    await db.query('delete from public.matches where id=$1 and owner_id=$2', [match.data.id, uid]);
    const four = await player.rpc('start_match', { p_mode: 'battle-royale', p_difficulty: 'normal', p_deck_id: saved.data.id });
    if (four.error) throw four.error;
    await viewport(390, 844);
    await browser.navigate(`/battle?match=${four.data.id}`);
    await browser.wait("document.querySelectorAll('.bt-hand button.bt-card').length===5");
    await click('.bt-hand button.bt-card');
    await click('[data-testid=button-lock-in]');
    await browser.wait("document.querySelectorAll('.bt-hand.reveal .bt-card').length===4");
    await browser.wait("document.querySelectorAll('.bt-hand.reveal .bt-card-art img').length===4&&[...document.querySelectorAll('.bt-hand.reveal .bt-card-art img')].every(e=>e.naturalWidth>0)");
    await assertWholeArt(); await screenshot('battle-four-reveal');
    if (process.env.ARENA_QA_ART_ONLY === '1') {
      console.log('Full-art checks passed: portrait, landscape, desktop and unclipped four-player reveals; no rewarded match completed.');
      return;
    }
    console.log('Battle artwork fit, five-card hand, per-card estimates, rarity border and equipped snapshot border passed.');
    phase = 'six-turn tutorial';
    await viewport(390, 844);
    const tutorialRanked = process.env.ARENA_QA_CASUAL !== '1';
    await browser.navigate(`/arena-tutorial?ranked=${tutorialRanked ? 1 : 0}`);
    await browser.wait("document.querySelectorAll('.arena-practice-hand button.bt-card').length===5");
    await browser.evaluate("[...document.querySelectorAll('button')].find(e=>/^Sounds (on|off)$/.test(e.textContent)).dataset.qa='sounds'");
    if (await browser.evaluate("document.querySelector('[data-qa=sounds]').getAttribute('aria-pressed')==='false'")) await click('[data-qa=sounds]');
    await browser.wait("[...document.querySelectorAll('button')].some(e=>e.textContent==='Sounds on')");
    await screenshot('tutorial-mobile');
    let sawNumbers = false, sawDual = false;
    for (let turn = 1; turn <= 6; turn++) {
      await browser.wait(`document.querySelector('[data-testid=tutorial-turn]').textContent.includes('Turn ${turn} of 6')`);
      if (!tutorialRanked) assert.equal(await browser.evaluate("document.querySelectorAll('.aobj-row.cat').length"), 0, 'Casual must not show a category objective');
      sawNumbers ||= await browser.evaluate("document.querySelector('.aobj-row.pow').textContent.includes('Exact power')");
      sawDual ||= await browser.evaluate("document.querySelectorAll('.aobj-row.el .aobj-el').length===2");
      assert.equal(await browser.evaluate("document.querySelectorAll('.arena-practice-hand button.bt-card').length"), 5, 'One drawn card restores the five-card hand');
      await click('.arena-practice-hand button.bt-card');
      await click('[data-testid=tutorial-play]');
      await browser.wait("document.querySelectorAll('.arena-point-total').length===2");
      await browser.wait("document.querySelectorAll('.arena-point-total').length===2&&[...document.querySelectorAll('.arena-point-total')].every(e=>/\\+\\d/.test(e.textContent))");
      if (turn === 1) { await browser.sleep(2100); await assertWholeArt(); await screenshot('tutorial-reveal'); }
      if (turn === 5) assert((await browser.evaluate("document.querySelector('.arena-coach').textContent")).includes('final turn'));
      await click('[data-testid=tutorial-next]');
    }
    await browser.wait("document.querySelector('.arena-practice').textContent.includes('Practice complete')");
    assert(sawNumbers && sawDual, 'Practice must demonstrate number targets and dual elements');
    assert.equal((await db.query('select matches_played from public.profiles where id=$1', [uid])).rows[0].matches_played, 0, 'Practice must not count or grant match rewards');
    assert.deepEqual(runtimeErrors, [], 'No runtime exceptions during tutorial sounds and reveals');
    console.log('Six-turn tutorial passed: five-card hand, one-card draws, conditional preview, score reveals, turn-five warning, completion and no rewards.');
    console.log('Screenshots saved under generated-artifacts/arena-qa.');
  } finally {
    if (browser) browser.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
    if (uid) {
      for (const room of (await db.query('select id from public.bf_rooms where host_id=$1', [uid])).rows) await removeFixtureRoom(room.id);
      const deleted = await admin.auth.admin.deleteUser(uid);
      if (deleted.error) throw deleted.error;
    }
    await db.end().catch(() => {});
  }
}
run().catch(error => { console.error(`${phase}: ${error.message}`); process.exitCode = 1; });
