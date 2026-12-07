const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');
const root = path.resolve(__dirname, '../../..');
const { Client } = require(path.join(root, 'node_modules/.pnpm',
  fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('pg@')), 'node_modules/pg'));
const boundedFetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20000) });
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false }, global: { fetch: boundedFetch } });
const player = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false }, global: { fetch: boundedFetch } });
const url = new URL(process.env.SUPABASE_DATABASE_URL);
for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(k);
const db = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 15000, query_timeout: 30000,
  ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt'), rejectUnauthorized: true } });
let uid, browser, target, fixtureEmail;
let phase = 'database connection';
const results = [];
const viewport = async (width, height) => {
  await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
  await browser.sleep(160);
};
async function click(selector) {
  await browser.wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`);
  const point = await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center',behavior:'instant'});const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;if(!e.contains(document.elementFromPoint(x,y)))throw Error('Control is obscured: '+${JSON.stringify(selector)});return{x,y}})()`);
  await browser.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await browser.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
const select = async (testId, value) => {
  await browser.evaluate(`(()=>{const e=document.querySelector('[data-testid=${testId}]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await browser.sleep(100);
};
const total = () => browser.evaluate("parseInt(document.querySelector('[data-testid=text-deck-total]').textContent)");
const members = () => browser.evaluate("document.querySelectorAll('[data-testid^=status-membership-]').length");
async function arenaBounds(label) {
  const result = await browser.evaluate(`(()=>{const cards=[...document.querySelectorAll('.bt-hand .bt-card')];const controls=document.querySelector('.bt-foot');const rect=controls.getBoundingClientRect();return{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,cards:cards.length,outside:cards.filter(e=>{const r=e.getBoundingClientRect();return r.top<0||r.bottom>innerHeight+2||r.left<0||r.right>innerWidth+2}).length,controlsBottom:rect.bottom,artFit:[...document.querySelectorAll('.bt-card-art img')].map(e=>getComputedStyle(e).objectFit)}})()`);
  results.push({ label, ...result });
  assert(result.cards >= 4, `${label}: expected the whole hand/reveal`);
  assert.equal(result.outside, 0, `${label}: cards outside viewport ${JSON.stringify(result)}`);
  assert(result.controlsBottom <= result.height + 2, `${label}: submit control below viewport`);
  assert(result.scrollWidth <= result.width + 2 && result.scrollHeight <= result.height + 2, `${label}: scrolling required ${JSON.stringify(result)}`);
  assert(result.artFit.every(fit => fit === 'contain'), `${label}: art is still cropped`);
}
async function main() {
  try {
    await db.connect();
    const email = `deck-layout-${crypto.randomBytes(8).toString('hex')}@example.test`;
    fixtureEmail = email;
    const password = crypto.randomBytes(24).toString('base64url');
    phase = 'Supabase test-account creation';
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true,
      user_metadata: { username: 'DeckLayoutQA' + crypto.randomBytes(3).toString('hex') } });
    if (created.error) throw created.error;
    uid = created.data.user.id;
    phase = 'Supabase test-account sign-in';
    const login = await player.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    phase = 'test-account initialization';
    const init = await player.rpc('initialize_profile');
    if (init.error) throw init.error;
    phase = 'authenticated browser verification';
    await db.query(`with numbered as(select id,row_number() over(order by id)-1 n from public.cards where owner_id=$1)
      update public.cards c set power=(n.n%6)::integer,copies=2,element=(array['Air','Water','Earth'])[1+(n.n%3)::integer]
      from numbered n where c.id=n.id`, [uid]);
    const photo = (await db.query("select image_path from public.bf_shared_defaults where image_path is not null limit 1")).rows[0];
    if (photo) await db.query("update public.cards set image_path=$2 where owner_id=$1", [uid, 'shared:' + photo.image_path]);
    const ids = (await db.query('select id from public.cards where owner_id=$1 order by id', [uid])).rows.map(c => c.id);
    assert(ids.length >= 12, 'Test account needs its real starter collection');
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    await browser.navigate('/login');
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.fill('[data-testid=input-email]', email);
    await browser.fill('[data-testid=input-password]', password);
    await click('[data-testid=button-auth-submit]');
    await browser.wait("!document.querySelector('[data-testid=input-email]')");
    await browser.navigate('/decks');
    await browser.wait("[...document.querySelectorAll('button')].some(e=>e.textContent.includes('Build a deck'))");
    await browser.evaluate("[...document.querySelectorAll('button')].find(e=>e.textContent.includes('Build a deck')).dataset.qa='open-editor'");
    await click('[data-qa=open-editor]');
    await browser.wait("!!document.querySelector('[data-testid=deck-card-list]')");
    await browser.wait(`document.querySelectorAll('[data-testid^=status-membership-]').length===${ids.length}`);
    assert.equal(await members(), ids.length);
    assert.equal(await total(), 0);
    await click(`[data-testid=button-add-card-${ids[0]}]`);
    assert.equal(await total(), 1);
    assert((await browser.evaluate(`document.querySelector('[data-testid=status-membership-${ids[0]}]').textContent`)).includes('In deck'));
    await click('[data-testid=button-toggle-view]');
    await click('[data-testid=button-toggle-filters]');
    assert.equal(await total(), 1);
    await click('[data-testid=filter-membership-in]');
    assert.equal(await members(), 1);
    await click('[data-testid=filter-membership-out]');
    assert.equal(await members(), ids.length - 1);
    await click('[data-testid=button-clear-filters]');
    await browser.fill('[data-testid=input-deck-search]', 'no-such-creature-qa');
    await browser.wait("document.querySelector('[data-testid=deck-card-list]').textContent.includes('No cards match')");
    assert.equal(await total(), 1);
    await click('[data-testid=button-clear-filters]');
    await select('filter-element', 'Air');
    assert.equal(await members(), Math.ceil(ids.length / 3));
    await click('[data-testid=button-clear-filters]');
    await select('filter-power', '0');
    assert.equal(await members(), Math.ceil(ids.length / 6));
    await click('[data-testid=button-clear-filters]');
    await click(`[data-testid=button-add-card-${ids[0]}]`);
    assert.equal(await total(), 2);
    assert.equal(await browser.evaluate(`document.querySelector('[data-testid=button-add-card-${ids[0]}]').disabled`), true);
    await click(`[data-testid=button-remove-card-${ids[0]}]`);
    await click('[data-testid=button-toggle-filters]');
    assert.equal(await total(), 1);
    await browser.evaluate("document.documentElement.dataset.theme='dark'");
    for (const [width, height] of [[320, 600], [390, 844], [1280, 800]]) {
      await viewport(width, height);
      for (let view = 0; view < 2; view++) {
        await click('[data-testid=button-toggle-view]');
        const bounds = await browser.evaluate("(()=>{const d=document.querySelector('.de-dialog').getBoundingClientRect(),f=document.querySelector('.de-footer').getBoundingClientRect();return{left:d.left,right:d.right,top:d.top,bottom:d.bottom,footBottom:f.bottom,width:innerWidth,height:innerHeight}})()");
        assert(bounds.left >= -1 && bounds.right <= bounds.width + 1 && bounds.footBottom <= bounds.height + 1, 'Deck dialog/save bar must fit viewport');
      }
    }
    await viewport(390, 844);
    await click('[data-testid=button-randomize-deck]');
    assert.equal(await total(), 12);
    await click('[data-testid=button-save-deck]');
    await browser.wait("!document.querySelector('[data-testid=deck-card-list]')");
    const deck = (await db.query('select * from public.decks where owner_id=$1 order by created_at desc limit 1', [uid])).rows[0];
    assert.equal(deck.card_ids.length, 12);
    const start = await player.rpc('bf_ranked_start', { p_mode: '2v2', p_difficulty: 'normal', p_deck_id: deck.id });
    if (start.error) throw start.error;
    const match = Array.isArray(start.data) ? start.data[0] : start.data;
    await browser.navigate('/battle?match=' + match.id);
    await browser.wait("document.querySelectorAll('.bt-hand .bt-card').length===5");
    if (photo) await browser.wait("document.querySelector('.bt-card-art img')?.complete", 12000);
    for (const [width, height] of [[320, 600], [360, 640], [390, 844], [430, 932], [844, 390], [667, 375], [1280, 800]]) {
      await viewport(width, height);
      await arenaBounds(`ranked-team-hand-${width}x${height}`);
    }
    await viewport(390, 844);
    await click('[data-testid^=button-hand-]');
    await click('[data-testid=button-lock-in]');
    await browser.wait("document.querySelectorAll('.bt-hand.reveal .bt-card').length===4");
    for (const [width, height] of [[320, 600], [390, 844], [844, 390]]) {
      await viewport(width, height);
      await arenaBounds(`four-seat-reveal-${width}x${height}`);
    }
    console.log('PASS authenticated deck filters, grid/list, selection persistence, ownership/Power caps, valid saved deck, and ranked team hand/reveal viewport bounds.');
  } finally {
    console.log(JSON.stringify(results));
    if (browser) browser.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
    if (!uid && fixtureEmail) uid = (await db.query('select id from auth.users where email=$1', [fixtureEmail]).catch(() => ({ rows: [] }))).rows[0]?.id;
    if (uid) {
      const deleted = await admin.auth.admin.deleteUser(uid).catch(e => ({ error: e }));
      if (deleted.error) {
        await db.query('delete from auth.users where id=$1 and email=$2', [uid, fixtureEmail]);
        console.log('Cleaned up the exact synthetic account using SQL after Auth was unavailable.');
      }
    }
    await db.end().catch(() => {});
  }
}
main().catch(error => { console.error(`${phase}: ${error.message}`); process.exitCode = 1; });
