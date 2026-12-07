// Actual admin form with isolated API/storage fixtures; never uses live admin credentials.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
async function main(){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'parentless-raid-ui-')),port=9247;
 const chrome=spawn('/repl/tools/bin/chromium',['--headless','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore'});
 const uid='f2140000-0000-4000-8000-000000000001',tid='f2140000-0000-4000-8000-000000000003';
 let browser,template=null,uploads=0;const saves=[];
 try{
  for(let i=0;i<60;i++){try{if((await fetch(`http://127.0.0.1:${port}/json/version`)).ok)break;}catch{}await sleep(200);}
  const target=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();browser=await browserTab(target.id,port);
  await browser.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  browser.route(async req=>{
   let value={},status=200;const url=new URL(req.request.url);
   if(req.request.method!=='OPTIONS'){
    const name=url.pathname.split('/').pop();
    if(name==='bf_admin_room_raid_catalog')value={templates:template?[template]:[],cosmetics:[{key:'chainmail',name:'Chainmail',kind:'border'},{key:'star',name:'Star',kind:'sticker',exclusive:true},{key:'blue',name:'Blue',kind:'name_color'}],standalone_variants:true,parentless_standalone_variants:true,multiple_cosmetics:true};
    else if(name==='bf_admin_room_raid_save'){
     const p=JSON.parse(req.request.postData).p_payload;saves.push(p);
     if(saves.length===1){status=400;value={code:'P0001',message:'QA temporary failure'};}
     else {template={...p,id:tid,created_at:new Date().toISOString(),boss_identity:null,boss_name:null,
      boss:{identity:null,name:p.variant_label,image_path:'shared:'+p.variant_image_path},
      variant:{id:'f2140000-0000-4000-8000-000000000004',label:p.variant_label,parent_identity:null,parent_name:'Standalone card',image_path:'shared:'+p.variant_image_path,standalone:true,standalone_stats:p.standalone_stats}};
      value={id:tid};}
    }else if(url.pathname.includes('/storage/v1/object/')){
     if(req.request.method==='POST'&&!url.pathname.includes('/object/sign/'))uploads++;
     value=url.pathname.includes('/object/sign/')?{signedURL:'/object/public/catalog-art/qa.png'}:{Key:url.pathname.split('/object/')[1],path:url.pathname.split('/catalog-art/')[1]};
    }
    else if(url.pathname.includes('/auth/'))value={user:{id:uid}};
    else {status=400;value={message:'Unconfigured isolated fixture'};}
   }
   await browser.cmd('Fetch.fulfillRequest',{requestId:req.requestId,responseCode:status,responseHeaders:[
    {name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'},
    {name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'}],
    body:Buffer.from(JSON.stringify(value)).toString('base64')});
  });
  await browser.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/*'},{urlPattern:'*/storage/v1/*'},{urlPattern:'*/auth/v1/*'},{urlPattern:'*/api/beast/*'}]});
  await browser.navigate('/');await browser.wait("!!document.querySelector('input[type=email]')");
  await browser.evaluate(`(async()=>{
   const [rm,dm,m,db]=await Promise.all([import('/node_modules/.vite/deps/react.js'),import('/node_modules/.vite/deps/react-dom_client.js'),import('/src/components/admin-raid-catalog.tsx'),import('/src/lib/beast-db.ts')]);
   const client=db.requireDb();client.auth.getUser=async()=>({data:{user:{id:${JSON.stringify(uid)}}},error:null});
   client.auth.getSession=async()=>({data:{session:{user:{id:${JSON.stringify(uid)}}}},error:null});
   document.getElementById('root').style.display='none';const host=document.createElement('main');document.body.appendChild(host);
   (dm.default||dm).createRoot(host).render((rm.default||rm).createElement(m.AdminRaidCatalog,{notify:()=>{}}));
  })()`);
  const click=selector=>browser.click(selector);
  const fill=async(selector,text)=>{await browser.fill(selector,text);assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).value`),text);};
  const select=async(selector,value)=>browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await browser.wait("!document.querySelector('[data-testid=button-admin-rr-new]').disabled");
  await click('[data-testid=button-admin-rr-new]');
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=preview-admin-rr-cosmetic]')"),false);
  await select('[data-testid=select-admin-rr-cosmetic]','chainmail');
  await browser.wait("!!document.querySelector('[data-testid=preview-admin-rr-cosmetic] .cos-b-chainmail')");
  await select('[data-testid=select-admin-rr-cosmetic]','star');
  await browser.wait("!!document.querySelector('[data-testid=preview-admin-rr-cosmetic] [data-testid=sticker-star]')");
  await select('[data-testid=select-admin-rr-cosmetic]','blue');
  await browser.wait("!!document.querySelector('[data-testid=preview-admin-rr-cosmetic] .cos-n-blue')");
  assert.equal(await browser.evaluate("document.querySelectorAll('[data-testid=preview-admin-rr-cosmetic]').length"),3);
  for(const key of ['chainmail','star','blue'])await click(`[data-testid=button-remove-rr-cosmetic-${key}]`);
  await browser.wait("!document.querySelector('[data-testid=preview-admin-rr-cosmetic]')");
  await select('[data-testid=select-admin-rr-cosmetic]','chainmail');
  await select('[data-testid=select-admin-rr-cosmetic]','star');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-admin-rr-pxp]').closest('label').textContent"),'Pet XP (uncapped; surplus is banked)');
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=text-admin-rr-pet-xp]').textContent.includes('awarded in full')"),true);
  await fill('[data-testid=input-admin-rr-name]','Independent boss raid');
  await fill('[data-testid=input-admin-rr-label]','Independent boss');
  await click('[data-testid=button-admin-rr-save]');
  await browser.wait("document.querySelector('[data-testid=error-admin-rr]')?.textContent.includes('Choose the variant parent card')");
  await click('[data-testid=checkbox-admin-rr-standalone]');
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=input-admin-rr-parent-search]')"),false);
  await fill('[data-testid=input-admin-rr-power]','8');
  await select('[data-testid=select-admin-rr-rarity]','mythical');
  await select('[data-testid=select-admin-rr-element]','Water');
  await select('[data-testid=select-admin-rr-secondary]','Air');
  const png=await browser.evaluate("(()=>{const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.fillStyle='#12745a';x.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1]})()");
  const file=path.join(profile,'art.png');fs.writeFileSync(file,Buffer.from(png,'base64'));assert(fs.statSync(file).size>100);
  const dom=await browser.cmd('DOM.getDocument');const input=await browser.cmd('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'[data-testid=upload-admin-rr-variant-input]'});
  await browser.cmd('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[file]});
  await browser.wait("Array.from(document.querySelectorAll('img')).some(i=>i.src.startsWith('blob:')&&i.complete&&i.naturalWidth===64)");
  assert.equal(uploads,0,'Opening a crop must not upload artwork');
  await click('[data-testid=button-quick-art-zoom-in]');
  await click('[data-testid=button-quick-art-fit]');
  await click('[data-testid=button-quick-art-reset]');
  await click('[data-testid=button-quick-art-save]');
  await browser.wait("!!document.querySelector('[data-testid=upload-admin-rr-variant-preview]')&&!document.querySelector('[data-testid=preview-quick-art]')");
  await click('[data-testid=upload-admin-rr-variant-crop]');
  await browser.wait("document.querySelector('[data-testid=img-quick-art-preview]')?.naturalWidth===64");
  await click('[data-testid=button-quick-art-close]');
  assert.equal(await browser.evaluate("!!document.querySelector('[data-testid=upload-admin-rr-variant-preview]')"),true,'Cancel retains staged crop');
  await click('[data-testid=button-admin-rr-save]');
  await browser.wait("document.querySelector('[data-testid=error-admin-rr]')?.textContent.includes('QA temporary failure')");
  await click('[data-testid=button-admin-rr-save]');
  await browser.wait(`!!document.querySelector('[data-testid=row-admin-rr-${tid}]')&&!document.querySelector('[data-testid=form-admin-rr]')`);
  assert.equal(saves.length,2);assert.equal(saves[0].request_id,saves[1].request_id);assert.equal(uploads,1);
  assert.equal(saves[1].parent_identity,null);assert.equal(saves[1].standalone_stats.power,8);assert.equal(saves[1].standalone_stats.rarity,'mythical');
  assert.deepEqual(saves[1].rewards.cosmetic_keys,['chainmail','star']);
  assert.equal(saves[1].standalone_stats.element,'Water');assert.equal(saves[1].standalone_stats.secondary_element,'Air');
  await click(`[data-testid=button-admin-rr-edit-${tid}]`);
  await browser.wait("!!document.querySelector('[data-testid=form-admin-rr]')");
  assert.equal(await browser.evaluate("document.querySelector('[data-testid=input-admin-rr-power]').value"),'8');
  assert.equal(await browser.evaluate("document.querySelectorAll('[data-testid=preview-admin-rr-cosmetic]').length"),2);
  for(const key of ['chainmail','star'])await click(`[data-testid=button-remove-rr-cosmetic-${key}]`);
  await fill('[data-testid=input-admin-rr-name]','Edited standalone boss');
  await click('[data-testid=button-admin-rr-save]');
  await browser.wait("!document.querySelector('[data-testid=form-admin-rr]')");
  assert.equal(saves[2].parent_identity,null);assert.equal(saves[2].id,tid);assert.equal(uploads,1);
  assert.deepEqual(saves[2].rewards.cosmetic_keys,[]);assert.equal(saves[2].rewards.cosmetic_key,null);
  console.log('PASS: mobile real admin form rejects missing linked parent; parentless standalone with chosen stats uploads, retries with same request/art, refreshes list, reopens and edits without parent.');
 }catch(e){
  if(browser)console.error(JSON.stringify({saves:saves.length,uploads,form:await browser.evaluate("(()=>{const f=document.querySelector('[data-testid=form-admin-rr]');return {error:document.querySelector('[data-testid=error-admin-rr]')?.textContent,invalid:f?Array.from(f.querySelectorAll('input,select')).filter(e=>!e.checkValidity()).map(e=>({id:e.dataset.testid,value:e.value,reason:e.validationMessage})):[]}})()")}));
  throw e;
 }finally{
  if(browser)await browser.close();
  if(chrome.exitCode===null&&chrome.signalCode===null){
   await new Promise(resolve=>{chrome.once('exit',resolve);chrome.kill('SIGTERM');setTimeout(resolve,2000).unref();});
  }
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
 }
}
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
