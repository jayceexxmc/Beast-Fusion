// Real Auth; native Supabase admin RPCs executed in a rolled-back PG transaction.
// This isolates shared catalog changes from real players during browser testing.
const fs=require('node:fs'),crypto=require('node:crypto');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const dir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${dir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 let uid,db,b,tx=false,serial=Promise.resolve();
 const run=fn=>{const r=serial.then(fn);serial=r.catch(()=>{});return r;};
 try{
  const email=`curation-${crypto.randomBytes(5).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'CurationQA'+crypto.randomBytes(3).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  const u=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);
  db=new Client({connectionString:u.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});await db.connect();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.query('select public.initialize_profile()');
  // Private ephemeral inventory fixture; real authenticated HTTP equip/reload.
  const {rows:[style]}=await db.query("insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration) select $1,key,kind,gen_random_uuid() from public.bf_cosmetic_catalog where kind='border' order by key limit 1 returning id,key",[uid]);
  await db.query('begin');tx=true;
  await db.query('insert into public.bf_admin_users(user_id) values($1)',[uid]);
  const name='QA Catalog Goby '+crypto.randomBytes(3).toString('hex');
  const {rows:[{r:entry}]}=await db.query("select public.bf_admin_action('create_animal',$1::jsonb) r",[JSON.stringify({name,element:'Air',power:7,rarity:'common',species:'QA Goby'})]);
  const identity=entry.identity;
  const pages=await(await fetch('http://127.0.0.1:9230/json/list')).json();b=await browserTab(pages.find(p=>p.type==='page').id,9230);
  await b.cmd('Storage.clearDataForOrigin',{origin:'http://127.0.0.1',storageTypes:'all'});
  await b.cmd('Page.addScriptToEvaluateOnNewDocument',{source:"window.__qaSockets=[];const WS=window.WebSocket;window.WebSocket=class extends WS{constructor(...args){super(...args);window.__qaSockets.push(this)}};"});
  b.route(p=>{
   const fn=new URL(p.request.url).pathname.split('/').pop();
   if(p.request.method==='OPTIONS'||!/^bf_admin_[a-z_]+$/.test(fn)){void b.cmd('Fetch.continueRequest',{requestId:p.requestId});return;}
   void run(async()=>{
    await db.query('savepoint ui');
    try{
     const args=Object.entries(JSON.parse(p.request.postData||'{}'));
     if(args.some(([k])=>!/^p_[a-z_]+$/.test(k)))throw Error('Invalid RPC argument');
     const data=(await db.query(`select to_jsonb(public."${fn}"(${args.map(([k],i)=>`"${k}"=>$${i+1}`).join(',')})) r`,args.map(([,v])=>v))).rows[0].r;
     await db.query('release savepoint ui');
     await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
    }catch(e){
     await db.query('rollback to savepoint ui');
     await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:400,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify({message:e.message})).toString('base64')});
    }
   });
  });
  await b.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/rpc/bf_admin_*',requestStage:'Request'}]});
  await b.navigate('/admin');await b.wait("!!document.querySelector('input[type=email]')");
  await b.fill('input[type=email]',email);await b.fill('input[type=password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=input-admin-search]')");
  await b.fill('[data-testid=input-admin-search]',name);
  await b.click(`[data-testid="button-admin-edit-${identity}"]`);
  const select=async(selector,value)=>b.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await select('[data-testid=input-admin-element]','Water');await select('[data-testid=input-admin-rarity]','mythical');
  await b.fill('[data-testid=input-admin-power]','0');
  if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error('Mobile overflow');
  fs.writeFileSync('/tmp/beast-catalog-edit-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.click('[data-testid=button-admin-save]');
  await b.wait(`!!document.querySelector('[data-testid="row-admin-${identity}"]')?.innerText.includes('power 0')`);
  const changed=(await run(()=>db.query('select element,power,rarity from public.bf_animal_catalog where id=$1',[entry.id]))).rows[0];
  if(changed.element!=='Water'||changed.power!==0||changed.rarity!=='mythical')throw Error('Native metadata did not save');
  await b.click(`[data-testid="button-admin-edit-${identity}"]`);await b.click('[data-testid=button-admin-remove-catalog]');
  await b.wait("!!document.querySelector('[data-testid=confirm-admin-remove]')");
  await b.click('[data-testid=button-admin-keep]');
  if((await run(()=>db.query('select retired from public.bf_shared_defaults where identity=$1',[identity]))).rows[0].retired)throw Error('Cancel removed a card');
  await b.click('[data-testid=button-admin-remove-catalog]');await b.click('[data-testid=button-admin-confirm-remove]');
  await b.wait(`!document.querySelector('[data-testid="row-admin-${identity}"]')&&!document.querySelector('[data-testid=input-admin-name]')`);
  await b.click('[data-testid=toggle-admin-removed]');
  await b.click(`[data-testid="button-admin-edit-${identity}"]`);
  await b.wait("!!document.querySelector('[data-testid=button-admin-restore]')");
  fs.writeFileSync('/tmp/beast-catalog-restore-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.click('[data-testid=button-admin-restore]');
  await b.wait(`!document.querySelector('[data-testid="row-admin-${identity}"]')&&!document.querySelector('[data-testid=input-admin-name]')`);
  await b.click('[data-testid=toggle-admin-removed]');
  await b.wait(`!!document.querySelector('[data-testid="row-admin-${identity}"]')`);
  await b.navigate('/collection');await b.click('[data-testid=tab-collection-customize]');
  await b.click('[data-testid=button-cz-choose-border]');
  await b.click(`[data-testid=button-equip-${style.key}]`);
  await b.wait(`document.querySelector('[data-testid=slot-border]')?.innerText.includes('Empty slot')===false`);
  const assigned=(await run(()=>db.query('select card_id from public.bf_cosmetic_items where id=$1',[style.id]))).rows[0].card_id;
  if(!assigned)throw Error('Border did not equip');
  await b.wait(`document.querySelector('[data-testid=card-cz-preview]')?.className.includes(${JSON.stringify(style.key)})`);
  await b.click('[data-testid=button-cz-view-preview]');await sleep(600);
  fs.writeFileSync('/tmp/beast-cosmetics-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.navigate('/collection');await b.click('[data-testid=tab-collection-customize]');
  await b.click(`[data-testid=button-cz-card-${assigned}]`);
  await b.wait(`document.querySelector('[data-testid=card-cz-preview]')?.className.includes(${JSON.stringify(style.key)})`);
  if(!await b.evaluate("window.__qaSockets.some(s=>s.protocol==='vite-hmr')"))throw Error('Cannot verify hot refresh: Vite socket missing');
  await b.evaluate("window.__qaSockets.find(s=>s.protocol==='vite-hmr').dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type:'update',updates:[{type:'js-update',path:'/src/components/cosmetics-studio.tsx',acceptedPath:'/src/components/cosmetics-studio.tsx',timestamp:Date.now()}]})}))");
  await sleep(1800);
  await b.click('[data-testid=button-remove-border]');
  await b.wait("document.querySelector('[data-testid=slot-border]')?.innerText.includes('Empty slot')");
  console.log('PASS: real sign-in, mobile metadata editor saved Water/Mythical/Power 0, removal confirmation/cancellation, removed-card list and restore. Shared edits rolled back.');
  console.log('PASS: real authenticated HTTP border equip, visible preview class, persistence after reload, and removal after development hot refresh.');
 }finally{
  await Promise.race([serial,sleep(1500)]);b?.close();
  if(db){if(tx)await db.query('rollback').catch(()=>{});await db.end();}
  if(uid){const d=await service.auth.admin.deleteUser(uid);if(d.error)throw d.error;}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
