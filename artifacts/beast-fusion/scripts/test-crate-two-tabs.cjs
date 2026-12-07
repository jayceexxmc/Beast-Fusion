// Two actual tabs share only this in-memory server. No authenticated RPC or
// inventory write ever leaves the test process.
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);
const user = 'crate-two-tab-fixture';
const key = `bf:econ:${user}:open_crates`;
const selectors = {
  one: '[data-testid=collection-open-one-mythic]',
  batch: '[data-testid=collection-open-batch-mythic]',
};
const offer = { key: 'mythic', name: 'Mythical Crate', cost: 1500, card_count: 5, catalog_size: 100,
  element: null, available: true, unavailable_reason: null, odds: [] };

async function testCrateTwoTabs() {
  let fixture;
  const tabs = [];
  function state() {
    return { balance: 1000, server_time: new Date().toISOString(), crate_inventory: { mythic: fixture.stock },
      hourly: { amount: 100, available: true, next_at: null },
      daily: { amount: 100, available: true, next_at: new Date().toISOString() },
      level_reward: 100, match_rewards: { win: 50, battle_royale_win: 50, loss: 5, draw: 10 },
      crate: { ...offer, key: 'wild' }, crates: [offer], events: [], openings: [] };
  }
  function respond(response, body) {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    response.end(JSON.stringify(body));
  }
  function complete({ tab, args, response }) {
    const policy = fixture.failures[tab];
    delete fixture.failures[tab];
    if (policy === 'sql') {
      respond(response, { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
      return;
    }
    let saved = fixture.receipts.get(args.p_request), replay = !!saved;
    if (saved && saved.quantity !== args.p_quantity) {
      respond(response, { data: null, error: { code: 'P0001', message: 'This open request has different details' } });
      return;
    }
    if (!saved) {
      if (fixture.stock < args.p_quantity) {
        respond(response, { data: null, error: { code: 'P0001', message: 'Not enough unopened crates of this type' } });
        return;
      }
      fixture.stock -= args.p_quantity;
      fixture.rewards += args.p_quantity * 5;
      saved = { quantity: args.p_quantity, openings: Array.from({ length: args.p_quantity }, () => ({
        id: randomUUID(), request_id: args.p_request, cost: 0, created_at: new Date().toISOString(), crate_key: 'mythic',
        cards: Array.from({ length: 5 }, (_, i) => ({ id: randomUUID(), name: `Fixture animal ${i}`, owner_id: user,
          element: 'Earth', power: 2, rarity: 'common', category: 'Animal', copies: 1, created_at: new Date().toISOString() })),
      })) };
      fixture.receipts.set(args.p_request, saved);
    }
    // The transaction has committed, but this tab never receives the response.
    if (policy === 'lost') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      response.flushHeaders();
      response.write('{"data":'); // Begin the response so Chrome cannot transparently retry an empty connection.
      setImmediate(() => response.destroy());
      return;
    }
    respond(response, { data: { state: state(), opening: saved.openings.at(-1), openings: saved.openings,
      change: { kind: 'crate_open', amount: 0, already_applied: replay } }, error: null });
  }
  const server = http.createServer(async (request, response) => {
    try {
      assert.equal(request.method, 'POST');
      let body = '';
      for await (const chunk of request) body += chunk;
      const { tab, name, args } = JSON.parse(body);
      if (name === 'bf_economy_state') { respond(response, { data: state(), error: null }); return; }
      assert.equal(name, 'bf_open_crate_inventory', 'No unexpected economy writes');
      assert.equal(args.p_crate, 'mythic');
      assert(Number.isInteger(args.p_quantity) && args.p_quantity > 0 && args.p_quantity <= 10);
      const call = { tab, args, response };
      fixture.calls.push({ tab, ...args });
      if (fixture.hold) fixture.queue.push(call);
      else complete(call);
    } catch (error) {
      fixture.errors.push(error.message);
      response.writeHead(500, { 'Access-Control-Allow-Origin': '*' }); response.end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const rpcUrl = `http://127.0.0.1:${server.address().port}/rpc`;
  async function until(test, description) {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (test()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw Error(`Timed out: ${description}`);
  }
  function release() {
    fixture.hold = false;
    for (const call of fixture.queue.splice(0)) complete(call);
  }
  async function install(tab, index, waitUntilReady = true) {
    await tab.browser.wait("!!document.querySelector('#root input[type=password]')");
    await tab.browser.evaluate(`(async()=>{
      const React=(await import('/node_modules/.vite/deps/react.js')).default;
      const dom=await import('/node_modules/.vite/deps/react-dom_client.js');
      const {requireDb}=await import('/src/lib/beast-db.ts');
      const {EconomyProvider,useEconomy}=await import('/src/components/economy-provider.tsx');
      const {CrateInventoryTab}=await import('/src/components/crate-inventory-tab.tsx');
      window.qa={notices:[],errors:[],ready:false};
      addEventListener('error',e=>qa.errors.push(e.message));
      addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
      const db=requireDb();
      db.rpc=async(name,args)=>{
        const res=await fetch(${JSON.stringify(rpcUrl)},{method:'POST',body:JSON.stringify({tab:${index},name,args})});
        if(!res.ok)throw Error('Fixture RPC failed');
        return res.json();
      };
      const channel={on(){return this},subscribe(){return this}};
      db.channel=()=>channel;db.removeChannel=async()=>{};
      const svg='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#8c6b39"/></svg>');
      db.storage.from=()=>({createSignedUrl:async()=>({data:{signedUrl:svg},error:null})});
      const host=document.createElement('main');host.style.cssText='max-width:600px;padding:20px;margin:auto';
      document.body.replaceChildren(host);
      function Probe(){
        const eco=useEconomy();qa.eco=eco;qa.ready=!eco.loading&&!eco.recovering&&!eco.busy;
        return React.createElement(CrateInventoryTab,{offers:[${JSON.stringify(offer)}],notify:message=>qa.notices.push(message)});
      }
      const root=(dom.default??dom).createRoot(host);
      qa.unmount=()=>root.unmount();
      root.render(React.createElement(EconomyProvider,{userId:${JSON.stringify(user)},onCollectionChanged:()=>{}},React.createElement(Probe)));
    })()`);
    if (waitUntilReady) await tab.browser.wait('qa.ready');
  }
  async function reset(stock, failures = {}, pending = []) {
    for (const tab of tabs) await tab.browser.evaluate('qa.unmount();sessionStorage.clear()');
    fixture = { stock, rewards: 0, receipts: new Map(), calls: [], queue: [], hold: pending.length > 0, failures: { ...failures }, errors: [] };
    await Promise.all(tabs.map(async (tab, index) => {
      await tab.browser.navigate('/login');
      await tab.browser.wait("!!document.querySelector('#root input[type=password]')");
      if (pending[index]) await tab.browser.evaluate(`sessionStorage.setItem(${JSON.stringify(key)},${JSON.stringify(JSON.stringify(pending[index]))})`);
      await install(tab, index, !pending.length);
    }));
    if (pending.length) {
      await until(() => fixture.queue.length === 2, 'both pending requests reached recovery together');
      release();
      await settle();
    }
  }
  const stored = tab => tab.browser.evaluate(`JSON.parse(sessionStorage.getItem(${JSON.stringify(key)}))`);
  async function settle() {
    await Promise.all(tabs.map(tab => tab.browser.wait('qa.ready')));
    assert.deepEqual(fixture.errors, []);
    for (const tab of tabs) {
      assert.deepEqual(await tab.browser.evaluate('qa.errors'), []);
      assert.equal(await tab.browser.evaluate("!!document.querySelector('vite-error-overlay')"), false);
    }
    assert(fixture.stock >= 0);
  }
  async function clickTogether(kinds) {
    fixture.hold = true;
    const before = fixture.calls.length;
    await Promise.all(tabs.map((tab, i) => tab.browser.click(selectors[kinds[i]])));
    await until(() => fixture.calls.length === before + 2, 'both tabs reached the shared RPC gate');
    return fixture.calls.slice(before);
  }
  const pendingRequest = (id, quantity) => ({ id, quantity, crate: 'mythic', skipAnimation: false });
  try {
    fixture = { stock: 10, rewards: 0, receipts: new Map(), calls: [], queue: [], hold: false, failures: {}, errors: [] };
    for (let i = 0; i < 2; i++) {
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
      const tab = { target, browser: await browserTab(target.id, port) };
      tabs.push(tab);
      await tab.browser.cmd('Network.enable');
      // All Supabase traffic is HTTPS: block it even if a fixture accidentally misses a stub.
      await tab.browser.cmd('Network.setBlockedURLs', { urls: ['https://*'] });
      await tab.browser.navigate('/login');
      await install(tab, i);
    }
    for (const kinds of [['one', 'one'], ['batch', 'one'], ['batch', 'batch']]) {
      const quantities = kinds.map(kind => kind === 'batch' ? 10 : 1);
      const total = quantities[0] + quantities[1];
      await reset(total, { 0: 'lost', 1: 'lost' });
      const calls = await clickTogether(kinds);
      assert.notEqual(calls[0].p_request, calls[1].p_request, 'Independent tabs generate independent IDs');
      for (let i = 0; i < 2; i++) {
        const saved = await stored(tabs[i]);
        const call = calls.find(c => c.tab === i);
        assert.equal(saved.id, call.p_request);
        assert.equal(saved.quantity, quantities[i]);
      }
      release();
      await settle();
      assert.equal(fixture.stock, 0);
      assert.equal(fixture.rewards, total * 5);
      assert.equal(fixture.receipts.size, 2);
      for (const tab of tabs) assert(await stored(tab),
        `Lost response keeps this tab pending: ${JSON.stringify({ calls: fixture.calls, notices: await tab.browser.evaluate('qa.notices') })}`);
      // Each tab still displays stale stock. Clicking the OTHER quantity must
      // replay its own original request, not the new button's quantity.
      const retries = await clickTogether(kinds.map(kind => kind === 'one' ? 'batch' : 'one'));
      for (let i = 0; i < 2; i++) assert.deepEqual(retries.find(c => c.tab === i), calls.find(c => c.tab === i));
      release();
      await settle();
      assert.equal(fixture.rewards, total * 5);
      assert.equal(fixture.stock, 0);
      for (let i = 0; i < 2; i++) {
        assert.equal(await stored(tabs[i]), null);
        assert.equal(await tabs[i].browser.evaluate('qa.eco.lastOpenings.length'), quantities[i]);
      }
      console.log(`PASS browser independent two-tab ${quantities}: lost responses retain per-tab IDs and quantities.`);
    }
    {
      await reset(11, { 0: 'sql', 1: 'lost' });
      const calls = await clickTogether(['batch', 'one']);
      release(); await settle();
      assert.equal(await stored(tabs[0]), null, 'Cancellation clears only its own tab');
      assert.equal((await stored(tabs[1])).id, calls.find(c => c.tab === 1).p_request);
      assert.equal(fixture.stock, 10);
      assert.equal(fixture.rewards, 5);
      assert.match(await tabs[0].browser.evaluate('qa.notices[0]'), /statement timeout/);
      const retries = await clickTogether(['one', 'batch']);
      assert.notEqual(retries.find(c => c.tab === 0).p_request, calls.find(c => c.tab === 0).p_request);
      assert.equal(retries.find(c => c.tab === 0).p_quantity, 1);
      assert.deepEqual(retries.find(c => c.tab === 1), calls.find(c => c.tab === 1));
      release(); await settle();
      assert.equal(fixture.stock, 9);
      assert.equal(fixture.rewards, 10);
      assert.equal(fixture.receipts.size, 2);
      for (const tab of tabs) assert.equal(await stored(tab), null);
      console.log('PASS browser mixed cancellation/lost response: one tab resets, the other safely replays.');
    }
    // Model a duplicated tab inheriting a sessionStorage pending request. Hold
    // the network failures so both tabs keep it, then remount concurrently.
    for (const quantities of [[10, 10], [1, 10]]) {
      const id = randomUUID();
      const pending = quantities.map(q => pendingRequest(id, q));
      await reset(10, { 0: 'lost', 1: 'lost' }, pending);
      await settle();
      // The mismatched request is a definitive error, not a retained retry.
      const winner = fixture.receipts.get(id);
      assert(winner);
      assert.equal(fixture.receipts.size, 1);
      assert.equal(fixture.rewards, winner.quantity * 5);
      if (quantities[0] === quantities[1]) {
        for (const tab of tabs) assert.deepEqual(await stored(tab), pending[0]);
        // Real new documents retain sessionStorage. Install the same test-only
        // component after reload, then gate its automatic recovery RPCs.
        fixture.hold = true;
        const before = fixture.calls.length;
        const reloads = tabs.map(async (tab, i) => {
          await tab.browser.cmd('Page.reload');
          await tab.browser.wait("typeof qa==='undefined'&&!!document.querySelector('#root input[type=password]')");
          await install(tab, i);
        });
        await until(() => fixture.calls.length === before + 2, 'both reloaded tabs auto-recover the copied ID');
        release(); await Promise.all(reloads); await settle();
        for (const tab of tabs) {
          assert.equal(await stored(tab), null);
          assert.equal(await tab.browser.evaluate('qa.eco.lastOpenings.length'), 10);
        }
        assert.equal(fixture.rewards, 50);
        assert.equal(fixture.stock, 0);
        assert.equal(fixture.receipts.size, 1);
        console.log('PASS browser copied pending ID: simultaneous reload recovery at zero stock grants once.');
      } else {
        const loser = quantities.findIndex(q => q !== winner.quantity);
        assert.equal(await stored(tabs[loser]), null, 'Conflicting quantity must clear only the rejected tab');
        assert(await stored(tabs[1 - loser]), 'Committed-but-lost tab keeps its original pending request');
        console.log('PASS browser copied ID / conflicting quantities: no cross-tab pending overwrite.');
      }
    }
    await reset(10);
    const calls = await clickTogether(['batch', 'one']);
    release(); await settle();
    assert.equal(fixture.receipts.size, 1);
    const winningQuantity = [...fixture.receipts.values()][0].quantity;
    assert.equal(fixture.stock, 10 - winningQuantity);
    assert.equal(fixture.rewards, winningQuantity * 5);
    const winnerTab = fixture.calls.find(c => c.p_quantity === winningQuantity).tab;
    assert.match(await tabs[1 - winnerTab].browser.evaluate('qa.notices[0]'), /Not enough unopened crates/);
    for (const tab of tabs) assert.equal(await stored(tab), null);
    console.log('PASS browser stock contention: one request rejected cleanly without overspending.');
  } finally {
    if (fixture) for (const call of fixture.queue.splice(0)) call.response.destroy();
    for (const tab of tabs) {
      tab.browser.close();
      await fetch(`http://127.0.0.1:${port}/json/close/${tab.target.id}`).catch(() => {});
    }
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
module.exports = { testCrateTwoTabs };
