// Exercises real authenticated admin upload/save and player card renderers.
// All users, catalog rows, cosmetic items and uploaded bytes are temporary.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const { browserTab } = require('./browser-test-tools.cjs');

const root = path.resolve(__dirname, '../../..');
const pngPath = '/tmp/bf-card-sticker-qa.png';
const gifPath = '/tmp/bf-card-sticker-qa.gif';
const pgDir = fs.readdirSync(`${root}/node_modules/.pnpm`).find((name) => name.startsWith('pg@'));
const { Client } = require(`${root}/node_modules/.pnpm/${pgDir}/node_modules/pg`);

const crc32 = (bytes) => {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ -1) >>> 0;
};
const pngChunk = (type, data) => {
  const name = Buffer.from(type), length = Buffer.alloc(4), checksum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
};
function makePng() {
  const width = 32, height = 32, header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2;
  const pixels = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * (width * 3 + 1) + 1 + x * 3;
    const color = x < 16 ? [243, 150, 45] : [89, 54, 181];
    pixels.set(color, i);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header), pngChunk('IDAT', zlib.deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const png = makePng();
  fs.writeFileSync(pngPath, png);
  fs.writeFileSync(gifPath, Buffer.from('GIF89a', 'ascii'));
  assert(png.length > 0 && png.length < 8 * 1024 * 1024, 'PNG fixture must be nonempty and below the upload limit.');

  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const db = new Client({
    connectionString: process.env.SUPABASE_DATABASE_URL,
    ssl: { ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8'), rejectUnauthorized: true },
  });
  let admin, player, adminId, playerId, browser, socket, context, command, dbConnected = false;
  let qaAnimalId = null, qaCardId = null, qaIdentity = null;
  let savedKey = null, savedPath = null;

  const createUser = async (label) => {
    const email = `card-sticker-${crypto.randomUUID()}@example.test`;
    const password = crypto.randomBytes(24).toString('base64url');
    const created = await service.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { username: `StickerQA${crypto.randomBytes(4).toString('hex')}` },
    });
    if (created.error) throw created.error;
    return { id: created.data.user.id, email, password, client: createClient(
      process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    ), label };
  };

  try {
    await db.connect();
    dbConnected = true;
    admin = await createUser('admin');
    player = await createUser('player');
    adminId = admin.id; playerId = player.id;

    for (const user of [admin, player]) {
      const login = await user.client.auth.signInWithPassword({ email: user.email, password: user.password });
      if (login.error) throw login.error;
      const initialized = await user.client.rpc('initialize_profile');
      if (initialized.error) throw initialized.error;
    }
    await db.query('insert into public.bf_admin_users(user_id) values($1)', [adminId]);
    const adminStatus = await admin.client.rpc('bf_admin_status');
    if (adminStatus.error) throw adminStatus.error;
    assert.equal(adminStatus.data?.admin, true, 'The authenticated fixture must have confirmed admin status.');
    const userMetadata = await service.auth.admin.updateUserById(adminId, {
      user_metadata: { beast_fusion_admin_entry_discovered: true },
    });
    if (userMetadata.error) throw userMetadata.error;
    const refreshedSession = await admin.client.auth.refreshSession();
    if (refreshedSession.error) throw refreshedSession.error;

    // A normal authenticated account may neither upload sticker bytes nor save
    // a shared catalog entry through the SECURITY DEFINER RPC.
    const unauthorizedPath = `admin/${playerId}/${crypto.randomUUID()}.png`;
    const deniedUpload = await player.client.storage.from('card-stickers').upload(unauthorizedPath, png, { contentType: 'image/png' });
    assert(deniedUpload.error, 'Non-admin sticker uploads must be rejected.');
    const deniedSave = await player.client.rpc('bf_admin_card_sticker_save', {
      p_payload: {
        key: `custom-sticker-${crypto.randomUUID()}`,
        display_name: 'Unauthorized QA sticker',
        image_path: unauthorizedPath,
      },
    });
    assert(deniedSave.error, 'Non-admin sticker saves must be rejected.');

    const cardsResult = await db.query(
      `select id, name, source_catalog_id, discovery_identity
       from public.cards where owner_id=$1 and copies>0 order by created_at, id limit 2`,
      [adminId],
    );
    assert(cardsResult.rows.length >= 1, 'The isolated account needs a starter card for the built-in sticker fixture.');
    const builtInCard = cardsResult.rows[0];
    const testAnimalName = `Sticker QA ${crypto.randomUUID().slice(0, 8)}`;
    qaAnimalId = crypto.randomUUID();
    await db.query(
      `insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
       values($1,$2,'Earth',3,'common','Sticker QA animal',2718)`,
      [qaAnimalId, testAnimalName],
    );
    qaIdentity = `animal:${qaAnimalId}`;
    await db.query(
      `insert into public.bf_shared_defaults(identity,image_path) values($1,'catalog/qa-card-sticker-fixture.png')`,
      [qaIdentity],
    );
    const createdCard = await db.query(
      `insert into public.cards(owner_id,name,element,power,category,rarity,copies,source_catalog_id,species,art_seed)
       values($1,$2,'Earth',3,'Animal','common',1,$3,'Sticker QA animal',2718) returning id,name,source_catalog_id`,
      [adminId, testAnimalName, qaAnimalId],
    );
    const customCard = createdCard.rows[0];
    qaCardId = customCard.id;

    const version = await (await fetch('http://127.0.0.1:9230/json/version')).json();
    socket = new WebSocket(version.webSocketDebuggerUrl);
    let sequence = 0;
    const waiters = new Map();
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (!message.id) return;
      const waiter = waiters.get(message.id);
      if (!waiter) return;
      waiters.delete(message.id);
      message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result);
    };
    command = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      waiters.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    context = (await command('Target.createBrowserContext')).browserContextId;
    browser = await browserTab((await command('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, 9230);

    const { data: { session } } = await admin.client.auth.getSession();
    assert(session, 'The test administrator must have a real Supabase session.');
    const authStorageKey = `sb-${new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
    await browser.cmd('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem(${JSON.stringify(authStorageKey)},${JSON.stringify(JSON.stringify(session))});`,
    });
    await browser.navigate('/admin');
    try {
      await browser.wait("!!document.querySelector('[data-testid=admin-tab-card-stickers]')", 12_000);
    } catch {
      const state = await browser.evaluate(`({
        url:location.href, title:document.title, body:document.body.innerText.slice(0,350),
        sessionPresent:!!localStorage.getItem(${JSON.stringify(authStorageKey)}),
        emailField:!!document.querySelector('[data-testid=input-email]'),
        accessRequired:document.body.innerText.includes('Admin access required')
      })`);
      throw new Error(`Admin page diagnostic: ${JSON.stringify(state)}`);
    }
    await browser.click('[data-testid=admin-tab-card-stickers]');
    await browser.wait("!!document.querySelector('[data-testid=button-admin-new-card-sticker]')");
    await browser.click('[data-testid=button-admin-new-card-sticker]');

    const fileInput = async (file) => {
      const doc = await browser.cmd('DOM.getDocument');
      const node = await browser.cmd('DOM.querySelector', {
        nodeId: doc.root.nodeId,
        selector: 'input[type=file][accept="image/png,image/jpeg,image/webp"]',
      });
      assert(node.nodeId, 'Admin sticker image input should be present.');
      await browser.cmd('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [file] });
    };

    await fileInput(gifPath);
    await browser.wait("document.querySelector('[data-testid=error-admin-card-sticker]')?.textContent.includes('Animated GIFs are not supported')");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-admin-save-card-sticker]').disabled"), true);
    const beforeValidUpload = await service.storage.from('card-stickers').list(`admin/${adminId}`, { limit: 100 });
    if (beforeValidUpload.error) throw beforeValidUpload.error;
    assert.equal(beforeValidUpload.data.length, 0, 'A rejected GIF must not upload any bytes.');

    await fileInput(pngPath);
    await browser.wait("(()=>{const img=document.querySelector('[data-testid=preview-admin-card-sticker] img');return !!img&&img.complete&&img.naturalWidth===32&&img.naturalHeight===32})()");
    await browser.fill('[data-testid=input-admin-card-sticker-name]', `QA Sticker ${crypto.randomUUID().slice(0, 8)}`);
    const stickerName = await browser.evaluate("document.querySelector('[data-testid=input-admin-card-sticker-name]').value");
    await browser.click('[data-testid=button-admin-save-card-sticker]');
    await browser.wait("!document.querySelector('[aria-label=\"Card sticker editor\"]') && !!document.querySelector('[data-testid=admin-card-sticker-list]')");

    const saved = await db.query(
      `select key,image_path from public.bf_cosmetic_catalog where kind='sticker' and name=$1`,
      [stickerName],
    );
    assert.equal(saved.rows.length, 1, 'The admin UI should save exactly one shared sticker.');
    savedKey = saved.rows[0].key;
    savedPath = saved.rows[0].image_path;
    assert.match(savedKey, /^custom-sticker-[0-9a-f-]{36}$/);
    assert.match(savedPath, new RegExp(`^admin/${adminId}/[a-f0-9-]{36}\\.png$`));

    const image = await service.storage.from('card-stickers').download(savedPath);
    if (image.error) throw image.error;
    assert.equal(Buffer.from(await image.data.arrayBuffer()).length, png.length, 'Saved public sticker bytes must remain available.');
    const playerCatalog = await player.client.from('bf_cosmetic_catalog').select('key,image_path').eq('key', savedKey).single();
    if (playerCatalog.error) throw playerCatalog.error;
    assert.equal(playerCatalog.data.image_path, savedPath, 'A regular signed-in player can resolve the saved shared catalog entry.');
    const playerImage = await player.client.storage.from('card-stickers').download(savedPath);
    if (playerImage.error) throw playerImage.error;
    assert.equal(Buffer.from(await playerImage.data.arrayBuffer()).length, png.length, 'A regular player can download public sticker artwork.');

    // Equip the saved image and a built-in SVG on separate starter cards. The
    // ownership row is a temporary test fixture; the user-facing move flow is
    // covered elsewhere and this test focuses on persistence through renderers.
    await db.query(
      `insert into public.bf_cosmetic_items(user_id,key,kind,card_id,source_exploration)
       values($1,$2,'sticker',$3,$4),($1,'paw','sticker',$5,$6)`,
      [adminId, savedKey, customCard.id, crypto.randomUUID(), builtInCard.id, crypto.randomUUID()],
    );

    await browser.navigate('/collection');
    const customSelector = `[data-testid="sticker-${savedKey}"]`;
    await browser.wait(`(()=>{const img=document.querySelector(${JSON.stringify(`[data-testid="card-creature-${customCard.id}"] ${customSelector} img`)});return !!img&&img.complete&&img.naturalWidth===32})()`);
    assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(`[data-testid="card-creature-${customCard.id}"] ${customSelector} img`)}).src.includes(${JSON.stringify(savedPath)})`), true);
    const specimenStickerSize = await browser.evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`[data-testid="card-creature-${customCard.id}"] ${customSelector}`)})).width`);
    assert.equal(specimenStickerSize, '20px', 'Equipped stickers on specimen cards should stay compact.');

    await browser.click('[data-testid=tab-collection-customize]');
    await browser.wait(`(()=>{const img=document.querySelector(${JSON.stringify(`[data-testid="card-cz-preview"] ${customSelector} img`)});return !!img&&img.complete&&img.naturalWidth===32})()`);

    await browser.navigate('/bestiary');
    await browser.wait("!!document.querySelector('[data-testid=input-bestiary-search]')");
    await browser.fill('[data-testid=input-bestiary-search]', customCard.name);
    const bestiarySelector = `[data-testid="card-catalog-${customCard.source_catalog_id}"] ${customSelector} img`;
    await browser.wait(`(()=>{const img=document.querySelector(${JSON.stringify(bestiarySelector)});return !!img&&img.complete&&img.naturalWidth===32})()`);

    // Exercise the exact compact renderer used by online and solo battles.
    await browser.evaluate(`(async()=>{
      const reactModule=await import('/node_modules/.vite/deps/react.js');
      const React=reactModule.default??reactModule;
      const domModule=await import('/node_modules/.vite/deps/react-dom_client.js');
      const createRoot=domModule.createRoot??domModule.default.createRoot;
      const {ArenaCard}=await import('/src/pages/online.tsx');
      const host=document.createElement('div');host.id='card-sticker-battle-qa';document.body.append(host);
      const root=createRoot(host);window.cardStickerBattleRoot=root;
      root.render(React.createElement(ArenaCard,{testId:'qa-battle-card',card:{
        name:${JSON.stringify(customCard.name)},element:'Earth',power:3,category:'Animal',
        image_path:null,rarity:'common',species:'test animal',art_seed:1,
        cosmetics:{sticker:${JSON.stringify(savedKey)}}
      }}));
    })()`);
    const battleSelector = `[data-testid="qa-battle-card"] ${customSelector} img`;
    await browser.wait(`(()=>{const img=document.querySelector(${JSON.stringify(battleSelector)});return !!img&&img.complete&&img.naturalWidth===32})()`);
    await browser.evaluate("window.cardStickerBattleRoot.unmount();document.querySelector('#card-sticker-battle-qa').remove();delete window.cardStickerBattleRoot;");

    // Start a fresh page/module graph and make the custom-image catalog fail.
    // Built-in keys must remain independent of that optional catalog.
    let catalogRequestsDenied = 0;
    let routeQueue = Promise.resolve();
    browser.route((request) => {
      routeQueue = routeQueue.then(async () => {
        const url = new URL(request.request.url);
        if (request.request.method === 'GET' && url.pathname.endsWith('/rest/v1/bf_cosmetic_catalog')) {
          catalogRequestsDenied++;
          await browser.cmd('Fetch.fulfillRequest', {
            requestId: request.requestId, responseCode: 503,
            responseHeaders: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'Access-Control-Allow-Origin', value: '*' },
            ],
            body: Buffer.from(JSON.stringify({ message: 'Sticker catalog deliberately unavailable for QA.' })).toString('base64'),
          });
        } else await browser.cmd('Fetch.continueRequest', { requestId: request.requestId });
      });
    });
    await browser.cmd('Network.setCacheDisabled', { cacheDisabled: true });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*bf_cosmetic_catalog*', requestStage: 'Request' }] });
    await browser.navigate('/collection');
    const builtInSelector = `[data-testid="card-creature-${builtInCard.id}"] [data-testid="sticker-paw"]`;
    await browser.wait(`!!document.querySelector(${JSON.stringify(builtInSelector + ' svg')})`);
    await browser.wait(`!!document.querySelector(${JSON.stringify(`[data-testid="card-creature-${customCard.id}"] ${customSelector} svg`)})`);
    await delay(250);
    await routeQueue;
    assert(catalogRequestsDenied > 0, 'The cold page must actually encounter the simulated catalog outage.');
    assert.equal(await browser.evaluate(`!!document.querySelector(${JSON.stringify(builtInSelector + ' svg')})`), true, 'Built-in paw artwork must render as SVG while image catalog is unavailable.');
    assert.equal(await browser.evaluate(`!!document.querySelector(${JSON.stringify(`[data-testid="card-creature-${customCard.id}"] ${customSelector} img`)})`), false, 'Unavailable custom image must not leave a broken image element.');

    console.log('PASS: non-admin uploads and saves are denied; GIF selection is rejected before upload; admin PNG upload/save persists; custom art loads in collection, Bestiary, customization preview and battle cards; built-in SVG remains visible during catalog outage.');
  } finally {
    if (browser) {
      await browser.cmd('Fetch.disable').catch(() => {});
      browser.close();
    }
    if (context && command) await command('Target.disposeBrowserContext', { browserContextId: context }).catch(() => {});
    socket?.close();

    if (dbConnected) {
      if (adminId) {
        await db.query('delete from public.bf_cosmetic_items where user_id=$1', [adminId]).catch(() => {});
        if (qaCardId) await db.query('delete from public.cards where id=$1', [qaCardId]).catch(() => {});
        if (qaIdentity) await db.query('delete from public.bf_shared_defaults where identity=$1', [qaIdentity]).catch(() => {});
        if (qaAnimalId) await db.query('delete from public.bf_animal_catalog where id=$1', [qaAnimalId]).catch(() => {});
        if (savedKey) await db.query('delete from public.bf_cosmetic_catalog where key=$1', [savedKey]).catch(() => {});
        await db.query('delete from public.bf_admin_users where user_id=$1', [adminId]).catch(() => {});
      }
      await db.end().catch(() => {});
    }
    if (savedPath) {
      const removed = await service.storage.from('card-stickers').remove([savedPath]);
      if (removed.error) console.error('Sticker upload cleanup failed:', removed.error.message);
    }
    for (const user of [admin, player]) {
      if (!user) continue;
      await user.client.auth.signOut().catch(() => {});
      const removed = await service.auth.admin.deleteUser(user.id);
      if (removed.error) console.error('Temporary account cleanup failed:', removed.error.message);
    }
    fs.rmSync(pngPath, { force: true });
    fs.rmSync(gifPath, { force: true });
  }
}

main().catch((error) => { console.error(error.stack || error.message); process.exitCode = 1; });
