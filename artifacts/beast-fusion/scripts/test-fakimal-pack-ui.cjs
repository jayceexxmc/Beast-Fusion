// Isolated component interaction checks; mocked RPC responses, no real purchases.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const USER = '70400000-0000-0000-0000-000000000001';
const OTHER = '70400000-0000-0000-0000-000000000002';
const fixturePath = '/__fakimal_component_test';
const state = () => ({
  numerator: 7, denominator: 7777, regular_available: 0, unique_available: 15,
  balances: { coins: 50000, medals: 1000, gems: 200, rp: 2000 },
  prices: { coins: 5000, medals: 1000, gems: 200, rp: 0 },
  daily_free: { available: true, ready_at: null },
  roguelite_progress: { total_rp_earned: 0, rp_toward_pack: 0, packs_ready: 0 },
  last_purchase: null,
});
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="background:#12251f;color:white;margin:0"><main id="test-root"></main>
<script type="module">
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;
window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{FakimalPackShop}]=await Promise.all([
  import('/node_modules/.vite/deps/react.js'),
  import('/node_modules/.vite/deps/react-dom_client.js'),
  import('/src/components/fakimal-pack-shop.tsx')]);
window.root=ReactDOM.createRoot(document.getElementById('test-root'));
window.refreshCount=0;
window.mountFakimal=(props={})=>root.render(React.createElement(FakimalPackShop,{
  userId:'${USER}',mode:'main',onPurchased:()=>{window.refreshCount++},...props}));
window.mountFakimal();
</script></body></html>`;

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  let snap = state(), corruptNextPurchase = false, failedState = false;
  const requests = [], receipts = new Map(), errors = [];
  tab.onEvent(event => {
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text);
  });
  const respond = (id, body, status = 200, contentType = 'application/json') => tab.cmd('Fetch.fulfillRequest', {
    requestId: id, responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: contentType },
      { name: 'Access-Control-Allow-Origin', value: '*' },
      { name: 'Access-Control-Allow-Headers', value: 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile' },
      { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
    ],
    body: Buffer.from(contentType === 'text/html' ? body : JSON.stringify(body)).toString('base64'),
  });
  tab.route(async ({ requestId, request }) => {
    try {
      const url = new URL(request.url);
      if (request.method === 'OPTIONS') return await respond(requestId, {});
      if (url.pathname === fixturePath) return await respond(requestId, html, 200, 'text/html');
      if (url.pathname.endsWith('/rpc/bf_fakimal_shop_state')) {
        if (failedState) return await respond(requestId, { message: 'Offer temporarily unavailable', code: 'P0001' }, 503);
        return await respond(requestId, snap);
      }
      if (url.pathname.endsWith('/rpc/bf_buy_fakimal_pack')) {
        const input = JSON.parse(request.postData);
        assert.equal(input.p_numerator, 7);
        requests.push(input);
        if (!receipts.has(input.p_request)) {
          const currency = input.p_currency, cost = currency === 'free' ? 0 : snap.prices[currency], denominator = snap.denominator;
          if (currency === 'rp') snap.roguelite_progress.packs_ready -= 1;
          else if (currency === 'free') snap.daily_free = { available: false, ready_at: new Date(Date.now()+86400000).toISOString() };
          else snap.balances[currency] -= cost;
          snap.denominator = Math.max(7, denominator - (currency === 'rp' ? 100 : 50));
          snap.last_purchase = {
            request_id: input.p_request, currency, cost, denominator, numerator: 7,
            next_denominator: snap.denominator, jackpot: false, created_at: '2026-11-23T12:00:00Z',
            card: { id: '70400000-0000-0000-0000-000000000099', name: 'Ordinary Test Fakimal',
              owner_id: USER, element: 'Air', category: 'Fakimal', rarity: 'rare', power: 4,
              image_path: null, copies: 1, complex_ability_id: 'agile', description: '', recipe: null,
              crop_x: 50, crop_y: 50, created_at: '2026-11-23T12:00:00Z' },
          };
          receipts.set(input.p_request, structuredClone(snap.last_purchase));
        }
        if (corruptNextPurchase) {
          corruptNextPurchase = false;
          return await respond(requestId, {}); // write committed but result unusable
        }
        return await respond(requestId, { state: snap, purchase: receipts.get(input.p_request) });
      }
      await tab.cmd('Fetch.continueRequest', { requestId });
    } catch (error) {
      errors.push(error.message);
      await tab.cmd('Fetch.failRequest', { requestId, errorReason: 'Failed' });
    }
  });
  await tab.cmd('Fetch.enable', { patterns: [
    { urlPattern: `*${fixturePath}*` }, { urlPattern: '*/rest/v1/rpc/*fakimal*' },
  ] });
  try {
    await tab.navigate(fixturePath);
    await tab.wait(`!!document.querySelector('[data-testid="text-fakimal-unavailable-main"]')`);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-buy-main-coins"]').disabled`), true);
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="value-fakimal-odds-main"]').textContent`), /7,777/);
    snap.regular_available = 3;
    await tab.navigate(fixturePath);
    await tab.wait(`!!document.querySelector('[data-testid="button-fakimal-buy-main-coins"]')&&!document.querySelector('[data-testid="button-fakimal-buy-main-coins"]').disabled`);
    await tab.evaluate(`window.mountFakimal({isGuest:true})`);
    await tab.wait(`!!document.querySelector('[data-testid="text-fakimal-guest-main"]')`);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-buy-main-coins"]').disabled`), false);
    corruptNextPurchase = true;
    await tab.click('[data-testid="button-fakimal-buy-main-coins"]');
    await tab.wait(`!!document.querySelector('[data-testid="text-fakimal-buy-error-main"]')`);
    assert.equal(receipts.size, 1);
    assert.equal(snap.balances.coins, 45000);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-buy-main-gems"]').disabled`), true);
    assert.ok(await tab.evaluate(`localStorage.getItem('beast-fusion:fakimal-pending:${USER}:main')`));
    // Remount with a depleted pool: a committed pending request must still retry.
    snap.regular_available = 0;
    await tab.navigate(fixturePath);
    await tab.wait(`document.querySelector('[data-testid="button-fakimal-buy-main-coins"]')?.textContent.includes('Retry purchase')`);
    await tab.click('[data-testid="button-fakimal-buy-main-coins"]');
    await tab.wait(`window.refreshCount===1`);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].p_request, requests[1].p_request);
    assert.equal(receipts.size, 1);
    assert.equal(snap.balances.coins, 45000);
    assert.equal(await tab.evaluate(`localStorage.getItem('beast-fusion:fakimal-pending:${USER}:main')`), null);
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="value-fakimal-odds-main"]').textContent`), /7\/7,727/);
    assert.ok(await tab.evaluate(`!!document.querySelector('[data-testid="panel-fakimal-result-main"]')`));
    // Saved result recovers after refresh even without making another purchase.
    await tab.navigate(fixturePath);
    await tab.wait(`!!document.querySelector('[data-testid="panel-fakimal-result-main"]')`);
    assert.equal(requests.length, 2);
    // Account and mode boundaries must discard the prior player's visible result.
    snap = state();
    await tab.evaluate(`window.mountFakimal({userId:'${OTHER}',mode:'roguelite'})`);
    await tab.wait(`!!document.querySelector('[data-testid="button-fakimal-buy-roguelite-rp"]')`);
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="panel-fakimal-result-roguelite"]')`), false);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-buy-roguelite-rp"]').disabled`), true);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="progress-fakimal-rogue-rp"]').value`), 0);
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-buy-roguelite-rp"]').textContent`), /Earn 1,000 more RP/);
    // Error state has a functional refresh and the progress claim stays available across runs.
    failedState = true;
    await tab.navigate(fixturePath);
    await tab.wait(`!!document.querySelector('[data-testid="state-fakimal-error-main"]')`);
    failedState = false; snap.regular_available = 3;
    await tab.click('[data-testid="button-fakimal-reload-main"]');
    await tab.wait(`!!document.querySelector('[data-testid="button-fakimal-buy-main-gems"]')`);
    snap.roguelite_progress = { total_rp_earned: 1000, rp_toward_pack: 0, packs_ready: 1 };
    await tab.evaluate(`window.mountFakimal({userId:'${OTHER}',mode:'roguelite'})`);
    await tab.wait(`!!document.querySelector('[data-testid="button-fakimal-buy-roguelite-rp"]')&&!document.querySelector('[data-testid="button-fakimal-buy-roguelite-rp"]').disabled`);
    await tab.click('[data-testid="button-fakimal-buy-roguelite-rp"]');
    await tab.wait(`!!document.querySelector('[data-testid="panel-fakimal-result-roguelite"]')`);
    assert.equal(snap.balances.rp, 2000);
    assert.equal(snap.roguelite_progress.packs_ready, 0);
    assert.equal(snap.denominator, 7677);
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="panel-fakimal-result-roguelite"]').textContent`), /no RP was spent/i);
    snap.denominator = 7;
    await tab.navigate(fixturePath);
    await tab.wait(`document.querySelector('[data-testid="value-fakimal-odds-main"]')?.textContent.includes('Guaranteed 1/1')`);
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="value-fakimal-odds-main"]').textContent`), /7\/7/);
    snap.unique_available = 0;
    snap.last_purchase = { ...receipts.values().next().value, numerator: 1, denominator: 7777, next_denominator: 7767 };
    await tab.navigate(fixturePath);
    await tab.wait(`document.querySelector('[data-testid="value-fakimal-odds-main"]')?.textContent.includes('0%')`);
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="panel-fakimal-result-main"]').textContent`), /Rolled at 1\/7,777/);
    // Free daily packs can be claimed with no coins; interrupted claims use
    // the same persisted request and cannot award or advance odds twice.
    snap = state(); snap.regular_available = 3; snap.balances.coins = 0;
    await tab.navigate(fixturePath);
    await tab.wait(`!!document.querySelector('[data-testid="button-fakimal-daily-free"]')`);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-daily-free"]').disabled`),false);
    const beforeFree = requests.length;
    corruptNextPurchase = true;
    await tab.click('[data-testid="button-fakimal-daily-free"]');
    await tab.wait(`document.querySelector('[data-testid="button-fakimal-daily-free"]')?.textContent.includes('Retry free claim')`);
    await tab.navigate(fixturePath);
    await tab.wait(`document.querySelector('[data-testid="button-fakimal-daily-free"]')?.textContent.includes('Retry free claim')`);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-buy-main-coins"]').disabled`),true);
    await tab.click('[data-testid="button-fakimal-daily-free"]');
    await tab.wait(`document.querySelector('[data-testid="button-fakimal-daily-free"]')?.textContent.includes('Daily pack claimed')`);
    assert.equal(requests[beforeFree].p_currency,'free');
    assert.equal(requests[beforeFree].p_request,requests[beforeFree+1].p_request);
    assert.equal(snap.balances.coins,0);
    assert.equal(snap.denominator,7727);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-fakimal-daily-free"]').disabled`),true);
    assert.ok(await tab.evaluate(`!!document.querySelector('[data-testid="text-fakimal-daily-ready"]')`));
    assert.match(await tab.evaluate(`document.querySelector('[data-testid="panel-fakimal-result-main"]').textContent`),/Free daily pack; no currency was spent/);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('Passed Fakimal component checks: empty pool, currencies, lost result, persistent retry, saved reward, account switch, progress bar, no-cost claim, and load recovery.');
  } catch (error) {
    error.message += `\nBrowser errors: ${errors.join('\n')}\nVisible content: ${await tab.evaluate('document.body.innerText').catch(() => 'unavailable')}`;
    throw error;
  } finally {
    await tab.evaluate(`localStorage.removeItem('beast-fusion:fakimal-pending:${USER}:main');localStorage.removeItem('beast-fusion:fakimal-pending:${USER}:roguelite')`).catch(() => {});
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
