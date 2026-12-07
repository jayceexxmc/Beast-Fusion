// Runs the real queue hook against isolated RPC fixtures and a controlled clock.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'raid-tap-sync-')),port=9255;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${dir}`,'about:blank'],{stdio:'ignore'});
 let browser,clock=Date.now(),tokens=100,tokenAt=clock,total=0,hourly=false,hold=false,held=null;
 const calls=[],receipts=new Map();
 async function fulfill(requestId,value,status=200){
  await browser.cmd('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},{name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],body:Buffer.from(JSON.stringify(value)).toString('base64')});
 }
 const view=()=>browser.evaluate('window.raidQA.view');
 const step=async(ms=0)=>{clock+=ms;await browser.evaluate(`window.raidQaClock=${clock};window.raidQaTick();true`);};
 try{
  for(let n=0;n<60;n++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  browser.route(async req=>{
   if(req.request.method==='OPTIONS')return fulfill(req.requestId,null);
   if(!req.request.url.endsWith('/rpc/bf_room_raid_tap'))return fulfill(req.requestId,{message:'Unexpected isolated RPC'},400);
   const p=JSON.parse(req.request.postData);calls.push(p);
   const identity=p.p_room+':'+p.p_request;
   if(receipts.has(identity))return fulfill(req.requestId,receipts.get(identity));
   if(hourly)return fulfill(req.requestId,{message:'The 28,800-tap hourly limit is reached'},400);
   if(calls.length===3){tokens=0;tokenAt=clock;} // Another device has just used the allowance.
   tokens=Math.min(100,tokens+(clock-tokenAt)*8/1000);tokenAt=clock;
   if(tokens<p.p_count)return fulfill(req.requestId,{message:'Taps are syncing too quickly. Wait a few seconds and retry the same batch'},400);
   tokens-=p.p_count;total+=p.p_count;
   const result={accepted:p.p_count,pending_taps:total,server_time:new Date(clock).toISOString()};receipts.set(identity,result);
   if(hold){hold=false;held={requestId:req.requestId,result};return;}
   if(calls.length===1)return fulfill(req.requestId,{message:'QA response lost after commit'},503);
   return fulfill(req.requestId,result);
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*'},{urlPattern:'*/auth/v1/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [r,d,h]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/lib/use-raid-tap-queue.ts')]);
   const R=r.default||r,D=d.default||d;window.raidQaClock=${clock};Date.now=()=>window.raidQaClock;window.raidAckCount=0;
   const original=window.setInterval.bind(window);window.setInterval=(fn,ms,...args)=>{if(ms===700){window.raidQaTick=fn;return 900001;}return original(fn,ms,...args);};
   const clear=window.clearInterval.bind(window);window.clearInterval=id=>{if(id!==900001)clear(id);};
   function Harness(){
    const [room,setRoom]=R.useState('f2180000-0000-4000-8000-000000000001');
    const q=h.useRaidTapQueue(room,()=>window.raidAckCount++);window.raidQaRoom=setRoom;
    window.raidQA={add:q.add,retry:q.retry,clear:q.clear,view:{pending:q.pending,inflight:q.inflight,accepted:q.accepted,error:q.error,rateLimited:q.rateLimited,retryAt:q.retryAt}};
    return R.createElement('pre',null,JSON.stringify(window.raidQA.view));
   }
   document.getElementById('root').style.display='none';const host=document.createElement('main');document.body.appendChild(host);
   D.createRoot(host).render(R.createElement(Harness));
  })()`);
  await browser.wait("typeof window.raidQaTick==='function'&&!!window.raidQA");
  await browser.evaluate('window.raidQA.add(300);true');await step();
  await browser.wait('!!window.raidQA.view.error');
  assert.equal((await view()).inflight,100);
  await step(6000);await browser.wait('window.raidQA.view.accepted===100');
  assert.equal(calls[0].p_request,calls[1].p_request);assert.equal(total,100);
  await step(700);await browser.evaluate('window.raidQA.retry();true');await sleep(80);assert.equal(calls.length,2,'Manual retry bypassed normal pacing');
  await step(11900);await browser.wait('window.raidQA.view.rateLimited');
  assert.equal(calls.length,3);assert.equal((await view()).inflight,100);
  await browser.evaluate('window.raidQA.add(50);window.raidQA.retry();true');await step(5000);await sleep(80);assert.equal(calls.length,3,'Rate-limit cooldown was bypassed');
  await step(7600);await browser.wait('window.raidQA.view.accepted===200');
  assert.equal(calls[2].p_request,calls[3].p_request);assert.equal(calls[2].p_count,calls[3].p_count);
  await step(12600);await browser.wait('window.raidQA.view.accepted===300');
  await step(12600);await browser.wait('window.raidQA.view.accepted===350');
  assert.equal(total,350);assert.equal((await view()).pending,0);assert.equal((await view()).inflight,0);
  hourly=true;await browser.evaluate('window.raidQA.add(1);true');await step(6500);await browser.wait('window.raidQA.view.rateLimited');
  const hourlyCalls=calls.length;await step(5000);await browser.evaluate('window.raidQA.retry();true');await sleep(80);assert.equal(calls.length,hourlyCalls);
  hourly=false;await step((await view()).retryAt-clock+1);await browser.wait('window.raidQA.view.accepted===351');
  // Room/account reset must ignore a late acknowledgement from the old queue.
  await browser.evaluate('window.raidQA.clear();window.raidQA.add(20);true');hold=true;await step();
  for(let n=0;n<30&&!held;n++)await sleep(20);assert(held);
  const acks=await browser.evaluate('window.raidAckCount');
  await browser.evaluate("window.raidQaRoom('f2180000-0000-4000-8000-000000000002');true");
  await browser.wait('window.raidQA.view.pending===0&&window.raidQA.view.inflight===0&&window.raidQA.view.accepted===0');
  await fulfill(held.requestId,held.result);await sleep(100);
  assert.equal((await view()).accepted,0);assert.equal(await browser.evaluate('window.raidAckCount'),acks);
  console.log('PASS: actual hook paces sends, recovers committed/lost responses and rate errors using unchanged identities, drains queued taps once, respects hourly waits and isolates late room acknowledgements.');
 }finally{
  browser?.close();const stopped=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await Promise.race([stopped,sleep(1500)]);
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
