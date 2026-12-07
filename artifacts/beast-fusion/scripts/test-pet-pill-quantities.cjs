// Isolated component/transport fixtures. No live inventory or player data changes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const user = '10000000-0000-4000-8000-000000000001', other = '10000000-0000-4000-8000-000000000002';
let browser, target, balance = 10, level = 50, loseResponse = false;
const requests = [], receipts = new Map();
async function run() {
  target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
  browser = await browserTab(target.id, 9235);
  try {
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    browser.route(async ({ requestId, request }) => {
      let response = null, status = 200;
      if (request.method !== 'OPTIONS') {
        const payload = JSON.parse(request.postData); requests.push(payload);
        if (receipts.has(payload.p_request)) response = { ...receipts.get(payload.p_request), already_applied: true };
        else if (balance < payload.p_quantity) { status = 400; response = { code: 'P0001', message: 'Not enough Pet Pills available' }; }
        else {
          balance -= payload.p_quantity; level += payload.p_quantity;
          response = { level, xp: 250, pet_pills: balance, quantity: payload.p_quantity };
          receipts.set(payload.p_request, response);
          if (loseResponse) { loseResponse = false; status = 503; response = { message: 'Response lost after commit' }; }
        }
        if (status === 200) await browser.evaluate(`pillQa.latest=${JSON.stringify(response)}`);
      }
      await browser.cmd('Fetch.fulfillRequest', { requestId, responseCode: status,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Access-Control-Allow-Headers', value: Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'access-control-request-headers')?.[1] || '*' },
          { name: 'Access-Control-Allow-Methods', value: 'POST,OPTIONS' }],
        body: Buffer.from(JSON.stringify(response)).toString('base64') });
    });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*bf_pet_pills_use*' }] });
    await browser.navigate('/login'); await browser.wait('document.readyState==="complete"');
    await browser.evaluate(`(async()=>{
      const rm=await import('/node_modules/.vite/deps/react.js'),React=rm.default??rm;
      const dm=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dm.default??dm;
      await import('/src/pages/care.tsx');
      const {PetPillPanel}=await import('/src/components/pet-pill-panel.tsx');
      const qa=window.pillQa={confirm:true,confirmations:[],user:${JSON.stringify(user)},count:10,level:50,latest:null,refreshes:0};
      window.confirm=message=>{qa.confirmations.push(message);return qa.confirm};
      const host=document.createElement('div');host.id='pill-qa';host.className='care-page';host.style='position:fixed;inset:0;z-index:99999;background:#173c2d;color:white;padding:16px;overflow:auto';document.body.append(host);
      const root=createRoot(host);
      qa.render=()=>root.render(React.createElement(PetPillPanel,{key:qa.user+':'+qa.mount,userId:qa.user,cardId:'20000000-0000-4000-8000-000000000001',count:qa.count,level:qa.level,onUsed:async()=>{qa.refreshes++;qa.count=qa.latest.pet_pills;qa.level=qa.latest.level;qa.render()}}));
      qa.remount=()=>{qa.mount=(qa.mount??0)+1;qa.render()};qa.render();
    })()`);
    const input = '[data-testid=pet-pill-quantity]', use = '[data-testid=pet-pill-use]', max = '[data-testid=pet-pill-max]';
    await browser.wait(`!!document.querySelector('${input}')`);
    await browser.fill(input, '3');
    await browser.evaluate('pillQa.confirm=false');
    await browser.click(use); assert.equal(requests.length, 0, 'Cancel must not spend');
    await browser.evaluate('pillQa.confirm=true');
    await browser.click(use);
    await browser.wait("document.querySelector('[data-testid=pet-pill-panel]').textContent.includes('Pet reached level 53')");
    assert.equal(balance, 7); assert.equal(requests.length, 1); assert.equal(requests[0].p_quantity, 3);
    for (const invalid of ['0', '-1', '1.5', '8', '']) {
      await browser.fill(input, invalid);
      assert(await browser.evaluate(`document.querySelector('${use}').disabled`), 'Invalid quantity disabled: ' + invalid);
    }
    await browser.click(max);
    assert.equal(await browser.evaluate(`document.querySelector('${input}').value`), '7');
    await browser.fill(input, '2'); loseResponse = true;
    await browser.click(use);
    await browser.wait(`document.querySelector('${use}').textContent==='Retry 2 Pet Pills'&&!document.querySelector('${use}').disabled`);
    assert.equal(balance, 5); assert(await browser.evaluate(`document.querySelector('${input}').disabled`));
    await browser.evaluate(`pillQa.user=${JSON.stringify(other)};pillQa.remount()`);
    await browser.wait(`document.querySelector('${input}').value==='1'&&!document.querySelector('${input}').disabled`);
    await browser.evaluate(`pillQa.user=${JSON.stringify(user)};pillQa.remount()`);
    await browser.wait(`document.querySelector('${use}').textContent==='Retry 2 Pet Pills'`);
    await browser.click(use);
    await browser.wait("document.querySelector('[data-testid=pet-pill-panel]').textContent.includes('Pet reached level 55')");
    assert.equal(balance, 5, 'Lost response retry must not charge twice');
    assert.deepEqual(requests[1], requests[2], 'Same request identity, pet and quantity after remount');
    balance = 1; await browser.fill(input, '2'); await browser.click(use);
    await browser.wait(`!document.querySelector('${input}').disabled&&document.querySelector('[data-testid=pet-pill-panel]').textContent.includes('Not enough Pet Pills')`);
    assert.equal(balance, 1, 'Rejected batch has no partial consumption');
    balance = 5; level = 99998;
    await browser.evaluate('pillQa.count=5;pillQa.level=99998;pillQa.remount()');
    await browser.click(max);
    assert.equal(await browser.evaluate(`document.querySelector('${input}').value`), '2', 'Max respects remaining level capacity');
    await browser.click(use);
    await browser.wait("document.querySelector('[data-testid=pet-pill-panel]').textContent.includes('Pet reached level 100,000')");
    assert(await browser.evaluate(`document.querySelector('${use}').disabled`));
    assert.equal(balance, 3);
    for (const width of [390, 1440]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 700 });
      const bounds = await browser.evaluate(`(()=>{const e=document.querySelector('${input}').getBoundingClientRect();return{left:e.left,right:e.right}})()`);
      assert(bounds.left >= 0 && bounds.right <= width, 'Quantity fits viewport');
    }
    await browser.cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.mkdirSync('generated-artifacts/pet-pill-qa', { recursive: true });
    fs.writeFileSync('generated-artifacts/pet-pill-qa/quantities.jpg', Buffer.from(image.data, 'base64'));
    console.log('Pet Pill UI passed: quantity, cancel, Max, XP/result display, one-call batches, validation, uncertain-response retry, account isolation and mobile/desktop bounds. RPC responses were isolated fixtures; migration pending.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
