// Exercises the real button/client in an isolated signed-out browser. All RPCs
// are intercepted; no player accounts or matches are created.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'arena-replay-ui-'));
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=9228',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
 let browser,current,requests=[];
 try{
  let ready=false;
  for(let n=0;n<60;n++){try{ready=(await fetch('http://127.0.0.1:9228/json/version')).ok;}catch{}if(ready)break;await sleep(250);}
  assert(ready,'Chromium not ready');
  const target=await(await fetch('http://127.0.0.1:9228/json/new?about:blank',{method:'PUT'})).json();
  browser=await browserTab(target.id);
  browser.route(async req=>{
   let status=200,value=null;
   if(req.request.method!=='OPTIONS'){
    const name=new URL(req.request.url).pathname.split('/').pop(),body=JSON.parse(req.request.postData||'{}');
    requests.push({name,body});
    const error=message=>{status=400;return{code:'P0001',message,details:null,hint:null};};
    if(!current)value=error('Unexpected fixture request');
    else if(name==='bf_arena_replay_settings')value=current.error?error('The original deck was changed or removed. Choose a deck from Arena setup'):current.settings;
    else if(name==='bf_solo_recover')value={active:current.active?{id:crypto.randomUUID()}:null,completed:null,idle_seconds:0};
    else if(name==='start_match'||name==='bf_ranked_start')value={id:current.newId};
    else if(name==='bf_solo_offline_prepare')value=current.prepareError?error('Preparation unavailable'):{
     session_id:current.sessionId,expires_at:new Date(Date.now()+3600000).toISOString(),
     match:{id:current.newId,owner_id:current.uid,mode:current.settings.mode,difficulty:current.settings.difficulty,
      ranked:current.settings.ranked,status:'active',outcome:null,scores:[0,0],turn_log:[],deck_snapshot:{participants:[]},schedule:[]}};
    else if(name==='bf_online_action')value={server_time:new Date().toISOString(),worker_last_seen:null,
     room:{...current.settings,id:current.newId,status:'waiting'},seats:[],self:{seat:0,hand:[],submitted:false,bot_controlled:false},match:null,events:[],reward:null};
    else value=error('Unexpected RPC '+name);
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,
    responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},
     {name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],
    body:Buffer.from(JSON.stringify(value)).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/rpc/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [r,d,c]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/arena-play-again.tsx')]);
   const R=r.default||r,D=d.default||d;
   document.getElementById('root').style.display='none';
   const host=document.createElement('main');host.className='page-wrap';document.body.appendChild(host);
   window.renderReplay=props=>{window.replayRoot?.unmount();window.warnings=[];window.replayRoot=D.createRoot(host);
    window.replayRoot.render(R.createElement(c.ArenaPlayAgain,{...props,notify:message=>window.warnings.push(message)}));};
  })()`);
  const cases=[
   ...['1v1','2v2','battle-royale'].flatMap(mode=>[false,true].map(ranked=>({mode,ranked}))),
   ...['private','public','quick'].map(kind=>({kind,mode:'2v2',ranked:true})),
   {mode:'1v1',ranked:false,error:true},{mode:'1v1',ranked:true,active:true},{mode:'1v1',ranked:false,prepareError:true},
  ];
  for(const entry of cases){
   current={...entry,uid:crypto.randomUUID(),sourceId:crypto.randomUUID(),newId:crypto.randomUUID(),sessionId:crypto.randomUUID(),
    settings:{mode:entry.mode,difficulty:'normal',ranked:entry.ranked,deck_id:crypto.randomUUID(),
     ...(entry.kind?{kind:entry.kind,auto_fill:true,wait_seconds:35,turn_seconds:50,grace_seconds:70}:{})}};
   requests=[];
   const source=entry.kind?{roomId:current.sourceId}:{matchId:current.sourceId};
   await browser.evaluate(`history.pushState({},'','/results?match=${current.sourceId}');window.renderReplay(${JSON.stringify({userId:current.uid,source,ranked:entry.ranked})});`);
   await browser.wait("!!document.querySelector('[data-testid=button-arena-play-again]')");
   assert.equal(requests.length,0,'Render must not automatically start a game');
   await browser.evaluate(`(()=>{const b=document.querySelector('[data-testid=button-arena-play-again]');b.click();b.click()})()`);
   if(entry.error||entry.active){
    await browser.wait("!!document.querySelector('[data-testid=error-arena-play-again]')");
    assert(!requests.some(r=>['start_match','bf_ranked_start','bf_online_action'].includes(r.name)),'Rejected setup must not create a game');
    continue;
   }
   const expected=entry.kind?'/online/room/'+current.newId:entry.prepareError?'/battle?match='+current.newId:'/battle?match='+current.newId+'&offline_session='+current.sessionId;
   await browser.wait(`location.pathname+location.search===${JSON.stringify(expected)}`);
   assert.equal(requests.filter(r=>r.name==='bf_arena_replay_settings').length,1,'Double click must be locked');
   assert.deepEqual(requests.find(r=>r.name==='bf_arena_replay_settings').body,{p_match_id:entry.kind?null:current.sourceId,p_room_id:entry.kind?current.sourceId:null});
   if(entry.kind){
    const action=requests.filter(r=>r.name==='bf_online_action');assert.equal(action.length,1);
    const {kind,...payload}=current.settings;
    assert.deepEqual(action[0].body,{p_action:kind==='quick'?'quick_match':kind==='public'?'create_public_room':'create_room',p_payload:payload});
   }else{
    const starts=requests.filter(r=>r.name==='start_match'||r.name==='bf_ranked_start');assert.equal(starts.length,1);
    assert.equal(starts[0].name,entry.ranked?'bf_ranked_start':'start_match');
    assert.deepEqual(starts[0].body,{p_mode:entry.mode,p_difficulty:'normal',p_deck_id:current.settings.deck_id});
    if(entry.prepareError)assert.equal((await browser.evaluate('window.warnings')).length,1,'Saved-match fallback must explain offline failure');
   }
  }
  const ranked=fs.readFileSync(path.join(__dirname,'../src/pages/ranked.tsx'),'utf8');
  assert(/href="\/play\?ranked=1" className="btn secondary" data-testid="link-ranked-solo"/.test(ranked),'Ranked solo must use neutral styling');
  console.log('PASS: real button across 12 cases: all solo formats Ranked/Casual, all online kinds/settings, no automatic start, duplicate-click lock, changed-deck/active-match errors, fresh IDs, offline preparation and saved-match fallback. Ranked solo is neutral.');
 }finally{
  browser?.close();const ended=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');
  await Promise.race([ended,sleep(3000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL');
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100});
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
