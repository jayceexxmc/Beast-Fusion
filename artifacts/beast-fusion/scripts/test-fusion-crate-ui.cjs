// Real sign-in and native economy functions; roll back all loot/global discovery effects.
const fs=require('node:fs'),crypto=require('node:crypto');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const dir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${dir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b,socket,context,cmd,tx=false,serial=Promise.resolve();
 const run=fn=>{const r=serial.then(fn);serial=r.catch(()=>{});return r;};
 try{
  const email=`crate-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'CrateQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const u=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);
  db=new Client({connectionString:u.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.query('select public.initialize_profile()');await db.query('select public.bf_care_tick()');
  await db.query('begin');tx=true;
  await db.query("select public.bf_credit_coins($1,'crate-ui-fixture','admin',10000,'{}')",[uid]);
  // Respect the live art-only gate without changing shared presentation settings.
  await db.query("insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed) select $1,a.name,a.element,0,'Animal',a.rarity,a.id,a.species,a.art_seed from public.bf_crate_animal_pool a where rarity<>'mythical' limit 1",[uid]);
  const before=(await db.query('select count(*) n,sum(copies) copies from public.cards where owner_id=$1',[uid])).rows[0];
   const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();
   socket=new WebSocket(version.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r,{once:true}));
   let requestId=0;const pending=new Map();
   socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data));if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
   cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++requestId;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
   context=(await cmd('Target.createBrowserContext')).browserContextId;
   b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
   let blockArt=false;
   const allowed=new Set(['initialize_profile','bf_economy_state','bf_economy_action','bf_buy_crates','bf_reward_odds','bf_discovery_art_state','bf_completion_card_bonus','bf_ranked_state','bf_ranked_action','bf_level_rewards_collect','bf_level_reward_state']);
  b.route(p=>{
    if(blockArt&&p.request.method==='GET'&&p.request.url.includes('/storage/v1/object/sign/catalog-art/crate-opening/')){
     void b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:503,body:''});return;
    }
   if(p.request.method==='OPTIONS'){void b.cmd('Fetch.continueRequest',{requestId:p.requestId});return;}
   const fn=new URL(p.request.url).pathname.split('/').pop();
   if(fn!=='cards'&&!allowed.has(fn)){void b.cmd('Fetch.continueRequest',{requestId:p.requestId});return;}
   void run(async()=>{
    await db.query('savepoint ui');
    try{
     let data;
     if(fn==='cards')data=(await db.query('select * from public.cards where owner_id=$1 order by created_at desc',[uid])).rows;
     else{const args=Object.entries(JSON.parse(p.request.postData||'{}'));if(args.some(([k])=>!/^p_[a-z_]+$/.test(k)))throw Error('Invalid argument');data=(await db.query(`select public."${fn}"(${args.map(([k],i)=>`"${k}"=>$${i+1}`).join(',')}) r`,args.map(([,v])=>v))).rows[0].r;}
     await db.query('release savepoint ui');
     await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
    }catch(e){await db.query('rollback to savepoint ui');console.error('Native economy:',e.message);await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:400,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify({message:e.message})).toString('base64')});}
   });
  });
   await b.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/rpc/*',requestStage:'Request'},{urlPattern:'*/rest/v1/cards*',requestStage:'Request'},{urlPattern:'*/storage/v1/object/sign/catalog-art/crate-opening/*',requestStage:'Request'}]});
  await b.navigate('/shop');await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);
  await b.evaluate("Array.from(document.querySelectorAll('button')).find(x=>x.textContent.includes('Sign in')).click()");
  await b.wait("!!document.querySelector('[data-testid=button-crate-fusion]')");
  for(const key of['water','air','earth'])if(!(await b.evaluate(`document.querySelector('[data-testid=button-crate-${key}]').textContent.includes('100 coins')`)))throw Error('Elemental price mismatch');
  await b.click('[data-testid=button-crate-fusion]');await b.wait("document.querySelector('[data-testid=text-crate-card-rule]')?.textContent.includes('Five guaranteed')");
  await b.click('[data-testid=checkbox-skip-animation]');await b.fill('input[aria-label="Number of crates, 1 to 10"]','2');
  await b.wait("document.querySelector('[data-testid=button-buy-crate]')?.textContent.includes('200')");
  const shot=await b.cmd('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/beast-fusion-crate-shop.png',Buffer.from(shot.data,'base64'));
  await b.click('[data-testid=button-buy-crate]');await b.wait("!!document.querySelector('[role=dialog]')");
  await b.wait("document.querySelector('[role=dialog]').innerText.includes('Fusion Crate')");
  const reward=await b.cmd('Page.captureScreenshot',{format:'png'});fs.writeFileSync('/tmp/beast-fusion-crate-rewards.png',Buffer.from(reward.data,'base64'));
  const after=(await run(()=>db.query('select count(*) n,sum(copies) copies from public.cards where owner_id=$1',[uid]))).rows[0];
  if(after.n!==before.n||Number(after.copies)!==Number(before.copies)+10)throw Error('Fusion rewards did not add ten owned copies');
  const receipts=(await run(()=>db.query("select cards,cost,bonus_copy_card_id from public.bf_crate_openings where user_id=$1",[uid]))).rows;
  if(receipts.length!==2||receipts.some(r=>r.cards.length!==5||r.cost!==100||r.bonus_copy_card_id))throw Error('Invalid receipt');
  if((await b.evaluate('document.documentElement.scrollWidth>innerWidth')))throw Error('Mobile page overflow');
   await b.click('[data-testid=button-close-crate-rewards]');
   fs.mkdirSync(root+'/generated-artifacts/crate-art',{recursive:true});
   // Inject an image failure before loading this family; keep the same signed-in page.
   await b.cmd('Network.setCacheDisabled',{cacheDisabled:true});blockArt=true;
   await b.click('[data-testid=button-crate-water]');
   if(await b.evaluate("document.querySelector('[data-testid=checkbox-skip-animation]').checked"))await b.click('[data-testid=checkbox-skip-animation]');
   await b.fill('input[aria-label="Number of crates, 1 to 10"]','1');await b.click('[data-testid=button-buy-crate]');
   await b.wait("!!document.querySelector('[data-testid=crate-art-error]')",45000);
   const savedBeforeRetry=(await run(()=>db.query('select count(*)::int n from public.bf_crate_openings where user_id=$1',[uid]))).rows[0].n;
   blockArt=false;await b.click('[data-testid=button-retry-crate-art]');
   await b.wait("document.querySelector('[data-testid=crate-art-closed]')?.naturalWidth>0",45000);
   const savedAfterRetry=(await run(()=>db.query('select count(*)::int n from public.bf_crate_openings where user_id=$1',[uid]))).rows[0].n;
   if(savedBeforeRetry!==savedAfterRetry)throw Error('Retry created another purchase');
   await b.click('[data-testid=button-skip-opening]');await b.wait("document.querySelector('[role=dialog]').innerText.includes('Your haul')");
   await b.click('[data-testid=button-close-crate-rewards]');
   for(const[key,family]of [['earth','earth'],['water','water'],['fusion','general'],['air','air'],['mythic','mythic']]){
    await b.click(`[data-testid=button-crate-${key}]`);await b.wait("!!document.querySelector('[data-testid=button-buy-crate]')");
    if(await b.evaluate("document.querySelector('[data-testid=checkbox-skip-animation]').checked"))await b.click('[data-testid=checkbox-skip-animation]');
    await b.fill('input[aria-label="Number of crates, 1 to 10"]','1');
    await b.click('[data-testid=button-buy-crate]');await b.wait("document.querySelector('[data-testid=button-crate-tap]')?.disabled===false",45000);
    if(family){
     await b.wait(`document.querySelector('[data-testid=crate-art-closed]')?.dataset.crateFamily===${JSON.stringify(family)}&&document.querySelector('[data-testid=crate-art-closed]').naturalWidth>0`,45000);
     if(!await b.evaluate(`document.querySelector('[data-testid=crate-art-closed]').src.includes('${family}_closed-')`))throw Error('Wrong closed asset family');
    }else if(await b.evaluate("!!document.querySelector('[data-testid=crate-art-closed]')"))throw Error('Air must keep its original illustration');
    fs.writeFileSync(root+`/generated-artifacts/crate-art/${key}-closed-mobile.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
     for(let i=0;i<3;i++){
      await b.click('[data-testid=button-crate-tap]');
      await b.wait(`document.querySelector('[data-testid=button-crate-tap]')?.classList.contains('hits-${i+1}')`);
      const shake=await b.evaluate("(()=>{const e=document.querySelector('.cod-crate-wrap'),a=e.getAnimations()[0],fresh=e!==window.__lastCrateWrap;window.__lastCrateWrap=e;return {fresh,name:getComputedStyle(e).animationName,duration:a?.effect.getTiming().duration,frames:a?.effect.getKeyframes().map(f=>f.transform),transform:getComputedStyle(e).transform,disabled:document.querySelector('[data-testid=button-crate-tap]').disabled}})()");
      if(!shake.fresh||shake.name!=='cod-hit'||shake.duration!==420||!shake.frames.some(f=>f.includes('translateX(-9px)'))||!shake.frames.some(f=>f.includes('translateX(9px)')))throw Error('Each tap must restart the directional shake');
      if(i===2&&(!shake.disabled||await b.evaluate("!!document.querySelector('[data-testid=crate-art-open]')")))throw Error('Final tap must finish shaking before reveal and block extra taps');
      const movement=await b.evaluate("(()=>{const e=document.querySelector('.cod-crate-wrap'),a=e.getAnimations()[0];a.currentTime=60;const left=getComputedStyle(e).transform;a.currentTime=180;const right=getComputedStyle(e).transform;return {left,right}})()");
      if(movement.left===movement.right||movement.left==='none')throw Error('Crate shake frames did not visibly change its transform');
     }
    if(family){
     await b.wait(`document.querySelector('[data-testid=crate-art-open]')?.dataset.crateFamily===${JSON.stringify(family)}&&document.querySelector('[data-testid=crate-art-open]').naturalWidth>0`,15000);
     if(!await b.evaluate(`document.querySelector('[data-testid=crate-art-open]').src.includes('${family}_open-')`))throw Error('Wrong open asset family');
    }
    await sleep(900);
    if(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'))throw Error('Crate art caused mobile overflow');
    fs.writeFileSync(root+`/generated-artifacts/crate-art/${key}-open-mobile.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await b.click('[data-testid=button-close-crate-rewards]');
   }
   await run(()=>db.query("insert into public.bf_ranked_inventory(user_id,mythic_plus) values($1,1) on conflict(user_id) do update set mythic_plus=1",[uid]));
   await b.navigate('/ranked');await b.wait("document.querySelector('[data-testid=button-open-mythic]')?.disabled===false",30000);
   await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
   await b.cmd('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
   await b.evaluate("document.documentElement.dataset.theme='dark'");
   await b.click('[data-testid=button-open-mythic]');
   await b.wait("document.querySelector('[data-testid=crate-art-closed]')?.dataset.crateFamily==='mythic'&&document.querySelector('[data-testid=button-crate-tap]')?.disabled===false",45000);
    await b.click('[data-testid=button-crate-tap]');
    if(await b.evaluate("getComputedStyle(document.querySelector('.cod-crate-wrap')).animationName")!=='none')throw Error('Reduced motion must disable shaking');
    for(let i=1;i<3;i++)await b.click('[data-testid=button-crate-tap]');
   await b.wait("document.querySelector('[data-testid=crate-art-open]')?.dataset.crateFamily==='mythic'",15000);
   if(!await b.evaluate("document.querySelector('[role=dialog]').textContent.includes('Mythic+')"))throw Error('Wrong Mythic+ receipt');
   const bounds=await b.evaluate("(()=>{const r=document.querySelector('[role=dialog]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()");
   if(!bounds)throw Error('Desktop modal outside viewport');
   fs.writeFileSync(root+'/generated-artifacts/crate-art/mythic-plus-dark-desktop.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
   await b.click('[data-testid=button-close-crate-rewards]');
   console.log('PASS Mythic+ galaxy art, desktop dark/reduced-motion viewport, real failed-image retry, no duplicate purchase, skip from restored art.');
   console.log('PASS uploaded Earth/Water/Air/Mythic/general closed/open assets, authenticated private storage, three taps, mobile bounds and saved bulk/skip rewards.');
    console.log('PASS every tap restarts a visible directional shake, final shake precedes reveal, extra taps blocked, reduced-motion shaking disabled.');
  console.log('PASS: mobile shop shows Fusion Crate and 100-coin elemental prices; two-crate purchase costs 200, summary displays rewards, ten duplicates persist in native storage, no sixth-card bonus.');
 }finally{
  await Promise.race([serial,sleep(1500)]);b?.close();
   if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){if(tx)await db.query('rollback').catch(()=>{});await db.end();}
  if(uid){const d=await service.auth.admin.deleteUser(uid);if(d.error)console.error(d.error.message);}
  console.log('Loot and public discovery effects rolled back; synthetic account removed.');
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
