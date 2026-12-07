const assert = require('node:assert/strict');
const fs = require('node:fs');
const { browserTab } = require('./browser-test-tools.cjs');
(async()=>{
 let browser,target;
 try{
  target=await(await fetch('http://127.0.0.1:9235/json/new?about:blank',{method:'PUT'})).json();
  browser=await browserTab(target.id,9235);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await browser.navigate('/login');
  await browser.wait("!!document.querySelector('#root input[type=password]')");
  await browser.evaluate(`(async()=>{
   const React=(await import('/node_modules/.vite/deps/react.js')).default;
   const dom=await import('/node_modules/.vite/deps/react-dom_client.js');
   const {createRoot}=dom.default??dom;
   const {requireDb}=await import('/src/lib/beast-db.ts');
   const {FusionPage}=await import('/src/App.tsx');
   const {HubAppearanceProvider}=await import('/src/components/hub-appearance-provider.tsx');
   const {AdminArtReviews}=await import('/src/components/discovery-art.tsx');
   const {readFusionDraft}=await import('/src/lib/fusion-draft.ts');
   window.qa={calls:[],errors:[],unexpected:[],notices:[],refreshes:0,cells:10,readFusionDraft};
   addEventListener('error',e=>qa.errors.push(e.message));addEventListener('unhandledrejection',e=>qa.errors.push(String(e.reason)));
   const timestamp=new Date().toISOString();
   const cards=['Air','Water','Earth'].map((element,i)=>({id:'f1970000-0000-4000-8000-'+String(i+1).padStart(12,'0'),owner_id:'qa',name:element+' fixture',
    element,power:3,rarity:'common',category:'Animal',copies:5,created_at:timestamp,art_seed:i+1}));
   const s={id:'f1970001-0000-4000-8000-000000000001',user_id:'qa',request_id:'qa-review',identity:'fusion:qa',kind:'fusion',name:'Earth-only legacy',
    username:'Fixture explorer',image_path:'qa/fusion.png',private_visible:true,status:'pending',created_at:timestamp,
    fusion_traits:{element:'Water',secondary_element:'Air',tertiary_element:'Earth'},
    fusion_ingredients:cards.map((c,i)=>({...c,name:'Earth ingredient '+(i+1),element:'Earth'})),fusion_available_elements:['Earth']};
   qa.submission=s;
   const db=requireDb();
   db.rpc=async(name,args)=>{
    qa.calls.push({name,args});
    if(name==='bf_hub_appearance_state')return{data:{seasonal_hubs:false,updated_at:timestamp},error:null};
    if(name==='bf_care_state')return{data:{fusion_cells:qa.cells},error:null};
    if(name==='bf_fusion_recipe_check')return{data:{exists:false,name:null,founder_username:null},error:null};
    if(name==='bf_collection_fusion_discovery')return{data:{recorded:true,founder_username:'Fixture explorer',discovered_at:timestamp},error:null};
    if(name==='bf_fusion_create_once'){
     qa.cells--;
     return{data:{account_xp:200,card:{...cards[0],id:'f1970002-0000-4000-8000-000000000001',category:'Fusion',name:args.p_name,
      element:args.p_element,secondary_element:args.p_secondary_element,tertiary_element:args.p_tertiary_element,recipe:{parents:args.p_parent_cards}}},error:null};
    }
    if(name==='bf_admin_art_queue')return{data:{pending:qa.submission.status==='pending'?1:0,total:qa.submission.status==='pending'?1:0,entries:qa.submission.status==='pending'?[qa.submission]:[]},error:null};
    if(name==='bf_review_fusion_art'){qa.submission={...qa.submission,status:'approved',published_path:args.p_published_path};return{data:{submission:qa.submission,already_applied:false},error:null};}
    qa.unexpected.push(name);throw Error('Unexpected RPC '+name);
   };
   const channel={on(){return this},subscribe(){return this}};
   db.channel=()=>channel;db.removeChannel=async()=>{};
   db.auth.getUser=async()=>({data:{user:{id:'f1970001-0000-4000-8000-000000000002'}},error:null});
   const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=';
   db.storage.from=()=>({createSignedUrl:async()=>({data:{signedUrl:png},error:null}),
    download:async()=>({data:await(await fetch(png)).blob(),error:null}),
    upload:async(path)=>({data:{path},error:null}),remove:async()=>({data:[],error:null})});
   const host=document.createElement('main');host.style.cssText='max-width:1180px;padding:20px;margin:auto';
   document.body.replaceChildren(host);const root=createRoot(host);let version=0;
   qa.mountPage=(earthOnly=false)=>root.render(React.createElement(HubAppearanceProvider,{key:'page'+(++version)},
    React.createElement(FusionPage,{userId:earthOnly?'fusion-earth-ui':'fusion-elements-ui',data:{cards:earthOnly?cards.map(c=>({...c,element:'Earth'})):cards,loading:false,error:null},
     refresh:()=>{qa.refreshes++},notify:message=>qa.notices.push(message)})));
   qa.mountAdmin=()=>root.render(React.createElement(AdminArtReviews,{key:'admin'+(++version),focusId:s.id,notify:message=>qa.notices.push(message),onCount:()=>{},onChanged:()=>{}}));
   qa.choose=(selector,value)=>{const e=document.querySelector(selector);e.value=value;e.dispatchEvent(new Event('change',{bubbles:true}));};
   qa.mountPage();
  })()`);
  await browser.wait("!!document.querySelector('[data-testid=select-fusion-first]:not(:disabled)')");
  const choose=async(id,value)=>browser.evaluate(`qa.choose('[data-testid=${id}]',${JSON.stringify(value)})`);
  const ids=['f1970000-0000-4000-8000-000000000001','f1970000-0000-4000-8000-000000000002','f1970000-0000-4000-8000-000000000003'];
  await choose('select-fusion-first',ids[0]);await choose('select-fusion-second',ids[1]);
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=select-fusion-third-element]')"),false);
  await choose('select-fusion-third',ids[2]);
  await browser.wait("!!document.querySelector('[data-testid=select-fusion-third-element]')");
  await browser.click('[data-testid=button-fusion-auto-details]');
  await choose('select-fusion-element','Air');await choose('select-fusion-second-element','Water');await choose('select-fusion-third-element','Earth');
  await browser.wait("(async()=>(await qa.readFusionDraft('fusion-elements-ui'))?.thirdElement==='Earth')()");
  fs.mkdirSync('generated-artifacts/fusion-elements',{recursive:true});
  for(const width of[390,1280]){
   await browser.cmd('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<500});
   await browser.evaluate("document.querySelector('[data-testid=fusion-element-fields]').scrollIntoView({block:'start'})");
   const bounds=await browser.evaluate("Array.from(document.querySelectorAll('[data-testid=fusion-element-fields] select')).map(e=>({left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,value:e.value}))");
   assert(bounds.every(b=>b.left>=0&&b.right<=width), 'Element controls overflow viewport');
   const shot=await browser.cmd('Page.captureScreenshot',{format:'jpeg',quality:80});
   fs.writeFileSync('generated-artifacts/fusion-elements/player-'+width+'.jpg',Buffer.from(shot.data,'base64'));
  }
  await browser.evaluate('qa.mountPage()');
  await browser.wait("document.querySelector('[data-testid=select-fusion-third-element]')?.value==='Earth'");
  await browser.click('[data-testid=button-create-fusion]');
  await browser.wait('qa.refreshes===1');
  const call=await browser.evaluate("qa.calls.find(c=>c.name==='bf_fusion_create_once').args");
  assert.equal(call.p_tertiary_element,'Earth');assert.deepEqual(call.p_parent_cards,ids);
  assert.equal(await browser.evaluate("(async()=>(await qa.readFusionDraft('fusion-elements-ui'))===null)()"),true);
  await browser.evaluate('qa.mountPage(true)');
  await browser.wait("!!document.querySelector('[data-testid=select-fusion-first]:not(:disabled)')");
  for(const[i,slot]of['first','second','third'].entries())await choose('select-fusion-'+slot,ids[i]);
  await browser.click('[data-testid=button-fusion-auto-details]');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=select-fusion-third-element]').disabled"),true);
  const palette=await browser.evaluate("Array.from(document.querySelector('[data-testid=select-fusion-element]').options).map(o=>o.value)");
  assert.deepEqual(palette,['Earth']);
  await browser.evaluate('qa.mountAdmin()');
  await browser.wait("!!document.querySelector('[data-testid=select-review-f1970001-0000-4000-8000-000000000001-element]')");
  const prefix='select-review-f1970001-0000-4000-8000-000000000001';
  await choose(prefix+'-element','Earth');await choose(prefix+'-second-element','');
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await browser.evaluate("document.querySelector('[data-testid=review-f1970001-0000-4000-8000-000000000001-element-fields]').scrollIntoView({block:'start'})");
  const shot=await browser.cmd('Page.captureScreenshot',{format:'jpeg',quality:80});
  fs.writeFileSync('generated-artifacts/fusion-elements/admin-390.jpg',Buffer.from(shot.data,'base64'));
  await browser.click('[data-testid=button-approve-art-f1970001-0000-4000-8000-000000000001]');
  await browser.wait("qa.submission.status==='approved'");
  const review=await browser.evaluate("qa.calls.find(c=>c.name==='bf_review_fusion_art').args");
  assert.deepEqual(review.p_elements,{element:'Earth',secondary_element:null,tertiary_element:null});
  assert.deepEqual(await browser.evaluate('qa.unexpected'),[]);
  assert.deepEqual(await browser.evaluate('qa.errors'),[]);
  const compatibility=await browser.evaluate(`(async()=>{
    const {requireDb}=await import('/src/lib/beast-db.ts');
    const {createFusionCard}=await import('/src/lib/fusion-db.ts');
    const db=requireDb(),original=db.rpc,calls=[];
    db.rpc=async(name,args)=>{calls.push(args);return Object.hasOwn(args,'p_tertiary_element')
      ?{data:null,error:{code:'PGRST202',message:'Function signature not available'}}
      :{data:{card:{id:'fixture-legacy',name:'Legacy fixture',category:'Fusion',element:'Air',secondary_element:'Water',tertiary_element:null,power:5,rarity:'common'},account_xp:80},error:null};};
    const input={name:'Legacy fixture',element:'Air',secondaryElement:'Water',power:5,parents:['a','b'],imagePath:null,confirmedDuplicate:false,requestId:crypto.randomUUID()};
    try{await createFusionCard(input);let error;
      try{await createFusionCard({...input,parents:['a','b','c'],tertiaryElement:'Earth',requestId:crypto.randomUUID()});}catch(e){error={code:e.code,message:e.message};}
      return{calls,error};
    }finally{db.rpc=original;}
  })()`);
  assert.equal(compatibility.calls.length,3,'Only missing-signature two-element calls may use the legacy fallback');
  assert(!Object.hasOwn(compatibility.calls[1],'p_tertiary_element'));
  assert.equal(compatibility.error.code,'PGRST202');
  assert(compatibility.error.message.includes('draft has been kept'));
  console.log('PASS actual FusionPage: two/three common ingredients, inherited element restrictions, draft restore, third-element RPC and cleanup. PASS actual admin queue: correct legacy elements and approve; mobile/desktop controls fit.');
 }catch(error){
  if(browser)console.error('Browser fixture diagnostics:',await browser.evaluate("({errors:qa?.errors,unexpected:qa?.unexpected,notices:qa?.notices,calls:qa?.calls?.slice(-6),body:document.body.innerText.slice(-1300)})").catch(()=>null));
  throw error;
 }finally{
  browser?.close();if(target)await fetch('http://127.0.0.1:9235/json/close/'+target.id).catch(()=>{});
 }
})().catch(error=>{console.error(error);process.exitCode=1});
