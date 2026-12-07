// Real Auth/Storage/crafting and mobile browser. Only synthetic users and retired recipes.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');
const root = path.resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main() {
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
  const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, options);
  const db = new Client({ connectionString: process.env.SUPABASE_DATABASE_URL, ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt'), rejectUnauthorized: true } });
  const port = Number(process.env.BROWSER_PORT || 9234), identities = [];
  let uid, browser, targetId, connected = false;
  const failures = { upload: 0, save: 0 }, intercepted = { upload: 0, save: 0 }, routeErrors = [];
  try {
    await db.connect(); connected = true;
    const email = `fusion-photo-${crypto.randomUUID()}@example.test`, password = crypto.randomUUID() + 'aA!';
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error; uid = created.data.user.id;
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    const initialized = await client.rpc('initialize_profile');
    if (initialized.error) throw initialized.error;
    await db.query('update public.cards set copies=1 where owner_id=$1', [uid]);
    const parents = [];
    for (let i = 0; i < 3; i++) {
      const r = await db.query("insert into public.cards(owner_id,name,category,element,power,copies,rarity) values($1,$2,'Animal',$3,$4,4,'common') returning id", [uid, ['Photo Hare', 'Photo Otter', 'Photo Lynx'][i], ['Air', 'Water', 'Earth'][i], [0, 4, 10][i]]);
      parents.push(r.rows[0].id);
    }
    for (const pair of [[parents[0], parents[1]], [parents[0], parents[2]]]) {
      const identity = (await db.query("select public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb($1::uuid[]))) identity", [pair])).rows[0].identity;
      identities.push(identity);
      await db.query('insert into public.bf_shared_defaults(identity,retired) values($1,true)', [identity]);
    }
    await db.query('insert into public.bf_care_wallets(user_id,fusion_cells) values($1,4) on conflict(user_id) do update set fusion_cells=4', [uid]);
    const xpBefore = (await db.query('select total_xp from public.profiles where id=$1', [uid])).rows[0].total_xp;
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    targetId = target.id; browser = await browserTab(targetId, port);
    const { data: { session } } = await client.auth.getSession();
    const storageKey = `sb-${new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
    await browser.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem(${JSON.stringify(storageKey)},${JSON.stringify(JSON.stringify(session))});` });
    await browser.navigate('/fusion');
    await browser.wait("!!document.querySelector('[data-testid=select-fusion-first]')", 40_000);
    if (process.env.FUSION_CROP_QA_ONLY) {
      await require('./verify-fusion-crop.cjs')({ browser, db, uid });
      return;
    }
    const choose = (slot, id) => browser.evaluate(`(()=>{const e=document.querySelector('[data-testid=select-fusion-${slot}]');e.value=${JSON.stringify(id)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await choose('first', parents[0]); await choose('second', parents[1]);
    await browser.click('[data-testid=button-fusion-auto-details]');
    const details = await browser.evaluate(`({name:document.querySelector('[data-testid=input-fusion-name]').value,element:document.querySelector('[data-testid=select-fusion-element]').value,secondary:document.querySelector('[data-testid=select-fusion-second-element]').value,power:Number(document.querySelector('[aria-label="Assign fusion Power"]').value)})`);
    assert(details.name.length && details.name.length <= 32);
    assert(details.power >= 0 && details.power <= 10);
    assert.deepEqual([details.element, details.secondary].sort(), ['Air', 'Water']);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-fusion-name]').disabled"), false);
    // Reject an undecodable photo without charging materials.
    await browser.evaluate(`(()=>{const transfer=new DataTransfer();transfer.items.add(new File([new Uint8Array([137,80,78,71,13,10,26,10]),'broken'],'broken.png',{type:'image/png'}));const input=document.querySelector('[data-testid=input-fusion-art]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await browser.wait("!!document.querySelector('[data-testid=error-quick-art-decode]')");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-quick-art-save]').disabled"), true);
    await browser.click('[data-testid=button-quick-art-cancel]');
    assert.equal((await db.query('select fusion_cells from public.bf_care_wallets where user_id=$1', [uid])).rows[0].fusion_cells, 4);
    await browser.wait("!document.querySelector('[data-testid=input-fusion-art]').disabled");
    const photo = await browser.evaluate(`(async()=>{const canvas=document.createElement('canvas');canvas.width=4000;canvas.height=3000;const ctx=canvas.getContext('2d');const gradient=ctx.createLinearGradient(0,0,4000,3000);gradient.addColorStop(0,'#268acf');gradient.addColorStop(1,'#ffe184');ctx.fillStyle=gradient;ctx.fillRect(0,0,4000,3000);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.94));const transfer=new DataTransfer();transfer.items.add(new File([blob],'phone-photo.jpg',{type:'image/jpeg'}));const input=document.querySelector('[data-testid=input-fusion-art]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return {size:blob.size,type:blob.type};})()`);
    assert(photo.size > 0 && photo.size <= 8 * 1024 * 1024);
    await browser.wait("document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth===4000");
    await browser.click('[data-testid=button-quick-art-save]');
    await browser.wait("document.querySelector('.creature-art img[alt=\"Fusion artwork preview\"]')?.naturalWidth === 1024");
    await browser.click('[data-testid=link-mobile-collection]');
    await browser.wait("!!document.querySelector('[data-testid=input-card-search]')");
    await browser.click('[data-testid=link-mobile-fusion-lab]');
    await browser.wait("document.querySelector('[data-testid=input-fusion-name]') && document.querySelector('.creature-art img[alt=\"Fusion artwork preview\"]')?.naturalWidth === 1024");
    const restoredDraft = await browser.evaluate(`({
      first:document.querySelector('[data-testid=select-fusion-first]').value,
      second:document.querySelector('[data-testid=select-fusion-second]').value,
      name:document.querySelector('[data-testid=input-fusion-name]').value,
      element:document.querySelector('[data-testid=select-fusion-element]').value,
      secondary:document.querySelector('[data-testid=select-fusion-second-element]').value,
      power:Number(document.querySelector('[aria-label="Assign fusion Power"]').value)
    })`);
    assert.deepEqual([restoredDraft.first, restoredDraft.second], parents.slice(0, 2));
    assert.deepEqual(restoredDraft, { ...details, first: parents[0], second: parents[1] });
    browser.route(async event => {
      try {
        const upload = event.request.url.includes('/storage/v1/object/card-art/') && ['POST', 'PUT'].includes(event.request.method);
        const save = event.request.url.includes('/rest/v1/rpc/bf_fusion_create_once') && event.request.method === 'POST' && event.responseStatusCode === 200;
        const type = upload ? 'upload' : save ? 'save' : null;
        if (type && failures[type] > 0) {
          failures[type]--; intercepted[type]++;
          await browser.cmd('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' });
        } else await browser.cmd('Fetch.continueRequest', { requestId: event.requestId });
      } catch (error) { routeErrors.push(error.message); }
    });
    await browser.cmd('Fetch.enable', { patterns: [
      { urlPattern: '*/storage/v1/object/card-art/*', requestStage: 'Request' },
      { urlPattern: '*/rest/v1/rpc/bf_fusion_create_once', requestStage: 'Response' },
    ] });
    failures.upload = 1; failures.save = 1;
    await browser.click('[data-testid=button-create-fusion]');
    await browser.wait("document.querySelector('[data-testid=input-fusion-name]')?.value === ''", 50_000);
    assert.equal(intercepted.upload, 1); assert.equal(intercepted.save, 1);
    let fusions = (await db.query("select * from public.cards where owner_id=$1 and category='Fusion' order by created_at", [uid])).rows;
    assert.equal(fusions.length, 1);
    assert.equal(fusions[0].name, details.name); assert.equal(fusions[0].power, details.power);
    assert(fusions[0].image_path);
    assert.equal((await db.query('select fusion_cells from public.bf_care_wallets where user_id=$1', [uid])).rows[0].fusion_cells, 3);
    for (const id of parents.slice(0, 2)) assert.equal((await db.query('select copies from public.cards where id=$1', [id])).rows[0].copies, 3);
    const art = await client.storage.from('card-art').createSignedUrl(fusions[0].image_path, 60);
    if (art.error) throw art.error;
    const response = await fetch(art.data.signedUrl);
    assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), 'image/webp');
    const imageSize = await browser.evaluate(`new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve([image.naturalWidth,image.naturalHeight]);image.onerror=reject;image.src=${JSON.stringify(art.data.signedUrl)};})`);
    assert.deepEqual(imageSize, [1024, 1024], 'Storage receives the approved square crop');
    // All three success responses are lost. Reload must restore the exact request,
    // then recover the same fusion rather than spending materials a second time.
    await choose('first', parents[0]); await choose('second', parents[2]);
    await browser.click('[data-testid=button-fusion-auto-details]');
    const retryDetails = await browser.evaluate(`document.querySelector('[data-testid=input-fusion-name]').value`);
    await db.query('update public.cards set copies=2 where id=any($1::uuid[])', [[parents[0], parents[2]]]);
    failures.save = 3;
    await browser.click('[data-testid=button-create-fusion]');
    await browser.wait("document.querySelector('[data-testid=text-fusion-error]')?.textContent.includes('may already be saved')", 50_000);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-fusion-name]').disabled"), true);
    const pendingRequest = (await db.query('select request_id from public.bf_fusion_create_requests where user_id=$1 order by created_at desc limit 1', [uid])).rows[0].request_id;
    assert.equal((await db.query('select copies from public.cards where id=$1', [parents[0]])).rows[0].copies, 1);
    await browser.cmd('Fetch.disable');
    const oldDocumentStarted = await browser.evaluate('performance.timeOrigin');
    await browser.cmd('Page.reload');
    await browser.wait(`performance.timeOrigin !== ${oldDocumentStarted} && document.querySelector('[data-testid=button-create-fusion]')?.textContent.includes('Retry fusion')`, 40_000);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-fusion-name]').disabled"), true);
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-fusion-name]').value"), retryDetails);
    await browser.click('[data-testid=button-create-fusion]');
    await browser.wait("document.body.innerText.includes('Two spare lineages needed')", 40_000);
    assert.equal((await db.query("select count(*)::integer n from public.cards where owner_id=$1 and category='Fusion'", [uid])).rows[0].n, 2);
    assert.equal((await db.query('select fusion_cells from public.bf_care_wallets where user_id=$1', [uid])).rows[0].fusion_cells, 2);
    const requests = (await db.query('select * from public.bf_fusion_create_requests where user_id=$1', [uid])).rows;
    assert.equal(requests.length, 2);
    assert.equal(requests.filter(request => request.request_id === pendingRequest).length, 1);
    assert.equal((await db.query('select copies from public.cards where id=$1', [parents[0]])).rows[0].copies, 1);
    assert.equal((await db.query('select copies from public.cards where id=$1', [parents[2]])).rows[0].copies, 1);
    assert.equal((await db.query('select total_xp from public.profiles where id=$1', [uid])).rows[0].total_xp, xpBefore + 160, 'Each undiscovered two-parent recipe grants 80 XP only once.');
    const prior = requests[0], args = prior.payload;
    const conflicting = await client.rpc('bf_fusion_create_once', { p_request: prior.request_id, p_name: args.name + ' changed', p_element: args.element, p_secondary_element: args.secondary_element, p_power: args.power, p_parent_cards: args.parents, p_image_path: args.image, p_confirmed_duplicate: args.confirmed });
    assert(conflicting.error, 'A request ID cannot be reused for another draft.');
    await browser.cmd('Fetch.disable');
    await browser.navigate('/collection');
    await browser.wait(`!!document.querySelector('[data-testid="card-creature-${fusions[0].id}"] img')`, 40_000);
    await browser.cmd('Page.reload');
    await browser.wait(`document.querySelector('[data-testid="card-creature-${fusions[0].id}"] img')?.naturalWidth > 0`, 40_000);
    assert.deepEqual(routeErrors, []);
    console.log('PASS: mobile auto-fill remains editable; bad images spend nothing; 4000×3000 photo is resized and persists after refresh; interrupted upload retries; lost save responses and manual recovery spend one cell/copy per fusion and award XP once; mismatched request IDs are rejected.');
  } catch (error) {
    if (browser) console.error('Fusion UI diagnostics:', await browser.evaluate(`({error:document.querySelector('[data-testid=text-fusion-error]')?.textContent,button:document.querySelector('[data-testid=button-create-fusion]')?.textContent,duplicate:!!document.querySelector('[data-testid=dialog-duplicate-fusion]')})`).catch(() => null));
    console.error('Injected connection failures:', intercepted, 'Remaining:', failures, 'Routing errors:', routeErrors);
    if (uid && connected) console.error('Committed test fusion/request counts:', (await db.query("select (select count(*) from public.cards where owner_id=$1 and category='Fusion') fusions,(select count(*) from public.bf_fusion_create_requests where user_id=$1) requests", [uid])).rows);
    throw error;
  } finally {
    browser?.close();
    if (targetId) await fetch(`http://127.0.0.1:${port}/json/close/${targetId}`).catch(() => {});
    if (uid) {
      const files = await service.storage.from('card-art').list(`${uid}/fusions`);
      if (files.data?.length) await service.storage.from('card-art').remove(files.data.map(file => `${uid}/fusions/${file.name}`));
      const removed = await service.auth.admin.deleteUser(uid);
      if (removed.error) throw removed.error;
    }
    if (connected) {
      for (const identity of identities) {
        await db.query('delete from public.bf_discoveries where identity=$1', [identity]);
        await db.query('delete from public.bf_shared_defaults where identity=$1', [identity]);
      }
      await db.end();
    }
    console.log('Synthetic test account, recipe fixtures and uploaded photos removed.');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
