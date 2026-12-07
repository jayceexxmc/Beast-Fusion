// Real sign-in, production RPCs and React UI; all purchase/reward effects roll back.
const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const { createClient } = require('../node_modules/@supabase/supabase-js');
const root = require('node:path').resolve(__dirname, '../../..');
const pgDir = fs.readdirSync(root + '/node_modules/.pnpm').find(n => n.startsWith('pg@'));
const { Client } = require(root + `/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main() {
  const saved = process.argv.includes('--saved');
  const paidQuantity = saved ? 5 : 10, receivedQuantity = saved ? 5 : 11;
  const service = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  let uid, db, b, socket, context, cmd, transaction = false, closing = false, serial = Promise.resolve();
  const run = fn => { const next = serial.then(fn); serial = next.catch(() => {}); return next; };
  const captures = [], errors = [];
  try {
    const email = `cratebonus-${crypto.randomBytes(6).toString('hex')}@example.test`, password = crypto.randomBytes(24).toString('base64url');
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { username: 'CrateBonus' + crypto.randomBytes(4).toString('hex') } });
    if (created.error) throw created.error;
    uid = created.data.user.id;
    const url = new URL(process.env.SUPABASE_DATABASE_URL);
    for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) url.searchParams.delete(key);
    db = new Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: true, ca: fs.readFileSync('/tmp/supabase-ca.crt', 'utf8') } });
    await db.connect();
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
    await db.query('select public.initialize_profile()');
    await db.query('begin'); transaction = true;
    await db.query("select public.bf_credit_coins($1,'crate-bonus-ui','admin',10000,'{}')", [uid]);
    await db.query('set local role authenticated');
    await db.query("set local statement_timeout='8s'");
    const version = await (await fetch('http://127.0.0.1:9235/json/version')).json();
    socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise(r => socket.addEventListener('open', r, { once: true }));
    let sequence = 0; const pending = new Map();
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data));
      const job = pending.get(message.id);
      if (job) { pending.delete(message.id); message.error ? job.reject(Error(message.error.message)) : job.resolve(message.result); }
    });
    cmd = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
    });
    context = (await cmd('Target.createBrowserContext')).browserContextId;
    b = await browserTab((await cmd('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, 9235);
    b.onEvent(event => { if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.text); });
    b.route(p => {
      if (closing || p.request.method === 'OPTIONS') { void b.cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
      const fn = new URL(p.request.url).pathname.split('/').pop();
      if (fn !== 'cards' && fn !== 'initialize_profile' && !/^bf_[a-z_]+$/.test(fn)) { void b.cmd('Fetch.continueRequest', { requestId: p.requestId }); return; }
      void run(async () => {
        await db.query('savepoint browser_rpc');
        try {
          let data;
          if (fn === 'cards') data = (await db.query('select * from public.cards where owner_id=$1 order by created_at desc', [uid])).rows;
          else {
            const args = Object.entries(JSON.parse(p.request.postData || '{}'));
            assert(args.every(([key]) => /^p_[a-z_]+$/.test(key)));
            data = (await db.query(`select public."${fn}"(${args.map(([key], i) => `"${key}"=>$${i + 1}`).join(',')}) result`, args.map(([, value]) => value))).rows[0].result;
            if (fn === 'bf_purchase_crate_inventory' || fn === 'bf_open_crate_inventory') captures.push({ fn, args: Object.fromEntries(args), data });
          }
          await db.query('release savepoint browser_rpc');
          await b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify(data)).toString('base64') });
        } catch (error) {
          await db.query('rollback to savepoint browser_rpc');
          await b.cmd('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 400, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(JSON.stringify({ message: error.message })).toString('base64') });
        }
      });
    });
    await b.cmd('Fetch.enable', { patterns: [{ urlPattern: '*/rest/v1/rpc/*', requestStage: 'Request' }, { urlPattern: '*/rest/v1/cards*', requestStage: 'Request' }] });
    await b.navigate('/shop');
    await b.wait("!!document.querySelector('[data-testid=input-email]')");
    await b.fill('[data-testid=input-email]', email); await b.fill('[data-testid=input-password]', password);
    await b.click('[data-testid=button-auth-submit]');
    await b.wait("!!document.querySelector('[data-testid=text-crate-bulk-bonus]')");
    await b.fill('[data-testid=quantity-input]', String(paidQuantity));
    await b.wait(`document.querySelector('[data-testid=button-buy-crate]')?.textContent.includes(${JSON.stringify(saved ? 'Buy 5 ' : '+ 1 free')})`);
    const cost = await b.evaluate("Number(document.querySelector('[data-testid=button-buy-crate]').textContent.match(/for ([\\d,]+) coins/)[1].replaceAll(',',''))");
    assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth'), false);
    await b.click('[data-testid=checkbox-skip-animation]');
    await b.click('[data-testid=button-buy-crate]');
    await b.wait(`document.querySelector('#crate-choice-title')?.textContent.startsWith('${receivedQuantity} ')`);
    if (!saved) assert.equal(await b.evaluate("document.querySelector('[data-testid=text-purchase-free-crate]').textContent"), 'Includes 1 free crate with your purchase of 10.');
    const purchase = captures.find(item => item.fn === 'bf_purchase_crate_inventory');
    assert.equal(purchase.args.p_quantity, paidQuantity);
    assert.equal(purchase.data.change.amount, -cost);
    assert.equal(purchase.data.purchase.received_quantity, receivedQuantity);
    const bounds = await b.evaluate("(()=>{const r=document.querySelector('[role=dialog]').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight}})()");
    assert(bounds.left >= 0 && bounds.right <= bounds.width && bounds.top >= 0 && bounds.bottom <= bounds.height);
    fs.mkdirSync(root + '/generated-artifacts/crate-bonus-qa', { recursive: true });
    const screenshot = await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
    fs.writeFileSync(root + `/generated-artifacts/crate-bonus-qa/mobile-${saved ? 'saved' : 'purchase'}.jpg`, Buffer.from(screenshot.data, 'base64'));
    if (saved) {
      await b.click('[data-testid=button-purchase-save-crate]');
      await b.navigate('/collection');
      await b.wait("Array.from(document.querySelectorAll('[role=tab]')).some(e=>e.textContent.trim().startsWith('Crates'))");
      await b.evaluate("Array.from(document.querySelectorAll('[role=tab]')).find(e=>e.textContent.trim().startsWith('Crates')).click()");
      await b.wait("document.querySelector('[data-testid=collection-open-batch-wild]')?.textContent==='Open 5'");
      await b.click('[data-testid=collection-open-batch-wild]');
    } else await b.click('[data-testid=button-purchase-open-now]');
    await b.wait("!!document.querySelector('[data-testid=button-close-crate-rewards]')", 60000);
    const opened = captures.find(item => item.fn === 'bf_open_crate_inventory');
    assert.equal(opened.args.p_quantity, receivedQuantity);
    assert.equal(opened.data.openings.length, receivedQuantity);
    assert.equal(opened.data.change.amount, 0);
    // Economy snapshots omit empty inventory entries.
    assert.equal(opened.data.state.crate_inventory[purchase.args.p_crate] ?? 0, 0);
    // Inventory is deliberately private. Only this fixture inspection uses the
    // owner role; all browser RPCs still execute as authenticated with an 8s limit.
    const stock = await run(async () => {
      await db.query('reset role');
      try {
        return await db.query('select quantity from public.bf_crate_inventory where user_id=$1 and crate_key=$2', [uid, purchase.args.p_crate]);
      } finally { await db.query('set local role authenticated'); }
    });
    assert.equal(stock.rows[0].quantity, 0);
    assert.deepEqual(errors, []);
    console.log(saved
      ? 'PASS: authenticated eight-second limit; mobile purchase/save, Collection crates tab and Open 5 successfully deliver all five saved crates.'
      : 'PASS: authenticated eight-second limit; mobile promotion, paid price, 11-crate receipt, free-crate message, dialog bounds and Open now deliver all 11 openings.');
  } finally {
    closing = true;
    await serial;
    if (b) { try { await b.cmd('Fetch.disable'); } catch {} }
    if (transaction) await db.query('rollback');
    if (db) await db.end();
    if (context) { try { await cmd('Target.disposeBrowserContext', { browserContextId: context }); } catch {} }
    if (b) b.close();
    if (socket) socket.close();
    if (uid) {
      const deleted = await service.auth.admin.deleteUser(uid);
      if (deleted.error) throw new Error('Failed to remove the disposable crate UI test account.');
    }
    console.log('Purchase/reward changes rolled back and disposable account removed.');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
