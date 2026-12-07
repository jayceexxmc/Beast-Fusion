// Real CarePage and providers with intercepted APIs; no live player data changed.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'care-active-ui-')),port=9246;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
 const uid='11111111-1111-4111-8111-111111111111';
 const cards=[{id:'22222222-2222-4222-8222-222222222222',name:'QA Lynx',pet_nickname:'Fluffy'},
  {id:'33333333-3333-4333-8333-333333333333',name:'QA Owl',pet_nickname:'Moonbeam'}]
  .map(c=>({...c,owner_id:uid,user_id:uid,category:'Animal',rarity:'common',power:1,element:'Earth',element2:null,element3:null,copies:1,image_url:null,image_path:null,custom_art_path:null}));
 const progress={level:10,xp:0,needed:380,ready:false},secondProgress={...progress,level:30,needed:780};
 const nextClean=new Date(Date.now()+1800000).toISOString();
 const state={food:100,fusion_cells:1,pet_pills:0,server_time:new Date().toISOString(),pet_slot_count:2,
  cleaning_cooldown_scope:'pet',activity_reward_bonus_percent:10,
  pet_slots:cards.map((card,i)=>({slot_number:i+1,card,progress:i?secondProgress:progress,hunger:100,exploration:null,injured_until:null,next_clean_at:i?null:nextClean})),
  active:cards[0],progress,exploration:null,next_battle_at:null,next_clean_at:null,
  activity_odds:{cleaning:{},breeding:{hours:6,food_min:3,food_max:15}},variant_tokens:0,
  breeding:{id:'qa-breeding',card_id:cards[0].id,card_name:cards[0].name,food_required:5,started_at:null,ends_at:null}};
 state.next_clean_at=nextClean;
  let browser,actions=0;
 try{
  let ready=false;
  for(let n=0;n<60;n++){try{ready=(await fetch(`http://127.0.0.1:${port}/json/version`)).ok;}catch{}if(ready)break;await sleep(250);}
  assert(ready,'Chromium unavailable');
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  browser.route(async req=>{
   let value=null,status=200;
   if(req.request.method!=='OPTIONS'){
    const name=new URL(req.request.url).pathname.split('/').pop(),body=JSON.parse(req.request.postData||'{}');
     if(name==='bf_care_state')value=state;
     else if(name==='bf_care_action'&&body.p_action==='activate_slot'){
     actions++;const slot=state.pet_slots[body.p_payload.slot_number-1];
     state.active=slot.card;state.progress=slot.progress;state.progress.needed=200+20*(state.progress.level-1);state.activity_reward_bonus_percent=slot.progress.level;
     state.next_clean_at=slot.next_clean_at;value={state,event:{kind:'activate_slot',message:'Active pet changed.'}};
    }else if(name==='bf_care_action'&&body.p_action==='start_explore'){
     actions++;state.exploration={id:'44444444-4444-4444-8444-444444444444',tier:'short',minutes:5,taps:0,required_taps:100,ends_at:new Date(Date.now()+300000).toISOString()};
     state.pet_slots.find(s=>s.card.id===state.active.id).exploration=state.exploration;
     value={state,event:{kind:'explore',message:'Exploration started.'}};
    }else if(name==='bf_care_action'&&body.p_action==='battle'){
     actions++;state.exploration.ends_at=new Date(Date.now()-60000).toISOString();state.server_time=new Date().toISOString();
     state.pet_slots.find(s=>s.card.id===state.active.id).exploration=state.exploration;
     value={state,event:{kind:'battle',roll:4,xp_change:65,message:'Victory! Your companion gained card XP.'}};
    }else if(name==='bf_care_action'&&body.p_action==='finish_explore'){
     actions++;state.exploration=null;state.pet_slots.find(s=>s.card.id===state.active.id).exploration=null;
     value={state,event:{kind:'card',message:'Your companion befriended an animal!',new_card:cards[0],new_cards:[cards[0]],account_xp:30,xp_change:30}};
    }else if(name==='bf_care_action'&&body.p_action==='clean'){
     actions++;state.next_clean_at=new Date(Date.now()+3600000).toISOString();
     state.pet_slots.find(s=>s.card.id===state.active.id).next_clean_at=state.next_clean_at;
     value={state,event:{kind:'cleaning',card_id:state.active.id,account_xp:32,xp_change:13,coins:32,cells:0,message:'All clean!'}};
    }else{status=400;value={code:'P0001',message:'Optional provider data unavailable in isolated fixture'};}
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[
    {name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},
    {name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],
    body:Buffer.from(JSON.stringify(value)).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*'},{urlPattern:'*/api/beast/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [rm,dm,p,e,h]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),
    import('/src/pages/care.tsx'),import('/src/components/economy-provider.tsx'),import('/src/components/hub-appearance-provider.tsx')]);
   const R=rm.default||rm,D=dm.default||dm;
   document.getElementById('root').style.display='none';
   const host=document.createElement('main');document.body.appendChild(host);
   D.createRoot(host).render(R.createElement(h.HubAppearanceProvider,null,
    R.createElement(e.EconomyProvider,{userId:${JSON.stringify(uid)},profileVersion:null,onCollectionChanged:()=>{}},
     R.createElement(p.CarePage,{userId:${JSON.stringify(uid)},cards:${JSON.stringify(cards)},refresh:()=>{},notify:()=>{}}))));
  })()`);
  await browser.wait("document.querySelectorAll('[data-testid=text-activity-pet]').length===5");
  const feeding=await browser.evaluate(`(async()=>{
   const {careFeedPreview}=await import('/src/lib/care-db.ts');
   return [1,5,10,20,'max'].map(choice=>{
    const expected=careFeedPreview(choice,${state.food},${state.progress.needed-state.progress.xp});
    return {choice,expected,xp:document.querySelector('[data-testid=text-feed-xp-'+choice+']').textContent,
     bonus:document.querySelector('[data-testid=text-feed-bonus-'+choice+']').textContent};
   });
  })()`);
  for(const item of feeding){
   assert.equal(item.xp,`+${item.expected.xp.toLocaleString()} Pet XP`);
   assert.equal(item.bonus,`Includes ${item.expected.bonusXp.toLocaleString()} bonus XP`);
  }
  assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('[data-testid=text-activity-pet]')).every(e=>e.textContent.includes('Fluffy')&&e.textContent.includes('QA Lynx'))"),true);
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-pet-not-active-2]')?.textContent"),'NOT ACTIVE');
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=text-pet-not-active-1]')"),false);
  assert.equal(await browser.evaluate("getComputedStyle(document.querySelector('.care-slot-inactive')).color"),'rgb(182, 33, 33)');
   assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-care-hunger-rate]').textContent.includes('10 points every 2 hours')"),true);
  assert.equal(await browser.evaluate("document.querySelectorAll('[data-testid=text-care-reward-bonus]').length"),2);
  assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('[data-testid=text-care-reward-bonus]')).every(e=>e.textContent.includes('+10%'))"),true);
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-clean]').disabled"),true,'Selected pet has its own cooldown');
  for(const theme of ['light','dark'])for(const season of [null,'spring','summer','fall','winter']){
   await browser.evaluate(`document.documentElement.dataset.theme=${JSON.stringify(theme)};document.documentElement.classList.toggle('dark',${theme==='dark'});
    document.documentElement.dataset.hubAppearance=${JSON.stringify(season?'seasonal':'classic')};
    document.querySelector('.care').dataset.season=${JSON.stringify(season||'fall')};`);
   const styles=await browser.evaluate(`Array.from(document.querySelectorAll('.care-exploration-choice select')).map(e=>{
    const s=getComputedStyle(e),label=getComputedStyle(e.parentElement.querySelector('span')),o=getComputedStyle(e.querySelector('option:disabled')||e.options[0]);
    return {bg:s.backgroundColor,fill:s.webkitTextFillColor,label:label.webkitTextFillColor,option:o.webkitTextFillColor,opacity:s.opacity};
   })`);
   assert.equal(styles.length,3);
   for(const style of styles){
    assert.equal(style.bg,'rgb(245, 237, 213)',`${theme}/${season} selected duration background`);
    assert.equal(style.fill,'rgb(54, 38, 25)',`${theme}/${season} selected duration text`);
    assert.equal(style.label,'rgb(255, 247, 222)',`${theme}/${season} exploration heading`);
    assert.equal(style.opacity,'1');
    assert(['rgb(54, 38, 25)','rgb(117, 99, 78)'].includes(style.option),'Native option/locked text retains explicit contrast');
   }
  }
  await browser.click('[data-testid=button-use-slot-2]');
  await browser.wait("Array.from(document.querySelectorAll('[data-testid=text-activity-pet]')).length===5&&Array.from(document.querySelectorAll('[data-testid=text-activity-pet]')).every(e=>e.textContent.includes('Moonbeam')&&e.dataset.cardId==='33333333-3333-4333-8333-333333333333')");
  assert.equal(actions,1);
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-pet-not-active-1]')?.textContent"),'NOT ACTIVE');
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=text-pet-not-active-2]')"),false);
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-breeding-summary]').textContent.includes('Breeding pet: QA Lynx')"),true,'Existing breeding task retains original pet');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-clean]').disabled"),false,'Different pet is immediately available to clean');
  assert.equal(await browser.evaluate("Array.from(document.querySelectorAll('[data-testid=text-care-reward-bonus]')).every(e=>e.textContent.includes('+30%'))"),true);
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-feed-bonus-20]').textContent"),'Includes 120 bonus XP','Full bulk bonus is shown when pet has room');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-feed-xp-20]').textContent"),'+520 Pet XP');
  await browser.click('[data-testid=button-start-explore]');
  await browser.wait("!!document.querySelector('[data-testid=button-finish-explore]')&&!document.querySelector('[data-testid=button-battle]').disabled");
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-battle]').textContent"),'Spar while exploring');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-clean]').disabled"),false,'Cleaning is available while exploring');
  await browser.click('[data-testid=button-clean]');
  await browser.wait("!!document.querySelector('[data-testid=button-finish-explore]')&&document.querySelector('[data-testid=button-clean]').textContent.includes('Ready in')&&!document.querySelector('[data-testid=button-battle]').disabled");
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=button-clean]').disabled"),true,'Per-pet cooldown still blocks a second cleaning');
  assert.equal(await browser.evaluate("document.querySelector('.care-extra-activities').textContent.includes('Bring them home first')"),false);
  await sleep(200);
  await browser.click('[data-testid=button-battle]');
  await browser.wait("!!document.querySelector('[data-testid=button-finish-explore]')&&!document.querySelector('[data-testid=button-battle]').disabled");
  assert.equal(actions,4,'Selection, exploration, cleaning while away and spar sent from actual controls');
  await browser.wait("!!document.querySelector('[data-testid=button-finish-explore]')&&!document.querySelector('[data-testid=button-finish-explore]').disabled");
  await browser.click('[data-testid=button-finish-explore]');
  await browser.wait("document.querySelector('[data-care-activity=explore] [data-testid=text-care-reward-kind]')?.textContent==='card'");
  assert.equal(actions,5,'Finishing exploration renders the real card-reward notification');
  const labels=await browser.evaluate(`(()=>{
   const rows=[],root=document.documentElement,page=document.querySelector('.care');
   for(const theme of ['light','dark'])for(const season of ['classic','spring','summer','fall','winter']){
    root.dataset.theme=theme;root.dataset.hubAppearance=season==='classic'?'classic':'seasonal';page.dataset.season=season;
    const s=getComputedStyle(document.querySelector('[data-care-activity=explore] [data-testid=text-care-reward-kind]'));
    rows.push({theme,season,color:s.color,fill:s.webkitTextFillColor,background:s.backgroundColor,stroke:s.webkitTextStrokeWidth,shadow:s.textShadow,opacity:s.opacity,weight:s.fontWeight});
   }return rows;
  })()`);
  for(const row of labels){
   assert.equal(row.color,'rgb(255, 244, 220)',JSON.stringify(row));
   assert.equal(row.fill,row.color);assert.equal(row.background,'rgb(25, 60, 46)');
   assert.equal(row.stroke,'0px');assert.equal(row.shadow,'none');assert.equal(row.opacity,'1');assert.equal(row.weight,'800');
  }
  assert.equal(await browser.evaluate("document.documentElement.scrollWidth<=innerWidth+2"),true,'No mobile horizontal overflow');
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1,mobile:false});
  assert.equal(await browser.evaluate("document.querySelectorAll('[data-testid=text-activity-pet]').length"),5);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await browser.evaluate(`(async()=>{
   const [rm,dm,p]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/account-level-up.tsx')]);
   const R=rm.default||rm,D=dm.default||dm,host=document.createElement('div');document.body.appendChild(host);
   window.qaLevelPopup={root:D.createRoot(host),R,component:p.AccountLevelUpPopup};
   window.qaLevelPopup.root.render(R.createElement(p.AccountLevelUpPopup,{notice:{from:1,to:4,username:'QA explorer'},onClose:()=>{}}));
  })()`);
  await browser.wait("document.querySelector('[role=dialog]')?.textContent.includes('+600 coins')");
  await browser.evaluate("window.qaLevelPopup.root.render(window.qaLevelPopup.R.createElement(window.qaLevelPopup.component,{notice:{from:4,to:7,username:'QA explorer'},onClose:()=>{}}))");
  await browser.wait("document.querySelector('[role=dialog]')?.textContent.includes('+1,500 coins')");
  const bounds=await browser.evaluate("(()=>{const r=document.querySelector('[role=dialog]').getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight}})()");
  assert.ok(bounds.x>=-1&&bounds.y>=-1&&bounds.right<=bounds.w+1&&bounds.bottom<=bounds.h+1,'Level-up popup fits mobile viewport');
   console.log('PASS: real CarePage shows total and bonus XP for 1/5/10/20/Max, caps and selected-pet refresh; real account popup shows +600 and +1,500 for multi-level gains and fits mobile; existing care behavior/theme checks preserved. Isolated APIs, not a live signed-in visual check.');
 }catch(e){if(browser)console.error('Fixture:',await browser.evaluate("document.body.innerText.slice(-1200)"));throw e;}
 finally{if(browser)try{await browser.close()}catch{}chrome.kill('SIGTERM');await new Promise(r=>{chrome.once('exit',r);setTimeout(r,1500)});fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});}
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1});
