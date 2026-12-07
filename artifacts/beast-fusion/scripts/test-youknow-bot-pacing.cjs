// Real React hook, engine, IndexedDB and wall-clock timers; no accounts or rewards.
const assert = require('node:assert/strict');
const { browserTab } = require('./browser-test-tools.cjs');
const root = require('node:path').resolve(__dirname, '../../..');
const port = Number(process.env.YOUKNOW_PACING_QA_PORT || 9235);
let browser, socket, cmd, context;
async function main() {
  const meta = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  socket = new WebSocket(meta.webSocketDebuggerUrl);
  await new Promise(resolve => { socket.onopen = resolve; });
  let id = 0; const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data), item = pending.get(message.id);
    if (item) { pending.delete(message.id); message.error ? item.reject(Error(message.error.message)) : item.resolve(message.result); }
  };
  cmd = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params }));
  });
  context = (await cmd('Target.createBrowserContext')).browserContextId;
  const target = await cmd('Target.createTarget', { url: 'about:blank', browserContextId: context });
  browser = await browserTab(target.targetId, port);
  await browser.navigate('/login'); await browser.wait('document.readyState==="complete"');
  await browser.evaluate(`(async()=>{
    const reactModule=await import('/node_modules/.vite/deps/react.js'),React=reactModule.default??reactModule;
    const dom=await import('/node_modules/.vite/deps/react-dom_client.js'),{createRoot}=dom.default??dom;
    const {useOfflineYouKnowBot,youKnowBotPauseMs}=await import('/src/components/use-offline-youknow-bot.ts');
     const {startGame,botAction,holdYouKnowMove,playGame}=await import(${JSON.stringify('/@fs' + root + '/lib/game-engines/src/minigames-engine.ts')});
    const store=await import('/src/lib/offline-minigame-store.ts');
    const seats=[0,1,2,3].map(seat=>({seat,is_bot:seat!==0,user_id:null,username:'Seat '+seat,bet:0,ready:true}));
    const animal={name:'Pacing fixture',element:'Air',shared_image_path:null,art_seed:1};
    const card=(id,color,value)=>({...animal,id,color,value,label:value,rank:Number(value)});
    const initial=startGame('youknow',seats,[animal]);
    initial.current_seat=1;initial.active_color='red';initial.step=1;
    initial.discard=[card('top','red','9')];
    initial.deck=[card('drawn','red','3'),card('reserve','blue','4')];
    initial.players.forEach((player,i)=>{player.hand=[card(i+'-a',i===1?'green':'red','5'),card(i+'-b',i===1?'green':'red','6')]});
    const session={id:crypto.randomUUID(),userId:crypto.randomUUID(),game:'youknow',mode:'solo',status:'active',
      payload:{actions:[]},state:initial,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString()};
    const qa=window.botPacingQa={events:[],pauseCases:[youKnowBotPauseMs(undefined,1000,0),youKnowBotPauseMs(undefined,1000,1),youKnowBotPauseMs(new Date(3000).toISOString(),1000,.5)],session};
    const host=document.createElement('div');host.id='bot-pacing-qa';document.body.append(host);
    const render=createRoot(host);
    function Harness(){
      const [state,setState]=React.useState(initial),[paused,setPaused]=React.useState(false),[,tick]=React.useState(0);
      const current=React.useRef(state);current.current=state;
      qa.pause=setPaused;qa.restart=()=>{qa.events=[];session.payload.actions=[];current.current=structuredClone(initial);setState(current.current)};
      const play=React.useCallback(async step=>{
        const before=current.current;if(before.step!==step)throw Error('Stale scheduled turn');
        const move=botAction(before,before.current_seat,()=>100);
         const next=holdYouKnowMove(playGame(before,seats,before.current_seat,move),move.action,true);
        session.state=next;session.payload.actions.push({...move,seat:before.current_seat});
        await store.saveOfflineSession(session);
        qa.events.push({seat:before.current_seat,action:move.action,at:Date.now(),step:next.step});
        current.current=next;setState(next);
      },[]);
      useOfflineYouKnowBot(state,paused,play);
      React.useEffect(()=>{const timer=setInterval(()=>tick(n=>n+1),100);return()=>clearInterval(timer)},[]);
      return React.createElement('p',null,'Turn '+state.current_seat+' / step '+state.step);
    }
    qa.saved=()=>store.listOfflineSessions(session.userId,'youknow');
    qa.unmount=()=>render.unmount();render.render(React.createElement(Harness));
  })()`);
  assert.deepEqual(await browser.evaluate('botPacingQa.pauseCases'), [100, 250, 2175]);
  await browser.sleep(50);
  await browser.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))");
  await browser.sleep(1200);
  assert.equal(await browser.evaluate('botPacingQa.events.length'), 0, 'hidden tabs do not advance bots');
  const resumed = await browser.evaluate("delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));Date.now()");
  await browser.wait('botPacingQa.events.length===1', 1000);
  assert.equal(await browser.evaluate('botPacingQa.events[0].action'), 'draw', 'draw is shown as a separate intermediate move');
  await browser.wait('botPacingQa.events.length===4', 7000);
  const events = await browser.evaluate('botPacingQa.events');
  assert.deepEqual(events.map(e => [e.seat,e.action]), [[1,'draw'],[1,'play'],[2,'play'],[3,'play']]);
  assert(events[0].at-resumed <= 1000, 'the first bot action starts within one second');
  for (let i=1;i<events.length;i++) {
    const gap=events[i].at-events[i-1].at;
    assert(gap >= 1300 && gap < 1900, 'bot actions leave enough time to watch the previous play');
  }
  const saved = await browser.evaluate('(async()=>{const sessions=await botPacingQa.saved();return sessions[0]})()');
  assert.equal(saved.state.current_seat, 0);
  assert.equal(saved.payload.actions.length, 4, 'each individual action is saved for replay');
  await browser.sleep(1200);
  assert.equal(await browser.evaluate('botPacingQa.events.length'), 4, 'human turns remain untimed and never auto-play');
  await browser.evaluate('botPacingQa.pause(true);botPacingQa.restart()');
  await browser.sleep(1200);
  assert.equal(await browser.evaluate('botPacingQa.events.length'), 0, 'busy/paused state cancels scheduled actions');
  await browser.evaluate('botPacingQa.pause(false)');
  await browser.wait('botPacingQa.events.length===1', 1000);
  await browser.evaluate('botPacingQa.unmount()');
  await browser.sleep(1200);
  assert.equal(await browser.evaluate('botPacingQa.events.length'), 1, 'leaving the table cancels subsequent moves');
  console.log('PASS real-timer YouKnow pacing: bot actions leave time to watch each play, separate draw/play, consecutive bots, intermediate IndexedDB saves, untimed human turn, frequent rerenders, hide/resume, busy and unmount cancellation.');
}
main().catch(error=>{console.error(error.stack);process.exitCode=1}).finally(async()=>{
  browser?.close();
  if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});
  socket?.close();
});
