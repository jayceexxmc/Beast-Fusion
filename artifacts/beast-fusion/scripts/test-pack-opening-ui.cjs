// Browser checks for the real pack-opening component with mocked artwork URLs.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const pagePath = '/__pack_opening_component_test';
const userId = '70400000-0000-0000-0000-000000000001';
const appBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const data = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><main id="root"></main><script type="module">
import '/src/index.css';
import RefreshRuntime from '/@react-refresh';
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;
window.__vite_plugin_react_preamble_installed__=true;
const [{default:React},{default:ReactDOM},{CrateOpeningDialog}]=await Promise.all([
  import('/node_modules/.vite/deps/react.js'),
  import('/node_modules/.vite/deps/react-dom_client.js'),
  import('/src/components/crate-opening-dialog.tsx')]);
window.root=ReactDOM.createRoot(document.getElementById('root'));
window.testGeneration=0;
window.makeOpenings=(count,cardsPerPack=3)=>Array.from({length:count},(_,pack)=>({
  id:'opening-'+pack, request_id:'request-'+pack, cost:0, created_at:'2026-11-23T12:00:00Z',
  crate_name:pack===0?'Wild Pack':'Mythic Pack', crate_key:undefined, crate_pack_closed_image_path:'pack-test/booster.png',
   account_xp:0, food:0, fusion_cells:0, bonus_coins:0, cards:Array.from({length:cardsPerPack},(_,i)=>({
     id:'card-'+pack+'-'+i, owner_id:'${userId}', name:'Test Beast '+(pack*cardsPerPack+i+1),
    image_path:'pack-test/'+pack+'-'+i+'.png', element:'Air', power:4+i, category:'Animal',
    description:'A sample card for pack reveal testing.', recipe:null, copies:1,
    crop_x:50, crop_y:50, created_at:'2026-11-23T12:00:00Z',
    rarity:i===2?'mythical':'common', complex_ability_id:i===1?'agile':null,
  }))
}));
window.mountPackTest=(count,cardsPerPack=3,fastReveal=false)=>window.root.render(React.createElement(CrateOpeningDialog,{key:'test-'+(++window.testGeneration),
   openings:window.makeOpenings(count,cardsPerPack),initialMode:'tap',allowPackMode:true,
  fastRevealOnOpen:fastReveal,
  onClose:()=>{window.closed=true},onRewardsRevealed:()=>{window.refreshed=true},
}));
window.mountPackTest(1);
</script></body></html>`;

async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  const requests = [], errors = [], imageFailures = new Set();
  const respond = (id, body, status = 200, contentType = 'application/json') => tab.cmd('Fetch.fulfillRequest', {
    requestId: id, responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: contentType },
      { name: 'Access-Control-Allow-Origin', value: '*' },
      { name: 'Access-Control-Allow-Headers', value: 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile' },
      { name: 'Access-Control-Allow-Methods', value: 'GET,POST,OPTIONS' },
      { name: 'Cache-Control', value: 'no-store' },
    ],
    body: contentType === 'image/png'
      ? body
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)).toString('base64'),
  });
  tab.onEvent(event => {
    if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text);
  });
  tab.route(async ({ requestId, request }) => {
    try {
      requests.push({ url: request.url, method: request.method });
      const url = new URL(request.url);
      if (request.method === 'OPTIONS') return await respond(requestId, '');
      if (url.pathname === pagePath) return await respond(requestId, data, 200, 'text/html');
      if (url.pathname.includes('/storage/v1/object/sign/') && request.method !== 'GET') {
        const signed = `${url.pathname}?token=component-test`;
        return await respond(requestId, { signedURL: signed });
      }
      if (url.pathname.includes('/storage/v1/object/sign/') && request.method === 'GET') {
        if (url.pathname.includes('/pack-test/0-2.png') && !imageFailures.has(url.pathname)) {
          imageFailures.add(url.pathname);
          return await respond(requestId, '', 503, 'text/plain');
        }
        return await respond(requestId, appBase64, 200, 'image/png');
      }
      await tab.cmd('Fetch.continueRequest', { requestId });
    } catch (error) {
      errors.push(error.message);
      await tab.cmd('Fetch.failRequest', { requestId, errorReason: 'Failed' });
    }
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  try {
    await tab.cmd('Page.navigate', { url: `http://127.0.0.1:19859${pagePath}` });
    await tab.wait(`!!document.querySelector('[data-testid="button-booster-pack-tap"]')`);
  await tab.sleep(400);
    await tab.wait(`(()=>{const image=document.querySelector('.cod-booster-button img');return image?.complete&&image.naturalWidth>0&&image.src.includes('booster.png')})()`);
    assert.match((await tab.evaluate(`document.querySelector('.cod-pack-stage').innerText`)).toLowerCase(), /3 cards inside/);
  const openingBounds = await tab.evaluate(`(()=>{const r=document.querySelector('.cod').getBoundingClientRect();return {top:r.top,bottom:r.bottom,height:r.height,innerHeight,clientHeight:document.documentElement.clientHeight,visualHeight:visualViewport?.height}})()`);
  assert.ok(openingBounds.bottom <= openingBounds.innerHeight + 2,
    `The mobile pack dialog must end inside the viewport: ${JSON.stringify(openingBounds)}`);
  assert.equal(await tab.evaluate(`(()=>{const r=document.querySelector('.cod-booster-button').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()`), true,
    'The sealed pack and its Open button should both fit on screen.');
    // Normal single-pack opening auto-reveals each saved card, even when art briefly fails.
    await tab.click('[data-testid="button-booster-pack-tap"]');
    await tab.wait(`document.querySelector('[data-testid="button-booster-pack-tap"]')?.classList.contains('is-opening')`);
    assert.match(await tab.evaluate(`getComputedStyle(document.querySelector('.cod-booster-button'),'::before').animationName`), /cod-pack-open-glow/);
    assert.match(await tab.evaluate(`getComputedStyle(document.querySelector('.cod-booster-button img')).animationName`), /cod-pack-open-burst/);
    await tab.wait(`document.querySelectorAll('[data-testid^="button-pack-card-preview-"]').length===3`, 12000);
    assert.equal(await tab.evaluate(`document.querySelectorAll('.cod-pack-cards .cod-card-front').length`), 3);
    assert.equal(await tab.evaluate(`(()=>{const grid=document.querySelector('.cod-pack-cards').getBoundingClientRect();return grid.top>=0&&grid.bottom<=innerHeight})()`), true,
      'All three cards in a standard pack should fit in the mobile viewport.');
    assert.equal(await tab.evaluate(`document.querySelector('.cod-foot').getBoundingClientRect().bottom<=innerHeight+1`), true);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-next-pack-card"]').textContent.trim().startsWith('Continue')`), true);
    await tab.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86, captureBeyondViewport: false })
      .then(({ data: image }) => require('node:fs').writeFileSync('/tmp/pack-opening-single.jpg', Buffer.from(image, 'base64')));
    await tab.click('[data-testid="button-next-pack-card"]');
    await tab.wait(`!!document.querySelector('[data-testid="button-done-crate-rewards"]')`);
    assert.equal(await tab.evaluate(`document.querySelectorAll('[data-summary-revealed="true"]').length`), 3);

    // Quick reveal can interrupt the automatic sequence.
    await tab.evaluate(`window.closed=false;window.mountPackTest(1)`);
    await tab.wait(`!!document.querySelector('[data-testid="button-booster-pack-tap"]')`);
    await tab.click('[data-testid="button-booster-pack-tap"]');
    await tab.wait(`!!document.querySelector('[data-testid="button-reveal-all-pack-cards"]')`);
    await tab.click('[data-testid="button-reveal-all-pack-cards"]');
    await tab.wait(`document.querySelectorAll('[data-testid^="button-pack-card-preview-"]').length===3`);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-next-pack-card"]').textContent.trim().startsWith('Continue')`), true);

    // Two saved pack receipts appear in one shared grid and open with one tap.
    await tab.evaluate(`window.mountPackTest(3)`);
    await tab.wait(`!!document.querySelector('[data-testid="button-booster-pack-tap"]')`);
    assert.match(await tab.evaluate(`document.querySelector('.cod-eyebrow').textContent`), /3 packs · 9 cards/);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-booster-pack-tap"]').getAttribute('aria-label')`), 'Open all 3 packs together');
    await tab.click('[data-testid="button-booster-pack-tap"]');
    await tab.wait(`document.querySelector('[data-testid="button-booster-pack-tap"]')?.classList.contains('is-opening')`);
    assert.equal(await tab.evaluate(`document.querySelector('[data-testid="button-booster-pack-tap"]').getAttribute('aria-label')`), 'Opening pack');
    await tab.wait(`document.querySelectorAll('[data-testid^="button-pack-card-preview-"]').length===9`, 15000);
    assert.equal(await tab.evaluate(`document.querySelectorAll('.cod-pack-cards .cod-card-front').length`), 9);
    assert.equal(await tab.evaluate(`document.querySelector('.cod-pack-body').scrollHeight > document.querySelector('.cod-pack-body').clientHeight`), true);
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="button-next-pack-card"]')`), true);
    assert.equal(errors.length, 0, errors.join('\n'));
    assert.ok(requests.some(request => request.url.includes('/storage/v1/object/sign/')));
    // One-card reward entries also auto-reveal without a special interaction.
    await tab.evaluate(`window.mountPackTest(1,1)`);
    await tab.wait(`!!document.querySelector('[data-testid="button-booster-pack-tap"]')`);
    await tab.click('[data-testid="button-booster-pack-tap"]');
    await tab.wait(`document.querySelectorAll('[data-testid^="button-pack-card-preview-"]').length===1`, 12000);
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="button-next-pack-card"]')`), true);

    // Fast-reveal openings should auto-start once and complete without the sealed-pack tap.
    await tab.evaluate(`window.mountPackTest(1,3,true)`);
    await tab.wait(`document.querySelectorAll('[data-testid^="button-pack-card-preview-"]').length===3`, 12000);
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="button-booster-pack-tap"]')`), false);

    console.log('Passed pack-opening browser checks: automatic single/multi-card reveals, graceful artwork failure, quick-reveal interruption, fast-reveal openings, and one-tap shared multi-pack grid.');
    await tab.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86, captureBeyondViewport: false }).then(({ data: image }) => require('node:fs').writeFileSync('/tmp/pack-opening-ui.jpg', Buffer.from(image, 'base64')));
  } catch (error) {
    error.message += `\nBrowser errors: ${errors.join('\n')}\nVisible content: ${await tab.evaluate('document.body.innerText').catch(() => 'unavailable')}\nStorage requests: ${JSON.stringify(requests.filter(request => request.url.includes('/storage/v1/object/sign/')).slice(0,8))}`;
    throw error;
  } finally {
    await tab.evaluate(`document.body.innerHTML=''`).catch(() => {});
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
