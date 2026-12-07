// Real components with an old Classic preference; no sign-in or player writes.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);

(async () => {
  let browser, target;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.navigate('/login');
    await browser.wait('document.readyState==="complete"');
    const migrated = await browser.evaluate(`(async()=>{
      const preference=await import('/src/lib/card-effects-preference.ts');
      localStorage.setItem('beast-fusion-new-rarity-effects','classic');
      localStorage.setItem('beast-fusion-card-effects','off');
      document.documentElement.dataset.rarityEffectsStyle='classic';
      preference.initializeCardEffectsPreference();
      const result={oldPreference:localStorage.getItem('beast-fusion-new-rarity-effects'),
        oldAttribute:document.documentElement.hasAttribute('data-rarity-effects-style'),
        effectsStillOff:!preference.cardEffectsEnabled()};
      const [reactModule,domModule,toggle,cosmetics]=await Promise.all([
        import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
        import('/src/components/card-effects-toggle.tsx'),import('/src/components/cosmetics.tsx')]);
      const r=reactModule.default||reactModule,dom=domModule.default||domModule;
      const host=document.createElement('div');host.id='rarity-style-fixture';document.body.append(host);
      dom.createRoot(host).render(r.createElement(toggle.CardEffectsProvider,null,
        r.createElement(toggle.CardEffectsToggle),
        ...['epic','mythical'].map(rarity=>r.createElement('div',{key:rarity,'data-rarity-fixture':rarity,
          style:{position:'relative',width:150,height:210}},
          r.createElement(cosmetics.CardEffects,{card:{id:rarity,rarity},visible:true})))));
      return result;
    })()`);
    assert.deepEqual(migrated, { oldPreference: null, oldAttribute: false, effectsStillOff: true });
    await browser.wait("!!document.querySelector('#rarity-style-fixture [data-testid=button-card-effects-toggle]')");
    assert.equal(await browser.evaluate("document.querySelectorAll('#rarity-style-fixture button').length"), 1);
    assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=button-new-rarity-effects-toggle]')"), false);
    await browser.click('#rarity-style-fixture [data-testid=button-card-effects-toggle]');
    await browser.wait("document.querySelectorAll('#rarity-style-fixture .cfx-epic-confetti i').length===48");
    assert.equal(await browser.evaluate("document.querySelectorAll('#rarity-style-fixture .cfx-epic-diamonds').length"), 0);
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#rarity-style-fixture .cfx-mythic-rainbow-sheen')).display!=='none'"), true);
    await browser.click('#rarity-style-fixture [data-testid=button-card-effects-toggle]');
    await browser.wait("document.querySelectorAll('#rarity-style-fixture .cfx').length===0");
    console.log('PASS: Classic preferences are retired; only current rarity effects remain, and the effects on/off control still works.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
