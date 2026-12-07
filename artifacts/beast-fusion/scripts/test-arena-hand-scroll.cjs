// Real Arena hand/card components and trusted touch/range input; no game or account writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);
let target, b;
async function key(name, code) {
  await b.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: code });
  await b.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: code });
}
async function home() {
  await b.evaluate("document.querySelector('[data-testid=slider-arena-hand]').focus()");
  await key('Home', 36);
  await b.wait("document.querySelector('.bt-hand').scrollLeft<2");
}
async function swipe() {
  const p = await b.evaluate(`(()=>{
    const r=document.querySelector('.bt-hand').getBoundingClientRect();
    return {x:r.right-25,y:r.y+Math.min(80,r.height/2),distance:Math.min(220,r.width-50)};
  })()`);
  await b.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  for (let i = 1; i <= 12; i++) {
    await b.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x - p.distance * i / 12, y: p.y }] });
    await sleep(20);
  }
  await b.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function main() {
  target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  b = await browserTab(target.id, port);
  await b.cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await b.navigate('/login'); await b.wait('document.readyState==="complete"');
  await b.evaluate(`(async()=>{
    const rm=await import('/node_modules/.vite/deps/react.js'),React=rm.default??rm;
    const dm=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dm.default??dm;
    const {ArenaHand}=await import('/src/components/arena-hand.tsx');
    const {ArenaCard}=await import('/src/pages/online.tsx');
    const {CardPointEstimate}=await import('/src/components/battle-points.tsx');
    const {requireDb}=await import('/src/lib/beast-db.ts');
    const fixtures=[[1024,1024,'#638a61'],[500,1200,'#c4a375'],[1400,500,'#68adc5']].map(([w,h,color])=>
      'data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="'+color+'"/><circle cx="50%" cy="50%" r="150" fill="#e8d7ad"/><path d="M0 0 L'+w+' '+h+' M0 '+h+' L'+w+' 0" stroke="#294337" stroke-width="15"/></svg>'));
    requireDb().storage.from=()=>({createSignedUrl:async path=>({data:{signedUrl:fixtures[Number(path.split('-').at(-1))]},error:null})});
    const host=document.createElement('main');document.body.replaceChildren(host);
    const root=createRoot(host),qa=window.arenaHandQa={taps:0};
    qa.render=(count,reveal=false)=>root.render(React.createElement('div',{className:'page-wrap bt-arena',style:{height:'auto',minHeight:0,margin:0,padding:16,width:'100%'}},
      React.createElement('div',{className:'bt-stage'},React.createElement(reveal?'div':ArenaHand,reveal?{className:'bt-hand reveal n'+count}:null,
        Array.from({length:count},(_,i)=>React.createElement(ArenaCard,{
          key:i,card:{id:'qa-'+i,name:i%3===1?'Tawny Owl':i%3===2?'A long animal name that wraps onto two lines':'Animal '+(i+1),
            element:'Water',secondary_element:i%3===2?'Air':null,tertiary_element:i%3===2?'Earth':null,
            rarity:'common',power:3,image_path:'arena-aspect-'+i%3,shared_image_path:null,crop_x:25,crop_y:70},
          onClick:()=>qa.taps++,testId:'qa-card-'+i,
          footer:React.createElement(CardPointEstimate,{preview:{guaranteed:2,conditional:1,text:'2 guaranteed points, plus conditional Power'}})
        }))))));
    qa.render(12);
  })()`);
  fs.mkdirSync('generated-artifacts/arena-hand-scroll', { recursive: true });
  for (const [width, height] of [[390,844],[844,390],[1440,900]]) {
    await b.cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 1000 });
    await b.wait("!!document.querySelector('[data-testid=slider-arena-hand]')&&!document.querySelector('[data-testid=slider-arena-hand]').disabled");
    await verifyArtwork();
    await home();
    await b.evaluate("document.querySelector('[data-testid=slider-arena-hand]').blur()");
    await swipe();
    await b.wait("document.querySelector('.bt-hand').scrollLeft>10 && Number(document.querySelector('[data-testid=slider-arena-hand]').value)>0");
    await home();
    const p = await b.evaluate(`(()=>{
      const r=document.querySelector('[data-testid=slider-arena-hand]').getBoundingClientRect(),h=document.querySelector('.bt-hand');
      return {start:r.left+r.width*Math.max(.07,h.clientWidth/h.scrollWidth)/2,y:r.y+r.height/2,end:r.right-2};
    })()`);
    await b.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: p.start, y: p.y });
    for (let i = 1; i <= 10; i++) await b.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: p.start + (p.end-p.start)*i/10, y: p.y });
    await b.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', x: p.end, y: p.y });
    await b.wait("Number(document.querySelector('[data-testid=slider-arena-hand]').value)>=995");
    assert(await b.evaluate(`(()=>{
      const hand=document.querySelector('.bt-hand'),last=hand.lastElementChild.getBoundingClientRect(),r=hand.getBoundingClientRect();
      return last.left>=r.left-1 && last.right<=r.right+2;
    })()`), 'Dragging the meter must reach the last card');
    await key('Home', 36);
    await b.wait("document.querySelector('.bt-hand').scrollLeft<2");
    await key('End', 35);
    await b.wait("Number(document.querySelector('[data-testid=slider-arena-hand]').value)>=995");
    await home();
    await sleep(1400); // Native mobile scrollbars would ordinarily have faded away.
    assert(await b.evaluate(`(()=>{
      const meter=document.querySelector('[data-testid=arena-hand-meter]'),s=getComputedStyle(meter),input=meter.querySelector('input'),r=input.getBoundingClientRect();
      return s.display!=='none' && s.visibility==='visible' && Number(s.opacity)===1 && r.height>=32
        && getComputedStyle(input).opacity==='1' && document.documentElement.scrollWidth<=innerWidth+1;
    })()`), 'The meter remains visible after idle, without page overflow');
    assert.equal(await b.evaluate('arenaHandQa.taps'), 0, 'Swiping and using the meter must not select/play cards');
    const shot = await b.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    fs.writeFileSync(`generated-artifacts/arena-hand-scroll/hand-${width}.jpg`, Buffer.from(shot.data, 'base64'));
  }
  await b.evaluate('arenaHandQa.render(5)');
  await b.wait("document.querySelector('[data-testid=slider-arena-hand]').disabled");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=arena-hand-meter]').textContent.includes('full hand is visible')"), true);
  await b.cmd('Emulation.setDeviceMetricsOverride', { width:390,height:844,deviceScaleFactor:1,mobile:true });
  await b.wait("!document.querySelector('[data-testid=slider-arena-hand]').disabled");
  await home(); await key('End', 35);
  await b.wait("Number(document.querySelector('[data-testid=slider-arena-hand]').value)>=995");
  await b.evaluate('arenaHandQa.render(2)');
  await b.wait("document.querySelector('[data-testid=slider-arena-hand]').disabled && Number(document.querySelector('[data-testid=slider-arena-hand]').value)===0");
  await b.evaluate("document.querySelector('[data-testid=qa-card-0]').click()");
  assert.equal(await b.evaluate('arenaHandQa.taps'), 1, 'Normal card clicks remain available');
  for(const [width,height] of [[390,844],[844,390],[1440,900]]) {
    await b.cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1000});
    for(const count of [2,4]) {
      await b.evaluate('arenaHandQa.render('+count+',true)');
      await b.wait("document.querySelectorAll('.bt-hand.reveal .bt-card').length==="+count);
      await verifyArtwork();
    }
  }
  console.log('PASS phone, landscape and desktop: trusted horizontal swipes update meter, real meter drags reach last card, Home/End keys work, meter stays visible while idle and when all cards fit, resize/hand shrink stay synchronized, no accidental card plays.');
  console.log('PASS square, portrait and panoramic artwork: equal card widths/heights, square edge-to-edge art frames, saved crop positions respected, two-line names and three elements, both hand and two-/four-player reveals at phone, landscape and desktop sizes.');
}
async function verifyArtwork() {
  await b.wait("document.querySelectorAll('.bt-card img').length===document.querySelectorAll('.bt-card').length && [...document.querySelectorAll('.bt-card img')].every(i=>i.complete&&i.naturalWidth>0)");
  assert(await b.evaluate(`(()=>{
    const cards=[...document.querySelectorAll('.bt-card')],rects=cards.map(c=>c.getBoundingClientRect());
    return rects.every(r=>Math.abs(r.width-rects[0].width)<=1 && Math.abs(r.height-rects[0].height)<=1)
      && cards.every(c=>{const frame=c.querySelector('.bt-card-art').getBoundingClientRect(),img=c.querySelector('img'),r=img.getBoundingClientRect(),s=getComputedStyle(img);
        return Math.abs(frame.width-frame.height)<=1 && Math.abs(frame.width-r.width)<=1 && Math.abs(frame.height-r.height)<=1
          && Math.abs(frame.x-r.x)<=1 && Math.abs(frame.y-r.y)<=1 && s.objectFit==='cover' && s.objectPosition==='25% 70%';});
  })()`), 'Different source image proportions must not stretch cards or art frames, or discard saved crop position');
}
main().catch(async error=>{
  console.error(error);
  if(b){
    console.log(await b.evaluate(`(()=>{const h=document.querySelector('.bt-hand'),r=h?.getBoundingClientRect();return {
      viewport:[innerWidth,innerHeight],hand:r?.toJSON(),stage:h?.closest('.bt-stage')?.getBoundingClientRect().toJSON(),
      scroll:h&&[h.scrollLeft,h.clientWidth,h.scrollWidth],hit:r&&document.elementFromPoint(r.right-25,r.top+80)?.outerHTML.slice(0,250)
    }})()`));
    const shot=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:80});
    fs.writeFileSync('generated-artifacts/arena-hand-scroll/failure.jpg',Buffer.from(shot.data,'base64'));
  }
  process.exitCode=1;
}).finally(async()=>{
  b?.close();
  if(target)await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(()=>{});
});
