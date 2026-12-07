// Clone the current care functions and tables inside one rolled-back transaction.
const fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto'), { spawnSync } = require('node:child_process');
const schema = `exploration_${randomUUID().replaceAll('-', '')}`;
const migration = fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/202_care_exploration_choices.sql'), 'utf8').replace(/^begin;\s*/, '').replace(/commit;\s*$/, '');
const sql = `
begin;
set local plpgsql.check_asserts=on;
create schema ${schema};
create table ${schema}.profiles(id uuid primary key,total_xp integer default 0,level integer default 1);
do $clone$
declare name text;definition text;
begin
 foreach name in array array['bf_care_active','bf_companions','bf_care_wallets','cards','bf_animal_catalog','bf_care_receipts','bf_care_pet_slots','bf_shared_defaults','bf_care_breeding'] loop
  execute format('create table ${schema}.%I (like public.%I including all)',name,name);
 end loop;
 foreach name in array array['bf_care_action_pre_activities(text,jsonb)','bf_care_action_before_pet_slots(text,jsonb)','bf_care_exploration_action(text,jsonb)','bf_care_state()','bf_care_action(text,jsonb)','bf_reward_odds()','level_for_xp(integer)','bf_care_xp_needed(integer)','bf_exploration_rewards(integer)','bf_exploration_trip_config(integer,text)','bf_exploration_trip_rewards(integer,text)','bf_exploration_reward_tiers(integer)'] loop
  if to_regprocedure('public.'||name) is null then continue;end if;
  definition:=replace(pg_get_functiondef(('public.'||name)::regprocedure),'public.','${schema}.');
  definition:=replace(definition,'''public'', ''pg_temp''','''${schema}'', ''pg_temp''');
  execute definition;
 end loop;
end $clone$;
create view ${schema}.bf_active_animal_catalog as select * from ${schema}.bf_animal_catalog;
create function ${schema}.bf_care_tick() returns void language plpgsql as $$begin end$$;
create function ${schema}.bf_care_state_before_pet_slots() returns jsonb language sql as $$select '{}'::jsonb$$;
create function ${schema}.bf_card_cosmetics(uuid) returns jsonb language sql as $$select '{}'::jsonb$$;
create function ${schema}.bf_explore_cosmetic(uuid,uuid) returns jsonb language sql as $$select null::jsonb$$;
create function ${schema}.bf_reward_odds_before_illustrated_rewards() returns jsonb language sql as $$select '{"completion_card":{}}'::jsonb$$;
create function ${schema}.bf_completion_animal_pool(uuid) returns table(rarity text) language sql as $$select 'Common'::text where false$$;
create function ${schema}.bf_random_int(n integer) returns integer language sql as $random$
 select case when current_setting('bf.test_exploration_random',true)='max' then n-1 else 0 end;
$random$;
do $install$
begin
 if to_regprocedure('${schema}.bf_exploration_trip_config(integer,text)') is null then
  execute $migration202$${migration.replaceAll('public.', `${schema}.`).replaceAll('search_path=public,pg_temp', `search_path=${schema},pg_temp`)}$migration202$;
 end if;
end $install$;
do $test$
declare uid uuid:=gen_random_uuid();pet uuid;other_pet uuid;request uuid;trip jsonb;result jsonb;tiers jsonb;before_xp integer;
 denied boolean;amount integer;minutes integer;kind text;cfg jsonb;r jsonb;
begin
 insert into ${schema}.profiles(id) values(uid);
 perform set_config('request.jwt.claim.sub',uid::text,true);
 insert into ${schema}.cards(owner_id,name,element,power,category) values(uid,'Young companion','Earth',4,'Animal') returning id into pet;
 insert into ${schema}.cards(owner_id,name,element,power,category) values(uid,'Experienced companion','Air',5,'Animal') returning id into other_pet;
 insert into ${schema}.bf_companions(card_id,user_id,level) values(pet,uid,9),(other_pet,uid,30);
 insert into ${schema}.bf_care_active(user_id,card_id) values(uid,pet);
 insert into ${schema}.bf_care_pet_slots(user_id,slot_number,card_id) values(uid,1,pet),(uid,2,other_pet);
 insert into ${schema}.bf_care_wallets(user_id,food) values(uid,100);
 insert into ${schema}.bf_animal_catalog(name,element,power,rarity,species,art_seed) values
 ('Reward A','Earth',2,'common','Fox',1),('Reward B','Air',3,'common','Bird',2),('Reward C','Water',4,'common','Fish',3);
 denied:=false;
 begin perform ${schema}.bf_care_action('start_explore',jsonb_build_object('card_id',pet,'tier','long','level',1000,'request_id',gen_random_uuid()));exception when others then denied:=true;end;
 assert denied,'Level 9 pet bypassed the Long unlock';
 update ${schema}.bf_companions set level=29 where card_id=pet;
 denied:=false;
 begin perform ${schema}.bf_care_action('start_explore',jsonb_build_object('card_id',pet,'tier','deep','request_id',gen_random_uuid()));exception when others then denied:=true;end;
 assert denied,'Level 29 pet bypassed the Deep unlock';
 denied:=false;
 begin perform ${schema}.bf_care_action('start_explore',jsonb_build_object('card_id',pet,'tier','invalid','request_id',gen_random_uuid()));exception when others then denied:=true;end;
 assert denied,'Unknown tier accepted';
 update ${schema}.bf_companions set level=9 where card_id=pet;
 foreach kind in array array['short','long','deep'] loop
  -- Test the eligible roster pet while a lower-level pet stays active.
  perform set_config('bf.test_exploration_random','min',true);
  update ${schema}.bf_companions set hunger=100,injured_until=null where card_id=other_pet;
  request:=gen_random_uuid();
  result:=${schema}.bf_care_action('start_explore',jsonb_build_object('card_id',other_pet,'tier',kind,'request_id',request));
  select exploration into trip from ${schema}.bf_care_pet_slots where user_id=uid and card_id=other_pet;
  cfg:=${schema}.bf_exploration_trip_config(30,kind);minutes:=(trip->>'minutes')::int;amount:=(cfg->>'card_amount')::int;
  assert minutes=(cfg->>'min')::int,'Wrong minimum duration';
  assert trip->>'tier'=kind and (trip->>'required_taps')::int=minutes*20,'Tier or tap snapshot missing';
  assert (select card_id=pet from ${schema}.bf_care_active where user_id=uid),'Starting roster trip switched active pet';
  assert (select hunger=90 from ${schema}.bf_companions where card_id=other_pet),'Wrong hunger cost';
  perform ${schema}.bf_care_action('start_explore',jsonb_build_object('card_id',other_pet,'tier','short','request_id',request));
  assert (select hunger=90 from ${schema}.bf_companions where card_id=other_pet),'Start retry charged hunger twice';
  assert (select exploration=trip from ${schema}.bf_care_pet_slots where user_id=uid and card_id=other_pet),'Start retry rerolled trip';
  denied:=false;
  begin perform ${schema}.bf_care_action('finish_explore',jsonb_build_object('task_id',trip->>'id','request_id',gen_random_uuid()));exception when others then denied:=true;end;
  assert denied,'Trip finished before time or taps';
  update ${schema}.bf_care_pet_slots set exploration=jsonb_set(exploration,'{taps}',exploration->'required_taps') where user_id=uid and card_id=other_pet;
  perform set_config('bf.test_exploration_random','max',true);
  select total_xp into before_xp from ${schema}.profiles where id=uid;
  select coalesce(sum(copies),0) into amount from ${schema}.cards where owner_id=uid and source_catalog_id is not null;
  request:=gen_random_uuid();
  result:=${schema}.bf_care_action('finish_explore',jsonb_build_object('task_id',trip->>'id','request_id',request));
  assert result#>>'{event,kind}'='card','Forced card outcome was not a card';
  assert jsonb_array_length(result#>'{event,new_cards}')=(cfg->>'card_amount')::int,'Wrong reward card count for tier';
  assert (select sum(copies)-amount=(cfg->>'card_amount')::int from ${schema}.cards where owner_id=uid and source_catalog_id is not null),'Card inventory increment mismatch';
  assert (select total_xp-before_xp=minutes*5 from ${schema}.profiles where id=uid),'Per-minute account XP changed';
  perform ${schema}.bf_care_action('finish_explore',jsonb_build_object('task_id',trip->>'id','request_id',request));
  assert (select sum(copies)-amount=(cfg->>'card_amount')::int from ${schema}.cards where owner_id=uid and source_catalog_id is not null),'Completion retry duplicated cards';
  assert (select total_xp-before_xp=minutes*5 from ${schema}.profiles where id=uid),'Completion retry duplicated XP';
  update ${schema}.bf_companions set hunger=100 where card_id=other_pet;
  result:=${schema}.bf_care_action('start_explore',jsonb_build_object('card_id',other_pet,'tier',kind,'request_id',gen_random_uuid()));
  select exploration into trip from ${schema}.bf_care_pet_slots where user_id=uid and card_id=other_pet;
  assert (trip->>'minutes')::int=(cfg->>'max')::int,'Wrong maximum duration';
  -- Natural deadline completion and injury still clear the trip with no reward.
  update ${schema}.bf_care_pet_slots set exploration=jsonb_set(exploration,'{ends_at}',to_jsonb((clock_timestamp()-interval '1 second')::text)) where user_id=uid and card_id=other_pet;
  perform set_config('bf.test_exploration_random','min',true);
  select total_xp into before_xp from ${schema}.profiles where id=uid;
  result:=${schema}.bf_care_action('finish_explore',jsonb_build_object('task_id',trip->>'id','request_id',gen_random_uuid()));
  assert result#>>'{event,kind}'='injury','Injury outcome removed';
  assert (select total_xp=before_xp from ${schema}.profiles where id=uid),'Injury granted XP';
 end loop;
 update ${schema}.bf_companions set hunger=100,injured_until=null where card_id=other_pet;
 -- Legacy saved trips keep one card even at long durations.
 trip:=jsonb_build_object('id',gen_random_uuid(),'minutes',30,'taps',600,'required_taps',600,'ends_at',clock_timestamp()+interval '30 minutes');
 update ${schema}.bf_care_pet_slots set exploration=trip where card_id=other_pet and user_id=uid;
 perform set_config('bf.test_exploration_random','max',true);
 result:=${schema}.bf_care_action('finish_explore',jsonb_build_object('task_id',trip->>'id','request_id',gen_random_uuid()));
 assert jsonb_array_length(result#>'{event,new_cards}')=1,'Legacy trip unexpectedly changed rewards';
 for minutes in 1..60 loop
  r:=${schema}.bf_exploration_rewards(minutes);
  assert (r#>>'{xp_gain,chance}')::numeric>=0 and (r#>>'{cosmetic,chance}')::numeric<=100,'Invalid deep-trip probability';
  assert (r#>>'{coins,chance}')::numeric+(r#>>'{food,chance}')::numeric+(r#>>'{xp_gain,chance}')::numeric+(r#>>'{card,chance}')::numeric+(r#>>'{injury,chance}')::numeric=100,'Main outcomes do not total 100';
 end loop;
 assert (${schema}.bf_exploration_rewards(60)#>>'{coins,max}')::int>(${schema}.bf_exploration_rewards(30)#>>'{coins,max}')::int,'Deep rewards did not increase';
 assert jsonb_array_length(${schema}.bf_exploration_reward_tiers(9))=3 and jsonb_array_length(${schema}.bf_exploration_reward_tiers(10))=6 and jsonb_array_length(${schema}.bf_exploration_reward_tiers(30))=9,'Reward tiers do not follow pet unlocks';
 assert (${schema}.bf_care_state()->>'exploration_duration_max')::int=10,'State used roster pet level instead of active pet';
 assert (${schema}.bf_reward_odds()#>>'{exploration_duration,level_30_max}')::int=60,'Public disclosures stale';
end $test$;
select 'PASS: level gates, per-pet ranges and min/max endpoints, roster isolation, two/three-card grants, receipts, taps/deadlines, injury, legacy trips and 1–60 minute probabilities' as result;
rollback;`;
const result = spawnSync(process.execPath, [path.resolve(__dirname, '../../../scripts/whop-db.cjs')], { input: sql, encoding: 'utf8', timeout: 60000 });
process.stdout.write(result.stdout || '');
if (result.status !== 0) { process.stderr.write(result.stderr || 'Exploration verification failed.'); process.exitCode = 1; }
