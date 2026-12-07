// Test the migration in a disposable schema; never publish text or touch player rewards.
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const schema = `devotional_test_${randomUUID().replaceAll('-', '')}`;
const migration = fs.readFileSync(path.resolve(__dirname, '../supabase/migrations/200_bible_devotionals.sql'), 'utf8')
  .replace(/^begin;\s*/, '').replace(/commit;\s*$/, '')
  .replaceAll('public.', `${schema}.`).replaceAll('search_path=public,pg_temp', `search_path=${schema},pg_temp`);
const sql = `
begin;
set local plpgsql.check_asserts=on;
create schema ${schema};
create table ${schema}.profiles(id uuid primary key);
create table ${schema}.bf_bible_progress(like public.bf_bible_progress including all);
create table ${schema}.bf_bible_readers(like public.bf_bible_readers including all);
create function ${schema}.bf_is_admin() returns boolean language sql stable as $fn$
 select coalesce(current_setting('bf.test_devotional_admin',true),'false')='true'
$fn$;
${migration}
do $test$
declare uid uuid:=gen_random_uuid();sid uuid:=gen_random_uuid();did uuid:=gen_random_uuid();
 doc jsonb; result jsonb; denied boolean; body_text text:=repeat('Study text with paragraphs.'||chr(10)||chr(10),20000);
begin
 insert into ${schema}.profiles values(uid);
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
 perform set_config('bf.test_devotional_admin','false',true);
 denied:=false;
 begin perform ${schema}.bf_devotional_save(did,0,'Study',body_text,false);exception when others then denied:=true;end;
 assert denied,'Non-admin created a devotional';
 assert (${schema}.bf_devotional_list()->>'total')::int=0,'Empty library not returned';
 perform set_config('bf.test_devotional_admin','true',true);
 doc:=${schema}.bf_devotional_save(did,0,'A deeper study',body_text,false);
 assert doc->>'body'=body_text,'Long text or paragraph breaks changed';
 assert (doc->>'version')::int=1,'New draft version incorrect';
 assert (${schema}.bf_devotional_list('',0,true)->>'total')::int=1,'Admin cannot see draft';
 assert not (${schema}.bf_devotional_list('',0,true)->'entries'->0 ? 'body'),'List includes full long text';
 perform set_config('bf.test_devotional_admin','false',true);
 assert (${schema}.bf_devotional_list()->>'total')::int=0,'Draft leaked to library';
 denied:=false;
 begin perform ${schema}.bf_devotional_get(did);exception when others then denied:=true;end;
 assert denied,'Non-admin read a private draft';
 denied:=false;
 begin perform ${schema}.bf_devotional_list('',0,true);exception when others then denied:=true;end;
 assert denied,'Non-admin requested draft list';
 denied:=false;
 begin perform ${schema}.bf_bible_devotional_load(uid,sid,did);exception when others then denied:=true;end;
 assert denied,'Unpublished reading accepted';
 assert not exists(select 1 from ${schema}.bf_bible_readers),'Failed reading created a loaded marker';
 perform set_config('bf.test_devotional_admin','true',true);
 doc:=${schema}.bf_devotional_save(did,1,'A deeper study',body_text,true);
 assert (doc->>'version')::int=2,'Publish did not update version';
 doc:=${schema}.bf_devotional_save(did,1,'A deeper study',body_text,true);
 assert (doc->>'version')::int=2,'Retry changed version';
 denied:=false;
 begin perform ${schema}.bf_devotional_save(did,1,'Stale edit',body_text,true);exception when others then denied:=true;end;
 assert denied,'Stale edit overwrote newer text';
 denied:=false;
 begin perform ${schema}.bf_devotional_save(gen_random_uuid(),0,'Oversized',repeat('x',1000001),false);exception when others then denied:=true;end;
 assert denied,'Oversized body accepted';
 doc:=${schema}.bf_devotional_save(gen_random_uuid(),0,'Maximum length',repeat('x',1000000),false);
 assert length(doc->>'body')=1000000,'One million characters not supported';
 perform set_config('bf.test_devotional_admin','false',true);
 result:=${schema}.bf_devotional_list('deeper');
 assert (result->>'total')::int=1,'Published search failed';
 assert (${schema}.bf_devotional_list('missing')->>'total')::int=0,'Search ignored';
 assert jsonb_array_length(${schema}.bf_devotional_list('',1)->'entries')=0,'Pagination ignored';
 insert into ${schema}.bf_bible_progress(user_id,seconds,book_id,chapter) values(uid,123,'EZK',22);
 doc:=${schema}.bf_bible_devotional_load(uid,sid,did);
 assert doc->>'body'=body_text,'Published body did not load';
 assert exists(select 1 from ${schema}.bf_bible_readers where user_id=uid and session_id=sid),'No existing reading-tracker marker';
 assert exists(select 1 from ${schema}.bf_bible_progress where user_id=uid and seconds=123 and book_id='EZK' and chapter=22),'Reading reset rewards or saved WEB position';
 denied:=false;
 begin perform ${schema}.bf_devotional_delete(did,2);exception when others then denied:=true;end;
 assert denied,'Non-admin deleted devotional';
 perform set_config('bf.test_devotional_admin','true',true);
 doc:=${schema}.bf_devotional_save(did,2,'A deeper study',body_text,false);
 denied:=false;
 begin perform ${schema}.bf_bible_devotional_load(uid,sid,did);exception when others then denied:=true;end;
 assert denied,'Withdrawn devotional still loads';
 denied:=false;
 begin perform ${schema}.bf_devotional_delete(did,2);exception when others then denied:=true;end;
 assert denied,'Stale delete accepted';
 perform ${schema}.bf_devotional_delete(did,3);
 perform ${schema}.bf_devotional_delete(did,3);
 assert not exists(select 1 from ${schema}.bf_devotionals where id=did),'Delete did not remove document';
 assert not has_table_privilege('authenticated','${schema}.bf_devotionals','select'),'Direct draft table access granted';
 assert not has_function_privilege('authenticated','${schema}.bf_bible_devotional_load(uuid,uuid,uuid)','execute'),'Client can fake reading identity';
 assert has_function_privilege('service_role','${schema}.bf_bible_devotional_load(uuid,uuid,uuid)','execute'),'API cannot register reading';
end $test$;
select 'PASS: admin CRUD, private drafts, published search, large text, conflicts, retries, tracker reuse and unchanged Bible progress' as result;
rollback;`;
const result = spawnSync(process.execPath, [path.resolve(__dirname, '../../../scripts/whop-db.cjs')], { input: sql, encoding: 'utf8', timeout: 60000 });
process.stdout.write(result.stdout || '');
if (result.status !== 0) { process.stderr.write(result.stderr || 'Devotional verification failed.'); process.exitCode = 1; }
