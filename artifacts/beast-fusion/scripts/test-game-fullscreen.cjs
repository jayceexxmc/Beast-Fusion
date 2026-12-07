// Real private Auth and saved games; native fullscreen gesture plus unsupported-browser fallback.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
function solve(givens){
 const board=givens.slice();
 function search(i){
  while(i<81&&board[i])i++;if(i===81)return true;
  const row=Math.floor(i/9),col=i%9;
  for(let n=1;n<=9;n++){
   let legal=true;
   for(let k=0;k<9;k++)if(board[row*9+k]===n||board[k*9+col]===n||board[(Math.floor(row/3)*3+Math.floor(k/3))*9+Math.floor(col/3)*3+k%3]===n)legal=false;
   if(legal){board[i]=n;if(search(i+1))return true;board[i]=0;}
  }
  return false;
 }
 assert(search(0));return board;
}
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,client,b,socket,context,cmd;
 try{
  const email=`fullscreen-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'FullscreenQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
  const api=async(game,action,body)=>{
   const r=await fetch(`http://127.0.0.1:80/api/beast/${game}/${action}`,{method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+login.data.session.access_token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
   const data=await r.json();assert.equal(r.status,200,data.error);return data;
  };
  const starts={};
  for(const game of ['chess','checkers','beastdoku'])starts[game]=await api(game,'start',{difficulty:'easy',...(game==='beastdoku'?{}:{color:game==='chess'?'w':'r'}),request_id:crypto.randomUUID()});
  const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  socket=new WebSocket(version.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
  let seq=0;const pending=new Map();socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data));const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  const tap=async selector=>{
   await b.wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`,30000);
   await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
   const p=await b.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
   await b.cmd('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});
   await b.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  };
  await b.navigate('/minigames/chess');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  fs.mkdirSync(root+'/generated-artifacts/game-fullscreen',{recursive:true});
  let nativeChecks=0;
  for(const game of ['chess','beastdoku','checkers']){
   if(game!=='chess')await b.navigate('/minigames/'+game);
   await b.wait(`!!document.querySelector('[data-testid=button-${game}-fullscreen]')&&document.querySelector('[role=grid]')?.getAttribute('aria-busy')!=='true'`,30000);
   const cell=game==='beastdoku'?starts[game].puzzle.givens.findIndex(n=>!n):null;
   const selected=game==='chess'?'chess-square-e2':game==='checkers'?'checkers-square-42':`beastdoku-cell-${cell}`;
   await tap(`[data-testid=${selected}]`);
   await b.evaluate("window.__stableGameBoard=document.querySelector('[role=grid]');void 0");
   await tap(`[data-testid=button-${game}-fullscreen]`);
   await b.wait(`!!document.querySelector('[data-testid=fullscreen-${game}]')`,10000);
   assert(await b.evaluate(`window.__stableGameBoard===document.querySelector('[data-testid=fullscreen-${game}] [role=grid]')`),'Entering fullscreen must not remount the board');
   await sleep(200);
   if(await b.evaluate('!!document.fullscreenElement')){
    nativeChecks++;
    await b.evaluate('document.exitFullscreen()');
    await b.wait(`!!document.querySelector('[data-testid=button-${game}-fullscreen]')`,10000);
    assert(await b.evaluate("window.__stableGameBoard===document.querySelector('[role=grid]')"));
   }else await tap(`[data-testid=button-${game}-exit-fullscreen]`);
   // Simulate a browser without native fullscreen, keeping the exact same board.
   await b.evaluate("Object.defineProperty(document,'fullscreenEnabled',{value:false,configurable:true});void 0");
   await tap(`[data-testid=button-${game}-fullscreen]`);
   await b.wait(`!!document.querySelector('[data-testid=fullscreen-${game}]')`);
   assert.equal(await b.evaluate('document.fullscreenElement===null'),true);
   const layout=await b.evaluate(`(()=>{const h=document.querySelector('[data-testid=fullscreen-${game}]'),r=h.getBoundingClientRect(),e=h.querySelector('[data-testid=button-${game}-exit-fullscreen]').getBoundingClientRect();return {bounds:r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,exit:e.top>=0&&e.bottom<=innerHeight,overflow:h.scrollWidth>innerWidth+1,locked:document.body.style.overflow==='hidden',same:window.__stableGameBoard===h.querySelector('[role=grid]')}})()`);
   assert(layout.bounds&&layout.exit&&!layout.overflow&&layout.locked&&layout.same,JSON.stringify(layout));
   if(game==='chess')await tap('[data-testid=chess-square-e4]');
   else if(game==='checkers')await tap('[data-testid=checkers-square-33]');
   else await tap(`[data-testid=beastdoku-number-${solve(starts.beastdoku.puzzle.givens)[cell]}]`);
   await sleep(1000);
   const saved=await api(game,'state');
   if(game==='beastdoku'){assert.equal(saved.puzzle.id,starts[game].puzzle.id);assert.equal(saved.puzzle.board[cell],solve(starts.beastdoku.puzzle.givens)[cell])}
   else{assert.equal(saved.game.id,starts[game].game.id);assert.equal(saved.game.version,2);assert.equal(saved.game.position.moves.length,2)}
   if(game==='beastdoku'&&!process.env.MOBILE_LAYOUT_ONLY){
    assert(await b.evaluate("!!document.querySelector('[data-testid=fullscreen-beastdoku] [data-testid=button-beastdoku-complete]')"),'Submit must be available inside fullscreen');
    // Private fixed miss prevents a disposable account from becoming a global first discoverer.
    const miss=await service.from('bf_completion_card_drops').insert({user_id:uid,source:'beastdoku',source_id:saved.puzzle.id,roll:99,status:'miss'});
    if(miss.error)throw miss.error;
    const solution=solve(saved.puzzle.givens);
    for(let i=0;i<81;i++)if(!saved.puzzle.givens[i]&&saved.puzzle.board[i]!==solution[i]){
     await tap(`[data-testid=beastdoku-cell-${i}]`);await tap(`[data-testid=beastdoku-number-${solution[i]}]`);
    }
    await b.evaluate("window.__coinSamples=[];window.__coinObserver=new MutationObserver(()=>{const e=document.querySelector('[data-testid=status-beastdoku-rewards] [data-testid=coin-tally]');if(e)window.__coinSamples.push(Number(e.dataset.value));});window.__coinObserver.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-value']});void 0");
    await tap('[data-testid=button-beastdoku-complete]');
    await b.wait("!!document.querySelector('[data-testid=fullscreen-beastdoku] [data-testid=status-beastdoku-rewards]')",30000);
    const finished=await api(game,'state');assert(finished.puzzle.completed_at);assert.equal(finished.puzzle.receipt.account_xp,50);assert.equal(finished.puzzle.receipt.coins,25);
    await b.wait("document.querySelector('[data-testid=status-beastdoku-rewards] [data-testid=coin-tally]')?.dataset.animating==='false'");
    const samples=await b.evaluate("window.__coinObserver.disconnect();window.__coinSamples");
    assert.equal(samples[0],0);assert(samples.some(n=>n>0&&n<25));assert.equal(samples.at(-1),25);assert(samples.every((n,i)=>i===0||n>=samples[i-1]));
    assert.equal(await b.evaluate("document.querySelector('[data-testid=status-beastdoku-rewards] [data-testid=coin-tally]').getAttribute('aria-label')"),'+25');
    console.log('PASS live fullscreen Beastdoku payout rolls from 0 to exactly 25 without changing its server receipt.');
   }
   fs.writeFileSync(root+`/generated-artifacts/game-fullscreen/${game}-mobile.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
   await b.cmd('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true});
   await sleep(150);
   assert.equal(await b.evaluate(`document.querySelector('[data-testid=fullscreen-${game}]').scrollWidth>innerWidth+1`),false);
   await tap(`[data-testid=button-${game}-exit-fullscreen]`);
   await b.wait(`!!document.querySelector('[data-testid=button-${game}-fullscreen]')`);
   assert.equal(await b.evaluate("document.body.style.overflow==='hidden'"),false);
   assert(await b.evaluate("window.__stableGameBoard===document.querySelector('[role=grid]')"));
   await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   await b.evaluate('delete document.fullscreenEnabled');
   await b.evaluate('window.__oldFullscreenDocument=1');await b.cmd('Page.reload');
   await b.wait(`window.__oldFullscreenDocument!==1&&!!document.querySelector('[data-testid=button-${game}-fullscreen]')`,30000);
   assert.equal(await b.evaluate("!!document.querySelector('.gsf-expanded')"),false);
   const restored=await api(game,'state');assert.equal(game==='beastdoku'?restored.puzzle.id:restored.game.id,game==='beastdoku'?saved.puzzle.id:saved.game.id);
  }
  console.log(`PASS all three mobile fullscreen boards; ${nativeChecks}/3 native API enter/browser-exit checks; unsupported-browser fallback; stable DOM/selection; legal moves and Sudoku input saved; ${process.env.MOBILE_LAYOUT_ONLY?'layout-only checks':'fullscreen Sudoku submission and receipt'}; portrait/landscape bounds; exit, scroll restoration and refresh persistence. No catalog cards granted.`);
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  await client?.auth.signOut();if(uid){const r=await service.auth.admin.deleteUser(uid);if(r.error)throw r.error;}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
