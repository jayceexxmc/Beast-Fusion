// Real Auth/admin RPCs; temporary retired parent keeps test variants out of loot.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const player=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
 const catalogId=crypto.randomUUID(),identity=`animal:${catalogId}`,name=`Variant QA ${crypto.randomBytes(4).toString('hex')}`,label='Moonlit QA';
 let uid,db,b,socket,context,cmd;
 try{
  const email=`variant-${crypto.randomBytes(6).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:`VariantQA${crypto.randomBytes(3).toString('hex')}`}});
  if(created.error)throw created.error;uid=created.data.user.id;
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  await db.query('insert into public.bf_admin_users(user_id) values($1)',[uid]);
  await db.query('begin');
  await db.query('insert into public.bf_shared_defaults(identity,retired) values($1,true)',[identity]);
  await db.query("insert into public.bf_animal_catalog(id,name,element,power,rarity,species,art_seed) values($1,$2,'Earth',6,'rare','cat',1)",[catalogId,name]);
  await db.query('commit');
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const waiters=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=waiters.get(m.id);if(p){waiters.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiters.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.navigate('/admin');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=toggle-admin-removed]')");
  await b.click('[data-testid=toggle-admin-removed]');await b.fill('[data-testid=input-admin-search]',name);
  await b.wait(`!!document.querySelector('[data-testid="button-admin-edit-${identity}"]')`);
  await b.click(`[data-testid="button-admin-edit-${identity}"]`);await b.wait("!!document.querySelector('[data-testid=button-admin-create-card-variant]')");
  await b.fill('[data-testid=input-admin-name]','Unsaved card draft');
  await b.click('[data-testid=button-admin-create-card-variant]');await b.wait("!!document.querySelector('[data-testid=dialog-admin-variants]')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=button-close-variants]').innerText"),'Back to card');
  await b.fill('[data-testid=input-new-variant-label]',label);await b.click('[data-testid=button-create-variant]');
  await b.wait(`Array.from(document.querySelectorAll('[data-testid^="input-variant-label-"]')).some(e=>e.value===${JSON.stringify(label)})`);
  const variant=(await db.query('select * from public.bf_card_variants where parent_identity=$1 and label=$2',[identity,label])).rows[0];
  assert.ok(variant);assert.equal(variant.created_by,uid);
  assert.equal((await db.query('select count(*)::int n from public.bf_crate_variant_pool where id=$1',[variant.id])).rows[0].n,0);
  assert.ok(await b.evaluate(`!!document.querySelector('[data-testid="input-variant-art-${variant.id}"]')`),'New variant exposes its own artwork uploader');
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
  await sleep(400);
  fs.writeFileSync('/tmp/beast-catalog-variant-mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await b.click('[data-testid=button-close-variants]');await b.wait("!!document.querySelector('[data-testid=input-admin-name]')");
  assert.equal(await b.evaluate("document.querySelector('[data-testid=input-admin-name]').value"),'Unsaved card draft');
  await b.click('[data-testid=button-admin-close]');
  await b.navigate('/admin');await b.wait("!!document.querySelector('[data-testid=toggle-admin-removed]')");
  await b.click('[data-testid=toggle-admin-removed]');await b.fill('[data-testid=input-admin-search]',name);
  await b.wait(`!!document.querySelector('[data-testid="button-admin-edit-${identity}"]')`);
  await b.click(`[data-testid="button-admin-edit-${identity}"]`);await b.click('[data-testid=button-admin-create-card-variant]');
  await b.wait(`!!document.querySelector('[data-testid="input-variant-label-${variant.id}"]')`);
  await b.cmd('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+2'),false);
  assert.deepEqual((await db.query('select name,power,element,rarity from public.bf_animal_catalog where id=$1',[catalogId])).rows[0],{name,power:6,element:'Earth',rarity:'rare'});
  const login=await player.auth.signInWithPassword({email,password});if(login.error)throw login.error;
  await db.query('delete from public.bf_admin_users where user_id=$1',[uid]);
  const denied=await player.rpc('bf_admin_variant',{p_action:'create',p_payload:{parent_identity:identity,label:'Unauthorized',request_id:crypto.randomUUID()}});
  assert.ok(denied.error,'Non-admin creation must fail');
  console.log('PASS: selected-card Create variant entry, correct parent, real saved variant/art uploader, reload persistence, preserved unsaved edits, mobile/desktop layout, unchanged base stats and server-enforced admin access.');
 }finally{
  b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();await player.auth.signOut();
  if(db){await db.query('rollback');await db.query('delete from public.bf_card_variants where parent_identity=$1',[identity]);await db.query('delete from public.bf_animal_catalog where id=$1',[catalogId]);await db.query('delete from public.bf_shared_defaults where identity=$1',[identity]);await db.end()}
  if(uid){const r=await service.auth.admin.deleteUser(uid);if(r.error)throw r.error}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
