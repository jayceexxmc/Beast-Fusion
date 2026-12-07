// Real Auth, crafting and discovery RPCs. Unique test recipe is retired before
// crafting so no public catalog/drop can receive the temporary fusion.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=require('node:path').resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@'));
const {Client}=require(root+`/node_modules/.pnpm/${pgDir}/node_modules/pg`);
const options="Array.from(document.querySelector('[data-testid=select-fusion-first]').options).map(e=>e.value).filter(Boolean)";
async function main(){
 const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const clients=[],users=[],tabs=[],contexts=[];let db,socket,cmd,identity;
 try{
  db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});await db.connect();
  for(const prefix of ['FirstFinder','LaterOwner']){
   const tag=crypto.randomBytes(4).toString('hex'),email=`fusion-${tag}@example.test`,password=crypto.randomBytes(24).toString('base64url'),username=prefix+tag;
   const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username}});if(created.error)throw created.error;
   const uid=created.data.user.id;users.push({uid,email,password,username});
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});clients.push(client);
   const login=await client.auth.signInWithPassword({email,password});if(login.error)throw login.error;
   const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
   await db.query('update public.profiles set username=$1 where id=$2',[username,uid]);
   await db.query('update public.cards set copies=1 where owner_id=$1',[uid]);
  }
  const a=users[0],b=users[1],parents=[];
  for(let i=0;i<4;i++){
   const r=await db.query("insert into public.cards(owner_id,name,category,element,power,copies,rarity) values($1,$2,'Animal',$3,$4,$5,'common') returning id",[a.uid,`Private ingredient ${i}`,['Earth','Water','Air','Earth'][i],[0,4,7,10][i],i===3?1:3]);
   parents.push(r.rows[0].id);
  }
  identity=(await db.query("select public.bf_recipe_identity(jsonb_build_object('parents',to_jsonb($1::uuid[]))) identity",[parents.slice(0,2)])).rows[0].identity;
  await db.query('insert into public.bf_shared_defaults(identity,retired) values($1,true)',[identity]);
  await db.query('insert into public.bf_care_wallets(user_id,fusion_cells) values($1,3) on conflict(user_id) do update set fusion_cells=3',[a.uid]);
  const meta=await(await fetch('http://127.0.0.1:9230/json/version')).json();socket=new WebSocket(meta.webSocketDebuggerUrl);let seq=0;const waiters=new Map();
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
  socket.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=waiters.get(m.id);if(p){waiters.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiters.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  async function session(user,path){
   const context=(await cmd('Target.createBrowserContext')).browserContextId;contexts.push(context);
   const tab=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);tabs.push(tab);
   await tab.cmd('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   await tab.navigate(path);await tab.wait("!!document.querySelector('[data-testid=input-email]')");
   await tab.fill('[data-testid=input-email]',user.email);await tab.fill('[data-testid=input-password]',user.password);await tab.click('[data-testid=button-auth-submit]');return tab;
  }
  const ui=await session(a,'/fusion');await ui.wait("!!document.querySelector('[data-testid=select-fusion-first]')");
  assert.deepEqual((await ui.evaluate(options)).sort(),parents.slice(0,3).sort());
  async function choose(tab,slot,id){await tab.evaluate(`(()=>{const e=document.querySelector('[data-testid=select-fusion-${slot}]');e.value=${JSON.stringify(id)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`)}
  await choose(ui,'first',parents[0]);
  assert.equal(await ui.evaluate(`!!document.querySelector('[data-testid=select-fusion-second] option[value="${parents[0]}"]')`),false);
  await choose(ui,'second',parents[1]);await choose(ui,'third',parents[2]);
  assert.deepEqual(await ui.evaluate(options),[parents[0]]);
  await choose(ui,'third','');
  const name='Private QA Fusion '+crypto.randomBytes(3).toString('hex');
  await ui.fill('[data-testid=input-fusion-name]',name);await ui.wait("!document.querySelector('[data-testid=button-create-fusion]').disabled");
  await ui.click('[data-testid=button-create-fusion]');await ui.wait("document.querySelector('[data-testid=input-fusion-name]')?.value === ''");
  await ui.navigate('/collection');
  const fusion=(await db.query('select * from public.cards where owner_id=$1 and name=$2',[a.uid,name])).rows[0];assert.ok(fusion);assert.equal(fusion.power,0);
  assert.deepEqual((await db.query('select copies from public.cards where id=any($1::uuid[]) order by id',[parents.slice(0,2)])).rows.map(r=>r.copies),[2,2]);
  assert.equal((await db.query('select fusion_cells from public.bf_care_wallets where user_id=$1',[a.uid])).rows[0].fusion_cells,2);
  async function open(tab){
   await tab.wait(`Array.from(document.querySelectorAll('.card-name')).some(e=>e.textContent===${JSON.stringify(name)})`);
   await tab.evaluate(`Array.from(document.querySelectorAll('.card-name')).find(e=>e.textContent===${JSON.stringify(name)}).closest('button').click()`);
   await tab.wait(`document.querySelector('[data-testid=text-fusion-founder]')?.innerText.includes(${JSON.stringify(a.username)})`);
   assert.ok(await tab.evaluate("(()=>{const r=document.querySelector('[aria-labelledby=card-dialog-title]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"));
  }
  await open(ui);await sleep(400);
  fs.writeFileSync('/tmp/beast-fusion-first-discovery-mobile.png',Buffer.from((await ui.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const first=await clients[0].rpc('bf_collection_fusion_discovery',{p_card:fusion.id});if(first.error)throw first.error;assert.equal(first.data.founder_username,a.username);
  const denied=await clients[1].rpc('bf_collection_fusion_discovery',{p_card:fusion.id});assert.ok(denied.error);
  const animal=await clients[0].rpc('bf_collection_fusion_discovery',{p_card:parents[0]});assert.ok(animal.error);
  const anonymous=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
  assert.ok((await anonymous.rpc('bf_collection_fusion_discovery',{p_card:fusion.id})).error);
  // Trusted reward-snapshot fixture: later owner has no access to A's parents.
  await db.query("select set_config('bf.rank_reward_grant',$1,false)",[b.uid]);
  const copy=(await db.query("insert into public.cards(owner_id,name,category,element,power,recipe,discovery_identity,rarity) select $1,name,category,element,power,recipe,discovery_identity,rarity from public.cards where id=$2 returning id",[b.uid,fusion.id])).rows[0].id;
  await db.query("select set_config('bf.rank_reward_grant','',false)");
  const later=await clients[1].rpc('bf_collection_fusion_discovery',{p_card:copy});if(later.error)throw later.error;assert.equal(later.data.founder_username,a.username);
  const uiB=await session(b,'/collection');await open(uiB);
  await uiB.click('[aria-label=\"Close card details\"]');await uiB.navigate('/fusion');
  await uiB.wait("document.body?.innerText.includes('Two spare lineages needed')");assert.equal(await uiB.evaluate("!!document.querySelector('[data-testid=select-fusion-first]')"),false);
  await db.query('delete from public.bf_discoveries where identity=$1',[identity]);
  await uiB.navigate('/collection');await uiB.wait(`Array.from(document.querySelectorAll('.card-name')).some(e=>e.textContent===${JSON.stringify(name)})`);
  await uiB.evaluate(`Array.from(document.querySelectorAll('.card-name')).find(e=>e.textContent===${JSON.stringify(name)}).closest('button').click()`);
  await uiB.wait("document.querySelector('[data-testid=text-fusion-founder]')?.innerText.includes('not recorded')");
  console.log('PASS: only three usable duplicate ingredients, selected-card exclusions in all slots, actual two-card crafting with Power 0 and preserved last copies, first-founder Collection UI on two accounts, own-copy lookup without ingredient access, owner/auth/category enforcement, explicit missing credit, insufficient duplicates and mobile dialog bounds.');
 }finally{
  for(const tab of tabs)tab.close();for(const context of contexts)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  if(db){if(identity){await db.query('delete from public.bf_discoveries where identity=$1',[identity]);await db.query('delete from public.bf_shared_defaults where identity=$1',[identity])}await db.end()}
  for(const client of clients)await client.auth.signOut();
  for(const user of [...users].reverse()){
   let error;
   for(let attempt=0;attempt<4;attempt++){const r=await service.auth.admin.deleteUser(user.uid);error=r.error;if(!error)break;await sleep(500)}
   if(error)throw error;
  }
 }
}
main().catch(e=>{console.error(e.stack || e.message);process.exitCode=1});
