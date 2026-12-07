// Actual admin UI; every data request is intercepted and no gifts are issued.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'admin-gift-inventory-')),port=9257;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${dir}`,'about:blank'],{stdio:'ignore'});
 const id='00000000-0000-4000-8000-000000000218';
 const player={id,username:'Gift QA',avatar_url:null,level:1,total_xp:0,coins:100,food:1,fusion_cells:1,collection_size:0,copies:0,created_at:'2026-10-01T00:00:00Z'};
 const options={coin_shields:0,supporter_until:null,avatar_cosmetics:[{type:'hat',key:'qa-hat',name:'QA Hat'}],owned_avatar_cosmetics:[],username_effect:null,temporary_username_effect:null,temporary_username_effect_until:null,username_effects:[{key:'qa-style',name:'QA Username Style',owned:false,equipped:false}]};
 let browser,lookups=0,unexpectedGrants=0;
 try{
  for(let n=0;n<60;n++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  browser.route(async req=>{
   const rpc=new URL(req.request.url).pathname.split('/').pop();
   let status=200,data={};
   if(req.request.method!=='OPTIONS'){
    if(rpc==='bf_admin_players')data={players:[player],total:1,page:0,page_size:25};
    else if(rpc==='bf_admin_player_detail')data={player,cards:[],cards_total:0,page:1,page_size:20,audit:[],cosmetic_catalog:[],cosmetics:[]};
    else if(rpc==='bf_admin_player_gift_options'){
     if(++lookups===1){status=400;data={message:'column "effect_key" does not exist'};}else data=options;
    }else{
     if(rpc==='bf_admin_player_adjust'||rpc==='bf_supporter_admin_grant')unexpectedGrants++;
     status=400;data={message:'Isolated test: unexpected API'};
    }
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},{name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*'},{urlPattern:'*/auth/v1/*'},{urlPattern:'*/storage/v1/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [r,d,c]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/admin-player-support.tsx')]);
   document.getElementById('root').style.display='none';const host=document.createElement('main');document.body.appendChild(host);
   (d.default||d).createRoot(host).render((r.default||r).createElement(c.AdminPlayerSupport,{notify:()=>{},onChanged:()=>{},currentUserId:null}));
  })()`);
  await browser.click(`[data-testid="button-select-player-${id}"]`);
  await browser.wait("!!document.querySelector('[data-testid=error-gift-inventory]')");
  const controls=['shields','avatar-cosmetic','username-effect','supporter'];
  for(const key of controls)assert.equal(await browser.evaluate(`document.querySelector('[data-testid="button-open-grant-${key}"]').disabled`),true);
  await browser.click('[data-testid=error-gift-inventory] button');
  await browser.wait("!document.querySelector('[data-testid=error-gift-inventory]')&&!document.querySelector('[data-testid=button-open-grant-shields]').disabled");
  for(const key of controls)assert.equal(await browser.evaluate(`document.querySelector('[data-testid="button-open-grant-${key}"]').disabled`),false);
  await browser.click('[data-testid=button-open-grant-username-effect]');
  await browser.wait("!!document.querySelector('[role=dialog]')&&document.querySelector('[role=dialog]').textContent.includes('QA Username Style')");
  assert.equal(unexpectedGrants,0);
  console.log('PASS: reproduced missing-column failure; corrected inventory enables all four account-gift controls and renders username effects in the real admin dialog without issuing gifts.');
 }finally{
  browser?.close();const stopped=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill('SIGTERM');await Promise.race([stopped,sleep(1500)]);fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
