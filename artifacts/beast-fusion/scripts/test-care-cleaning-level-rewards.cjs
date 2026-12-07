// Run current action/state definitions and the new migration in a rollback-only
// schema clone. No real accounts, wallets, rewards or configuration are modified.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const pkgs=path.resolve(__dirname,'../../../node_modules/.pnpm');
const {Client}=require(pkgs+'/'+fs.readdirSync(pkgs).find(n=>n.startsWith('pg@'))+'/node_modules/pg');
async function main(){
 const url=new URL(process.env.SUPABASE_DATABASE_URL);for(const k of ['sslmode','sslrootcert','sslcert','sslkey'])url.searchParams.delete(k);
 const db=new Client({connectionString:url.toString(),ssl:{rejectUnauthorized:true,ca:fs.readFileSync('/tmp/supabase-ca.crt','utf8')}});
 const s='care_clean_qa_'+crypto.randomBytes(5).toString('hex'),uid=crypto.randomUUID(),a=crypto.randomUUID(),b=crypto.randomUUID();
 const rewrite=t=>t.replaceAll('public.',s+'.').replace("SET search_path TO 'public', 'pg_temp'",`SET search_path TO '${s}', 'pg_temp'`);
 await db.connect();
 try{
  await db.query('begin');
  assert.equal((await db.query("select has_table_privilege('authenticated','public.bf_companions','UPDATE') allowed")).rows[0].allowed,false);
  await db.query(`create schema ${s}`);
  for(const table of ['profiles','cards','bf_care_active','bf_companions','bf_care_pet_slots','bf_care_wallets','bf_care_breeding','bf_care_receipts','bf_ranked_inventory','bf_animal_catalog'])
   await db.query(`create table ${s}.${table}(like public.${table} including all)`);
  // Simulate the legacy column layout even when the live database has 209.
  await db.query(`alter table ${s}.bf_companions drop column if exists last_clean_at`);
  await db.query(`create table ${s}.reward_log(key text primary key,coins integer);
   create function ${s}.bf_care_tick() returns void language plpgsql as 'begin return;end';
   create function ${s}.bf_random_int(integer) returns integer language sql as 'select coalesce(nullif(current_setting(''qa.roll'',true),''''),''0'')::int % $1';
   create function ${s}.bf_credit_coins(uuid,text,text,integer,jsonb) returns void language sql as 'insert into ${s}.reward_log values($2,$4) on conflict do nothing';
   create function ${s}.level_for_xp(bigint) returns integer language sql immutable as 'select 1';
   create function ${s}.bf_card_cosmetics(uuid) returns jsonb language sql as 'select ''{}''::jsonb';
   create function ${s}.bf_exploration_trip_rewards(integer,text) returns jsonb language sql as 'select ''{}''::jsonb';
   create function ${s}.bf_exploration_reward_tiers(integer) returns jsonb language sql as 'select ''[]''::jsonb';
   create function ${s}.bf_care_state_before_pet_slots() returns jsonb language sql as
    'select jsonb_build_object(''next_clean_at'',last_clean_at+interval ''1 hour'') from ${s}.bf_care_active where user_id=auth.uid()';`);
  for(const sig of ['bf_care_xp_needed(integer)','bf_care_state()','bf_care_action_pre_activities(text,jsonb)','bf_care_action_before_pet_slots(text,jsonb)','bf_care_action(text,jsonb)']){
   const def=(await db.query('select pg_get_functiondef($1::regprocedure) definition',['public.'+sig])).rows[0].definition;
   await db.query(rewrite(def));
  }
  await db.query(`insert into ${s}.profiles(id,username) values($1,$2)`,[uid,'qa_'+s]);
  for(const [id,name,level] of [[a,'QA Lynx',10],[b,'QA Owl',100]]){
   await db.query(`insert into ${s}.cards(id,owner_id,name,element,power,category,rarity) values($1,$2,$3,'Earth',1,'Animal','common')`,[id,uid,name]);
   await db.query(`insert into ${s}.bf_companions(card_id,user_id,level,xp) values($1,$2,$3,0)`,[id,uid,level]);
  }
  await db.query(`insert into ${s}.bf_care_active(user_id,card_id,last_clean_at) values($1,$2,clock_timestamp()-interval '30 minutes')`,[uid,a]);
  await db.query(`insert into ${s}.bf_care_pet_slots(user_id,card_id,slot_number) values($1,$2,1),($1,$3,2)`,[uid,a,b]);
  await db.query(`insert into ${s}.bf_care_wallets(user_id,food,fusion_cells) values($1,100,0)`,[uid]);
  const migration=rewrite(fs.readFileSync(__dirname+'/../supabase/migrations/209_care_per_pet_cleaning_and_level_rewards.sql','utf8')
   .replace(/^begin;\s*/,'').replace(/commit;\s*$/,''));
  await db.query(migration);await db.query(migration);
  const beforeCleaning=(await db.query(`select pg_get_functiondef('${s}.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure) definition`)).rows[0].definition;
  const exploringMigration=rewrite(fs.readFileSync(__dirname+'/../supabase/migrations/210_care_clean_while_exploring.sql','utf8')
   .replace(/^begin;\s*/,'').replace(/commit;\s*$/,''));
  await db.query(exploringMigration);await db.query(exploringMigration);
  const afterCleaning=(await db.query(`select pg_get_functiondef('${s}.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure) definition`)).rows[0].definition;
  assert.equal(afterCleaning,beforeCleaning.replace("if a.exploration is not null then raise exception 'Bring your companion home before cleaning';end if;",
   '-- Cleaning is allowed during exploration; leave the trip untouched.'),'Only the exploration restriction is removed');
  const clocks=(await db.query(`select card_id,last_clean_at from ${s}.bf_companions order by card_id`)).rows;
  assert(clocks.find(r=>r.card_id===a).last_clean_at);assert.equal(clocks.find(r=>r.card_id===b).last_clean_at,null);
  await db.query(`revoke all on function ${s}.bf_care_action(text,jsonb),${s}.bf_care_state() from public,anon;
   grant usage on schema ${s} to authenticated;
   grant execute on function ${s}.bf_care_action(text,jsonb),${s}.bf_care_state() to authenticated;`);
  await db.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
  const act=async(action,request=crypto.randomUUID())=>{
   await db.query('set local role authenticated');
   try{return (await db.query(`select ${s}.bf_care_action($1,$2::jsonb) result`,[action,JSON.stringify({request_id:request})])).rows[0].result;}
   finally{await db.query('reset role').catch(()=>{});}
  };
  const deny=async(action,pattern)=>{
   await db.query('savepoint denied_action');
   try{await assert.rejects(()=>act(action),pattern);}
   finally{await db.query('rollback to savepoint denied_action');await db.query('release savepoint denied_action');}
  };
  const selectPet=async id=>db.query(`update ${s}.bf_care_active set card_id=$1,exploration=null where user_id=$2`,[id,uid]);
  const readyClean=async id=>db.query(`update ${s}.bf_companions set last_clean_at=clock_timestamp()-interval '61 minutes' where card_id=$1`,[id]);
  const readyBattle=async()=>db.query(`update ${s}.bf_care_active set last_battle_at=clock_timestamp()-interval '61 seconds' where user_id=$1`,[uid]);
  const roll=async n=>db.query("select set_config('qa.roll',$1,true)",[String(n)]);
  await deny('clean',/once per hour/);
  await selectPet(b);const request=crypto.randomUUID(),first=await act('clean',request);
  assert.equal(first.event.coins,50);assert.equal(first.event.account_xp,50);assert.equal(first.event.xp_change,20);
  assert.equal(first.event.card_id,b);assert.equal(first.event.reward_bonus_percent,100);
  assert.equal(first.state.cleaning_cooldown_scope,'pet');assert.equal(first.state.activity_reward_bonus_percent,100);
  assert(first.state.next_clean_at);assert.equal(first.state.pet_slots.length,2);
  await deny('clean',/once per hour/);
  await selectPet(a);await readyClean(a);const second=await act('clean');
  assert.equal(second.event.coins,27);assert.equal(second.event.account_xp,27);assert.equal(second.event.xp_change,11);
  const replay=await act('clean',request);
  assert.equal(replay.event.card_id,b);assert.equal((await db.query(`select count(*)::int n from ${s}.reward_log`)).rows[0].n,2);
  await selectPet(b);await readyClean(b);await roll(95);
  const extra=await act('clean');assert.equal(extra.event.account_xp,150);assert.equal(extra.event.xp_change,120);
  await readyClean(b);await roll(90);const cells=await act('clean');assert.equal(cells.event.cells,2);
  assert.equal((await db.query(`select fusion_cells from ${s}.bf_care_wallets where user_id=$1`,[uid])).rows[0].fusion_cells,2);
  // Slot changes never recreate the companion or its cleaning timer.
  const before=(await db.query(`select last_clean_at from ${s}.bf_companions where card_id=$1`,[b])).rows[0].last_clean_at;
  await db.query(`delete from ${s}.bf_care_pet_slots where user_id=$1`,[uid]);
  await db.query(`insert into ${s}.bf_care_pet_slots(user_id,card_id,slot_number) values($1,$2,2),($1,$3,1)`,[uid,a,b]);
  await deny('clean',/once per hour/);
  assert.equal(+(await db.query(`select last_clean_at from ${s}.bf_companions where card_id=$1`,[b])).rows[0].last_clean_at,+before);
  const trip={id:crypto.randomUUID(),tier:'short',minutes:5,taps:0,required_taps:100,ends_at:new Date(Date.now()+300000).toISOString()};
  await db.query(`update ${s}.bf_care_active set exploration=$1::jsonb where user_id=$2`,[JSON.stringify(trip),uid]);
  await db.query(`update ${s}.bf_care_pet_slots set exploration=$1::jsonb where card_id=$2`,[JSON.stringify(trip),b]);
  await readyClean(b);await roll(0);
  const exploringCleanReq=crypto.randomUUID(),cleanWhileAway=await act('clean',exploringCleanReq);
  assert.equal(cleanWhileAway.event.coins,50);assert.equal(cleanWhileAway.event.account_xp,50);assert.equal(cleanWhileAway.event.xp_change,20);
  assert.deepEqual(cleanWhileAway.state.exploration,trip,'Cleaning must not change the active trip');
  assert.deepEqual(cleanWhileAway.state.pet_slots.find(p=>p.card.id===b).exploration,trip,'Slot trip also remains intact');
  const cleaningReplay=await act('clean',exploringCleanReq);
  assert.deepEqual(cleaningReplay.event,cleanWhileAway.event,'Retry reuses the original reward');
  assert.deepEqual(cleaningReplay.state.exploration,trip);
  await deny('clean',/once per hour/);
  await readyBattle();await roll(3);
  const xpBeforeSpar=(await db.query(`select card_id,xp from ${s}.bf_companions where user_id=$1`,[uid])).rows;
  const winReq=crypto.randomUUID(),win=await act('battle',winReq);
  assert.equal(win.event.xp_change,100,'Level 100 doubles winning spar XP');
  const xpAfterSpar=(await db.query(`select card_id,xp from ${s}.bf_companions where user_id=$1`,[uid])).rows;
  assert.equal(xpAfterSpar.find(row=>row.card_id===a).xp,xpBeforeSpar.find(row=>row.card_id===a).xp,
   'Spar must not award XP to other assigned pets');
  assert.equal(xpAfterSpar.find(row=>row.card_id===b).xp,xpBeforeSpar.find(row=>row.card_id===b).xp+100,
   'Only the pet that sparred receives the winning XP');
  assert.deepEqual(win.state.exploration,trip,'Spar does not end or advance exploration');
  assert.deepEqual(win.state.pet_slots.find(p=>p.card.id===b).exploration,trip);
  const winReplay=await act('battle',winReq);assert.equal(winReplay.event.xp_change,100);
  await deny('battle',/Rest for a minute/);
  await readyBattle();await roll(0);const loss=await act('battle');assert.equal(loss.event.xp_change,-10,'Losses not multiplied');
  await readyBattle();await db.query(`update ${s}.bf_companions set injured_until=clock_timestamp()+interval '1 hour' where card_id=$1`,[b]);
  await deny('battle',/injured/);
  await db.query(`update ${s}.bf_companions set injured_until=null,hunger=20 where card_id=$1`,[b]);
  await deny('battle',/too hungry/);
  await db.query(`update ${s}.bf_companions set hunger=100,xp=${s}.bf_care_xp_needed(level)-5 where card_id=$1`,[b]);
  await roll(3);const capped=await act('battle');assert.equal(capped.event.xp_change,5,'Manual level-claim XP cap preserved');
  await readyBattle();await db.query(`update ${s}.bf_companions set xp=3000 where card_id=$1`,[b]);
  assert.equal((await act('battle')).event.xp_change,0,'Banked XP is not truncated');
  for(const [base,level,want] of [[100,1,101],[25,10,27],[50,30,65],[1,30,1],[1,100,2],[-10,100,-10]]){
   assert.equal((await db.query(`select ${s}.bf_care_level_reward($1,$2) amount`,[base,level])).rows[0].amount,want);
  }
  assert.equal((await db.query(`select has_function_privilege('anon','${s}.bf_care_action(text,jsonb)','execute') allowed`)).rows[0].allowed,false);
  assert.equal((await db.query(`select has_function_privilege('authenticated','${s}.bf_care_level_reward(integer,integer)','execute') allowed`)).rows[0].allowed,false);
  console.log('PASS: repeatable migrations; per-pet cooldowns and legacy transition; scaled rewards; clean and spar while exploring without changing either trip; cleaning replay and cooldown enforced while away; timers survive slot changes; losses/hunger/injury/XP caps preserved; protected RPCs. Rollback-only fixtures.');
 }finally{await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(e=>{console.error(e.code||'',e.message.replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'));process.exitCode=1;});
