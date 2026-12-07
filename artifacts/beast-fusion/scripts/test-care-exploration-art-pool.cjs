// Current exploration dispatch chain, isolated schema, synthetic players, rollback.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const pkgs=path.resolve(__dirname,'../../../node_modules/.pnpm');
const {Client}=require(pkgs+'/'+fs.readdirSync(pkgs).find(n=>n.startsWith('pg@'))+'/node_modules/pg');
async function main(){
 const url=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(k);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 const s='care_art_qa_'+crypto.randomBytes(5).toString('hex'),uid=crypto.randomUUID(),pet=crypto.randomUUID(),otherPet=crypto.randomUUID();
 const rewrite=t=>t.replaceAll('public.',s+'.').replace("SET search_path TO 'public', 'pg_temp'",`SET search_path TO '${s}', 'pg_temp'`);
 await db.connect();
 try{
  await db.query('begin');await db.query(`create schema ${s}`);
  for(const table of ['profiles','cards','bf_care_active','bf_companions','bf_care_pet_slots','bf_care_wallets','bf_care_breeding','bf_care_receipts','bf_animal_catalog','bf_shared_defaults','bf_catalog_presentation'])
   await db.query(`create table ${s}.${table}(like public.${table} including all)`);
  // pg_get_viewdef can omit public qualification. Resolve every copied view
  // against the clone, never accidentally against the real catalog.
  await db.query(`set local search_path to ${s},public,pg_catalog`);
  for(const name of ['bf_active_animal_catalog','bf_crate_animal_pool']){
   const definition=(await db.query('select pg_get_viewdef($1::regclass,true) definition',['public.'+name])).rows[0].definition;
   await db.query(`create view ${s}.${name} as `+rewrite(definition));
   const dependencies=(await db.query(`select distinct n.nspname from pg_rewrite r
    join pg_depend d on d.objid=r.oid and d.classid='pg_rewrite'::regclass and d.refclassid='pg_class'::regclass
    join pg_class c on c.oid=d.refobjid join pg_namespace n on n.oid=c.relnamespace
    where r.ev_class=$1::regclass`,[s+'.'+name])).rows;
   assert.ok(dependencies.length&&dependencies.every(r=>r.nspname===s),'Views must reference only isolated relations');
  }
  await db.query(`create function ${s}.bf_care_tick() returns void language plpgsql as 'begin return;end';
   create function ${s}.level_for_xp(bigint) returns integer language sql immutable as 'select 1';
   create function ${s}.bf_random_int(integer) returns integer language sql as 'select case when $1=2000 then 100 else 0 end';
   create function ${s}.bf_explore_cosmetic(uuid,uuid) returns jsonb language sql as 'select null::jsonb';
   create function ${s}.bf_card_cosmetics(uuid) returns jsonb language sql as 'select ''{}''::jsonb';
   create function ${s}.bf_exploration_reward_tiers(integer) returns jsonb language sql as 'select ''[]''::jsonb';
   create function ${s}.bf_care_state_before_pet_slots() returns jsonb language sql as 'select ''{}''::jsonb';
   create function ${s}.bf_exploration_trip_rewards(integer,text) returns jsonb language sql as
    'select jsonb_build_object(''coins'',jsonb_build_object(''chance'',0),''food'',jsonb_build_object(''chance'',0),
     ''xp_gain'',jsonb_build_object(''chance'',0),''card'',jsonb_build_object(''amount'',case $2 when ''deep'' then 3 when ''long'' then 2 else 1 end))';`);
  for(const sig of ['bf_care_xp_needed(integer)','bf_care_state()','bf_care_action_pre_activities(text,jsonb)','bf_care_action_before_pet_slots(text,jsonb)','bf_care_exploration_action(text,jsonb)','bf_care_action(text,jsonb)']){
   const definition=(await db.query('select pg_get_functiondef($1::regprocedure) definition',['public.'+sig])).rows[0].definition;
   await db.query(rewrite(definition));
  }
  const before=(await db.query(`select pg_get_functiondef('${s}.bf_care_action_pre_activities(text,jsonb)'::regprocedure) definition`)).rows[0].definition;
  const migration=rewrite(fs.readFileSync(__dirname+'/../supabase/migrations/211_care_exploration_curated_card_pool.sql','utf8').replace(/^begin;\s*/,'').replace(/commit;\s*$/,''));
  await db.query(migration);await db.query(migration);
  const after=(await db.query(`select pg_get_functiondef('${s}.bf_care_action_pre_activities(text,jsonb)'::regprocedure) definition`)).rows[0].definition;
  assert.equal(after,before.replace('select * into t from '+s+'.bf_active_animal_catalog catalog','select * into t from '+s+'.bf_crate_animal_pool catalog'),'Only exploration card eligibility changes');
  await db.query(`insert into ${s}.profiles(id,username) values($1,$2)`,[uid,'qa_'+s]);
  await db.query(`insert into ${s}.bf_catalog_presentation(singleton,art_only) values(true,true)`);
  const idType=(await db.query("select data_type from information_schema.columns where table_schema='public' and table_name='bf_animal_catalog' and column_name='id'")).rows[0].data_type;
  const ids=Array.from({length:5},(_,i)=>['integer','bigint','smallint'].includes(idType)?String(990001+i):crypto.randomUUID());
  for(let i=0;i<ids.length;i++){
   await db.query(`insert into ${s}.bf_animal_catalog(id,name,element,power,rarity,species,art_seed)
    values($1,$2,'Earth',1,'common','QA animal','123')`,[ids[i],['Shared ready','Artless','Private only','Whitespace art','Retired art'][i]]);
   await db.query(`insert into ${s}.bf_shared_defaults(identity,image_path,retired) values($1,$2,$3)`,
    ['animal:'+ids[i],i===0||i===4?'shared/qa-published.jpg':i===3?'   ':null,i===4]);
  }
  for(const [id,name] of [[pet,'Selected pet'],[otherPet,'Exploring pet']]){
   await db.query(`insert into ${s}.cards(id,owner_id,name,element,power,category,rarity) values($1,$2,$3,'Earth',1,'Animal','common')`,[id,uid,name]);
   await db.query(`insert into ${s}.bf_companions(card_id,user_id,level,xp,hunger) values($1,$2,30,0,100)`,[id,uid]);
  }
  await db.query(`insert into ${s}.cards(owner_id,name,element,power,category,rarity,source_catalog_id,image_path)
   values($1,'Privately illustrated','Earth',1,'Animal','common',$2,'private/qa-owner-only.jpg')`,[uid,ids[2]]);
  await db.query(`insert into ${s}.bf_care_active(user_id,card_id) values($1,$2)`,[uid,pet]);
  await db.query(`insert into ${s}.bf_care_pet_slots(user_id,card_id,slot_number) values($1,$2,1),($1,$3,2)`,[uid,pet,otherPet]);
  await db.query(`insert into ${s}.bf_care_wallets(user_id,food,fusion_cells) values($1,100,0)`,[uid]);
  await db.query(`grant usage on schema ${s} to authenticated;
   revoke all on function ${s}.bf_care_action(text,jsonb) from public,anon;
   grant execute on function ${s}.bf_care_action(text,jsonb) to authenticated;`);
  await db.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  const tripFor=async(card,tier,minutes)=>{
   const trip={id:crypto.randomUUID(),tier,minutes,required_taps:minutes*20,taps:0,ends_at:new Date(Date.now()-10000).toISOString()};
   await db.query(`update ${s}.bf_care_pet_slots set exploration=$1::jsonb where card_id=$2`,[JSON.stringify(trip),card]);
   await db.query(`update ${s}.bf_care_active set exploration=$1::jsonb where card_id=$2`,[JSON.stringify(trip),card]);
   return trip;
  };
  const finish=async(trip,request)=>{
   await db.query('set local role authenticated');
   try{return (await db.query(`select ${s}.bf_care_action('finish_explore',$1::jsonb) result`,[JSON.stringify({task_id:trip.id,request_id:request})])).rows[0].result;}
   finally{await db.query('reset role').catch(()=>{});}
  };
  const pool=(await db.query(`select id from ${s}.bf_crate_animal_pool`)).rows.map(r=>String(r.id));
  assert.deepEqual(pool,[ids[0]],'Private, missing, whitespace and retired art excluded');
  let saved;
  for(const [tier,minutes,amount,card] of [['short',2,1,pet],['long',12,2,otherPet],['deep',35,3,otherPet]]){
   const trip=await tripFor(card,tier,minutes),request=crypto.randomUUID(),result=await finish(trip,request);
   assert.equal(result.event.new_cards.length,amount);
   for(const reward of result.event.new_cards){
    assert.equal(String(reward.source_catalog_id),ids[0]);assert.equal(reward.shared_image_path,'shared/qa-published.jpg');
   }
   assert.equal(result.event.account_xp,minutes*5,'Guaranteed trip XP unchanged');
   assert.equal((await db.query(`select card_id from ${s}.bf_care_active where user_id=$1`,[uid])).rows[0].card_id,pet,'Returning another pet preserves selected pet');
   assert.equal((await db.query(`select exploration from ${s}.bf_care_pet_slots where card_id=$1`,[card])).rows[0].exploration,null);
   saved={trip,request,event:result.event};
  }
  assert.equal((await db.query(`select copies from ${s}.cards where owner_id=$1 and source_catalog_id=$2`,[uid,ids[0]])).rows[0].copies,6);
  const pendingTrip=await tripFor(otherPet,'short',2),pendingReq=crypto.randomUUID();
  const cannotFinish=async()=>{
   await db.query('savepoint no_card');
   try{await assert.rejects(()=>finish(pendingTrip,pendingReq),/No exploration animal cards/);}
   finally{await db.query('rollback to savepoint no_card');await db.query('release savepoint no_card');}
   assert.deepEqual((await db.query(`select exploration from ${s}.bf_care_pet_slots where card_id=$1`,[otherPet])).rows[0].exploration,pendingTrip);
   assert.equal((await db.query(`select count(*)::int n from ${s}.bf_care_receipts where user_id=$1 and request_id=$2`,[uid,pendingReq])).rows[0].n,0);
  };
  await db.query(`update ${s}.bf_shared_defaults set image_path=null where identity=$1`,['animal:'+ids[0]]);
  await cannotFinish();
  assert.deepEqual((await finish(saved.trip,saved.request)).event,saved.event,'Previously saved rewards replay unchanged after art removal');
  await db.query(`update ${s}.bf_shared_defaults set image_path='shared/qa-published.jpg' where identity=$1`,['animal:'+ids[0]]);
  await db.query(`update ${s}.cards set copies=99 where owner_id=$1 and source_catalog_id=$2`,[uid,ids[0]]);
  await cannotFinish();
  await db.query(`update ${s}.bf_catalog_presentation set art_only=false where singleton;
   update ${s}.bf_shared_defaults set retired=true`);
  await db.query(`update ${s}.bf_shared_defaults set retired=false where identity=$1`,['animal:'+ids[1]]);
  const uncurated=await finish(pendingTrip,pendingReq);
  assert.equal(String(uncurated.event.new_cards[0].source_catalog_id),ids[1],'Turning off art-only remains reversible');
  assert.equal(uncurated.event.new_cards[0].shared_image_path,null);
  assert.equal((await db.query(`select image_path from ${s}.cards where owner_id=$1 and source_catalog_id=$2`,[uid,ids[2]])).rows[0].image_path,'private/qa-owner-only.jpg','Existing private art preserved');
  console.log('PASS: current outer exploration RPC; short/long/deep card quantities; published standard art only when curated; no private/blank/retired art; inactive-slot return; unchanged XP; empty/99-copy pool preserves trip; known rewards replay unchanged; art-only off remains reversible; existing inventory untouched. Rollback-only fixtures.');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error(e.code||'',e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1;});
