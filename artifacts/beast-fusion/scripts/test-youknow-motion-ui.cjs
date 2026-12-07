// Focused renderer regression: real table/card components, isolated state
// updates, no auth bypass and no game/database mutations.
const fs = require('node:fs'), assert = require('node:assert/strict');
const { browserTab, sleep } = require('./browser-test-tools.cjs');

async function main() {
  const port = Number(process.env.BROWSER_PORT || 9231);
  const meta = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const socket = new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let seq = 0, context, b;
  const pending = new Map();
  socket.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } }
  };
  const command = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
  });
  try {
    context = (await command('Target.createBrowserContext')).browserContextId;
    b = await browserTab((await command('Target.createTarget', { url: 'about:blank', browserContextId: context })).targetId, port);
    await b.navigate('/');
    await b.wait("!!document.querySelector('#root')");
    await b.cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await b.evaluate(`(async()=>{
      const reactModule = await import('/node_modules/.vite/deps/react.js'); const React = reactModule.default ?? reactModule;
      const domModule = await import('/node_modules/.vite/deps/react-dom_client.js'); const createRoot = domModule.createRoot ?? domModule.default.createRoot;
      const { YouKnowAvatarTable } = await import('/src/components/youknow-avatar-table.tsx');
      const { MiniCardView } = await import('/src/pages/minigames.tsx');
      const host = document.createElement('div'); host.id = 'youknow-motion-qa-host';
      host.style.cssText = 'position:fixed;inset:0;z-index:10000;overflow:auto;padding:20px;background:#173e31;color:white;--brass:42 70% 58%;--felt:162 38% 22%;--felt-2:158 30% 30%';
      document.body.append(host);
      const root = createRoot(host);
      const card = (id, color='red') => ({ id, name:'QA Otter', element:'Water', color, value:'5', label:'5', image_path:null, shared_image_path:null });
      const names = ['You','Otis Otterson','Paige Turner','Cole Slaw'];
      const state = { game:'youknow', step:0, current_seat:0, direction:1, deck_count:50,
        active_color:'red', deadline:new Date(Date.now()+60000).toISOString(),
        self_hand:[card('own-a'),card('own-b'),card('own-c')], discard:[card('top')],
        players:names.map((name,seat)=>({seat,name,is_bot:seat!==0,count:3})) };
      const room = { id:'renderer-motion-fixture', game:'youknow', mode:'solo', capacity:4, status:'active' };
      const seats = names.map((username,seat)=>({ seat,username,is_bot:seat!==0,user_id:seat===0?'qa-human':null,ready:true,level:1 }));
      const render = () => root.render(React.createElement(YouKnowAvatarTable,{
        s:{room,seats,self_seat:0,state:structuredClone(state)}, CardView:MiniCardView,
        top:state.discard.at(-1), activeColor:'red', hand:[...state.self_hand],
        ownTurn:state.current_seat===0, drawnMode:false, locked:false, busy:false, spectator:false, finished:false,
        handState:'own', badge:'Your turn', badgeSub:'Renderer test', pausing:false, callOne:false,
        isOk:()=>true,onToggleCall:()=>{},onDraw:()=>{},onPass:()=>{},onTap:()=>{}
      }));
      window.ykMotionQa = {
        play(seat) {
          state.step++; const c = seat===0 ? state.self_hand.shift() : card('opponent-'+state.step,'blue');
          state.players[seat].count--; state.players[seat].last_played={card:c,color:c.color,step:state.step};
          state.discard.push(c); state.current_seat=(seat+1)%4; render();
        },
        draw(seat, count=1) {
          state.step++; state.players[seat].count+=count; state.deck_count-=count;
          if(seat===0) for(let i=0;i<count;i++) state.self_hand.push(card('drawn-'+state.step+'-'+i));
          state.current_seat=seat; render();
        },
        dispose(){root.unmount();host.remove();delete window.ykMotionQa;}
      };
      render();
    })()`);
    await b.wait("!!document.querySelector('[data-testid=yk-avatar-table]')");
    assert.equal(await b.evaluate("document.querySelectorAll('.ykat-moving-card').length"), 0, 'Mount must not replay old moves');

    async function checkMovement(kind, seat) {
      const selector = `[data-testid=fx-yk-${kind}-${seat}]`;
      const started=Date.now();
      while(Date.now()-started<3000&&!await b.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) await sleep(20);
      assert(await b.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`),`Missing card flight: ${selector}`);
       const info = await b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),s=getComputedStyle(e),r=e.getBoundingClientRect(),d=s.animationDuration;return {x:r.x,y:r.y,animation:s.animationName,label:e.querySelector('.ykat-motion-label').textContent,width:getComputedStyle(e.querySelector('.mg-card')).width,durationMs:parseFloat(d)*(d.endsWith('ms')?1:1000)}})()`);
      assert.equal(info.animation, 'ykatCardFlight');
      assert.equal(info.label, kind === 'play' ? 'PLAYED' : 'DRAWN');
      assert.equal(info.width, '72px', 'Mobile moving card must be visibly larger than the old 64px cue');
       assert.equal(info.durationMs, seat === 0 ? 350 : 1100, 'Bot card flights are deliberately slower than human plays');
       await sleep(seat === 0 ? 120 : 450);
      const point = await b.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x,y:r.y}})()`);
      assert.ok(Math.hypot(point.x-info.x, point.y-info.y)>20, 'Card visibly travels between its source and destination');
      assert.ok(await b.evaluate(`Array.from(document.querySelectorAll('.ykat-flight-trail.is-${kind}')).some(e=>parseFloat(getComputedStyle(e).opacity)>.1)`), 'Directional trail must be visible');
      if(kind==='draw') assert.equal(await b.evaluate(`document.querySelector(${JSON.stringify(selector)}+' .mg-card').classList.contains('back')`),true,'Drawn cards remain private in flight');
      if(kind==='play'&&seat===0) fs.writeFileSync('/tmp/youknow-card-flight-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
      await sleep(1300);
      assert.equal(await b.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`),0,'Finished movement removes overlay');
    }
    await b.evaluate("window.ykMotionQa.play(0)");
    await checkMovement('play',0);
    await b.evaluate("window.ykMotionQa.play(1)");
    await checkMovement('play',1);
    await b.evaluate("window.ykMotionQa.draw(0)");
    await checkMovement('draw',0);
    await b.evaluate("window.ykMotionQa.draw(1,2)");
    await b.wait("document.querySelectorAll('[data-testid=fx-yk-draw-1]').length===2");
    await checkMovement('draw',1);

    await b.evaluate("document.documentElement.dataset.motionEffects='reduced';window.dispatchEvent(new Event('beast-motion-preference-change'));window.ykMotionQa.play(2)");
    await b.wait("!!document.querySelector('[data-testid=fx-yk-play-2]')");
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('.ykat-motion-layer')).display"),'block');
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=fx-yk-play-2]')).animationName"),'none');
    assert.equal(await b.evaluate("document.querySelector('[data-testid=fx-yk-play-2] .ykat-motion-label').textContent"),'PLAYED');
    await sleep(1700);
    await b.evaluate("document.documentElement.dataset.motionEffects='full';window.dispatchEvent(new Event('beast-motion-preference-change'))");
    await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await b.evaluate("window.ykMotionQa.draw(3)");
    await b.wait("!!document.querySelector('[data-testid=fx-yk-draw-3]')");
    assert.equal(await b.evaluate("getComputedStyle(document.querySelector('[data-testid=fx-yk-draw-3] .mg-card')).width"),'82px');
    assert.equal(await b.evaluate("document.querySelectorAll('.ykat-flight-trail.is-draw').length"),1);
    console.log('PASS: real YouKnow table/card renderers show human and bot plays, own and opponent draws, staggered multiple draws, visible card travel/trails/labels, private card backs, cleanup, desktop sizing and reduced-motion cues.');
  } finally {
    if(b) { try { await b.evaluate("window.ykMotionQa?.dispose()"); } catch {} b.close(); }
    if(context) await command('Target.disposeBrowserContext',{browserContextId:context});
    socket.close();
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
