// Real renderer and fullscreen/orientation controls, with trusted touch gestures.
// Isolated fixture: no authentication bypass, gameplay calls or reward mutations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab, sleep } = require('./browser-test-tools.cjs');
const port = Number(process.env.BROWSER_PORT || 9235);
let target, b;
async function swipe(rotated, forward = true) {
  const p = await b.evaluate(`(()=>{
    const r=document.querySelector('.ykat-hand').getBoundingClientRect();
    const rotated=${rotated},distance=Math.min(210,(rotated?r.height:r.width)-50);
    return {x:rotated?r.x+r.width/2:r.right-25,y:rotated?r.bottom-25:r.y+r.height/2,distance};
  })()`);
  if (!forward) { if (rotated) p.y -= p.distance; else p.x -= p.distance; }
  await b.cmd('Input.dispatchTouchEvent', { type:'touchStart',touchPoints:[{x:p.x,y:p.y}] });
  for (let i=1;i<=12;i++) {
    const delta=p.distance*i/12*(forward?-1:1);
    await b.cmd('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:p.x+(rotated?0:delta),y:p.y+(rotated?delta:0)}]});
    await sleep(20);
  }
  await b.cmd('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  await sleep(400);
}
async function main() {
  target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();
  b=await browserTab(target.id,port);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.cmd('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await b.navigate('/login');await b.wait("!!document.querySelector('#root')");
  await b.evaluate(`(async()=>{
    const rm=await import('/node_modules/.vite/deps/react.js'),React=rm.default??rm;
    const dm=await import('/node_modules/.vite/deps/react-dom_client.js'),createRoot=dm.createRoot??dm.default.createRoot;
    const {YouKnowAvatarTable}=await import('/src/components/youknow-avatar-table.tsx');
    const {MiniCardView}=await import('/src/pages/minigames.tsx');
    const {GameFullscreen}=await import('/src/components/game-fullscreen.tsx');
    const {YouKnowOrientationToggle}=await import('/src/components/youknow-orientation.tsx');
    const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
    const card=id=>({id,name:'QA Otter',element:'Water',color:'red',value:'5',label:'5',image_path:null,shared_image_path:null});
    const hand=Array.from({length:36},(_,i)=>card('hand-'+i));
    const seats=Array.from({length:4},(_,seat)=>({seat,username:'Player '+seat,is_bot:seat!==0,ready:true,level:1}));
    const state={game:'youknow',step:0,current_seat:0,direction:1,deck_count:60,active_color:'red',
      deadline:null,self_hand:hand,discard:[card('top')],players:seats.map(s=>({...s,name:s.username,count:s.seat?7:hand.length}))};
    window.handQa={taps:0};
    root.render(React.createElement(GameFullscreen,{
      game:'youknow',title:'YouKnow table',scope:'ykat-focus',autoExpandOnMobile:true,
      expandedExtra:host=>React.createElement(YouKnowOrientationToggle,{host,initialMode:'landscape'})
    },React.createElement(YouKnowAvatarTable,{
      s:{room:{id:'scroll-fixture',game:'youknow',mode:'solo',capacity:4,status:'active'},seats,self_seat:0,state},
      CardView:MiniCardView,top:state.discard[0],activeColor:'red',hand,ownTurn:true,drawnMode:false,locked:false,
      busy:false,spectator:false,finished:false,handState:'own',badge:'Your turn',badgeSub:'Scroll test',
      pausing:false,callOne:false,isOk:()=>true,onToggleCall:()=>{},onDraw:()=>{},onPass:()=>{},
      onTap:()=>window.handQa.taps++
    })));
    handQa.dispose=()=>{root.unmount();host.remove()};
  })()`);
  await b.wait("!!document.querySelector('.gsf-expanded[data-yk-orient=landscape] .ykat-hand')");
  for (const mode of ['rotated','natural','auto']) {
    if(mode==='natural') await b.cmd('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true});
    if(mode==='auto') await b.click('[data-testid=button-youknow-orientation-auto]');
    await sleep(150);
    await b.evaluate("document.querySelector('.ykat-hand').scrollLeft=0");
    await sleep(200);
    const before=await b.evaluate("document.querySelector('.ykat-hand').scrollLeft");
    await swipe(mode==='rotated');
    const after=await b.evaluate("document.querySelector('.ykat-hand').scrollLeft");
    console.log(JSON.stringify({mode,before,after}));
    assert(after>before+20,mode+': a touch swipe must scroll a large hand');
    assert.equal(await b.evaluate('handQa.taps'),0,'Scrolling must not play a card');
    await swipe(mode==='rotated',false);
    assert((await b.evaluate("document.querySelector('.ykat-hand').scrollLeft"))<after,mode+': reverse swipe must work');
    for(let i=0;i<20;i++){
      if(await b.evaluate("(()=>{const h=document.querySelector('.ykat-hand');return h.scrollLeft>=h.scrollWidth-h.clientWidth-3})()"))break;
      await swipe(mode==='rotated');
    }
    assert(await b.evaluate("(()=>{const h=document.querySelector('.ykat-hand');return h.scrollLeft>=h.scrollWidth-h.clientWidth-3})()"),mode+': every card must be reachable');
    assert.equal(await b.evaluate('handQa.taps'),0,'Reaching the last card must not play a card');
    const point=await b.evaluate(`(()=>{
      const r=document.querySelector('[data-testid=card-mini-hand-35]').getBoundingClientRect();
      const h=document.querySelector('.ykat-hand').getBoundingClientRect();
      if(${mode==='rotated'} ? r.top<h.top-1||r.bottom>h.bottom+1 : r.left<h.left-1||r.right>h.right+1)
        throw Error('Last card is clipped');
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await b.cmd('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await b.cmd('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await sleep(100);
    assert.equal(await b.evaluate('handQa.taps'),1,mode+': a normal tap after scrolling still plays the last card');
    await b.evaluate('handQa.taps=0');
    if(mode!=='auto'){
      fs.mkdirSync('generated-artifacts/youknow-hand-scroll',{recursive:true});
      const image=await b.cmd('Page.captureScreenshot',{format:'jpeg',quality:80});
      fs.writeFileSync(`generated-artifacts/youknow-hand-scroll/${mode}.jpg`,Buffer.from(image.data,'base64'));
    }
  }
  console.log('PASS: swipes in both directions, every card reachable, no accidental plays and a working last-card tap in rotated Landscape, natural landscape and Auto.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1}).finally(async()=>{
  if(b){try{await b.evaluate('window.handQa?.dispose()')}catch{}b.close()}
  if(target)await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
});
