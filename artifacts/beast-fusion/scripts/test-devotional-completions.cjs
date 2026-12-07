// Verify new rewards in a rollback-only schema; no live player or wallet changes.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const schema = `devotional_rewards_${randomUUID().replaceAll('-', '')}`;
function migration(name) {
  return fs.readFileSync(path.resolve(__dirname, `../supabase/migrations/${name}`), 'utf8')
    .replace(/^begin;\s*/, '').replace(/commit;\s*$/, '')
    .replaceAll('public.', `${schema}.`).replaceAll('search_path=public,pg_temp', `search_path=${schema},pg_temp`);
}
const sql = `
begin;
set local plpgsql.check_asserts=on;
create schema ${schema};
create table ${schema}.profiles(id uuid primary key,level integer not null default 1,total_xp integer not null default 0);
create table ${schema}.bf_wallets(user_id uuid primary key,balance integer not null default 0,updated_at timestamptz default clock_timestamp());
create table ${schema}.bf_coin_events(user_id uuid,event_key text,kind text,amount integer,details jsonb,primary key(user_id,event_key));
create table ${schema}.bf_bible_progress(like public.bf_bible_progress including all);
create table ${schema}.bf_bible_readers(like public.bf_bible_readers including all);
create function ${schema}.bf_is_admin() returns boolean language sql stable as $$select true$$;
do $clone$
declare signature text;definition text;
begin
 foreach signature in array array['public.bf_credit_coins(uuid,text,text,integer,jsonb)','public.level_for_xp(integer)'] loop
  definition:=replace(pg_get_functiondef(signature::regprocedure),'public.','${schema}.');
  definition:=replace(definition,'''public'', ''pg_temp''','''${schema}'', ''pg_temp''');
  execute definition;
 end loop;
end $clone$;
alter function ${schema}.bf_credit_coins(uuid,text,text,integer,jsonb) rename to bf_credit_coins_actual;
create function ${schema}.bf_credit_coins(p_user uuid,p_key text,p_kind text,p_amount integer,p_details jsonb)
returns void language plpgsql as $credit$
begin
 if current_setting('bf.test_credit_failure',true)='true' then raise exception 'Simulated credit interruption';end if;
 perform ${schema}.bf_credit_coins_actual(p_user,p_key,p_kind,p_amount,p_details);
end $credit$;
${migration('200_bible_devotionals.sql')}
${migration('201_devotional_completions.sql')}
do $test$
declare uid uuid:=gen_random_uuid();other_user uuid:=gen_random_uuid();sid uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid();d uuid:=gen_random_uuid();
 loaded_a jsonb;loaded_b jsonb;loaded_c jsonb;r jsonb;s jsonb;denied boolean;
begin
 insert into ${schema}.profiles(id) values(uid),(other_user);
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
 assert (${schema}.bf_bible_devotional_random(uid,sid)->'devotional')='null'::jsonb,'Empty random library did not return empty state';
 insert into ${schema}.bf_devotionals(id,title,body,published) values
 (a,'First study','Body A',true),(b,'Second study','Body B',true),(c,'Third study','Body C',true),(d,'Draft study','Draft body',false);
 insert into ${schema}.bf_bible_progress(user_id,seconds,book_id,chapter) values(uid,123,'EZK',22);
 loaded_a:=${schema}.bf_bible_devotional_load(uid,sid,a);
 loaded_b:=${schema}.bf_bible_devotional_load(uid,sid,b);
 denied:=false;
 begin perform ${schema}.bf_bible_devotional_complete(uid,sid,a,gen_random_uuid());exception when others then denied:=true;end;
 assert denied,'Wrong reading token accepted';
 denied:=false;
 begin perform ${schema}.bf_bible_devotional_complete(other_user,sid,a,(loaded_a->>'reading_token')::uuid);exception when others then denied:=true;end;
 assert denied,'Another player reused a reading token';
 denied:=false;
 begin perform ${schema}.bf_bible_devotional_complete(uid,gen_random_uuid(),a,(loaded_a->>'reading_token')::uuid);exception when others then denied:=true;end;
 assert denied,'Wrong session accepted';
 -- Both loaded documents remain valid, even when tabs share a copied session ID.
 r:=${schema}.bf_bible_devotional_complete(uid,sid,a,(loaded_a->>'reading_token')::uuid);
 assert (r->>'coins')::int=100 and (r->>'account_xp')::int=100 and (r->>'ordinal')::int=1,'First completion is not 100/100';
 r:=${schema}.bf_bible_devotional_complete(uid,sid,a,gen_random_uuid());
 assert (r->>'already_completed')::boolean,'Retry did not replay original receipt';
 assert (select balance=100 from ${schema}.bf_wallets where user_id=uid),'Retry gave extra coins';
 r:=${schema}.bf_bible_devotional_complete(uid,sid,b,(loaded_b->>'reading_token')::uuid);
 assert (r->>'coins')::int=200 and (r->>'account_xp')::int=200 and (r->>'ordinal')::int=2,'Second completion is not 200/200';
 loaded_c:=${schema}.bf_bible_devotional_random(uid,sid)->'devotional';
 assert loaded_c->>'id'=c::text,'Random did not prefer the only unread published study';
 update ${schema}.bf_devotional_read_sessions set loaded_at=clock_timestamp()-interval '2 days' where user_id=uid and devotional_id=c;
 denied:=false;
 begin perform ${schema}.bf_bible_devotional_complete(uid,sid,c,(loaded_c->>'reading_token')::uuid);exception when others then denied:=true;end;
 assert denied,'Expired reading accepted';
 loaded_c:=${schema}.bf_bible_devotional_load(uid,sid,c);
 r:=${schema}.bf_bible_devotional_complete(uid,sid,c,(loaded_c->>'reading_token')::uuid);
 assert (r->>'coins')::int=300 and (r->>'account_xp')::int=300 and (r->>'ordinal')::int=3,'Third completion is not 300/300';
 assert (select total_xp=600 and level=${schema}.level_for_xp(600) from ${schema}.profiles where id=uid),'XP/level not updated';
 assert (select balance=600 from ${schema}.bf_wallets where user_id=uid),'Coin total incorrect';
 s:=${schema}.bf_bible_devotional_random(uid,sid)->'devotional';
 assert s->>'id' in (a::text,b::text,c::text) and s->>'completed_at' is not null,'Random reread fallback failed';
 assert (${schema}.bf_devotional_profile_state(other_user,uid)->'completed_count')='null'::jsonb,'Private profile count leaked';
 assert (${schema}.bf_devotional_profile_state(uid,uid)->>'completed_count')::int=3,'Own profile count missing';
 perform ${schema}.bf_devotional_sharing(uid,true);
 assert (${schema}.bf_devotional_profile_state(other_user,uid)->>'completed_count')::int=3,'Opted-in profile count missing';
 perform ${schema}.bf_devotional_sharing(uid,false);
 assert (${schema}.bf_devotional_profile_state(other_user,uid)->'completed_count')='null'::jsonb,'Opt-out did not take effect';
 s:=${schema}.bf_devotional_progress_state(uid,0);
 assert (s->>'completed_count')::int=3 and (s->>'next_reward')::int=400,'Progress or next reward incorrect';
 assert jsonb_array_length(s->'entries')=3,'History missing completed studies';
 assert (select seconds=123 and book_id='EZK' and chapter=22 from ${schema}.bf_bible_progress where user_id=uid),'Completion changed timed rewards or WEB position';
 -- An interrupted coin credit must roll back XP, count and the completion receipt.
 update ${schema}.bf_devotionals set published=true where id=d;
 s:=${schema}.bf_bible_devotional_load(uid,sid,d);
 perform set_config('bf.test_credit_failure','true',true);denied:=false;
 begin perform ${schema}.bf_bible_devotional_complete(uid,sid,d,(s->>'reading_token')::uuid);exception when others then denied:=true;end;
 assert denied,'Simulated interruption did not fail';
 assert (select total_xp=600 from ${schema}.profiles where id=uid),'Failed completion left XP behind';
 assert (select completed_count=3 from ${schema}.bf_devotional_progress where user_id=uid),'Failed completion advanced count';
 assert not exists(select 1 from ${schema}.bf_devotional_completions where user_id=uid and devotional_id=d),'Failed completion left receipt';
 perform set_config('bf.test_credit_failure','false',true);
 r:=${schema}.bf_bible_devotional_complete(uid,sid,d,(s->>'reading_token')::uuid);
 assert (r->>'coins')::int=400 and (r->>'account_xp')::int=400,'Retry skipped reward progression';
 update ${schema}.bf_devotionals set title='Edited title' where id=a;
 delete from ${schema}.bf_devotionals;
 s:=${schema}.bf_devotional_progress_state(uid,0);
 assert (s->>'completed_count')::int=4 and (s->>'next_reward')::int=500,'Deleting studies erased progress';
 assert exists(select 1 from jsonb_array_elements(s->'entries') e where e->>'title'='First study'),'Original history title lost';
 r:=${schema}.bf_bible_devotional_complete(uid,sid,a,(loaded_a->>'reading_token')::uuid);
 assert (r->>'already_completed')::boolean,'Deleted devotional lost replay receipt';
 assert (select balance=1000 from ${schema}.bf_wallets where user_id=uid),'Final wallet incorrect';
 assert (select count(*)=4 from ${schema}.bf_coin_events where user_id=uid),'Duplicate ledger rewards';
 assert (${schema}.bf_bible_devotional_random(uid,sid)->'devotional')='null'::jsonb,'Removed studies still selected';
 assert not has_table_privilege('authenticated','${schema}.bf_devotional_completions','select'),'Direct history access granted';
 assert not has_function_privilege('authenticated','${schema}.bf_bible_devotional_complete(uuid,uuid,uuid,uuid)','execute'),'Client can choose reward identity';
 assert not has_function_privilege('authenticated','${schema}.bf_devotional_progress_state(uuid,integer)','execute'),'Client can read another history';
end $test$;
select 'PASS: 100/200/300/400 payouts, one-time receipts, scoped tokens, atomic rollback, random unread/fallback, private history/profile opt-in, deleted-title snapshots and unchanged timed reading' as result;
rollback;`;
const result = spawnSync(process.execPath, [path.resolve(__dirname, '../../../scripts/whop-db.cjs')], { input: sql, encoding: 'utf8', timeout: 60000 });
process.stdout.write(result.stdout || '');
if (result.status !== 0) { process.stderr.write(result.stderr || 'Completion verification failed.'); process.exitCode = 1; }
