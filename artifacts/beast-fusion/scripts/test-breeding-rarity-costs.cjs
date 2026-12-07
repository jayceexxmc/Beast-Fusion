const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../../..');
const {Client}=require(path.resolve(root,'node_modules/.pnpm',fs.readdirSync(root+'/node_modules/.pnpm').find(n=>n.startsWith('pg@')),'node_modules/pg'));
async function main(){
 const db=new Client({connectionString:process.env.SUPABASE_DATABASE_URL,ssl:{ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8'),rejectUnauthorized:true}});
 const q=(s,v)=>db.query(s,v),one=async(s,v)=>(await q(s,v)).rows[0];
 const uid=crypto.randomUUID(),cid=crypto.randomUUID(),expected={common:0,uncommon:0,rare:5,epic:10,legendary:15,mythical:20};
 const act=async(action,payload={})=>{
  await q('savepoint action');
  try{
   await q('set local role authenticated');await q("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true)",[uid]);
   const r=await one('select public.bf_care_action($1,$2) state',[action,JSON.stringify({request_id:crypto.randomUUID(),...payload})]);
   await q('reset role');await q('release savepoint action');return r.state;
  }catch(e){await q('rollback to savepoint action');await q('release savepoint action');throw e}
 };
 try{
  await db.connect();await q('begin');
  await q("insert into auth.users(id,aud,role,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values($1,'authenticated','authenticated',$2,now(),'{}','{}')",[uid,'breed-cost-'+uid+'@example.test']);
  await q("insert into public.cards(id,owner_id,name,category,element,power,rarity,copies,art_seed) values($1,$2,'Breeding Cost QA','Animal','Air',0,'common',1,17)",[cid,uid]);
  await act('select',{card_id:cid});
  for(const [rarity,bonus] of Object.entries(expected)){
   await q('delete from public.bf_care_breeding where user_id=$1',[uid]);await q('update public.cards set rarity=$1 where id=$2',[rarity,cid]);
   const before=await one('select food from public.bf_care_wallets where user_id=$1',[uid]);
   await act('prepare_breed',{food_required:0,rarity:'common'});
   const b=await one('select * from public.bf_care_breeding where user_id=$1',[uid]);assert(b.food_required>=3+bonus&&b.food_required<=15+bonus);
   assert.equal((await one('select food from public.bf_care_wallets where user_id=$1',[uid])).food,before.food);
   await act('prepare_breed',{food_required:0});assert.equal((await one('select food_required from public.bf_care_breeding where user_id=$1',[uid])).food_required,b.food_required);
   console.log(`PASS ${rarity}: ${3+bonus}–${15+bonus} food, authoritative persisted quote, no charge/reroll on prepare.`);
  }
  const b=await one('select * from public.bf_care_breeding where user_id=$1',[uid]);
  await q('update public.bf_care_wallets set food=$1 where user_id=$2',[b.food_required-1,uid]);
  await assert.rejects(()=>act('start_breed',{task_id:b.id,food_required:0}),/You need .* food/);
  assert.equal((await one('select started_at from public.bf_care_breeding where user_id=$1',[uid])).started_at,null);
  await q('update public.bf_care_wallets set food=100 where user_id=$1',[uid]);
  const req=crypto.randomUUID();await act('start_breed',{task_id:b.id,request_id:req});
  assert.equal((await one('select food from public.bf_care_wallets where user_id=$1',[uid])).food,100-b.food_required);
  await act('start_breed',{task_id:b.id,request_id:req});
  await assert.rejects(()=>act('start_breed',{task_id:b.id}),/already underway/);
  assert.equal((await one('select food from public.bf_care_wallets where user_id=$1',[uid])).food,100-b.food_required);
  const task=await one('select * from public.bf_care_breeding where user_id=$1',[uid]);assert.equal(task.ends_at-task.started_at,6*3600000);
  await q("update public.cards set rarity='common' where id=$1",[cid]);assert.equal((await one('select food_required from public.bf_care_breeding where user_id=$1',[uid])).food_required,b.food_required);
  await q("update public.bf_care_breeding set started_at=now()-interval '6 hours 1 second',ends_at=now()-interval '1 second' where user_id=$1",[uid]);
  const result=await act('claim_breed',{task_id:b.id});assert.equal(result.event.food_rolls,b.food_required);assert(result.event.duplicates>=1);
  assert.equal((await one('select power from public.cards where id=$1',[cid])).power,0);
  const odds=(await one('select public.bf_care_activity_odds() d')).d.breeding;assert.deepEqual(odds.rarity_food_bonus,expected);assert.equal(odds.food_min,3);assert.equal(odds.food_max,15);assert.equal(odds.max_total_food,35);assert.equal(odds.duplicate_per_food_percentage,33);assert.equal(odds.variant_token_per_food_percentage,1);
  console.log('PASS insufficient-food protection, exactly-once payment, unchanged six-hour timer, paid quote retained after rarity edit, all food receives existing reward rolls and no Power changes.');
 }finally{await q('rollback').catch(()=>{});await db.end()}
}
main().catch(e=>{console.error(e.stack||e);process.exitCode=1});
