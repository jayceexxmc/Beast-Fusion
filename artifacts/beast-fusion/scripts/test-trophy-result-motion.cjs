const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
async function main() {
  const target = await (await fetch('http://127.0.0.1:9230/json/new?about:blank', {method:'PUT'})).json();
  let b;
  try {
    b = await browserTab(target.id,9230);
    await b.cmd('Page.navigate',{url:'http://127.0.0.1:19859/'});
    await b.wait("!!document.querySelector('[data-testid=input-email]')");
    await b.evaluate(`Promise.all([import('/src/components/trophies-ui.tsx'),
      import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js')
    ]).then(([ui,r,d])=>{
      r=r.default||r;d=d.default||d;
      document.getElementById('root').style.display='none';
      const host=document.createElement('div');document.body.append(host);
      host.style='max-width:390px;margin:auto;background:#142e22;color:white';
      const root=d.createRoot(host);
      const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><path fill="#c4b085" d="m100 20 50 110-50 40-50-40z"/><circle fill="#f0e4ac" cx="100" cy="75" r="25"/></svg>');
      const trophy={id:'motion-test',name:'Trophy motion sample',image_path:'',image_url:image,active:true,created_at:''};
      window.renderTrophy=(form='standard',duplicate=false)=>root.render(r.createElement(ui.TrophyMachinePanel,{
        balance:10000,machine:null,machines:[],busy:false,now:Date.now(),error:'',
        result:{trophy,duplicate,quantity:1,invaluable:form==='invaluable',monochrome:form==='monochrome',
          invaluable_quantity:form==='invaluable'?1:0,monochrome_quantity:form==='monochrome'?1:0,
          coins_remaining:10000,already_applied:false},
        catalogCounts:[],catalogLoading:false,prizePageLoading:false,
        spotlight:null,spotlightEnabled:false,spotlightReady:true,spotlightLoading:false,
        onToggleSpotlight(){},onRoll(){},onFreeRoll(){},onDismiss(){},onLoadPrizePage(){}
      }));
      window.renderTrophy();
    })`);
    await b.wait("document.querySelectorAll('.trophy-result-sparkles i').length===48");
    const delays = await b.evaluate("Array.from(document.querySelectorAll('.trophy-result-sparkles i')).map(i=>getComputedStyle(i).animationDelay)");
    assert.ok(new Set(delays).size > 40, 'independent random sparkle timing');
    const frames = [];
    for (const time of [0,300,700,1400,2300]) {
      await b.evaluate(`document.getAnimations().forEach(a=>{a.pause();a.currentTime=${time}})`);
      frames.push(await b.evaluate("Array.from(document.querySelectorAll('.trophy-result-sparkles i')).map(i=>getComputedStyle(i).opacity)"));
    }
    assert.ok(frames.some(row=>row.some(value=>Number(value)===0)), 'sparkles disappear completely');
    assert.ok(frames.some(row=>row.some(value=>Number(value)>.6)), 'sparkles light up');
    assert.notDeepEqual(frames[0],frames[4], 'visible sparkle set changes');
    const ray = await b.evaluate(`(()=>{
      const rays=document.querySelector('.trophy-result-rays'),stage=rays.parentElement;
      const s=getComputedStyle(rays),bounds=rays.getBoundingClientRect(),circle=stage.querySelector('.trophy-preview-trigger').getBoundingClientRect();
      return {mask:s.maskImage,animation:s.animationName,pointer:s.pointerEvents,
        stageWidth:stage.clientWidth,circleWidth:circle.width,transform:s.transform,
        radius:bounds.width/2};
    })()`);
    assert.ok(ray.mask.includes('closest-side'), 'mask radius uses circular edge rather than corner distance');
    assert.ok(ray.stageWidth > ray.circleWidth+20, 'visible ray annulus surrounds circle');
    assert.ok(ray.animation.includes('trophy-rays'));
    assert.equal(ray.pointer,'none');
    await b.evaluate("document.querySelector('.trophy-result-wrap').scrollIntoView({block:'center'});document.getAnimations().forEach(a=>{a.currentTime=2800})");
    assert.notEqual(await b.evaluate("getComputedStyle(document.querySelector('.trophy-result-rays')).transform"),ray.transform,'rays rotate');
    fs.writeFileSync('/tmp/trophy-result-motion.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    for (const form of ['invaluable','monochrome']) {
      await b.evaluate(`window.renderTrophy('${form}')`);
      await b.wait(`!!document.querySelector('.trophy-result-sparkles.is-${form}')`);
      assert.equal(await b.evaluate("document.querySelectorAll('.trophy-result-sparkles i').length"),48);
    }
    await b.evaluate("document.documentElement.dataset.motionEffects='reduced'");
    assert.ok(await b.evaluate("Array.from(document.querySelectorAll('.trophy-result-rays,.trophy-result-sparkles i')).every(i=>getComputedStyle(i).animationName==='none')"));
    await b.evaluate("window.renderTrophy('standard',true)");
    await b.wait("!!document.querySelector('.trophy-result.is-duplicate')");
    assert.equal(await b.evaluate("document.querySelectorAll('.trophy-result-sparkles').length"),0,'duplicates do not receive new-trophy sparkles');
    console.log('PASS: 48 independent randomized sparkles, disappear/reappear timing, rotating visible ray annulus, all reward colors, reduced motion, and duplicate handling.');
  } finally {
    b?.close();
    await fetch(`http://127.0.0.1:9230/json/close/${target.id}`);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});
