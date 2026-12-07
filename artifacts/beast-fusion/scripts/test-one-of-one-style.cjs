// Real component/CSS checks against isolated test cards. Run with the Vite
// workflow and a disposable Chromium instance listening on port 9228.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
async function main() {
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id), errors = [];
  tab.onEvent(e => { if (e.method === 'Runtime.exceptionThrown') errors.push(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text); });
  try {
    await tab.navigate('/scripts/fixtures/one-of-one.html');
    await tab.wait(`document.querySelector('[data-testid="unique"] img')?.complete`);
    await tab.sleep(800);
    for (const width of [375, 473, 1280]) {
      await tab.cmd('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 600 });
      const result = await tab.evaluate(`(()=>{
        const card=document.querySelector('[data-testid="unique"]'),footer=card.querySelector('.card-copy');
        const frame=getComputedStyle(card,'::after'),name=getComputedStyle(card.querySelector('.card-name'));
        const corner=card.querySelector('.card-rarity-corner'),symbol=corner.querySelector('svg');
        return {cardBorder:getComputedStyle(card).borderTopWidth,frameBorder:frame.borderTopWidth,
          frameInset:frame.top,frameRadius:frame.borderTopLeftRadius,radius:getComputedStyle(card).borderTopLeftRadius,
          frameAnimation:frame.animationName,footerAnimation:getComputedStyle(footer).animationName,
          footerSize:getComputedStyle(footer).backgroundSize,
          footerColors:getComputedStyle(footer).backgroundImage,
          nameLayer:name.zIndex,footerIsolation:getComputedStyle(footer).isolation,
          sheenAnimation:getComputedStyle(card.querySelector('.fakimal-one-of-one-sheen'),'::before').animationName,
          secondSheenAnimation:getComputedStyle(card.querySelector('.fakimal-one-of-one-sheen'),'::after').animationName,
          sheenOpacity:getComputedStyle(card.querySelector('.fakimal-one-of-one-sheen')).opacity,
          nameColor:name.color,nameFill:name.webkitTextFillColor,
          cornerF:!!corner.querySelector('[data-testid="icon-fakimal"]'),cornerText:symbol.textContent,
          symbolFill:getComputedStyle(symbol.querySelector('text')).fill,
          symbolAnimation:getComputedStyle(symbol.querySelector('stop')).animationName,
          oldFrame:!!card.querySelector('.fakimal-one-of-one-frame'),
          hidden:getComputedStyle(document.querySelector('[data-testid="hidden"]'),'::after').content,
          custom:getComputedStyle(document.querySelector('[data-testid="custom"]'),'::after').animationName,
          mono:getComputedStyle(document.querySelector('[data-testid="mono"] .card-copy')).backgroundImage,
          gold:getComputedStyle(document.querySelector('[data-testid="gold"] .card-copy')).backgroundImage,
          monoName:getComputedStyle(document.querySelector('[data-testid="mono"] .card-name')).color,
          goldName:getComputedStyle(document.querySelector('[data-testid="gold"] .card-name')).color,
          monoAnimation:getComputedStyle(document.querySelector('[data-testid="mono"] .card-copy')).animationName,
          goldAnimation:getComputedStyle(document.querySelector('[data-testid="gold"] .card-copy')).animationName,
          ordinaryF:!!document.querySelector('[data-testid="ordinary"] .card-rarity-corner [data-testid="icon-fakimal"]')
        };
      })()`);
      assert.equal(result.cardBorder,'0px');
      assert.equal(result.frameBorder,'3px');
      assert.equal(result.frameInset,'0px');
      assert.equal(result.frameRadius,result.radius);
      assert.equal(result.frameAnimation,'one-of-one-frame-turn');
      assert.equal(result.footerAnimation,'one-of-one-footer-flow');
      assert.equal(result.footerSize,'600% 100%');
      assert.match(result.footerColors,/rgb\(239, 98, 129\)/,'Rainbow colors should be richer, not pale pastels');
      assert.equal(result.nameLayer,'7');
      assert.equal(result.footerIsolation,'auto');
      assert.equal(result.sheenAnimation,'one-of-one-holo', 'Collection grid must not freeze the foil gloss');
      assert.equal(result.secondSheenAnimation,'one-of-one-holo');
      assert.equal(result.sheenOpacity,'0.4');
      assert.equal(result.nameColor,'rgb(23, 35, 56)');
      assert.equal(result.nameFill,'rgb(23, 35, 56)');
      assert.equal(result.cornerF,false);
      assert.match(result.cornerText,/1$/);
      assert.equal(result.symbolFill,'rgb(255, 255, 255)');
      assert.equal(result.symbolAnimation,'one-of-one-symbol-colors');
      assert.equal(result.oldFrame,false);
      assert.ok(['none','normal'].includes(result.hidden));
      assert.notEqual(result.custom,'one-of-one-frame-turn');
      assert.match(result.mono,/rgb\(5, 6, 7\)/, 'Monochrome must keep its black metallic footer');
      assert.match(result.gold,/rgb\(255, 244, 187\)/, 'Golden must keep its gold metallic footer');
      assert.equal(result.monoName,'rgb(255, 255, 255)');
      assert.equal(result.goldName,'rgb(93, 59, 4)');
      assert.notEqual(result.monoAnimation,'one-of-one-footer-flow');
      assert.notEqual(result.goldAnimation,'one-of-one-footer-flow');
      assert.equal(result.ordinaryF,true);
    }
    const before = await tab.evaluate(`({angle:getComputedStyle(document.querySelector('[data-testid="unique"]'),'::after').getPropertyValue('--one-of-one-frame-angle'),footer:getComputedStyle(document.querySelector('[data-testid="unique"] .card-copy')).backgroundPosition,outline:getComputedStyle(document.querySelector('[data-testid="unique"] .one-of-one-symbol-gradient stop')).stopColor})`);
    await tab.sleep(1100);
    const after = await tab.evaluate(`({angle:getComputedStyle(document.querySelector('[data-testid="unique"]'),'::after').getPropertyValue('--one-of-one-frame-angle'),footer:getComputedStyle(document.querySelector('[data-testid="unique"] .card-copy')).backgroundPosition,outline:getComputedStyle(document.querySelector('[data-testid="unique"] .one-of-one-symbol-gradient stop')).stopColor})`);
    assert.notEqual(before.angle,after.angle);
    assert.notEqual(before.footer,after.footer);
    assert.notEqual(before.outline,after.outline);
    const sheenBefore=await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen'),'::before').backgroundPosition`);
    await tab.sleep(600);
    assert.notEqual(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen'),'::before').backgroundPosition`),sheenBefore);
    const boundary=await tab.evaluate(`(()=>{
      const sheen=document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen');
      const sweeps=sheen.getAnimations({subtree:true}).filter(a=>a.animationName==='one-of-one-holo');
      sweeps.forEach(a=>{a.pause();a.currentTime=4799});
      const before=[getComputedStyle(sheen,'::before').opacity,getComputedStyle(sheen,'::after').opacity].map(Number);
      sweeps.forEach(a=>{a.currentTime=4801});
      const after=[getComputedStyle(sheen,'::before').opacity,getComputedStyle(sheen,'::after').opacity].map(Number);
      sweeps.forEach(a=>a.play());
      return {count:sweeps.length,before,after};
    })()`);
    assert.equal(boundary.count,2);
    assert.ok(boundary.before[0]<0.001 && boundary.after[0]<0.001,'Gloss must be invisible across its reset');
    assert.ok(boundary.before[1]>0.9 && boundary.after[1]>0.9,'Second gloss must bridge the reset');
    const dots = await tab.evaluate(`(()=>{
      const card=document.querySelector('[data-testid="unique"]');
      const particles=[...card.querySelectorAll('.fakimal-one-of-one-sparkle')];
      const dot=particles[0], animation=dot.getAnimations()[0];
      animation.pause();
      const timing=animation.effect.getTiming(), duration=Number(timing.duration), delay=Number(timing.delay);
      const sample=fraction=>{
        animation.currentTime=delay+duration*fraction;
        const s=getComputedStyle(dot);
        return {opacity:Number(s.opacity),left:s.left,top:s.top};
      };
      const hidden=sample(.1),first=sample(.15),lingering=sample(.26),second=sample(.48);
      animation.play();
      return {count:particles.length,hidden,first,lingering,second,
        styles:particles.map(p=>{const s=getComputedStyle(p);return {width:parseFloat(s.width),radius:s.borderRadius,
          clip:s.clipPath,color:s.color,animation:s.animationName,duration:s.animationDuration}}),
        ordinary:document.querySelectorAll('[data-testid="ordinary"] .fakimal-one-of-one-sparkle').length};
    })()`);
    assert.equal(dots.count,48,'Collection should have a much denser field of tiny dots');
    assert.equal(dots.ordinary,0);
    assert.equal(dots.hidden.opacity,0);
    assert.ok(dots.first.opacity>.8 && dots.second.opacity>.8,'Dots should appear briefly');
    assert.ok(dots.lingering.opacity>.8,'Twinkles should linger long enough to notice');
    assert.notDeepEqual([dots.first.left,dots.first.top],[dots.second.left,dots.second.top],'Dots reappear at scattered positions');
    for (const dot of dots.styles) {
      assert.ok(dot.width>=1 && dot.width<=2,'Dots should stay very tiny');
      assert.equal(dot.radius,'50%');
      assert.equal(dot.clip,'none','Particles are dots, not star shapes');
      assert.equal(dot.animation,'one-of-one-glitter','Dots must animate even in Collection grids');
    }
    assert.ok(new Set(dots.styles.map(d=>d.color)).size>1,'Dots use rainbow colors');
    assert.ok(new Set(dots.styles.map(d=>d.duration)).size>1,'Dots must not pulse together');
    await tab.evaluate(`window.mountFixture(true,'full')`);
    await tab.wait(`!document.querySelector('[data-testid="unique"]').classList.contains('specimen-effect-grid')`);
    assert.equal(await tab.evaluate(`document.querySelectorAll('[data-testid="unique"] .fakimal-one-of-one-sparkle').length`),96);
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen'),'::before').animationName`),'one-of-one-holo');
    await tab.evaluate(`document.documentElement.dataset.motionEffects='reduced'`);
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .card-copy')).animationName`),'none');
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"]'),'::after').animationName`),'none');
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen')).animationName`),'none');
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen'),'::before').animationName`),'none');
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen'),'::after').animationName`),'none');
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sparkle')).animationName`),'none');
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sparkle')).opacity`),'0');
    await tab.evaluate(`document.documentElement.dataset.motionEffects='full';window.mountFixture(false)`);
    await tab.wait(`document.querySelector('[data-testid="unique"]').dataset.cardEffectsEnabled==='false'`);
    assert.equal(await tab.evaluate(`getComputedStyle(document.querySelector('[data-testid="unique"] .card-copy')).animationPlayState`),'paused');
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sheen')`),false);
    assert.equal(await tab.evaluate(`!!document.querySelector('[data-testid="unique"] .fakimal-one-of-one-sparkle')`),false);
    assert.equal(errors.length,0,errors.join('\\n'));
    console.log('Passed 375/473/1280px checks: fitted single frame, readable names, animated border/footer/white 1, preserved ordinary markers, custom/hidden frames, finished art, reduced motion and FX-off.');
  } finally {
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
