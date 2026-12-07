// Real Supabase sign-in, with authenticated game RPCs executed against the
// disposable Postgres engine. No test raids or fake players enter live Supabase.
// Start run_local.sh with BEAST_TEST_READY_FILE and BEAST_TEST_STOP_FILE first.
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const root=path.resolve(__dirname,'../../..');
const pgDir=fs.readdirSync(root+'/node_modules/.pnpm').find(x=>x.startsWith('pg@'));
const {Client}=require(root+'/node_modules/.pnpm/'+pgDir+'/node_modules/pg');
const service=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const ready='/tmp/task33-native-ready.json',stop='/tmp/task33-native-stop';
async function main(){
 let uid,seed,bridge,b,ws,context,cmd,chain=Promise.resolve();
 try{
  if(!fs.existsSync(ready))throw Error('Disposable SQL suite has not reached its ready file');
  const options=JSON.parse(fs.readFileSync(ready,'utf8'));
  if(options.database!=='beast_fusion_test'||!options.host.startsWith('/tmp/beast-fusion-test.'))throw Error('Unsafe test database');
  seed=new Client(options);await seed.connect();
  await seed.query('truncate public.bf_raid_events,public.bf_raid_requests cascade');
  const email=`raid-${crypto.randomUUID()}@example.test`,password=crypto.randomBytes(20).toString('hex');
  const created=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'RaidBrowser'+crypto.randomBytes(4).toString('hex')}});
  if(created.error)throw created.error;uid=created.data.user.id;
  await seed.query("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)",[uid,email,created.data.user.user_metadata]);
  await seed.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
  await seed.query('select public.initialize_profile()');
  await seed.query('insert into public.bf_admin_users(user_id)values($1)',[uid]);
  const cards=(await seed.query('select id from public.cards where owner_id=$1 order by id limit 2',[uid])).rows;
  for(const [i,c] of cards.entries())await seed.query('insert into public.bf_companions(card_id,user_id,level)values($1,$2,$3)',[c.id,uid,4-i]);
  await seed.query("update public.cards set element='Water',power=0 where id=$1",[cards[0].id]);
  await seed.query("insert into storage.objects(bucket_id,name,owner_id,metadata)values('catalog-art','catalog/browser-raid.png',$1,'{\"mimetype\":\"image/png\",\"size\":512}')",[uid]);
  const parent=(await seed.query("select 'animal:'||id identity from public.bf_animal_catalog where not public.bf_catalog_retired('animal:'||id) limit 1")).rows[0].identity;
  const week=(await seed.query("select to_char(date_trunc('week',clock_timestamp() at time zone 'UTC'),'YYYY-MM-DD') week")).rows[0].week;
  const config={request_id:crypto.randomUUID(),week,boss_identity:parent,prize_parent_identity:parent,prize_label:'Browser Raid Prize',prize_image_path:'catalog/browser-raid.png',boosted_element:'Water',publish:false};
  const event=(await seed.query('select public.bf_admin_raid_save($1) r',[config])).rows[0].r.id;

  // Real browser JWT checked on every intercepted request. Authorization and
  // scoring still execute in the actual SQL functions under authenticated role.
  bridge=new Client(options);await bridge.connect();await bridge.query('set role authenticated');
  const version=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  ws=new WebSocket(version.webSocketDebuggerUrl);await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no});
  let seq=0;const pending=new Map();
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}};
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  b.route(p=>{chain=chain.then(async()=>{
   if(p.request.method==='OPTIONS'){await b.cmd('Fetch.continueRequest',{requestId:p.requestId});return;}
   const url=new URL(p.request.url),name=url.pathname.split('/').pop();
   const auth=Object.entries(p.request.headers).find(([k])=>k.toLowerCase()==='authorization')?.[1];
   const checked=await service.auth.getUser(String(auth||'').replace(/^Bearer /i,''));
   if(checked.error||checked.data.user?.id!==uid)throw Error('Bridge requires real authenticated test account');
   await bridge.query('begin');await bridge.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
   let data,status=200;
   try{
    if(url.pathname.includes('/rpc/')){
     if(!/^(bf_[a-z_]+|initialize_profile)$/.test(name))throw Error('Unsupported test RPC');
     const args=JSON.parse(p.request.postData||'{}'),keys=Object.keys(args);
     if(keys.some(k=>!/^p_[a-z_]+$/.test(k)))throw Error('Invalid argument');
     const sql=`select public."${name}"(${keys.map((k,i)=>`"${k}":=$${i+1}`).join(',')}) r`;
     data=(await bridge.query(sql,keys.map(k=>args[k]))).rows[0].r;
    }else{
     if(!['profiles','cards','decks','matches'].includes(name)||p.request.method!=='GET')throw Error('Unsupported test query');
     const column=name==='profiles'?'id':'owner_id';
     data=(await bridge.query(`select * from public."${name}" where "${column}"=$1`,[uid])).rows;
     const accept=Object.entries(p.request.headers).find(([k])=>k.toLowerCase()==='accept')?.[1];
     if(String(accept).includes('object+json'))data=data[0]||null;
    }
    await bridge.query('commit');
   }catch(e){await bridge.query('rollback');data={message:e.message,code:'TEST_RPC_ERROR'};status=400;}
   await b.cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:status,responseHeaders:[
    {name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],
    body:Buffer.from(JSON.stringify(data)).toString('base64')});
  }).catch(async e=>{console.error('Native bridge:',e.message);await b.cmd('Fetch.failRequest',{requestId:p.requestId,errorReason:'Failed'}).catch(()=>{});});});
  await b.cmd('Fetch.enable',{patterns:[{urlPattern:'*/rest/v1/rpc/*'},{urlPattern:'*/rest/v1/profiles?*'},{urlPattern:'*/rest/v1/cards?*'},{urlPattern:'*/rest/v1/decks?*'},{urlPattern:'*/rest/v1/matches?*'}]});
  await b.cmd('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('beast-fusion-theme','dark')"});
  await b.navigate('/raid');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',email);await b.fill('[data-testid=input-password]',password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("!!document.querySelector('[data-testid=empty-raid]')");
  await b.navigate('/admin');await b.click('[data-testid=admin-tab-raid]');
  await b.click(`[data-testid=button-admin-raid-edit-${event}]`);
  await b.wait("!!document.querySelector('[data-testid=form-admin-raid]')");
  await b.click('[data-testid=button-admin-raid-draft]');
  await b.wait("!document.querySelector('[data-testid=form-admin-raid]')");
  await b.click(`[data-testid=button-admin-raid-edit-${event}]`);
  await b.click('[data-testid=button-admin-raid-publish]');
  await b.wait("!document.querySelector('[data-testid=form-admin-raid]')");
  if((await seed.query('select status from public.bf_raid_events where id=$1',[event])).rows[0].status!=='published')throw Error('Publish did not persist');
  await b.navigate('/');await b.wait("document.querySelector('[data-testid=home-raid-preview]')?.innerText.includes('0 dmg')");
  await b.navigate('/raid');await b.wait("!!document.querySelector('[data-testid=section-raid-picker]')");
  await b.click(`[data-testid=button-raid-pet-${cards[0].id}]`);await b.click('[data-testid=button-raid-assign]');
  await b.wait("!!document.querySelector('[data-testid=row-raid-me]')");
  await b.cmd('Page.reload');await b.wait(`document.querySelector('[data-testid=button-raid-pet-${cards[0].id}]')?.disabled===true`);
  const afterAssign=(await seed.query('select pet from public.bf_raid_participants where event_id=$1 and user_id=$2',[event,uid])).rows[0].pet;
  if(afterAssign.level!==4||afterAssign.rate!==8)throw Error('Enrollment used incorrect level/boost');
  await b.click(`[data-testid=button-raid-pet-${cards[1].id}]`);await b.click('[data-testid=button-raid-assign]');
  await b.wait("!document.querySelector('[data-testid=button-raid-assign]')?.disabled");
  // Simulate past enrollment in the isolated DB, then invoke the real worker.
  await seed.query("update public.bf_raid_participants set joined_at=date_trunc('hour',clock_timestamp())-interval '30 minutes' where event_id=$1",[event]);
  await seed.query("insert into public.bf_raid_rates(event_id,user_id,effective_at,pet)select event_id,user_id,date_trunc('hour',clock_timestamp())-interval '30 minutes',pet from public.bf_raid_participants where event_id=$1",[event]);
  await seed.query("update public.bf_raid_events set last_tick_at=greatest(starts_at,date_trunc('hour',clock_timestamp())-interval '1 hour') where id=$1",[event]);
  const race=new Client(options);await race.connect();
  await Promise.all([seed.query('select public.bf_raid_advance()'),race.query('select public.bf_raid_advance()')]);await race.end();
  await b.click('[data-testid=button-raid-refresh]');
  await b.wait("document.querySelector('[data-testid=status-raid-qualification]')?.innerText.includes('Qualified')");
  const parallel=async(role,sql,args=[])=>{
   const client=new Client(options);await client.connect();
   try{await client.query('begin');await client.query(`set local role ${role}`);
    await client.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
    const result=await client.query(sql,args);await client.query('commit');return result.rows[0]?.r;
   }finally{await client.end();}
  };
  const nonce=crypto.randomUUID();
  const histories=Number((await seed.query('select count(*) n from public.bf_raid_rates where event_id=$1 and user_id=$2',[event,uid])).rows[0].n);
  await Promise.all([1,2].map(()=>parallel('authenticated','select public.bf_raid_assign($1,$2,$3) r',[event,cards[0].id,nonce])));
  if(Number((await seed.query('select count(*) n from public.bf_raid_rates where event_id=$1 and user_id=$2',[event,uid])).rows[0].n)!==histories+1)throw Error('Concurrent enrollment replay created duplicate history');
  const past=crypto.randomUUID(),prize=crypto.randomUUID();
  await seed.query('begin');await seed.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  await seed.query('update public.cards set copies=2 where id=any($1::uuid[])',[cards.map(c=>c.id)]);
  await seed.query('insert into public.bf_care_wallets(user_id,fusion_cells) values($1,1) on conflict(user_id) do update set fusion_cells=greatest(public.bf_care_wallets.fusion_cells,1)',[uid]);
  const fusion=(await seed.query(`insert into public.cards(owner_id,name,element,secondary_element,power,category,recipe,fusion_duplicate_confirmed,image_path,description)
   values($1,'Archived raid source','Air','Water',0,'Fusion',jsonb_build_object('parents',to_jsonb($2::uuid[])),true,'private/never-copy','PRIVATE NOTES')
   returning id,discovery_identity`,[uid,cards.map(c=>c.id)])).rows[0];
  await seed.query('insert into public.bf_companions(card_id,user_id,level) values($1,$2,2)',[fusion.id,uid]);
  await seed.query('commit');
  await seed.query(`insert into public.bf_raid_events(id,starts_at,ends_at,boss,last_tick_at,base_snapshot)
   select $1,starts_at-interval '7 days',starts_at,boss,starts_at-interval '1 hour',public.bf_raid_base_snapshot($3) from public.bf_raid_events where id=$2`,[past,event,fusion.discovery_identity]);
  await seed.query(`insert into public.bf_card_variants(id,parent_identity,label,image_path,raid_event_id,created_by,create_request)
   select $1,$5,'Race test prize',image_path,$2,$4,gen_random_uuid() from public.bf_card_variants where raid_event_id=$3`,[prize,past,event,uid,fusion.discovery_identity]);
  await seed.query("update public.bf_raid_events set prize_variant_id=$1,status='published' where id=$2",[prize,past]);
  await seed.query(`insert into public.bf_raid_participants(event_id,user_id,card_id,joined_at,pet)
   select $1,$2,$3,ends_at-interval '30 minutes',public.bf_raid_pet($3,$2,null) from public.bf_raid_events where id=$1`,[past,uid,cards[0].id]);
  await seed.query(`insert into public.bf_raid_rates(event_id,user_id,effective_at,pet)
   select event_id,user_id,joined_at,pet from public.bf_raid_participants where event_id=$1`,[past]);
  await Promise.all([1,2].map(()=>parallel('service_role','select public.bf_raid_advance() r')));
  const awards=(await seed.query('select message_id,coin_share+top_bonus amount from public.bf_raid_awards where event_id=$1',[past])).rows;
  if(awards.length!==1)throw Error('Concurrent settlement did not create exactly one entitlement');
  await parallel('authenticated','select public.bf_raid_assign($1,$2,$3) r',[event,fusion.id,crypto.randomUUID()]);
  // Simulate trusted account/catalog maintenance, not a client deletion.
  await seed.query("select set_config('request.jwt.claim.sub','',false)");
  await seed.query('delete from public.cards where discovery_identity=$1',[fusion.discovery_identity]);
  const stopped=(await seed.query('select card_id,pet from public.bf_raid_participants where event_id=$1 and user_id=$2',[event,uid])).rows[0];
  if(stopped.card_id!==null||stopped.pet.rate!==0)throw Error('A removed pet could continue contributing');
  await parallel('authenticated','select public.bf_raid_assign($1,$2,$3) r',[event,cards[0].id,crypto.randomUUID()]);
  const oldBalance=Number((await seed.query('select balance from public.bf_wallets where user_id=$1',[uid])).rows[0]?.balance||0);
  const claims=await Promise.all([1,2].map(()=>parallel('authenticated','select public.bf_inbox_claim($1) r',[awards[0].message_id])));
  if(claims.filter(r=>r.already_applied).length!==1)throw Error('Concurrent claims did not return one replay');
  const balance=Number((await seed.query('select balance from public.bf_wallets where user_id=$1',[uid])).rows[0].balance);
  if(balance!==oldBalance+Number(awards[0].amount))throw Error('Concurrent coin reward applied more than once');
  if(Number((await seed.query('select count(*) n from public.bf_variant_ownership where user_id=$1 and variant_id=$2',[uid,prize])).rows[0].n)!==1)throw Error('Concurrent variant reward duplicated');
  const restored=(await seed.query('select power,category,secondary_element,image_path,description from public.cards where owner_id=$1 and discovery_identity=$2',[uid,fusion.discovery_identity])).rows[0];
  if(!restored||restored.power!==0||restored.category!=='Fusion'||restored.secondary_element!=='Water'||restored.image_path||restored.description==='PRIVATE NOTES')throw Error('Archived fusion restoration did not preserve public stats/private art isolation');
  console.log('PASS concurrent enrollment, settlement, and coin/variant claims under authenticated/service-only roles');
  await b.evaluate('window.__raidReloadGuard=true');
  await b.cmd('Page.reload');await b.wait("!window.__raidReloadGuard && document.readyState==='complete' && document.querySelector('[data-testid=status-raid-qualification]')?.innerText.includes('Qualified')");
  fs.mkdirSync(root+'/generated-artifacts/raid-tests',{recursive:true});
  for(const theme of ['dark','light']){
   if(theme==='light')await b.click('[data-testid=button-theme-toggle]');
   if(await b.evaluate('document.documentElement.scrollWidth>innerWidth'))throw Error(`${theme} phone overflow`);
   await b.cmd('Runtime.evaluate',{expression:"window.scrollTo(0,0)"});
   fs.writeFileSync(root+`/generated-artifacts/raid-tests/${theme}.png`,Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png'})).data,'base64'));
  }
  const integrity=await seed.query('select e.total_damage,(select coalesce(sum(damage),0) from public.bf_raid_ticks where event_id=e.id) ledger from public.bf_raid_events e where id=$1',[event]);
  if(integrity.rows[0].total_damage!==integrity.rows[0].ledger)throw Error('Concurrent workers duplicated damage');
  console.log('PASS: real Auth + isolated authoritative RPCs; empty raid, admin draft/publish/freeze, Home preview, enrollment, reload, pet switch, two concurrent workers, qualification and dark/light 390px layouts.');
 }catch(e){if(b)console.error('Raid UI failure:',await b.evaluate('document.body.innerText.slice(0,700)').catch(()=>''));throw e;}
 finally{
  await chain;b?.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});ws?.close();
  if(bridge)await bridge.end();if(seed)await seed.end();if(uid)await service.auth.admin.deleteUser(uid);
  // Caller owns the native server; keep it for debugging/reuse until explicit stop.
 }
}
main().catch(e=>{console.error('Raid test failed:',e.message);process.exitCode=1});
