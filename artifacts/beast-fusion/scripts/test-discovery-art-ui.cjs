// Real authentication + real Supabase Storage, native RPCs in a rolled-back transaction.
// Public presentation changes never reach real players.
const fs = require('node:fs'), crypto = require('node:crypto');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const root = require('node:path').resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(`${root}/node_modules/.pnpm`).find(n => n.startsWith('pg@'));
const { Client } = require(`${root}/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main() {
 const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
 const users = [], tabs = []; let db, transaction = false, serial = Promise.resolve();
 const run = fn => { const result = serial.then(fn); serial = result.catch(() => {}); return result; };
 const files = { private: [], public: [] };
 try {
  const url = new URL(process.env.SUPABASE_DATABASE_URL); for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(k);
  db = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } }); await db.connect();
  for (let i = 0; i < 3; i++) {
   const email = `art-${crypto.randomBytes(5).toString('hex')}@example.test`, password = crypto.randomBytes(24).toString('base64url');
   const u = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: `ArtQA${crypto.randomBytes(3).toString('hex')}` } }); if (u.error) throw u.error;
   users.push({ uid: u.data.user.id, email, password });
   await db.query("select set_config('request.jwt.claim.sub',$1,false)", [u.data.user.id]);
   await db.query('select public.initialize_profile()'); await db.query('select public.bf_care_tick()');
   if (i === 1) await db.query('insert into public.bf_admin_users(user_id) values($1)', [u.data.user.id]);
  }
  await db.query('begin'); transaction = true;
  const actor = async (uid, fn) => { await db.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]); return fn(); };
  const parentCards = await db.query("insert into public.cards(owner_id,name,element,power,category,copies) values($1,'Art QA Gecko','Earth',0,'Animal',2),($1,'Art QA Crane','Air',10,'Animal',2) returning id", [users[0].uid]);
  await actor(users[0].uid, () => db.query('update public.bf_care_wallets set fusion_cells=5 where user_id=$1', [users[0].uid]));
  const fusion = await actor(users[0].uid, () => db.query("insert into public.cards(owner_id,name,element,power,category,recipe,fusion_duplicate_confirmed) values($1,'Art QA Fusion','Air',0,'Fusion',$2,true) returning id,discovery_identity", [users[0].uid, JSON.stringify({ parents: parentCards.rows.map(x => x.id) })]));
  const cardId = fusion.rows[0].id, identity = fusion.rows[0].discovery_identity;
  const nativeFns = new Set(['initialize_profile', 'bf_discovery_art_state', 'bf_submit_discovery_art', 'bf_hide_discovery_art', 'bf_admin_art_queue', 'bf_review_discovery_art', 'bf_admin_variant', 'bf_variant_catalog', 'bf_equip_variant', 'bf_inbox_list', 'bf_inbox_read', 'bf_admin_catalog', 'bf_bestiary']);
  for (const port of [9228, 9229]) { const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); tabs.push(await browserTab(pages.find(p => p.type === 'page').id, port)); }
  for (const b of tabs) {
   b.route(p => {
    if (p.request.method === 'OPTIONS') { void b.cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
    const request = new URL(p.request.url), fn = request.pathname.split('/').pop();
    if (request.pathname.includes('/rpc/') && !nativeFns.has(fn)) { void b.cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
    const auth = Object.entries(p.request.headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
    let uid; try { uid = JSON.parse(Buffer.from(auth.split(' ')[1].split('.')[1], 'base64url')).sub; } catch {}
    if (!users.some(u => u.uid === uid)) { void b.cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
    void run(() => actor(uid, async () => {
     await db.query('savepoint ui_rpc');
     try {
      let data;
      if (fn === 'cards') data = (await db.query('select * from public.cards where owner_id=$1 order by created_at desc', [uid])).rows;
      else {
       const args = Object.entries(JSON.parse(p.request.postData || '{}'));
       if (args.some(([k]) => !/^p_[a-z_]+$/.test(k))) throw Error('Unexpected parameter');
       data = (await db.query(`select public."${fn}"(${args.map(([k], i) => `"${k}"=>$${i + 1}`).join(',')}) r`, args.map(([, v]) => v))).rows[0].r;
      }
      await db.query('release savepoint ui_rpc');
      await b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify(data)).toString('base64') });
     } catch (e) {
      await db.query('rollback to savepoint ui_rpc'); console.error('Isolated art RPC:', e.message);
      await b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 400, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify({ message: e.message })).toString('base64') });
     }
    }));
   });
   await b.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/rest/v1/rpc/*', requestStage: 'Request' }, { urlPattern: '*/rest/v1/cards*', requestStage: 'Request' }] });
  }
  const login = async (b, u, path) => {
   await b.evaluate("if(location.origin!=='null')localStorage.clear()");
   await b.navigate(path); await b.wait("!!document.querySelector('input[type=email]')");
   await b.fill('input[type=email]', u.email); await b.fill('input[type=password]', u.password);
   await b.evaluate("Array.from(document.querySelectorAll('button')).find(x=>x.textContent.includes('Sign in')).click()");
  };
  const [a, admin] = tabs;
  await login(a, users[0], '/collection'); await a.wait("document.body.innerText.includes('Art QA Fusion')");
  await login(admin, users[1], '/admin'); await admin.wait("!!document.querySelector('[data-testid=admin-tab-art]')");
  const png = await a.evaluate("(()=>{const c=document.createElement('canvas');c.width=160;c.height=160;const x=c.getContext('2d');x.fillStyle='#238acf';x.fillRect(0,0,160,160);x.fillStyle='#daff87';x.fillRect(30,30,100,100);return c.toDataURL('image/png').split(',')[1]})()");
  fs.writeFileSync('/tmp/beast-discovery-art.png', Buffer.from(png, 'base64'));
  const openCard = async () => { await a.wait(`!!document.querySelector('[data-testid="card-creature-${cardId}"]')`); await a.click(`[data-testid="card-creature-${cardId}"]`); await a.wait("!!document.querySelector('[data-testid^=input-founder-art-]')"); };
  const upload = async () => {
   const node = await a.cmd('DOM.getDocument'), file = await a.cmd('DOM.querySelector', { nodeId: node.root.nodeId, selector: '[data-testid^=input-founder-art-]' });
   await a.cmd('DOM.setFileInputFiles', { nodeId: file.nodeId, files: ['/tmp/beast-discovery-art.png'] });
   await a.click('[data-testid^=button-submit-founder-art-]');
   await a.wait("!!document.querySelector('[data-testid^=status-founder-art-]')&&document.querySelector('[data-testid^=status-founder-art-]').textContent.includes('Pending')");
   await a.wait("!!document.querySelector('[data-testid^=img-private-art-]')&&document.querySelector('[data-testid^=img-private-art-]').naturalWidth>0");
  };
  await openCard(); await upload();
  let sub = (await run(() => db.query("select * from public.bf_art_submissions where user_id=$1 and identity=$2 and status='pending'", [users[0].uid, identity]))).rows[0];
  const viewer = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const signed = await viewer.auth.signInWithPassword({ email: users[2].email, password: users[2].password }); if (signed.error) throw signed.error;
  const denied = await viewer.storage.from('discovery-art').createSignedUrl(sub.image_path, 60); if (!denied.error) throw Error('Other player can access pending art');
  if ((await run(() => db.query('select image_path from public.bf_shared_defaults where identity=$1', [identity]))).rows[0]?.image_path) throw Error('Pending art published');
  await a.cmd('Page.reload'); await sleep(1500); await openCard(); await a.wait("document.querySelector('[data-testid^=img-private-art-]')?.naturalWidth>0");
  console.log('PASS: real cropped image uploads privately, persists after reload, and another account cannot sign its image URL.');
  await admin.navigate(`/admin?review=${sub.id}`); await admin.wait(`!!document.querySelector('[data-testid="img-art-review-${sub.id}"]')&&document.querySelector('[data-testid="img-art-review-${sub.id}"]').naturalWidth>0`);
  await admin.click(`[data-testid="button-approve-art-${sub.id}"]`);
  await admin.wait(`!document.querySelector('[data-testid="button-approve-art-${sub.id}"]')`);
  sub = (await run(() => db.query('select * from public.bf_art_submissions where id=$1', [sub.id]))).rows[0];
  if (sub.status !== 'approved' || !sub.published_path) throw Error('Approval did not publish');
  const global = await viewer.storage.from('catalog-art').download(sub.published_path); if (global.error || !global.data) throw global.error || Error('Approved art inaccessible');
  await a.cmd('Page.reload'); await sleep(1500); await openCard(); await a.wait("document.querySelector('[data-testid^=status-founder-art-]')?.textContent.includes('Approved')");
  console.log('PASS: admin previews and approves a separate public copy; founder sees approval after reload.');
  const v = await run(() => actor(users[1].uid, async () => (await db.query("select public.bf_admin_variant('create',$1::jsonb) r", [JSON.stringify({ parent_identity: identity, label: 'Dawn coat', request_id: crypto.randomUUID() })])).rows[0].r));
  await run(async () => { await db.query('insert into public.bf_variant_ownership(user_id,variant_id) values($1,$2)', [users[0].uid, v.id]); await db.query('update public.bf_card_variants set founder_id=$1,founder_username=(select username from public.profiles where id=$1),discovered_at=clock_timestamp() where id=$2', [users[0].uid, v.id]); });
  await a.navigate('/collection'); await a.click('[data-testid=tab-collection-variants]');
  await a.wait(`!!document.querySelector('[data-testid="button-toggle-variant-art-${v.id}"]')`); await a.click(`[data-testid="button-toggle-variant-art-${v.id}"]`);
  await upload();
  const variantSub = (await run(() => db.query("select * from public.bf_art_submissions where identity=$1 and status='pending'", [`variant:${v.id}`]))).rows[0];
  await a.click(`[data-testid="button-equip-${v.id}-${cardId}"]`);
  let equipped = false;
  for (let i=0;i<80;i++) {
   equipped = (await run(() => db.query('select exists(select 1 from public.bf_variant_equips where card_id=$1 and variant_id=$2) yes',[cardId,v.id]))).rows[0].yes;
   if(equipped)break; await sleep(100);
  }
  if(!equipped)throw Error('Variant equip did not persist');
  await a.click('[data-testid=tab-collection-cards]');
  try { await a.wait(`document.querySelector('[data-testid="card-creature-${cardId}"]')?.textContent.includes('Dawn coat')`); }
  catch(e) { console.log('Collection diagnostics:',await a.evaluate('document.body.innerText.slice(-1500)'));throw e; }
  await a.wait("document.querySelector('[data-testid=status-card-private-art]')?.textContent.includes('pending')");
  const shot = await a.cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('/tmp/beast-discovery-private.png', Buffer.from(shot.data, 'base64'));
  await admin.navigate(`/admin?review=${variantSub.id}`); await admin.wait(`!!document.querySelector('[data-testid="card-art-review-${variantSub.id}"]')`);
  const reviewShot = await admin.cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('/tmp/beast-discovery-admin.png', Buffer.from(reviewShot.data, 'base64'));
  console.log('PASS: first-found variant accepts private art, equips on its owned base card, and shows a pending private badge; admin receives its review.');
 } finally {
  await Promise.race([serial, sleep(1500)]);
  if (db && transaction) {
   const rows = await db.query('select image_path,published_path from public.bf_art_submissions where user_id=any($1::uuid[])', [users.map(u => u.uid)]).catch(() => ({ rows: [] }));
   files.private = rows.rows.map(r => r.image_path); files.public = rows.rows.map(r => r.published_path).filter(Boolean);
  }
  for (const b of tabs) b.close();
  if (db) { if (transaction) await db.query('rollback').catch(() => {}); await db.end(); }
  for (const [bucket, paths] of [['discovery-art', files.private], ['catalog-art', files.public]]) if (paths.length) { const x = await service.storage.from(bucket).remove(paths); if (x.error) console.error('Storage cleanup:', x.error.message); }
  for (const u of users) { const x = await service.auth.admin.deleteUser(u.uid); if (x.error) console.error('Account cleanup:', x.error.message); }
  console.log('Public presentation changes rolled back; private test images and synthetic accounts removed.');
 }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
