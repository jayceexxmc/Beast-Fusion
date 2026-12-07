// Geometry checks against the actual match CSS. This is an isolated layout
// fixture, not an authentication bypass or a substitute for a signed-in match.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
const path = '/__complex_lane_space_test';
const card = index => `<div class="complex-battle-slot"><div class="complex-slot-card${index === 0 ? ' complex-board-card-pending' : ''}">
<div class="complex-card-art-only complex-reveal-stage"><div class="specimen"><div class="creature-art" style="background:#476552;height:100%"><span class="cos-sticker sm"></span></div></div>
<div class="complex-reveal-particles cabx cabx--burst"><span class="cabx-wash"></span><span class="cabx-core">FX</span></div></div>
<span class="complex-resolution-card-delta ${index % 2 ? 'is-loss' : 'is-gain'}"><strong>${index % 2 ? '-125' : '+5'}</strong></span>
</div></div>`;
const side = offset => `<div class="complex-battle-side"><div class="complex-battle-slot-grid">${Array.from({ length: 4 }, (_, i) => card(i + offset)).join('')}</div></div>`;
const lane = (name, index) => `<article class="complex-lane complex-battle-lane lane-${name}">
<div class="complex-battle-lane-heading"><div class="complex-battle-lane-title"><h2>${index ? 'Treasure Grounds' : 'Lowest Wins'}</h2><button class="complex-battle-info" aria-label="Lane details">i</button></div></div>
${side(index * 8)}<div class="complex-battle-score-strip has-slot-pages"><span class="score-opponent"><span class="complex-score-side-label"><i>OPP</i></span><b>125</b></span><div class="complex-slot-paging complex-slot-paging-inline"><button aria-label="Previous page">‹</button><span>1/2</span><button aria-label="Next page">›</button></div><span class="score-player"><span class="complex-score-side-label"><i>YOU</i></span><b>130</b></span></div>${side(index * 8 + 4)}</article>`;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
<main class="complex-match is-immersive"><section class="panel complex-match-room">
<header class="complex-battle-topbar"><div class="complex-battle-opponent">Opponent</div><div class="complex-battle-turn">Turn 3 / 6</div></header>
<div class="complex-lanes complex-battle-lanes">${['left', 'middle', 'right'].map(lane).join('')}</div>
<section class="complex-turn-status complex-battle-dock has-opponent-ability" id="dock">
<div class="complex-hand-cards complex-battle-hand">${Array.from({ length: 3 }, () => `<button class="complex-battle-hand-card"><div class="complex-card-art-only"><div class="specimen"><div class="creature-art" style="background:#547059"></div></div></div></button>`).join('')}</div>
<div class="complex-battle-hand-meter"><input type="range" aria-label="Hand position"></div>
<div class="complex-battle-dock-footer"><div class="complex-battle-ability-info"><div class="complex-battle-selected is-opponent-ability">
<div class="complex-battle-selected-heading"><strong>Yellow-bellied Sheath-tailed Bat</strong></div>
<span class="complex-opponent-ability-name">Ability · Predator</span><span class="complex-battle-description">Gain +3 Power for each enemy card in this lane with lower current Power.</span></div>
<div class="complex-battle-hand-actions"></div></div>
<div class="complex-battle-actionbar"><button class="btn complex-end-turn">End Turn 3</button></div></div>
</section></section></main>
<div id="sticker-size-fixture" style="position:fixed;left:-1000px;top:0"><span class="cos-sticker md"></span><span class="cos-swatch sticker"><span class="cos-sticker md"></span></span>
<div id="rare-hand-effect-fixture" class="complex-battle-hand-card"><div class="complex-reveal-stage"><div class="specimen rarity-rare"><div class="creature-art">
<span class="cfx"><span class="cfx-layer cfx-rare-sheen"></span><span class="cfx-layer cfx-rare-triangles"><svg class="cfx-rare-triangle"></svg></span></span>
</div></div></div></div></div>
<script type="module">import '/src/index.css';import '/src/components/cosmetics.css';import '/src/components/card-effects.css';import '/src/pages/complex-match.css';import '/src/components/complex-ability-battle-effects.css';window.fixtureReady=true;</script></body></html>`;

async function main() {
  const source = fs.readFileSync(require('node:path').join(__dirname, '../src/pages/complex-match.tsx'), 'utf8');
  const specimenSource = fs.readFileSync(require('node:path').join(__dirname, '../src/components/specimen-card.tsx'), 'utf8');
  const matchCss = fs.readFileSync(require('node:path').join(__dirname, '../src/pages/complex-match.css'), 'utf8');
  assert.ok(!source.includes('panel-complex-resolution-status'), 'The playback strip must be removed from the page');
  assert.ok(!source.includes('button-skip-complex-resolution'), 'The removed strip must not leave its skip button behind');
  assert.ok(source.includes('button-toggle-complex-skip-fx'), 'Keep the existing header Skip FX control');
  assert.ok(!source.includes('from current turn</small>'), 'Remove the extra live-potential line from lane scoring');
  assert.ok(source.includes('!selectedBoardCard.revealed || selectedBoardCard.abilityId === \'hidden\''), 'Do not show an opponent ability before it is revealed');
  assert.ok(source.includes('text-complex-opponent-card-ability-name'), 'Show the revealed opponent ability name in the selection panel');
  assert.ok(!source.includes('complex-roguelite-locked-lane'), 'Do not crowd the lane-factor title with lock text');
  assert.ok(source.includes('complex-roguelite-lane-lock'), 'Show the lock overlay on the locked lane');
  assert.ok(source.includes("card.abilityId !== 'phase'"), 'Keep Phase cards playable in the locked lane');
  assert.ok(!source.includes('button-complex-ability-details'), 'Keep the separate Read ability button out of the hand dock');
  assert.ok(source.includes('complex-slot-paging-inline'), 'Put lane page controls in the score strip');
  assert.ok(!source.includes('complex-slot-paging-footer'), 'Do not reserve a separate row for lane page controls');
  assert.ok(matchCss.includes('.complex-slot-card.complex-board-card-pending { border: 0;'), 'Keep played cards free of the dotted wrapper border');
  assert.ok(matchCss.includes('.complex-roguelite-lane-lock svg') && matchCss.includes('pointer-events: none;'), 'Keep the red lock visible without intercepting slot taps');
  assert.ok(specimenSource.includes('<CosmeticSticker cosmetics={item.cosmetics} size="sm" />'), 'Render equipped stickers at the compact card size');
  assert.ok(source.includes('function ComplexBattleHandMeter') && source.includes('const [handScroll, setHandScroll]'),
    'Keep the hand scroll meter state local so match lanes do not rerender while scrolling');
  assert.ok(source.includes('window.requestAnimationFrame') && !source.includes('measureBattleHand'),
    'Batch hand measurements without updating parent scroll state on every event');
  const handCardRender = source.slice(source.indexOf('button-complex-hand-card-'), source.indexOf('button-complex-hand-card-') + 1000);
  assert.ok(handCardRender.includes('reduceParticles'), 'Reduce particle work on cards in the scrolling hand');
  const target = await (await fetch('http://127.0.0.1:9228/json/new?about:blank', { method: 'PUT' })).json();
  const tab = await browserTab(target.id);
  tab.route(async event => {
    if (new URL(event.request.url).pathname === path) await tab.cmd('Fetch.fulfillRequest', {
      requestId: event.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }], body: Buffer.from(html).toString('base64'),
    }); else await tab.cmd('Fetch.continueRequest', { requestId: event.requestId });
  });
  await tab.cmd('Fetch.enable', { patterns: [{ urlPattern: `*${path}` }] });
  try {
    await tab.navigate(path);
    await tab.wait(`window.fixtureReady && getComputedStyle(document.querySelector('.complex-battle-slot-grid')).display==='grid'`);
    await tab.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    const rareHandFx = await tab.evaluate(`(()=>{
      const sheen=document.querySelector('#rare-hand-effect-fixture .cfx-rare-sheen');
      const triangle=document.querySelector('#rare-hand-effect-fixture .cfx-rare-triangle');
      return {
        sweepAnimation:getComputedStyle(sheen,'::before').animationName,
        sweepOpacity:getComputedStyle(sheen,'::before').opacity,
        triangleAnimation:getComputedStyle(triangle).animationName,
        triangleDisplay:getComputedStyle(triangle).display,
      };
    })()`);
    assert.equal(rareHandFx.sweepAnimation, 'none', 'Avoid a wide moving Rare foil band over compact hand artwork');
    assert.equal(rareHandFx.sweepOpacity, '0', 'Keep the moving Rare foil band from obscuring the image');
    assert.equal(rareHandFx.triangleAnimation, 'cfxRareTriangleTwinkle', 'Keep the Rare triangle particles animated in hand cards');
    assert.equal(rareHandFx.triangleDisplay, 'block', 'Keep the Rare triangle particles visible in hand cards');
    const stickerSizes = await tab.evaluate(`(()=>{
      const items=document.querySelectorAll('#sticker-size-fixture .cos-sticker');
      return Array.from(items, item=>getComputedStyle(item).width);
    })()`);
    assert.deepEqual(stickerSizes, ['24px', '36px'], 'Keep stickers smaller on cards while preserving legible swatch previews');
    for (const [width, height] of [[390, 844], [412, 915], [472, 915], [360, 740], [320, 640], [844, 850], [1280, 850]]) {
      await tab.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      await tab.sleep(100);
      for (const motion of ['no-preference', 'reduce']) {
        await tab.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
        const result = await tab.evaluate(`(()=>{
          const failures=[];
          for(const ms of [0,308,1500,2200]){
            for(const badge of document.querySelectorAll('.complex-resolution-card-delta')){
              for(const a of badge.getAnimations()){a.pause();a.currentTime=ms}
              const r=badge.getBoundingClientRect(),t=badge.querySelector('strong').getBoundingClientRect();
              for(let parent=badge.parentElement;parent;parent=parent.parentElement){
                const s=getComputedStyle(parent),p=parent.getBoundingClientRect();
                if(/hidden|clip|auto|scroll/.test(s.overflowX+s.overflowY)){
                  if(r.left<p.left-.5||r.right>p.right+.5||r.top<p.top-.5||r.bottom>p.bottom+.5)failures.push('Badge clipped by '+parent.className+' at '+ms+' (badge '+r.width.toFixed(1)+'x'+r.height.toFixed(1)+', container '+p.width.toFixed(1)+'x'+p.height.toFixed(1)+')');
                  if(t.left<p.left-.5||t.right>p.right+.5||t.top<p.top-.5||t.bottom>p.bottom+.5)failures.push('Number clipped by '+parent.className+' at '+ms);
                }
              }
            }
          }
          return failures.slice(0,6);
        })()`);
        assert.deepEqual(result, [], `${width}x${height}, ${motion}`);
      }
      if (width <= 540) {
        const result = await tab.evaluate(`(()=>{
           const room=document.querySelector('.complex-match-room'),hand=document.querySelector('.complex-battle-hand');
           const slot=document.querySelector('.complex-battle-slot'),end=document.querySelector('.complex-end-turn');
           const lane=document.querySelector('.complex-battle-lane'),score=document.querySelector('.complex-battle-score-strip');
           const pageControls=score.querySelector('.complex-slot-paging-inline'),pending=lane.querySelector('.complex-board-card-pending');
           const slotHeightWithInlineControls=slot.getBoundingClientRect().height;
           const oldFooter=document.createElement('div');oldFooter.className='complex-slot-paging';oldFooter.innerHTML='<button>‹</button><span>1/2</span><button>›</button>';lane.append(oldFooter);
           const slotHeightWithFooter=slot.getBoundingClientRect().height;oldFooter.remove();
           const scoreRect=score.getBoundingClientRect(),pageRect=pageControls.getBoundingClientRect();
           const opponentRect=score.querySelector('.score-opponent').getBoundingClientRect(),playerRect=score.querySelector('.score-player').getBoundingClientRect();
           const pageCentered=Math.abs((pageRect.left+pageRect.right)/2-(scoreRect.left+scoreRect.right)/2)<1;
           const scoresClear=opponentRect.right<=pageRect.left+.5&&pageRect.right<=playerRect.left+.5;
           const pendingBorder=getComputedStyle(pending).borderStyle;
           const enemy=document.querySelector('.complex-battle-selected.is-opponent-ability');
           const art=slot.querySelector('.creature-art'),fx=slot.querySelector('.complex-reveal-particles');
           const enemyRect=enemy.getBoundingClientRect(),endRect=end.getBoundingClientRect();
           const abilityName=enemy.querySelector('.complex-opponent-ability-name'),abilityRect=abilityName.getBoundingClientRect(),abilityStyle=getComputedStyle(abilityName);
           const abilityDescription=enemy.querySelector('.complex-battle-description'),descriptionStyle=getComputedStyle(abilityDescription);
           const footer=document.querySelector('.complex-battle-dock-footer'),footerRect=footer.getBoundingClientRect();
           const lanes=document.querySelector('.complex-battle-lanes'),slotGrid=document.querySelector('.complex-battle-slot-grid');
           const abilityCoveredByEnd=abilityRect.left<endRect.right&&abilityRect.right>endRect.left&&abilityRect.top<endRect.bottom&&abilityRect.bottom>endRect.top;
           const current={hand:hand.getBoundingClientRect().height,slot:slot.getBoundingClientRect().height,slotWidth:slot.getBoundingClientRect().width,art:art.getBoundingClientRect().height,score:score.getBoundingClientRect().height,end:endRect.bottom,footer:[footerRect.top,footerRect.bottom,footerRect.height],enemy: [enemyRect.left,enemyRect.top,enemyRect.right,enemyRect.bottom],ability:[abilityRect.left,abilityRect.top,abilityRect.right,abilityRect.bottom,abilityStyle.display,abilityName.textContent,abilityCoveredByEnd,parseFloat(abilityStyle.fontSize),abilityStyle.color],abilityDescription:[descriptionStyle.display,descriptionStyle.overflowY],endButton:[endRect.left,endRect.top,endRect.right,endRect.bottom],sticker:getComputedStyle(art.querySelector('.cos-sticker')).width,pageCentered,scoresClear,pageWidth:pageRect.width,scoreWidth:scoreRect.width,slotHeightWithInlineControls,slotHeightWithFooter,pendingBorder};
          const prior={width:lanes.style.width,marginInline:lanes.style.marginInline,gap:lanes.style.gap,paddingLeft:lane.style.paddingLeft,paddingRight:lane.style.paddingRight,slotGap:slotGrid.style.gap};
           lanes.style.width='auto';lanes.style.marginInline='0';lanes.style.gap='2px';lane.style.paddingLeft='2px';lane.style.paddingRight='2px';slotGrid.style.gap='1px';
          const baselineSlotWidth=slot.getBoundingClientRect().width;
           lanes.style.width=prior.width;lanes.style.marginInline=prior.marginInline;lanes.style.gap=prior.gap;lane.style.paddingLeft=prior.paddingLeft;lane.style.paddingRight=prior.paddingRight;slotGrid.style.gap=prior.slotGap;
          const fxStyle=getComputedStyle(fx);
          const fxRect=fx.getBoundingClientRect(),stageRect=fx.parentElement.getBoundingClientRect();
          const fxFits=fxRect.left>=stageRect.left-.5&&fxRect.right<=stageRect.right+.5&&fxRect.top>=stageRect.top-.5&&fxRect.bottom<=stageRect.bottom+.5&&fxStyle.overflowX==='hidden'&&fxStyle.overflowY==='hidden'&&fxStyle.clipPath.includes('inset');
          const header=getComputedStyle(room).gridTemplateRows.split(' ')[0];
          const oldDock=innerHeight<=700?Math.max(230,innerHeight*.34):Math.max(220,Math.min(306,innerHeight*.36));
          room.style.gridTemplateRows=header+' minmax(0,1fr) '+oldDock+'px';
          const strip=document.createElement('div');strip.style.cssText='flex:0 0 24px;height:24px';document.querySelector('#dock').prepend(strip);
          const before={hand:hand.getBoundingClientRect().height,slot:slot.getBoundingClientRect().height};
          room.style.gridTemplateRows='';strip.remove();
          return {current,before,baselineSlotWidth,viewport:innerHeight,fxFits};
        })()`);
        assert.ok(Math.abs(result.current.hand - result.before.hand) < 1, `Keep hand height at ${width}x${height}`);
        assert.ok(result.current.slotHeightWithInlineControls > result.current.slotHeightWithFooter + 1, 'Reclaim footer space for taller lane slots when pages are needed');
        assert.ok(result.current.pageCentered, `Center lane page controls in the score strip at ${width}x${height}`);
        assert.ok(result.current.scoresClear, `Keep page controls clear of lane scores at ${width}x${height}: ${JSON.stringify(result.current)}`);
        assert.equal(result.current.pendingBorder, 'none', `Remove dotted borders from planned lane cards at ${width}x${height}`);
        assert.ok(result.current.pageWidth < result.current.scoreWidth, `Keep lane page controls within the score strip at ${width}x${height}`);
        assert.ok(result.current.slotWidth > result.baselineSlotWidth + 1, `Use reclaimed lane space to widen card slots at ${width}x${height}: ${result.current.slotWidth}px vs ${result.baselineSlotWidth}px`);
        if (height >= 800) assert.ok(result.current.slotHeightWithInlineControls > result.current.slotHeightWithFooter + 3, 'Give reclaimed space to lane cards');
        assert.ok(result.current.art >= height * (height <= 700 ? .045 : .052), `Keep phone lane artwork large at ${width}x${height}`);
        assert.ok(result.current.score <= 24, `Compact the center score strip at ${width}x${height}`);
        assert.equal(result.current.sticker, '20px', `Keep stickers compact on cards at ${width}x${height}`);
        assert.ok(result.fxFits, `Keep ability FX inside card bounds at ${width}x${height}`);
        assert.ok(result.current.end <= result.viewport + 1, 'Keep End Turn within viewport');
        assert.ok(result.current.enemy[3] <= result.current.endButton[1] + 1, `Keep the red enemy panel above End Turn at ${width}x${height}: ${JSON.stringify(result.current)}`);
         assert.ok(result.current.ability[4] !== 'none' && result.current.ability[2] > result.current.ability[0] && result.current.ability[3] <= result.current.enemy[3] + 1,
           `Keep the revealed enemy ability name visible inside its red panel at ${width}x${height}: ${JSON.stringify(result.current)}`);
         assert.equal(result.current.ability[6], false, `Keep End Turn from covering the enemy ability name at ${width}x${height}: ${JSON.stringify(result.current)}`);
         assert.ok(result.current.ability[7] >= 11 && result.current.ability[8] === 'rgb(255, 240, 201)',
           `Make the enemy ability name large and high contrast at ${width}x${height}: ${JSON.stringify(result.current)}`);
        assert.ok(result.current.abilityDescription[0] !== 'none' && ['auto', 'scroll'].includes(result.current.abilityDescription[1]),
          `Keep the selected enemy ability text visible and vertically scrollable at ${width}x${height}: ${JSON.stringify(result.current)}`);
      }
    }
    const brooderFooterMarkup = `<div class="complex-battle-ability-info">
      <div class="complex-battle-selected"><div class="complex-battle-selected-heading"><strong>Brooder</strong></div>
      <span class="complex-battle-description">When revealed, choose to spawn a 1-Power Egg on either side of this lane if a slot is open. Defaults to the opponent's side.</span></div>
      <div class="complex-battle-hand-actions"><button class="complex-battle-undo">Undo</button></div>
    </div><label class="complex-side-choice"><span>Egg</span><select class="select"><option>Opponent's side</option></select></label>
    <div class="complex-battle-actionbar"><button class="btn complex-end-turn">End Turn</button></div>`;
    await tab.evaluate(`(()=>{
      const footer=document.querySelector('.complex-battle-dock-footer');
      footer.className='complex-battle-dock-footer has-side-choice';
      footer.innerHTML=${JSON.stringify(brooderFooterMarkup)};
      document.querySelector('.complex-battle-dock').classList.remove('has-opponent-ability');
      return true;
    })()`);
    for (const [width, height] of [[390, 844], [472, 915], [320, 640]]) {
      await tab.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await tab.sleep(100);
      const layout = await tab.evaluate(`(()=>{
        const footer=document.querySelector('.complex-battle-dock-footer'),footerRect=footer.getBoundingClientRect();
        const info=document.querySelector('.complex-battle-ability-info'),infoRect=info.getBoundingClientRect();
        const selected=document.querySelector('.complex-battle-selected'),selectedRect=selected.getBoundingClientRect();
        const description=document.querySelector('.complex-battle-description'),descriptionRect=description.getBoundingClientRect();
        const choice=document.querySelector('.complex-side-choice'),choiceRect=choice.getBoundingClientRect();
        const button=document.querySelector('.complex-end-turn'),buttonRect=button.getBoundingClientRect();
        return {
          columns:getComputedStyle(footer).gridTemplateColumns,
          info:[infoRect.left,infoRect.top,infoRect.right,infoRect.bottom],
          selected:[selectedRect.top,selectedRect.bottom],
          description:[descriptionRect.top,descriptionRect.bottom,description.scrollHeight,description.clientHeight,descriptionRect.width],
          choice:[choiceRect.left,choiceRect.top,choiceRect.right,choiceRect.bottom],
          button:[buttonRect.left,buttonRect.top,buttonRect.right,buttonRect.bottom],
          footer:[footerRect.top,footerRect.bottom],
        };
      })()`);
      assert.ok(layout.info[3] <= layout.choice[1] + 1, `Keep the Brooder prompt above its side selector at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.ok(layout.selected[0] <= layout.description[0] && layout.description[1] <= layout.selected[1] + 1,
        `Keep the Brooder prompt inside its readable panel at ${width}x${height}: ${JSON.stringify(layout)}`);
       assert.ok(layout.description[4] > 100, `Give the Brooder prompt the available dock width at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.ok(layout.choice[2] <= layout.button[0] + 1 && layout.choice[3] <= layout.footer[1] + 1,
        `Keep the side selector clear of End Turn at ${width}x${height}: ${JSON.stringify(layout)}`);
      assert.ok(layout.button[3] <= layout.footer[1] + 1 && layout.button[3] <= height,
        `Keep End Turn inside the dock at ${width}x${height}: ${JSON.stringify(layout)}`);
    }
     console.log('PASS: Multi-page lane slots grow with centered score-strip paging; planned cards have no dotted wrapper; phone layout and existing ability controls remain clear.');
  } finally {
    tab.close();
    await fetch(`http://127.0.0.1:9228/json/close/${target.id}`);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
