// Actual components, intercepted RPCs, no real accounts or messages.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'welcome-mail-ui-')),port=9244;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
 let browser,account='qa-a',reads=0,dismissals=0,failSend=true;
 const dismissed=new Set(),sends=[];
 let friends=[{user_id:'11111111-1111-4111-8111-111111111111',username:'QA Friend',level:12}];
 try{
  let ready=false;
  for(let n=0;n<60;n++){try{ready=(await fetch(`http://127.0.0.1:${port}/json/version`)).ok;}catch{}if(ready)break;await sleep(250);}
  assert(ready,'Chromium unavailable');
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  const tap=async selector=>{
   await browser.wait(`!!document.querySelector(${JSON.stringify(selector)})`);
   const p=await browser.evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
   await browser.cmd('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});
   await browser.cmd('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',clickCount:1});
  };
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  browser.route(async req=>{
   const name=new URL(req.request.url).pathname.split('/').pop(),body=JSON.parse(req.request.postData||'{}');
   let data=null,status=200;
   if(req.request.method!=='OPTIONS'){
    if(name==='bf_welcome_state_get'){reads++;data={dismissed:dismissed.has(account)};}
    else if(name==='bf_welcome_dismiss'){dismissals++;dismissed.add(account);data={ok:true};}
    else if(name==='bf_friends_state')data={friends,incoming:[],outgoing:[]};
    else if(name==='bf_friend_inbox_send'){
     sends.push(body.p_payload);
     if(failSend){failSend=false;status=500;data={message:'Connection interrupted. Retry to confirm delivery.',code:'P0001'};}
     else data={id:'22222222-2222-4222-8222-222222222222',already_applied:false};
    }else{status=400;data={message:'Unexpected fixture RPC',code:'P0001'};}
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[
    {name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},
    {name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],
    body:Buffer.from(JSON.stringify(data)).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/rpc/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [rm,dm,w,c,f,db]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
    import('/src/components/welcome-guide.tsx'),import('/src/components/card-effects-toggle.tsx'),
    import('/src/components/friend-message-composer.tsx'),import('/src/lib/beast-db.ts')]);
   const R=rm.default||rm,D=dm.default||dm;window.qaGuideReads=0;
   const rpc=db.requireDb().rpc.bind(db.requireDb());
   db.requireDb().rpc=async(...args)=>{const result=await rpc(...args);if(args[0]==='bf_welcome_state_get')window.qaGuideReads++;return result;};
   document.getElementById('root').style.display='none';
   const host=document.createElement('main');host.className='page-wrap';document.body.appendChild(host);
   function Fixture(){
    const [version,setVersion]=R.useState(0),[user,setUser]=R.useState('qa-a'),[compose,setCompose]=R.useState(false),[sent,setSent]=R.useState(false);
    window.qaRemount=()=>setVersion(v=>v+1);window.qaAccount=setUser;
    return R.createElement(c.CardEffectsProvider,{key:version},R.createElement(w.WelcomeGuide,{key:user,userId:user}),
     R.createElement(w.HowToPlayButton),R.createElement(c.CardEffectsToggle),
     R.createElement('button',{id:'qa-compose',className:'btn',onClick:()=>setCompose(true)},'Message'),
     sent?R.createElement('p',{id:'qa-sent'},'Message sent'):null,
     compose?R.createElement(f.FriendMessageComposer,{onClose:()=>setCompose(false),onSent:()=>{setSent(true);setCompose(false)}}):null);
   }
   D.createRoot(host).render(R.createElement(Fixture));
  })()`);
  await browser.wait("!!document.querySelector('dialog[open] .howto-sections')");
  await browser.wait("getComputedStyle(document.querySelector('.bf-modal-panel')).transform==='none'");
  const bounds=await browser.evaluate(`(()=>{
   const p=document.querySelector('.bf-modal-panel'),r=p.getBoundingClientRect(),f=document.querySelector('.bf-modal-foot').getBoundingClientRect(),b=document.querySelector('.bf-modal-body');
   return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,foot:f.bottom,scroll:b.scrollHeight>b.clientHeight,
    sections:document.querySelectorAll('.howto-sections li').length,ink:getComputedStyle(document.querySelector('.howto-sections h3')).color,
    paper:getComputedStyle(p).backgroundColor,signoff:document.querySelector('.howto-signoff').textContent};})()`);
  assert(bounds.left>=0&&bounds.right<=390&&bounds.top>=0&&bounds.bottom<=844&&bounds.foot<=844,'Guide must fit mobile viewport');
  assert.equal(bounds.scroll,true);assert.equal(bounds.sections,9);
  assert.equal(bounds.ink,'rgb(36, 57, 47)');assert.equal(bounds.paper,'rgb(249, 247, 238)');
  assert.equal(bounds.signoff,'Enjoy the game! From the Crespo Family');
  await browser.click('.bf-modal-foot button');await browser.wait("!document.querySelector('dialog[open]')");
  assert.equal(dismissals,1);
  await browser.evaluate('window.qaRemount()');await browser.wait('window.qaGuideReads>=2');
  await browser.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  assert.equal(await browser.evaluate("!!document.querySelector('dialog[open]')"),false,'Dismissal survives remount');
  await tap('[data-testid=button-how-to-play]');await browser.wait("!!document.querySelector('dialog[open]')");
  await browser.cmd('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await browser.cmd('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await browser.wait("!document.querySelector('dialog[open]')");
  assert.equal(dismissals,1,'Manual reopens need no repeated dismissal write');
  assert.equal(await browser.evaluate("document.activeElement.dataset.testid"),'button-how-to-play');
  await browser.click('[data-testid=button-card-effects-toggle]');
  await browser.wait("document.querySelector('[data-testid=button-card-effects-toggle]').getAttribute('aria-pressed')==='false'");
  await browser.evaluate('window.qaRemount()');await browser.wait('window.qaGuideReads>=3');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-card-effects-toggle]').getAttribute('aria-pressed')"),'false');
  await browser.click('#qa-compose');await browser.wait("!!document.querySelector('[data-testid=select-fmc-friend]')");
  await browser.evaluate(`const s=document.querySelector('[data-testid=select-fmc-friend]');s.value='11111111-1111-4111-8111-111111111111';s.dispatchEvent(new Event('change',{bubbles:true}));`);
  await tap('[data-testid=input-fmc-title]');await browser.cmd('Input.insertText',{text:'Hello friend'});
  await tap('[data-testid=input-fmc-body]');await browser.cmd('Input.insertText',{text:'A friendly private message.'});
  await browser.wait("!document.querySelector('[data-testid=button-fmc-send]').disabled");
  await browser.evaluate(`const f=document.querySelector('dialog form');f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
  await browser.wait("document.querySelector('dialog').textContent.includes('Connection interrupted')");
  assert.equal(sends.length,1,'Synchronous double submits blocked');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-fmc-body]').value"),'A friendly private message.');
  await browser.click('[data-testid=button-fmc-send]');await browser.wait("!!document.querySelector('#qa-sent')&&!document.querySelector('dialog[open]')");
  assert.equal(sends.length,2);assert.equal(sends[0].request_id,sends[1].request_id);
  assert.equal(sends[1].target_id,friends[0].user_id);
  assert.equal(Object.hasOwn(sends[1],'gifts'),false);
  friends=[];await browser.click('#qa-compose');await browser.wait("document.querySelector('dialog[open]')?.textContent.includes('no current friends')");
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=button-fmc-send]')"),false);
  await browser.click('[data-testid=button-fmc-cancel]');await browser.wait("!document.querySelector('dialog[open]')");
  account='qa-b';await browser.evaluate("window.qaAccount('qa-b')");await browser.wait("!!document.querySelector('.howto-sections')");
  await browser.click('.bf-modal-foot button');await browser.wait("!document.querySelector('dialog[open]')");
  assert.equal(dismissals,2,'Another account has its own welcome');
  account='qa-a';await browser.evaluate("window.qaAccount('qa-a')");await browser.wait('window.qaGuideReads>=5');
  await browser.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  assert.equal(await browser.evaluate("!!document.querySelector('dialog[open]')"),false);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
  await browser.click('[data-testid=button-how-to-play]');await browser.wait("getComputedStyle(document.querySelector('.bf-modal-panel')).transform==='none'");
  assert.equal(await browser.evaluate("(()=>{const r=document.querySelector('.bf-modal-panel').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()"),true);
  console.log('PASS: readable mobile/desktop guide with nine spaced sections; reachable controls, scrolling, focus restoration and Escape; once per account, manual reopen, account switching; persistent effects toggle; actual friend composer, selection, trusted typing, double-submit guard, safe retry UUID, retained draft and no-friends state. RPC fixtures only; no live signed-in UI verified.');
 }catch(e){if(browser)console.error('Visible test dialog:',await browser.evaluate("document.querySelector('dialog[open]')?.innerText?.slice(0,350)"));throw e;}
 finally{if(browser)try{await browser.close()}catch{}chrome.kill('SIGTERM');await new Promise(r=>{chrome.once('exit',r);setTimeout(r,1500)});fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});}
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
