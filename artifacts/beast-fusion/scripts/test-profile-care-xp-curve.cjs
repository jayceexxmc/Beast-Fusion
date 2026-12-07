// Actual profile widget, with isolated public-profile response fixtures.
const assert = require('node:assert/strict'), fs = require('node:fs');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
async function run() {
  const target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
  const browser = await browserTab(target.id, 9235);
  try {
    const pets = [[1, 25], [2, 110], [10, 600]].map(([level, xp], index) => ({
      level, xp, art_url: null,
      card: { id: `pet-${index}`, name: `Test pet ${index + 1}`, element: 'Earth', rarity: 'rare', power: 4, category: 'Animal' },
    }));
    browser.route(async ({ requestId }) => browser.cmd('Fetch.fulfillRequest', {
      requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify({ pets })).toString('base64'),
    }));
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*api/beast/profile-care-showcase*' }] });
    await browser.navigate('/login'); await browser.wait('document.readyState==="complete"');
    await browser.evaluate(`(async()=>{
      const rm=await import('/node_modules/.vite/deps/react.js'),React=rm.default??rm;
      const dm=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dm.default??dm;
      const {ProfileCareShowcase}=await import('/src/components/profile-care-showcase.tsx');
      const host=document.createElement('div');host.style='position:fixed;inset:0;z-index:99999;background:#16392e;padding:20px;overflow:auto';document.body.append(host);
      createRoot(host).render(React.createElement(ProfileCareShowcase,{profileId:'00000000-0000-4000-8000-000000000001'}));
    })()`);
    await browser.wait("document.querySelectorAll('.profile-care-pet').length===3");
    const actual = await browser.evaluate("[...document.querySelectorAll('.profile-care-pet-progress')].map(e=>({max:Number(e.getAttribute('aria-valuemax')),now:Number(e.getAttribute('aria-valuenow')),text:e.getAttribute('aria-valuetext'),width:e.firstElementChild.style.width}))");
    assert.deepEqual(actual.map(p => p.max), [200, 220, 380]);
    assert.deepEqual(actual.map(p => p.now), [25, 110, 380]);
    assert.deepEqual(actual.map(p => p.width), ['12.5%', '50%', '100%']);
    assert.equal(actual[2].text, '600 of 380 XP', 'Overflow stays visible without an invalid accessibility range');
    for (const width of [390, 1440]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 700 });
      await sleep(200);
      assert.equal(await browser.evaluate("document.querySelectorAll('.profile-care-pet').length"), 3);
    }
    const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.mkdirSync('generated-artifacts/care-xp-qa', { recursive: true });
    fs.writeFileSync('generated-artifacts/care-xp-qa/profile.jpg', Buffer.from(image.data, 'base64'));
    console.log('Actual profile widget passed: 200/220/380 XP requirements, correct progress widths and accessible overflow handling; phone and desktop rendered. Profile data was isolated fixture data.');
  } finally {
    browser.close(); await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
  }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
