const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {createClient}=require('../node_modules/@supabase/supabase-js');
const {browserTab,sleep}=require('./browser-test-tools.cjs');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
const xpAt=l=>l<=100?100*(l-1)+25*(l-1)*(l-2):252450+(l-100)*5000;
async function main(){
 const admin=createClient(process.env.VITE_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const users=[];let b,socket,context,cmd;
 const query=(s,v)=>db.query(s,v),one=async(s,v)=>(await query(s,v)).rows[0];
 const asUser=async(uid,fn,args=[])=>{
  await query('set local role authenticated');await query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  try{return (await one(`select public.${fn}(${args.map((_,i)=>'$'+(i+1)).join(',')}) value`,args)).value}finally{await query('reset role')}
 };
 const denied=async(uid,sql,args=[])=>{
  await query('savepoint denied');await query('set local role authenticated');await query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);let error;
  try{await query(sql,args)}catch(e){error=e}
  await query('rollback to savepoint denied');await query('reset role');assert(error,'Expected denial');
 };
 try{
  await db.connect();
  for(let n=0;n<2;n++){
   const email=`level-${crypto.randomBytes(7).toString('hex')}@example.test`,password=crypto.randomBytes(24).toString('base64url');
   const c=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username:'LevelQA'+crypto.randomBytes(3).toString('hex')}});if(c.error)throw c.error;
   const client=createClient(process.env.VITE_SUPABASE_URL,process.env.VITE_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
   const session=await client.auth.signInWithPassword({email,password});if(session.error)throw session.error;
   users.push({id:c.data.user.id,email,password,client});const init=await client.rpc('initialize_profile');if(init.error)throw init.error;
  }
  const [u,v]=users;
  await query('begin');
  const initial=await asUser(u.id,'bf_level_reward_state');
  assert.equal(initial.level,1);assert.equal(initial.cycle,1);assert.equal(initial.xp_required,100);
  assert.deepEqual(initial.milestones.map(m=>[m.level,m.rarity]),[[10,'uncommon'],[20,'rare'],[30,'epic'],[40,'mythical'],[50,null]]);
  assert(initial.milestones.every(m=>m.status==='locked'));assert.equal(initial.per_level_coins,100);
  const coinsBefore=(await one('select balance from public.bf_wallets where user_id=$1',[u.id]))?.balance??'0';
  await query('update public.profiles set level=205,total_xp=$2 where id=$1',[u.id,xpAt(205)+50]);
  assert.equal((await one('select count(*)::int n from public.bf_level_rewards where user_id=$1',[u.id])).n,20);
  const coinsEarned=(await one('select balance from public.bf_wallets where user_id=$1',[u.id])).balance;
  assert.equal(coinsEarned-coinsBefore,20400);
  // Simulate an existing player's historical levels with no milestone ledger.
  await query('delete from public.bf_level_rewards where user_id=$1',[u.id]);
  const result=await asUser(u.id,'bf_level_rewards_collect');
  assert.equal(result.just_awarded.length,20);assert.equal(result.pending_count,0);assert.equal(result.cycle,5);
  assert.equal(result.xp_in_level,50);assert.equal(result.xp_required,5000);
  const cards=result.just_awarded.filter(m=>m.kind==='card'),vouchers=result.just_awarded.filter(m=>m.kind==='voucher');
  assert.equal(cards.length,16);assert.equal(vouchers.length,4);assert.equal(new Set(vouchers.map(m=>m.voucher_id)).size,4);
  assert(cards.every(m=>m.card.rarity===m.rarity&&m.preferred_new));
  for(const m of cards){const t=await one('select power,element from public.bf_crate_animal_pool where id=$1',[m.card.source_catalog_id]);assert.equal(m.card.power,t.power);assert.equal(m.card.element,t.element)}
  assert.equal((await one('select balance from public.bf_wallets where user_id=$1',[u.id])).balance,coinsEarned,'Past coin rewards must not be re-paid');
  const again=await asUser(u.id,'bf_level_rewards_collect');assert.equal(again.just_awarded.length,0);
  const past=await asUser(u.id,'bf_level_reward_state',[1]);assert(past.milestones.every(m=>m.status==='awarded'));
  const future=await asUser(u.id,'bf_level_reward_state',[6]);assert(future.milestones.every(m=>m.status==='locked'));
  assert.deepEqual(future.milestones.map(m=>m.level),[260,270,280,290,300]);
  const other=await asUser(v.id,'bf_level_reward_state');assert.equal(other.level,1);assert(other.milestones.every(m=>m.card===null));
  await denied(v.id,"insert into public.bf_level_rewards(user_id,level,kind,rarity) values($1,10,'card','uncommon')",[v.id]);
  await denied(v.id,'update public.profiles set level=100,total_xp=100000 where id=$1',[v.id]);
  await denied(v.id,'select public.bf_level_record($1,100)',[v.id]);
  await denied(v.id,"select public.bf_ranked_action('submit_custom',$1::jsonb)",[JSON.stringify({id:vouchers[0].voucher_id,name:'No',description:'PG',power:0,element:'Earth',request_id:crypto.randomUUID()})]);
  await asUser(u.id,'bf_ranked_action',['submit_custom',JSON.stringify({id:vouchers[0].voucher_id,name:'Level Reward Test',description:'A PG custom card from a level voucher.',power:0,element:'Earth',request_id:crypto.randomUUID()})]);
  const redeemed=await one('select status,source,power from public.bf_ranked_custom_requests where id=$1',[vouchers[0].voucher_id]);assert.deepEqual(redeemed,{status:'pending',source:'level',power:0});
  // No eligible art: retain cards and still deliver the earned voucher.
  await query('savepoint empty_pool');await query('update public.bf_catalog_presentation set art_only=true');
  await query("update public.bf_shared_defaults set image_path=null where identity like 'animal:%'");
  await query('update public.profiles set level=251,total_xp=$2 where id=$1',[u.id,xpAt(251)]);
  const empty=await asUser(u.id,'bf_level_rewards_collect');assert.equal(empty.pending_count,4);
  assert.equal(empty.just_awarded.length,1);assert.equal(empty.just_awarded[0].level,250);assert.equal(empty.just_awarded[0].kind,'voucher');
  assert(Object.values(empty.odds).every(o=>o.pool_count===0&&o.per_card_percent===0));
  await query('rollback to savepoint empty_pool');
  // When every eligible rare species is owned, grant a legal duplicate with unchanged stats.
  await query(`insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description)
   select $1,a.name,a.element,a.power,'Animal',a.rarity,a.id,a.species,a.art_seed,'QA rollback fixture'
   from public.bf_crate_animal_pool a where a.rarity='rare' and not exists(select 1 from public.cards c where c.owner_id=$1 and c.source_catalog_id=a.id)`,[u.id]);
  await query('update public.profiles set level=270,total_xp=$2 where id=$1',[u.id,xpAt(270)]);
  const fallback=await asUser(u.id,'bf_level_rewards_collect');
  const duplicates=fallback.just_awarded.filter(m=>m.rarity==='rare');assert.equal(duplicates.length,2);
  assert(duplicates.every(m=>m.preferred_new===false&&m.card.copies>=2));
  assert.equal(fallback.odds.rare.duplicate_fallback,true);
  await query("update public.cards set copies=99 where owner_id=$1 and rarity='rare'",[u.id]);
  await query('update public.profiles set level=320,total_xp=$2 where id=$1',[u.id,xpAt(320)]);
  const capped=await asUser(u.id,'bf_level_rewards_collect');assert.equal(capped.pending_count,1);assert.equal(capped.odds.rare.pool_count,0);
  await query('rollback'); // Includes all random grants and global first-discovery effects.

  // Separate committed private historical receipts for concurrent voucher collection and browser checks.
  await query('begin');await query('update public.profiles set level=51,total_xp=$2 where id=$1',[v.id,xpAt(51)]);
  for(const [level,tier]of [[10,'uncommon'],[20,'rare'],[30,'epic'],[40,'mythical']]){
   const t=await one('select * from public.bf_crate_animal_pool where rarity=$1 limit 1',[tier]);
   const snapshot={...t,id:crypto.randomUUID(),owner_id:v.id,category:'Animal',copies:1,elements:[t.element],source_catalog_id:t.id,image_path:null,recipe:[],description:'Historical private QA receipt',created_at:new Date().toISOString()};
   await query("update public.bf_level_rewards set status='awarded',card=$3::jsonb,preferred_new=true,awarded_at=clock_timestamp() where user_id=$1 and level=$2",[v.id,level,JSON.stringify(snapshot)]);
  }
  await query('commit');
  const concurrent=await Promise.all([v.client.rpc('bf_level_rewards_collect'),v.client.rpc('bf_level_rewards_collect')]);
  for(const r of concurrent)if(r.error)throw r.error;
  assert.equal(concurrent.reduce((n,r)=>n+r.data.just_awarded.length,0),1);
  assert.equal((await one("select count(*)::int n from public.bf_ranked_custom_requests where user_id=$1 and source='level'",[v.id])).n,1);
  // Browser startup must automatically deliver the next earned voucher, not past coins.
  await query('begin');await query('update public.profiles set level=101,total_xp=$2 where id=$1',[v.id,xpAt(101)]);
  await query(`update public.bf_level_rewards a set status='awarded',card=b.card,preferred_new=true,awarded_at=clock_timestamp()
   from public.bf_level_rewards b where a.user_id=$1 and b.user_id=a.user_id and a.level=b.level+50 and b.level<50`,[v.id]);
  await query('commit');
  const browserInfo=await(await fetch('http://127.0.0.1:9230/json/version')).json();
  socket=new WebSocket(browserInfo.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
  let seq=0;const pending=new Map();socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data)),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}});
  cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))});
  context=(await cmd('Target.createBrowserContext')).browserContextId;
  b=await browserTab((await cmd('Target.createTarget',{url:'about:blank',browserContextId:context})).targetId,9230);
  await b.navigate('/levels');await b.wait("!!document.querySelector('[data-testid=input-email]')");
  await b.fill('[data-testid=input-email]',v.email);await b.fill('[data-testid=input-password]',v.password);await b.click('[data-testid=button-auth-submit]');
  await b.wait("document.querySelector('[data-testid=text-level]')?.textContent==='101'",30000);
  await sleep(600);
  assert.equal((await one("select count(*)::int n from public.bf_ranked_custom_requests where user_id=$1 and source='level'",[v.id])).n,2);
  await b.click('[data-testid=button-cycle-prev]');await b.wait("!!document.querySelector('[data-testid=milestone-100].lv-awarded')",30000);
  await b.click('a[href="/ranked#custom-card"]');await b.wait("!!document.querySelector('#custom-card')",30000);
  assert(await b.evaluate("document.querySelector('#custom-card').textContent.includes('account level voucher')"));
  await b.navigate('/');await b.wait("!!document.querySelector('[data-testid=link-home-lifetime-xp]')",30000);
  await b.click('[data-testid=link-home-lifetime-xp]');await b.wait("document.querySelector('[data-testid=text-level]')?.textContent==='101'",30000);
  await b.navigate('/profile');await b.wait("!!document.querySelector('a[href=\"/levels\"].soft-panel')",30000);
  await b.click('a[href="/levels"].soft-panel');await b.wait("document.querySelector('[data-testid=text-level]')?.textContent==='101'",30000);
  await b.evaluate('window.__oldTrackerDocument=1');await b.cmd('Page.reload');
  await b.wait("window.__oldTrackerDocument!==1&&document.querySelector('[data-testid=text-level]')?.textContent==='101'",30000);
  fs.mkdirSync(root+'/generated-artifacts/level-rewards',{recursive:true});
  fs.writeFileSync(root+'/generated-artifacts/level-rewards/mobile.png',Buffer.from((await b.cmd('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'));
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'),false);
  console.log('PASS account coins, XP math, retroactive/repeating milestones, exact tiers/Power, new-card preference, duplicate fallback/copy cap, pending empty pools, vouchers, ownership/RLS, retries/concurrent deduplication and signed-in mobile tracker.');
 }finally{
  if(b)b.close();if(context)await cmd('Target.disposeBrowserContext',{browserContextId:context});socket?.close();
  await query('rollback').catch(()=>{});await db.end();
  for(const u of users){await u.client.auth.signOut();const deleted=await admin.auth.admin.deleteUser(u.id);if(deleted.error)throw deleted.error}
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
