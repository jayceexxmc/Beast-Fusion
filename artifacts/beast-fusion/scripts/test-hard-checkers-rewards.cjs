// Test proposed reward changes in disposable schema clones; never touch player data.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const schema = `checkers_rewards_${randomUUID().replaceAll('-', '')}`;
const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/199_hard_checkers_rewards.sql'), 'utf8')
  .replace(/^\s*(?:begin|commit);\s*$/gmi, '')
  .replaceAll('public.', `${schema}.`);
const sql = `
begin;
create schema ${schema};
create table ${schema}.profiles(id uuid primary key,level integer not null,total_xp integer not null);
create table ${schema}.bf_checkers_games(like public.bf_checkers_games including all);
create table ${schema}.bf_checkers_actions(like public.bf_checkers_actions including all);
create table ${schema}.credits(user_id uuid,source_id text primary key,amount integer);
create function ${schema}.bf_credit_coins(p_user uuid,p_key text,p_source text,p_amount integer,p_meta jsonb)
returns void language plpgsql as $stub$ begin
  insert into ${schema}.credits values(p_user,p_key,p_amount);
end $stub$;
create function ${schema}.level_for_xp(p_xp integer) returns integer
language sql as $stub$ select public.level_for_xp(p_xp); $stub$;
do $clone$ begin
  execute replace(pg_get_functiondef('public.bf_checkers_state(uuid,uuid,uuid)'::regprocedure),'public.','${schema}.');
  execute replace(pg_get_functiondef('public.bf_checkers_commit(uuid,uuid,uuid,integer,jsonb)'::regprocedure),'public.','${schema}.');
end $clone$;
${migration}
${migration}
do $checks$
declare
  u uuid:=gen_random_uuid();gid uuid;request uuid;d text;o text;cfg jsonb;result jsonb;receipt jsonb;
  xp integer;coins integer;number integer:=0;total_xp integer:=0;total_coins integer:=0;
begin
  insert into ${schema}.profiles values(u,1,0);
  foreach d in array array['easy','normal','hard'] loop
    cfg:=${schema}.bf_checkers_state(u)->'rewards'->d;
    foreach o in array array['win','draw','loss','resigned'] loop
      xp:=case o when 'win' then case d when 'easy' then 50 when 'normal' then 100 else 800 end
        when 'draw' then case d when 'easy' then 25 when 'normal' then 50 else 400 end
        when 'loss' then case when d='hard' then 50 else 25 end else 0 end;
      coins:=case o when 'win' then xp/2 when 'draw' then xp/2
        when 'loss' then case when d='hard' then 10 else 5 end else 0 end;
      if (cfg->o->>'account_xp')::integer<>xp or (cfg->o->>'coins')::integer<>coins then
        raise exception 'Displayed rewards differ for % / %',d,o;
      end if;
      gid:=gen_random_uuid();request:=gen_random_uuid();number:=number+1;
      insert into ${schema}.bf_checkers_games(id,user_id,request_id,number,difficulty,color,position,version)
        values(gid,u,gen_random_uuid(),number,d,'r','{}',1);
      result:=${schema}.bf_checkers_commit(u,gid,request,1,
        jsonb_build_object('outcome',o,'board',to_jsonb(array_fill(0,array[64])),'moves','[]'::jsonb));
      receipt:=result->'game'->'receipt';
      if (receipt->>'account_xp')::integer<>xp or (receipt->>'coins')::integer<>coins then
        raise exception 'Paid rewards differ for % / %: %',d,o,receipt;
      end if;
      total_xp:=total_xp+xp;total_coins:=total_coins+coins;
      perform ${schema}.bf_checkers_commit(u,gid,request,1,'{}');
      perform ${schema}.bf_checkers_commit(u,gid,gen_random_uuid(),1,'{}');
      if (select p.total_xp from ${schema}.profiles p where id=u)<>total_xp
        or (select coalesce(sum(amount),0) from ${schema}.credits where user_id=u)<>total_coins then
        raise exception 'Repeated claims changed XP/coins for % / %',d,o;
      end if;
    end loop;
  end loop;
end $checks$;
select 'PASS: all difficulties/outcomes display and pay exact rewards; retries do not pay twice; migration is idempotent' as result;
rollback;`;
const result = spawnSync(process.execPath, [path.join(root, 'scripts/whop-db.cjs')], { input: sql, encoding: 'utf8', timeout: 60000 });
if (result.status !== 0) {
  console.error(result.stderr || result.error?.message || 'Reward fixture failed');
  process.exitCode = 1;
} else {
  console.log(result.stdout.trim());
}
