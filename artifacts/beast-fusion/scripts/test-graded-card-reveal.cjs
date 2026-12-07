// Verifies a Graded Card pack still uses the large, one-at-a-time reveal when
// both the saved booster-pack and auto-reveal preferences are enabled.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);
let browser;
let target;

(async () => {
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    browser.route(async event => {
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#735b42"/><circle cx="200" cy="180" r="95" fill="#c9ab70"/></svg>';
      await browser.cmd('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }],
        body: Buffer.from(svg).toString('base64'),
      });
    });
    await browser.cmd('Fetch.enable', { patterns: [{ urlPattern: '*fixture-graded-art*' }] });
    await browser.cmd('Storage.clearDataForOrigin', { origin: 'http://127.0.0.1', storageTypes: 'all' });
    await browser.navigate('/login');
    await browser.wait('document.readyState==="complete"');
    await browser.evaluate(`(async()=>{
      localStorage.setItem('bf-crate-booster-pack-v1','true');
      localStorage.setItem('bf-crate-auto-show-cards-v1','true');
      await import('/src/pages/economy.css');
      const React=(await import('/node_modules/.vite/deps/react.js')).default;
      const dom=await import('/node_modules/.vite/deps/react-dom_client.js');
      const {createRoot}=dom.default??dom;
      const original=window.fetch.bind(window);
      window.fetch=async(input,init)=>{
        const url=typeof input==='string'?input:input.url||String(input);
        if(url.includes('/storage/v1/object/sign/')&&url.includes('fixture-graded-art')){
          const file=url.split('/').pop().split('?')[0];
          return new Response(JSON.stringify({signedURL:'/object/sign/graded/'+file+'?fixture=1'}),{headers:{'Content-Type':'application/json'}});
        }
        return original(input,init);
      };
      const {CrateOpeningDialog}=await import('/src/components/crate-opening-dialog.tsx');
      const host=document.createElement('div');document.body.append(host);
      const root=createRoot(host);
      window.mountGradedFixture=(initialMode='summary',allowPackMode=true)=>root.render(React.createElement(CrateOpeningDialog,{
        key:initialMode+'-'+allowPackMode,initialMode,allowPackMode,onClose:()=>{},
        openings:[{id:'graded-fixture',crate_key:'graded_card',crate_name:'Graded Card',cost:1500,food:0,
           cards:[{id:'graded-card-fixture',name:'Test Card',element:'Earth',rarity:'common',power:8,copies:1,
             image_path:'fixture-graded-art.svg',category:'Animal',bfa_grade:8,is_monochrome:true}] }]
      }));
      window.mountGradedFixture();
    })()`);

    await browser.wait("!!document.querySelector('[data-testid=button-booster-pack-tap]')");
    assert.equal(await browser.evaluate("document.querySelector('#cod-title')?.textContent"), 'Open your booster pack');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-show-pack-setting] small')?.textContent"), 'On');
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-show-auto-reveals-setting] small')?.textContent"), 'On');

    await browser.click('[data-testid=button-show-auto-reveals-setting]');
    await browser.click('[data-testid=checkbox-auto-show-crate-cards]');
    assert.ok(await browser.evaluate("!!document.querySelector('[data-testid=panel-booster-pack-opening]')"),
      'Turning auto reveals off must not leave the selected pack reveal');
    await browser.click('[data-testid=checkbox-auto-show-crate-cards]');
    assert.ok(await browser.evaluate("!!document.querySelector('[data-testid=panel-booster-pack-opening]')"),
      'Turning auto reveals on must not override Packs On for graded cards');

    await browser.click('[data-testid=button-booster-pack-tap]');
    await browser.wait("!!document.querySelector('[data-testid=button-pack-reveal-card-0-0]')");
    assert.equal(await browser.evaluate("document.querySelector('#cod-title')?.textContent"), 'Flip your card');
    assert.equal(await browser.evaluate("!!document.querySelector('.cod .bfa-grade-seal')"), false, 'the slab and grade remain hidden until the flip');
    await browser.click('[data-testid=button-pack-reveal-card-0-0]');
    await browser.wait("!!document.querySelector('[data-testid=graded-pack-result-graded-card-fixture]')");

    const revealed = await browser.evaluate(`(()=>{
      const frame=document.querySelector('.cod-pack-current-card');
      const card=frame.querySelector('.bfa-grade-seal');
      const bounds=frame.getBoundingClientRect();
      return {grade:card.dataset.grade,finish:card.dataset.finish,
        name:card.querySelector('.bfa-grade-seal-name')?.textContent,
        artFit:getComputedStyle(card.querySelector('.bfa-grade-seal-window img')).objectFit,
        artFilter:getComputedStyle(card.querySelector('.bfa-grade-seal-window img')).filter,
        oldCard:!!frame.querySelector('.specimen'),oldBadge:!!frame.querySelector('.cod-bfa-grade'),
        width:bounds.width,center:Math.abs(bounds.left+bounds.width/2-innerWidth/2)<2,
        stillInPackFlow:!!document.querySelector('[data-testid=panel-booster-pack-opening]')};
    })()`);
    assert.equal(revealed.grade, '8');
    assert.equal(revealed.finish, 'monochrome');
    assert.match(revealed.artFilter, /grayscale\(1\).*contrast\(1\.18\)/);
    assert.equal(revealed.name, 'Test Card');
    assert.equal(revealed.artFit, 'cover');
    assert.equal(revealed.oldCard, false);
    assert.equal(revealed.oldBadge, false);
    assert.ok(revealed.width >= 180, `The revealed card should stay large, got ${revealed.width}px`);
    assert.equal(revealed.center, true, 'The revealed card should be centered');
    assert.equal(revealed.stillInPackFlow, true);
    await browser.click('[data-testid=button-next-pack-card]');
    await browser.wait("!!document.querySelector('[data-testid=card-reveal-0-0].bfa-grade-seal')");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=card-reveal-0-0]').dataset.grade"), '8');
    await browser.click('[data-testid=button-card-preview-0-0]');
    await browser.wait("!!document.querySelector('[data-testid=large-preview-summary-graded-fixture-0].bfa-grade-seal--large')");
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('[data-testid=large-preview-summary-graded-fixture-0] img')).objectFit"), 'cover');
    await browser.click('.reward-card-preview-back');
    await browser.wait("!document.querySelector('[data-testid=dialog-reward-card-preview]')");

    await browser.evaluate("localStorage.setItem('bf-crate-auto-show-cards-v1','false');localStorage.setItem('bf-crate-booster-pack-v1','false');window.mountGradedFixture('tap',false)");
    for (let i=0;i<3;i++) await browser.click('[data-testid=button-crate-tap]');
    await browser.click('[data-testid=button-reveal-card-0]');
    await browser.wait("!!document.querySelector('[data-testid=card-reveal-0].bfa-grade-seal')");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=card-reveal-0]').dataset.grade"), '8');
    await browser.click('[data-testid=button-card-preview-0]');
    await browser.wait("!!document.querySelector('[data-testid=large-preview-crate-graded-fixture-0].bfa-grade-seal--large')");
    assert.equal(await browser.evaluate("document.querySelector('[data-testid=large-preview-crate-graded-fixture-0]').dataset.grade"), '8');
    console.log('PASS: graded packs, crates, haul cards and enlarged previews use the same BFA slab with full-frame artwork and no separate grade badge.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
