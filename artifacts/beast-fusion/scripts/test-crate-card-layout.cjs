// Real crate/specimen/preview components with isolated artwork and reward fixtures.
// Does not sign in, purchase/open real crates, or write any player/catalog data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const output = 'generated-artifacts/crate-card-layout';
let browser, target;
const errors = [];

async function checkFrames() {
  await browser.wait("Array.from(document.querySelectorAll('.cod-cards .specimen')).every(e=>e.getAnimations().every(a=>a.playState==='finished'))");
  const grids = await browser.evaluate(`Array.from(document.querySelectorAll('.cod-cards')).map(grid=>Array.from(grid.querySelectorAll('.cod-reward-card')).map(frame=>{
    const card=frame.querySelector('.specimen'),trigger=frame.closest('.reward-card-preview-trigger');
    const f=frame.getBoundingClientRect(),c=card.getBoundingClientRect(),hint=trigger.querySelector('.reward-card-preview-hint').getBoundingClientRect();
    const power=getComputedStyle(card.querySelector('.card-stat-number'));
    return {rarity:frame.dataset.rarity,gaps:[c.top-f.top,c.left-f.left,f.right-c.right,f.bottom-c.bottom],
      hintOutside:hint.top>=f.bottom,color:power.color,fill:power.webkitTextFillColor,stroke:power.webkitTextStrokeWidth,paintOrder:power.paintOrder,
      right:f.right,left:f.left,top:frame.closest('.cod-summary-card-slot')?.getBoundingClientRect().top??trigger.getBoundingClientRect().top,width:f.width,viewport:innerWidth};
  }))`);
  const cards = grids.flat();
  assert(cards.length >= 7, 'All rarity/variant fixtures must render');
  for (const grid of grids) for (let first = 0; first < grid.length; first += 3) {
    const row = grid.slice(first, first + 3);
    assert(Math.max(...row.map(card => card.top)) - Math.min(...row.map(card => card.top)) < 1,
      'Each set of three crate rewards must appear together in one row');
  }
  for (const card of cards) {
    for (const gap of card.gaps) assert(Math.abs(gap - 2) < 0.8, `${card.rarity} frame must be 2px on every side: ${card.gaps}`);
    assert(card.hintOutside, 'Preview hint must be outside the colored frame');
    assert.equal(card.color, 'rgb(255, 255, 255)');
    assert.equal(card.fill, 'rgb(255, 255, 255)', 'White fill must also win on Mythic/Variant cards');
    assert(parseFloat(card.stroke) > 0, 'Keep the dark outline');
    assert(card.paintOrder.startsWith('stroke'), 'Paint the white interior after the dark outline');
    assert(card.left >= 0 && card.right <= card.viewport, 'Cards stay inside the viewport');
    if (card.viewport <= 520) assert(card.width >= 80, 'Phone cards remain large enough to see');
  }
}

(async () => {
  try {
    target = await (await fetch('http://127.0.0.1:9235/json/new?about:blank', { method: 'PUT' })).json();
    browser = await browserTab(target.id, 9235);
    browser.onEvent(event => { if (event.method === 'Runtime.exceptionThrown') errors.push(event.params.exceptionDetails.text); });
    browser.route(async event => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><defs><linearGradient id="a" x2="1" y2="1"><stop stop-color="#d1dfb8"/><stop offset="1" stop-color="#152f22"/></linearGradient></defs><path fill="url(#a)" d="M0 0h400v400H0z"/><path stroke="#ac9566" stroke-width="17" d="M-20 350L420 120M80 420L240-20"/><ellipse fill="#756653" cx="205" cy="220" rx="90" ry="62"/><circle fill="#95826a" cx="265" cy="170" r="36"/><path fill="#c7af73" d="M294 173l48 12-49 4z"/><circle cx="278" cy="165" r="5"/></svg>';
      await browser.cmd('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }], body: Buffer.from(svg).toString('base64') });
    });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*fixture-card-art*' }] });
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    await browser.navigate('/login');
    await browser.wait('document.readyState==="complete"');
    await browser.evaluate(`(async()=>{
      const React=(await import('/node_modules/.vite/deps/react.js')).default;
      const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
      await import('/src/pages/economy.css');
      const original=window.fetch.bind(window);
      window.fetch=async(input,init)=>{
        const url=typeof input==='string'?input:input.url||String(input);
        if(url.includes('/storage/v1/object/sign/')&&url.includes('fixture-card-art')){
          const file=url.split('/').pop().split('?')[0];
          return new Response(JSON.stringify({signedURL:'/object/sign/card-art/'+file+'?token=fixture'}),{headers:{'Content-Type':'application/json'}});
        }
        return original(input,init);
      };
      const {CrateOpeningDialog}=await import('/src/components/crate-opening-dialog.tsx');
      const rarities=['uncommon','common','rare','epic','legendary','mythical','rare'];
      const cards=rarities.map((rarity,i)=>({id:'fixture-'+i,name:i===0?'American Woodcock':i===1?'Black-capped Tinamou':'Long card name for '+rarity,
        element:i%2?'Earth':'Air',rarity,power:i===0?6:i+1,copies:i%2?2:1,image_path:'fixture-card-art-'+i+'.svg',
        variant_id:i===6?'fixture-variant':undefined,category:'Animal'}));
      localStorage.setItem('bf-crate-auto-show-cards-v1','false');
      const host=document.createElement('div');document.body.append(host);
      createRoot(host).render(React.createElement(CrateOpeningDialog,{initialMode:'tap',openings:[
        {id:'fixture-opening',crate_key:'wild',crate_name:'Wild Crate',cost:0,food:6,cards},
        {id:'fixture-opening-two',crate_key:'wild',crate_name:'Wild Crate',cost:0,food:0,cards}
      ],onClose:()=>{}}));
    })()`);
    await browser.wait("!!document.querySelector('[data-testid=button-crate-tap]')");
    for (let i = 0; i < 3; i++) await browser.click('[data-testid=button-crate-tap]');
    await browser.click('[data-testid=button-reveal-all-cards]');
    await browser.wait("document.querySelectorAll('.cod-cards .specimen-img').length===7&&Array.from(document.querySelectorAll('.cod-cards .specimen-img')).every(e=>e.complete&&e.naturalWidth>0)");
    fs.mkdirSync(output, { recursive: true });
    for (const width of [390, 473, 1280]) {
      await browser.cmd('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      for (const theme of ['dark', 'light']) {
        await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)};document.documentElement.classList.toggle('dark',${theme === 'dark'})`);
        await checkFrames();
        await browser.evaluate("document.querySelector('.cod-body').scrollTop=0");
        const image = await browser.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
        fs.writeFileSync(`${output}/reveal-${width}-${theme}.jpg`, Buffer.from(image.data, 'base64'));
        if (width === 473 && theme === 'dark') {
          const clip = await browser.evaluate("(()=>{const r=document.querySelector('.cod-cards .card-stat-number').getBoundingClientRect();return{x:r.x-5,y:r.y-5,width:r.width+10,height:r.height+10,scale:5}})()");
          const closeup = await browser.cmd('Page.captureScreenshot', { format: 'png', clip });
          fs.writeFileSync(`${output}/power-closeup.png`, Buffer.from(closeup.data, 'base64'));
        }
      }
    }
    await browser.click('[data-testid=button-card-preview-0]');
    await browser.wait("!!document.querySelector('[data-testid=dialog-reward-card-preview]')");
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('[data-testid=dialog-reward-card-preview] .card-stat-number')).webkitTextFillColor"), 'rgb(255, 255, 255)');
    await browser.evaluate("document.querySelector('[data-testid=dialog-reward-card-preview] button').click()");
    await browser.wait("!document.querySelector('[data-testid=dialog-reward-card-preview]')");
    await browser.click('[data-testid=button-skip-opening]');
    await browser.wait("!!document.querySelector('.cod-summary')");
    await browser.wait("document.querySelectorAll('.cod-summary-card-front').length===14&&Array.from(document.querySelectorAll('.cod-summary-card-front .specimen-img')).every(e=>e.complete&&e.naturalWidth>0)");
    assert.equal(await browser.evaluate("document.querySelectorAll('.cod-summary-card-back').length"), 0,
      'Skipped crate batches automatically reveal every saved card without tapping or scrolling');
    await checkFrames();
    assert.deepEqual(errors, []);
    console.log('PASS real crate reveal and summary: three rewards per row, uniform 2px frames, hints outside frames, white outlined numbers across all rarities/variants and both themes, phone/desktop bounds, and working enlarged-card preview. No live data changed.');
  } finally {
    if (browser) browser.close();
    if (target) await fetch(`http://127.0.0.1:9235/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
