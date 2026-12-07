// Real component/CSS checks in a separate, signed-out Chromium target.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const previousStyles = require('../src/lib/card-particle-expansion.json');
const addedStyles = require('../src/lib/card-particle-expansion-two.json');
const latestStyles = require('../src/lib/card-particle-expansion-three.json');
const styles = [...previousStyles, ...addedStyles, ...latestStyles];
const port = Number(process.env.COSMETIC_TEST_CDP_PORT || 9230);

async function main() {
  assert.equal(previousStyles.length, 30);
  assert.equal(addedStyles.length, 30);
  assert.equal(latestStyles.length, 40);
  assert.equal(styles.length, 100);
  assert.equal(new Set(styles.map(s => s.key)).size, 100);
  assert.equal(new Set(styles.map(s => s.name)).size, 100);
  const sql = [
    fs.readFileSync(`${__dirname}/../supabase/migrations/602_card_particle_expansion.sql`, 'utf8'),
    fs.readFileSync(`${__dirname}/../supabase/migrations/606_card_particle_expansion_two.sql`, 'utf8'),
    fs.readFileSync(`${__dirname}/../supabase/migrations/607_card_particle_expansion_three.sql`, 'utf8'),
  ].join('\n');
  const newParticleCss = fs.readFileSync(`${__dirname}/../src/components/cosmetics-particles-expansion-two.css`, 'utf8');
  const latestParticleCss = fs.readFileSync(`${__dirname}/../src/components/cosmetics-particles-expansion-three.css`, 'utf8');
const rarityCss = fs.readFileSync(`${__dirname}/../src/components/card-traits.css`, 'utf8');
const specimenSource = fs.readFileSync(`${__dirname}/../src/components/specimen-card.tsx`, 'utf8');
  const cosmeticsStudio = fs.readFileSync(`${__dirname}/../src/components/cosmetics-studio.tsx`, 'utf8');
  const newKeyframes = [...newParticleCss.matchAll(/@keyframes (cp2[\w-]+)/g)].map(match => match[1]);
  const latestKeyframes = [...latestParticleCss.matchAll(/@keyframes (cp3[\w-]+)/g)].map(match => match[1]);
  assert.equal(newKeyframes.length, 30);
  assert.equal(new Set(newKeyframes).size, 30, 'each new motif has its own animation');
  assert.equal(latestKeyframes.length, 40);
  assert.equal(new Set(latestKeyframes).size, 40, 'each added motif has its own animation');
  for (const style of styles) {
    assert.equal(style.kind, 'particle');
    assert.equal(style.animated, true);
    assert.ok(sql.includes(`'${style.key}'`), 'catalog entry persisted');
    if (addedStyles.some(added => added.key === style.key)) {
      assert.ok(newParticleCss.includes(`.cos-p-${style.key} i`), `${style.key} has its own visual motif`);
      assert.ok(new RegExp(`html:not\\(\\[data-motion-effects="reduced"\\]\\) \\.cos-p-${style.key} i\\{animation:cp2`).test(newParticleCss), `${style.key} has a motion rule`);
    }
    if (latestStyles.some(added => added.key === style.key)) {
      assert.ok(latestParticleCss.includes(`.cos-p-${style.key} i`), `${style.key} has its own visual motif`);
      assert.ok(new RegExp(`html:not\\(\\[data-motion-effects="reduced"\\]\\) \\.cos-p-${style.key} i\\{animation:cp3`).test(latestParticleCss), `${style.key} has a motion rule`);
    }
  }
  assert.ok(!rarityCss.includes('.specimen.has-personal-particle.rarity-mythical'));
  assert.ok(!specimenSource.includes('hasPersonalParticle'));
  assert.ok(/\.cos-particle-layer\s*\{[^}]*z-index:\s*8/.test(fs.readFileSync(`${__dirname}/../src/components/cosmetics.css`, 'utf8')));
  assert.ok(/\.cos-particle-apng\s*\{[^}]*z-index:\s*9/.test(fs.readFileSync(`${__dirname}/../src/components/cosmetics.css`, 'utf8')));
  assert.ok(cosmeticsStudio.includes("canEquipCosmeticOnCard('footer_color', card)"));
  assert.ok(cosmeticsStudio.includes('!canEquipCosmeticOnCard(item.kind, targetCard)'));
  assert.ok(cosmeticsStudio.includes("(first.kind === 'footer_color' && footerColorLocked)"));
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  let browser;
  try {
    browser = await browserTab(target.id, port);
    await browser.cmd('Page.navigate', { url: 'http://127.0.0.1:19859/' });
    await browser.wait("!!document.querySelector('[data-testid=input-email]')");
    await browser.evaluate(`Promise.all([
      import('/src/components/cosmetics.tsx'), import('/node_modules/.vite/deps/react.js'),
      import('/node_modules/.vite/deps/react-dom_client.js'), import('/src/components/card-effects-toggle.tsx'),
      import('/src/lib/card-effects-preference.ts'), import('/src/lib/card-effects.ts'),
      import('/src/components/specimen-card.tsx')
    ]).then(([cosmetics,react,dom,provider,preference,cardEffects,specimen]) => {
      react=react.default||react;dom=dom.default||dom;
      window.particleTest = { cosmetics,react,dom,provider,preference,cardEffects,specimen };
      const host = document.createElement('div');host.id='particle-fixture';document.body.append(host);
      window.particleTest.root=dom.createRoot(host);return true;
    })`);
    const registered = await browser.evaluate(`(${JSON.stringify(styles)}).every(style => window.particleTest.cosmetics.isAnimatedStyle('particle',style.key))`);
    assert.equal(registered, true, 'every effect registered as animated');
    const rarityEffects = await browser.evaluate(`['uncommon','rare','epic','legendary','mythical'].map(rarity =>
      window.particleTest.cardEffects.cardEffects({rarity,cosmetics:{particle:'particles-lanterns'}}))`);
    assert.deepEqual(rarityEffects, [
      ['verdant-particles','verdant-sheen'],
      ['rare-sheen','rare-triangles'],
      ['epic-hologram','epic-confetti'],
      ['hologram','legendary-sparkles'],
      ['mythic-rainbow-sheen','mythic-sparkles'],
    ], 'personal particles layer with automatic rarity effects');
    assert.deepEqual(
      await browser.evaluate(`window.particleTest.cardEffects.cardEffects({category:'Fusion',rarity:'legendary',cosmetics:{particle:'particles-lanterns'}})`),
      ['fusion-swirl','hologram','legendary-sparkles'],
      'fusion and rarity treatments remain with a personal particle',
    );
    await browser.evaluate(`(() => {
      const {react:r,dom,specimen:s,provider:p}=window.particleTest;
      const host=document.createElement('div');host.id='particle-card-fixture';
      Object.assign(host.style,{position:'fixed',top:'10px',left:'10px',width:'150px',height:'210px',zIndex:'-1'});
      document.body.append(host);
      const root=dom.createRoot(host);
      root.render(r.createElement(p.CardEffectsProvider,null,r.createElement(s.SpecimenCard,{
        testId:'personal-particle-card',
        item:{id:'particle-test',name:'Particle test',category:'Animal',element:'Air',rarity:'mythical',power:10,
          cosmetics:{particle:'particles-lanterns'}},
        effectsEnabled:true,showProceduralArt:false,
      })));
      window.particleTest.specimenRoot=root;
      return true;
    })()`);
    await browser.wait("!!document.querySelector('[data-testid=personal-particle-card]')?.querySelector('.cos-particle-layer')");
    const activeCard = await browser.evaluate(`(() => {
      const card=document.querySelector('[data-testid=personal-particle-card]');
      const particle=card.querySelector('.cos-particle-layer');
      const rarityEffect=card.querySelector('.cfx');
      return {rarity:card.classList.contains('rarity-mythical'),
        hasParticle:Boolean(particle),
        effectLayers:card.querySelectorAll('.cfx-layer').length,
        particleCount:card.querySelectorAll('.cos-particle-layer i').length,
        footerBefore:getComputedStyle(card.querySelector('.card-copy'),'::before').display!=='none',
        footerAfter:getComputedStyle(card.querySelector('.card-copy'),'::after').display!=='none',
        particleZIndex:Number(getComputedStyle(particle).zIndex),
        rarityEffectZIndex:Number(getComputedStyle(rarityEffect).zIndex)};
    })()`);
    assert.deepEqual(activeCard, {
      rarity:true,hasParticle:true,effectLayers:2,particleCount:11,footerBefore:true,footerAfter:true,
      particleZIndex:8,rarityEffectZIndex:5,
    }, 'the rendered card keeps its Mythic effects and layers personal particles above them');
    const render = async (quality = 'full', visible = true) => {
      await browser.evaluate(`(() => {
        const {react:r,cosmetics:c,provider:p,root}=window.particleTest;
        root.render(r.createElement(p.CardEffectsProvider,null,r.createElement('div',null,
          ...${JSON.stringify(styles)}.map(style=>r.createElement('article',{
            key:style.key,'data-particle-key':style.key,
            style:{position:'relative',width:140,height:190,overflow:'hidden',background:'#294439'}
          },r.createElement(c.CardParticles,{cosmetics:{particle:style.key},quality:${JSON.stringify(quality)},visible:${visible}}))))));
      })()`);
      await browser.wait("document.querySelectorAll('#particle-fixture article').length===100");
      await new Promise(resolve => setTimeout(resolve, 80));
    };
    await render();
    const sample = () => browser.evaluate(`Array.from(document.querySelectorAll('#particle-fixture article')).map(card=>{
      const layer=card.querySelector('.cos-particle-layer'),i=layer?.querySelector('i');
      const s=i?getComputedStyle(i):null,l=layer?getComputedStyle(layer):null;
      return {count:layer?.children.length||0,animation:s?.animationName,
        frame:s?[s.transform,s.opacity,s.backgroundPosition,s.filter].join('|'):null,
        motif:s?[s.clipPath,s.borderRadius,s.background,s.border,s.boxShadow].join('|'):null,
        overflow:l?.overflow,pointer:l?.pointerEvents,transform:getComputedStyle(card).transform,
        width:card.getBoundingClientRect().width,height:card.getBoundingClientRect().height};
    })`);
    await browser.evaluate('document.getAnimations().forEach(a=>{a.pause();a.currentTime=0})');
    const start = await sample();
    await browser.evaluate('document.getAnimations().forEach(a=>{a.currentTime=Number(a.effect.getTiming().duration)*.37})');
    const middle = await sample();
    await browser.evaluate('document.getAnimations().forEach(a=>{a.currentTime=Number(a.effect.getTiming().duration)*.83})');
    const later = await sample();
    for (let n = 0; n < styles.length; n++) {
      const s = middle[n];
      assert.equal(s.count, 11, `${styles[n].key} full budget`);
      assert.notEqual(s.animation, 'none', `${styles[n].key} animates`);
      assert.ok(s.frame !== start[n].frame || later[n].frame !== start[n].frame, `${styles[n].key} changes over time`);
      assert.equal(s.pointer, 'none');
      assert.equal(s.overflow, 'hidden');
      assert.equal(s.width, 140);
      assert.equal(s.height, 190);
      assert.ok(s.transform === 'none' || s.transform === 'matrix(1, 0, 0, 1, 0, 0)');
    }
    assert.equal(new Set(middle.map(s => s.motif)).size, 100, 'distinct rendered motifs');
    await render('grid');
    assert.ok((await sample()).every(s => s.count === 4), 'grid particle budget');
    await render('full', false);
    assert.ok((await sample()).every(s => s.count === 0), 'hidden cards have no particles');
    await browser.evaluate("document.documentElement.dataset.motionEffects='reduced'");
    await render();
    assert.ok((await sample()).every(s => s.count === 0), 'reduced motion hides decorative effects');
    await browser.evaluate("document.documentElement.dataset.motionEffects='full';window.particleTest.preference.saveCardEffectsPreference(false)");
    await render();
    assert.ok((await sample()).every(s => s.count === 0), 'effects-off hides particles');
    await browser.evaluate("window.particleTest.preference.saveCardEffectsPreference(true)");
    await render();
    assert.ok((await sample()).every(s => s.count === 11), 'effects can be enabled again');
    console.log('PASS: 100 distinct animated effects, real component rendering, grid budget, hidden/off/reduced modes and stable card geometry.');
  } finally {
    browser?.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
