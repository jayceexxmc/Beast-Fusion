// Isolated real-component check on a phone viewport; never signs in or writes game data.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);

(async () => {
  let browser, target;
  try {
    target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    browser = await browserTab(target.id, port);
    await browser.navigate('/login');
    await browser.wait("document.readyState==='complete'&&!!document.querySelector('[data-testid=input-email]')");
    await browser.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await browser.evaluate(`(async()=>{
      const [reactModule, domModule, {ComplexRevealParticles}, {COMPLEX_ABILITIES}, {complexRevealEffectFor}]=await Promise.all([
        import('/node_modules/.vite/deps/react.js'), import('/node_modules/.vite/deps/react-dom_client.js'),
        import('/src/components/complex-reveal-particles.tsx'), import('/src/lib/complex-mode/rules.ts'),
        import('/src/lib/complex-mode/reveal-effects.ts')]);
      await import('/src/pages/complex-match.css');
      const React=reactModule.default||reactModule, dom=domModule.default||domModule;
      const host=document.createElement('div');host.id='complex-effects-fixture';
      Object.assign(host.style,{position:'fixed',inset:'0',zIndex:2147483647,overflow:'auto',background:'#122b30',display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:'12px'});
      document.body.append(host);
      document.documentElement.dataset.motionEffects='full';
      document.documentElement.dataset.cardEffects='on';
      const root=dom.createRoot(host);
      window.renderAbilityFixtures=(round)=>root.render(React.createElement(React.Fragment,null,...COMPLEX_ABILITIES.map(a=>
        React.createElement('div',{key:a.id,style:{position:'relative',height:160,border:'1px solid #526b6e'}},
          React.createElement(ComplexRevealParticles,{key:round,abilityId:a.id,kind:complexRevealEffectFor(a.id),animationId:a.id+round})))));
      window.renderAbilityFixtures(1);
    })()`);
    await browser.wait("document.querySelectorAll('#complex-effects-fixture .cabx').length===86");
    assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('#complex-effects-fixture .cabx')).every(e=>e.querySelectorAll('.cabx-particle').length>=6&&e.querySelectorAll('.cabx-particle').length<=14&&getComputedStyle(e).pointerEvents==='none')"), true);
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#complex-effects-fixture .cabx-particle')).display!=='none'"), true, 'OS reduction does not override the player’s full-effects preference');
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#complex-effects-fixture .cabx-particle')).animationName"), 'cabx-echo');
    await browser.sleep(1300);
    assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('#complex-effects-fixture .cabx-particle,#complex-effects-fixture .cabx-core,#complex-effects-fixture .cabx-wash')).every(e=>Number(getComputedStyle(e).opacity)===0)"), true, 'all effects finish before the next reveal');
    await browser.evaluate("document.documentElement.dataset.motionEffects='reduced';window.renderAbilityFixtures(2)");
    await browser.wait("document.querySelector('#complex-effects-fixture .cabx')?.dataset.animationId==='herd2'");
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#complex-effects-fixture .cabx-particle')).display"), 'none');
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#complex-effects-fixture .cabx-core')).animationName"), 'none');
    await browser.evaluate("document.documentElement.dataset.cardEffects='off'");
    assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('#complex-effects-fixture .cabx')).display"), 'none');
    console.log('PASS: 86 ability effects rendered; timing, bounded particles, click-through, reduced motion and effects-off checked on a 390px viewport.');
  } finally {
    browser?.close();
    if (target) await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
