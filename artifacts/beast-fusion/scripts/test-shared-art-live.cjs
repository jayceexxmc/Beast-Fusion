// Real Supabase Auth, admin RPC, Storage, and Realtime; isolated retired catalog fixture.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const root = path.resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pgDir}/node_modules/pg`);
const { browserTab } = require('./browser-test-tools.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
  const clients = [0, 1].map(() => createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, options));
  const users = [], channels = [], events = [[], []], cardIds = [];
  const catalogId = crypto.randomUUID(), identity = `animal:${catalogId}`;
  const db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL, ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt'), rejectUnauthorized: true } });
  let connected = false;
  let browser, targetId;
  try {
    await db.connect(); connected = true;
    for (const client of clients) {
      const email = `shared-art-${crypto.randomUUID()}@example.test`, password = crypto.randomUUID() + 'aA!';
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error) throw created.error;
      users.push(created.data.user.id);
      const signed = await client.auth.signInWithPassword({ email, password });
      if (signed.error) throw signed.error;
      const initialized = await client.rpc('initialize_profile');
      if (initialized.error) throw initialized.error;
    }
    await db.query('insert into public.bf_admin_users(user_id) values($1)', [users[0]]);
    await db.query('insert into public.bf_shared_defaults(identity,retired) values($1,true)', [identity]);
    await db.query("insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed) values($1,'Shared Art QA','Earth',4,'common','QA',1)", [catalogId]);
    for (const uid of users) {
      const r = await db.query("insert into public.cards(owner_id,name,element,power,category,source_catalog_id) values($1,'Shared Art QA','Earth',4,'Animal',$2) returning id", [uid, catalogId]);
      cardIds.push(r.rows[0].id);
    }
    const objects = await service.storage.from('catalog-art').list('catalog', { limit: 2 });
    if (objects.error) throw objects.error;
    assert.equal(objects.data.length, 2, 'Two existing shared uploads are needed for replacement testing.');
    const paths = objects.data.map(o => `catalog/${o.name}`);
    if (process.env.BROWSER_PORT) {
      const port = Number(process.env.BROWSER_PORT);
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      targetId = target.id;
      browser = await browserTab(targetId, port);
      const { data: { session } } = await clients[1].auth.getSession();
      const storageKey = `sb-${new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
      await browser.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem(${JSON.stringify(storageKey)},${JSON.stringify(JSON.stringify(session))});` });
      await browser.navigate('/collection');
      await browser.wait(`!!document.querySelector('[data-testid="card-creature-${cardIds[1]}"]')`, 40_000);
      await browser.evaluate('window.__sharedArtDocument = "same-document"');
    }
    for (let i = 0; i < clients.length; i++) {
      const channel = clients[i].channel(`shared-art-qa:${crypto.randomUUID()}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cards', filter: `owner_id=eq.${users[i]}` }, payload => events[i].push(payload.new));
      channels.push(channel);
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Realtime subscribe timed out.')), 30_000);
        channel.subscribe(status => {
          if (status === 'SUBSCRIBED') { clearTimeout(timeout); resolve(); }
          if (status === 'CHANNEL_ERROR') { clearTimeout(timeout); reject(new Error('Realtime channel failed.')); }
        });
      });
    }
    for (const artPath of [...paths, null]) {
      events.forEach(a => { a.length = 0; });
      const changed = await clients[0].rpc('bf_admin_action', { p_action: 'set_art', p_payload: { identity, image_path: artPath } });
      if (changed.error) throw changed.error;
      const until = Date.now() + 20_000;
      while (Date.now() < until && !events.every(a => a.some(e => e.shared_image_path === artPath))) await sleep(100);
      for (let i = 0; i < clients.length; i++) {
        assert(events[i].some(e => e.id === cardIds[i] && e.shared_image_path === artPath), 'Both accounts must receive shared art changes.');
        assert(events[i].every(e => e.owner_id === users[i]), 'Realtime must not expose another collection.');
        const fetched = await clients[i].from('cards').select('shared_image_path,image_path').eq('id', cardIds[i]).single();
        if (fetched.error) throw fetched.error;
        assert.equal(fetched.data.shared_image_path, artPath);
        assert.equal(fetched.data.image_path, null, 'Shared uploads must not become private art.');
      }
      if (artPath) {
        const signed = await clients[1].storage.from('catalog-art').createSignedUrl(artPath, 60);
        if (signed.error) throw signed.error;
        const response = await fetch(signed.data.signedUrl);
        assert.equal(response.status, 200, 'A non-admin account must be able to display shared art.');
        assert((await response.arrayBuffer()).byteLength > 0);
      }
      if (browser) {
        const image = `document.querySelector('[data-testid="card-creature-${cardIds[1]}"] img')`;
        await browser.wait(artPath
          ? `!!${image} && ${image}.src.includes(${JSON.stringify(artPath)}) && ${image}.complete && ${image}.naturalWidth > 0`
          : `!${image}`, 25_000);
        assert.equal(await browser.evaluate('window.__sharedArtDocument'), 'same-document', 'Shared art should update without reloading the page.');
      }
    }
    const unauthorized = await clients[1].rpc('bf_admin_action', { p_action: 'set_art', p_payload: { identity, image_path: paths[0] } });
    assert(unauthorized.error, 'A regular player cannot publish standard artwork.');
    const otherCards = await clients[1].from('cards').select('id').eq('owner_id', users[0]);
    if (otherCards.error) throw otherCards.error;
    assert.equal(otherCards.data.length, 0);
    const source = fs.readFileSync(path.resolve(__dirname, '../src/lib/beast-db.ts'), 'utf8');
    const body = source.match(/export function cardDisplayArtPath\([^\n]+\)[:\w\s|]+\{([\s\S]*?)\n\}/)[1];
    const displayPath = new Function('card', 'SHARED_ART_PREFIX', body);
    assert.equal(displayPath({ shared_image_path: paths[0] }, 'shared:'), `shared:${paths[0]}`);
    assert.equal(displayPath({ image_path: 'personal.png', shared_image_path: paths[0] }, 'shared:'), 'personal.png');
    console.log('PASS: two real accounts receive live shared-art publish/replace/remove updates; normal-account image downloads succeed; own-card RLS and admin-only writes hold; personal art retains priority.');
    if (browser) console.log('PASS: the mobile collection displays new/replacement art and restores its placeholder after removal without a page reload.');
  } finally {
    browser?.close();
    if (targetId) await fetch(`http://127.0.0.1:${process.env.BROWSER_PORT}/json/close/${targetId}`).catch(() => {});
    await Promise.all(channels.map((channel, i) => clients[i].removeChannel(channel)));
    if (connected) {
      // Remove Auth users before catalog fixtures so ownership protections see closed accounts.
      for (const uid of users) {
        const removed = await service.auth.admin.deleteUser(uid);
        if (removed.error) throw removed.error;
      }
      await db.query('delete from public.bf_shared_defaults where identity=$1', [identity]);
      await db.query('delete from public.bf_animal_catalog where id=$1', [catalogId]);
      await db.end();
    }
    console.log('Temporary accounts and catalog fixtures removed; existing uploads preserved.');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
