begin;
set local lock_timeout='5s';

-- Care companions can continue progressing above the previous 100,000-level
-- ceiling, and their XP can carry across any number of unclaimed levels.
do $constraints$
declare c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid='public.bf_companions'::regclass
      and contype='c'
      and pg_get_constraintdef(oid) like '%100000%'
  loop
    execute format('alter table public.bf_companions drop constraint %I',c.conname);
  end loop;
  for c in
    select conname
    from pg_constraint
    where conrelid='public.bf_care_level_notifications'::regclass
      and contype='c'
      and pg_get_constraintdef(oid) like '%100000%'
  loop
    execute format('alter table public.bf_care_level_notifications drop constraint %I',c.conname);
  end loop;
end
$constraints$;

-- PostgreSQL blocks changing a column type while a trigger references it.
-- Snapshot and restore all companion triggers exactly, including disabled ones.
create temporary table care_xp_trigger_snapshot(
  trigger_name text primary key,
  trigger_definition text not null,
  trigger_enabled "char" not null
) on commit drop;
insert into care_xp_trigger_snapshot(trigger_name,trigger_definition,trigger_enabled)
select tgname,pg_get_triggerdef(oid),tgenabled
from pg_trigger
where tgrelid='public.bf_companions'::regclass and not tgisinternal;
do $drop_triggers$
declare t record;
begin
  for t in select trigger_name from care_xp_trigger_snapshot loop
    execute format('drop trigger %I on public.bf_companions',t.trigger_name);
  end loop;
end
$drop_triggers$;
alter table public.bf_companions
  alter column level type bigint using level::bigint,
  alter column xp type bigint using xp::bigint,
  add constraint bf_companions_level_positive check(level>=1);
alter table public.bf_care_level_notifications
  alter column level type bigint using level::bigint;
do $restore_triggers$
declare t record;
begin
  for t in select * from care_xp_trigger_snapshot loop
    execute t.trigger_definition;
    if t.trigger_enabled='D' then
      execute format('alter table public.bf_companions disable trigger %I',t.trigger_name);
    elsif t.trigger_enabled='R' then
      execute format('alter table public.bf_companions enable replica trigger %I',t.trigger_name);
    elsif t.trigger_enabled='A' then
      execute format('alter table public.bf_companions enable always trigger %I',t.trigger_name);
    end if;
  end loop;
end
$restore_triggers$;

-- Bigint overloads preserve the existing integer entry points for older callers.
create or replace function public.bf_care_xp_needed(p_level bigint) returns bigint
language sql immutable strict parallel safe as $$
  select 200::bigint+(greatest(p_level,1::bigint)-1)*20;
$$;
revoke all on function public.bf_care_xp_needed(bigint) from public,anon;
grant execute on function public.bf_care_xp_needed(bigint) to authenticated;

create or replace function public.bf_care_level_reward(p_base integer,p_level bigint)
returns bigint language sql immutable strict set search_path=pg_catalog,pg_temp as $$
  select case when p_base<=0 then p_base::bigint
    else floor(p_base::numeric*(1+greatest(p_level,1::bigint)::numeric/100))::bigint end;
$$;
revoke all on function public.bf_care_level_reward(integer,bigint) from public,anon,authenticated;

-- Keep level-ready Inbox notices working with the expanded companion level type.
do $notice$
declare definition text;patched text;
begin
  definition:=pg_get_functiondef('public.bf_care_send_level_notice(uuid,uuid,integer)'::regprocedure);
  patched:=replace(definition,'p_level integer','p_level bigint');
  if patched=definition then
    raise exception 'Could not create the bigint Care Den level notice function';
  end if;
  execute patched;
  revoke all on function public.bf_care_send_level_notice(uuid,uuid,bigint) from public,anon,authenticated;
end
$notice$;

-- Remove XP-at-threshold behavior from ordinary Care Den actions. Feed Max now
-- uses all available food; earned XP is carried forward for later level claims.
do $activities$
declare definition text;patched text;old_text text;new_text text;
begin
  definition:=pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);
  patched:=replace(definition,'delta integer:=0;','delta bigint:=0;');
  old_text:=$old$if p.level<>coalesce((p_payload->>'level')::integer,0) then raise exception 'This level-up request is out of date'; end if;$old$;
  new_text:=$new$if p.level<>coalesce((p_payload->>'level')::bigint,0) then raise exception 'This level-up request is out of date'; end if;$new$;
  if strpos(patched,old_text)=0 then raise exception 'Care level claim payload anchor not found'; end if;
  patched:=replace(patched,old_text,new_text);
  old_text:=$old$   if p.level>=100000 then raise exception 'Maximum card level reached'; end if;
$old$;
  if strpos(patched,old_text)=0 then raise exception 'Care level ceiling anchor not found'; end if;
  patched:=replace(patched,old_text,'');
  old_text:=$old$   if p.xp>=public.bf_care_xp_needed(p.level) then raise exception 'Claim this level-up before feeding';end if;
$old$;
  if strpos(patched,old_text)=0 then raise exception 'Care feeding level gate not found'; end if;
  patched:=replace(patched,old_text,'');
  old_text:=$old$   if coalesce(p_payload->>'quantity','1')='max' then
    -- Use the fewest available meals that reach the manual level-claim cap.
    -- One final meal may be partially credited, just as single feeding was.
    n:=least(w.food,case
     when public.bf_care_xp_needed(p.level)-p.xp<=80 then ceil((public.bf_care_xp_needed(p.level)-p.xp)::numeric/20)::integer
     when public.bf_care_xp_needed(p.level)-p.xp<=198 then greatest(5,ceil((public.bf_care_xp_needed(p.level)-p.xp)::numeric/22)::integer)
     when public.bf_care_xp_needed(p.level)-p.xp<=456 then greatest(10,ceil((public.bf_care_xp_needed(p.level)-p.xp)::numeric/24)::integer)
     else greatest(20,ceil((public.bf_care_xp_needed(p.level)-p.xp)::numeric/26)::integer) end);
   else
    if coalesce(p_payload->>'quantity','1') not in('1','5','10','20') then raise exception 'Choose 1, 5, 10, 20 meals or Max';end if;
    n:=coalesce(p_payload->>'quantity','1')::integer;
   end if;$old$;
  new_text:=$new$   if coalesce(p_payload->>'quantity','1')='max' then
     n:=w.food;
    else
     if coalesce(p_payload->>'quantity','1') not in('1','5','10','20') then raise exception 'Choose 1, 5, 10, 20 meals or Max';end if;
     n:=coalesce(p_payload->>'quantity','1')::integer;
    end if;$new$;
  if strpos(patched,old_text)=0 then raise exception 'Care Max-feeding calculation anchor not found'; end if;
  patched:=replace(patched,old_text,new_text);
  old_text:=$old$   if n>1 and (n-1)*(case when n-1>=20 then 26 when n-1>=10 then 24 when n-1>=5 then 22 else 20 end)>=public.bf_care_xp_needed(p.level)-p.xp then
    raise exception 'This bundle would waste food at the next level. Use a smaller bundle or Max';
   end if;
$old$;
  if strpos(patched,old_text)=0 then raise exception 'Care feeding waste guard anchor not found'; end if;
  patched:=replace(patched,old_text,'');
  patched:=replace(patched,'delta:=n*case when n>=20 then 26 when n>=10 then 24 when n>=5 then 22 else 20 end;',
    'delta:=n::bigint*case when n>=20 then 26::bigint when n>=10 then 24::bigint when n>=5 then 22::bigint else 20::bigint end;');
  patched:=replace(patched,'hunger=least(100,hunger+n*10)','hunger=least(100,hunger+least(n,100)*10)');
  patched:=replace(patched,
    '''food'',-n,''quantity'',n,''pet_xp'',least(delta,public.bf_care_xp_needed(p.level)-p.xp),',
    '''food'',-n,''quantity'',n,''pet_xp'',delta,');
  old_text:=$old$  if delta<>0 then
   n:=greatest(0,least(greatest(p.xp,public.bf_care_xp_needed(p.level)),p.xp+delta));
   update public.bf_companions set xp=n where card_id=p.card_id;
   event:=event||jsonb_build_object('xp_change',n-p.xp);
  end if;$old$;
  new_text:=$new$  if delta<>0 then
   update public.bf_companions set xp=greatest(0::bigint,p.xp+delta) where card_id=p.card_id;
   event:=event||jsonb_build_object('xp_change',greatest(0::bigint,p.xp+delta)-p.xp);
  end if;$new$;
  if strpos(patched,old_text)=0 then raise exception 'Care XP accrual cap anchor not found'; end if;
  patched:=replace(patched,old_text,new_text);
  patched:=replace(patched,'trip_config:=public.bf_exploration_trip_config(p.level,trip_tier);',
    'trip_config:=public.bf_exploration_trip_config(least(p.level,100)::integer,trip_tier);');
  if patched=definition then raise exception 'Care activity migration made no changes'; end if;
  execute patched;
end
$activities$;

-- Cleaning and passive progress also carry XP beyond ready levels.
do $cleaning$
declare definition text;patched text;old_text text;
begin
  definition:=pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  patched:=replace(definition,'next_xp integer;','next_xp bigint;');
  old_text:='next_xp:=least(greatest(p.xp,public.bf_care_xp_needed(p.level)),p.xp+cxp);';
  if strpos(patched,old_text)=0 then raise exception 'Care cleaning XP cap anchor not found'; end if;
  patched:=replace(patched,old_text,'next_xp:=p.xp+cxp;');
  patched:=replace(patched,'coins integer:=0;cells integer:=0;axp integer:=25;cxp integer:=10;',
    'coins bigint:=0;cells bigint:=0;axp bigint:=25;cxp bigint:=10;');
  execute patched;
end
$cleaning$;

do $ticks$
declare signature text;definition text;patched text;old_text text;new_text text;
begin
  old_text:='xp=least(greatest(xp,public.bf_care_xp_needed(level)),xp+least(hours,1000000)::integer*10),';
  new_text:='xp=xp+hours*10,';
  foreach signature in array array['public.bf_care_tick()','public.bf_care_tick_before_pet_slots()'] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    if strpos(definition,old_text)>0 then
      patched:=replace(definition,old_text,new_text);
      execute patched;
    elsif strpos(definition,new_text)=0 then
      raise exception 'Care passive XP cap anchor not found in %',signature;
    end if;
  end loop;
end
$ticks$;

-- The public state uses capped exploration unlocks, even when a pet level is
-- now larger than an integer or the last exploration unlock.
do $state$
declare definition text;patched text;
begin
  definition:=pg_get_functiondef('public.bf_care_state_before_golden()'::regprocedure);
  patched:=replace(definition,'pet_level integer;','pet_level bigint;');
  patched:=replace(patched,'public.bf_exploration_max_duration(coalesce(pet_level,1))',
    'public.bf_exploration_max_duration(least(coalesce(pet_level,1),100)::integer)');
  patched:=replace(patched,'public.bf_exploration_reward_tiers(coalesce(pet_level,1))',
    'public.bf_exploration_reward_tiers(least(coalesce(pet_level,1),100)::integer)');
  if patched=definition then raise exception 'Care state level type anchors not found'; end if;
  execute patched;
end
$state$;

-- Pet Pills can still grant many direct level-ups, without the old 100,000 cap.
do $pills$
declare definition text;patched text;old_text text;
begin
  definition:=pg_get_functiondef('public.bf_pet_pills_use(uuid,integer,uuid)'::regprocedure);
  old_text:='if p_quantity is null or p_quantity<1 or p_quantity>100000 then raise exception ''Choose a whole quantity between 1 and 100000'';end if;';
  if strpos(definition,old_text)=0 then raise exception 'Pet Pill quantity ceiling anchor not found'; end if;
  patched:=replace(definition,old_text,
    'if p_quantity is null or p_quantity<1 then raise exception ''Choose at least one Pet Pill'';end if;');
  old_text:='if cp.level+p_quantity>100000 then raise exception ''This quantity would exceed the pet level limit'';end if;';
  if strpos(patched,old_text)=0 then raise exception 'Pet Pill level ceiling anchor not found'; end if;
  patched:=replace(patched,old_text,'');
  execute patched;
end
$pills$;

-- Remove the old level ceiling from raid eligibility as well.
do $raid_eligibility$
declare f record;definition text;patched text;changed integer:=0;
begin
  for f in
    select p.oid,p.prosrc
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and (p.prosrc like '%level between 2 and 100000%'
        or p.prosrc like '%level_num not between 2 and 100000%')
  loop
    definition:=pg_get_functiondef(f.oid);
    patched:=replace(definition,'level between 2 and 100000','level>=2');
    patched:=replace(patched,'level_num not between 2 and 100000','level_num<2');
    if patched<>definition then execute patched;changed:=changed+1;end if;
  end loop;
  if changed=0 then raise exception 'No pet-level raid ceilings were found'; end if;
end
$raid_eligibility$;

-- Preserve the existing notification and reward pipeline while supporting
-- both individual claims and a single claim of every currently ready level.
create or replace function public.bf_care_claim_levels(p_action text,p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  uid uuid:=auth.uid();
  req uuid:=nullif(p_payload->>'request_id','')::uuid;
  prior public.bf_care_level_batch_receipts;
  payload jsonb;
  inner_request uuid;
  result jsonb;
  current_state jsonb;
  current_progress jsonb;
  rewards jsonb:='[]'::jsonb;
  reward jsonb;
  slot_no integer;
  level_before bigint;
  awarded_level bigint;
  level_after bigint;
  claimed bigint:=0;
  more_ready boolean:=false;
  claim_all boolean:=coalesce(nullif(p_payload->>'claim_all','')::boolean,true);
  i bigint:=0;
  event jsonb;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_action is null or p_action not in ('claim_level','claim_slot_level') then raise exception 'Unknown level claim'; end if;
  if req is null then raise exception 'Request identity required'; end if;
  if p_action='claim_slot_level' then
    slot_no:=nullif(p_payload->>'slot_number','')::integer;
    if slot_no is null or slot_no<1 then raise exception 'Choose an assigned pet slot'; end if;
  end if;
  level_before:=nullif(p_payload->>'level','')::bigint;
  if level_before is null then raise exception 'Current pet level is required'; end if;

  perform pg_advisory_xact_lock(hashtextextended(uid::text||':'||req::text,0));
  select * into prior from public.bf_care_level_batch_receipts
    where user_id=uid and request_id=req;
  if found then
    if prior.action<>p_action or prior.request_payload<>p_payload then
      raise exception 'Level claim retry must use the same request';
    end if;
    return jsonb_build_object('state',public.bf_care_state(),'event',prior.event);
  end if;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found'; end if;

  payload:=p_payload;
  loop
    i:=i+1;
    inner_request:=md5(req::text||':care-level-batch:'||i::text)::uuid;
    payload:=p_payload||jsonb_build_object('request_id',inner_request);
    if i>1 then
      payload:=payload||jsonb_build_object('level',(current_progress->>'level')::bigint);
      awarded_level:=(current_progress->>'level')::bigint+1;
    else
      payload:=payload||jsonb_build_object('level',level_before);
      awarded_level:=level_before+1;
    end if;
    result:=public.bf_care_action(p_action,payload);
    current_state:=result->'state';
    reward:=result->'event'->'reward';
    if reward is null or reward='null'::jsonb then raise exception 'Level reward was not returned'; end if;
    rewards:=rewards||jsonb_build_array(jsonb_build_object('level',awarded_level,'reward',reward));
    claimed:=claimed+1;

    if p_action='claim_level' then
      current_progress:=current_state->'progress';
    else
      select item->'progress' into current_progress
        from jsonb_array_elements(coalesce(current_state->'pet_slots','[]'::jsonb)) as slots(item)
        where (item->>'slot_number')::integer=slot_no;
    end if;
    if current_progress is null then raise exception 'Pet progress was not returned'; end if;
    level_after:=(current_progress->>'level')::bigint;
    more_ready:=coalesce((current_progress->>'ready')::boolean,false);
    if not more_ready or not claim_all then exit; end if;
  end loop;

  event:=jsonb_build_object(
    'kind','level',
    'message',format('Claimed %s pet level%s (%s–%s).%s',claimed,case when claimed=1 then '' else 's' end,
      level_before+1,level_after,
      case when more_ready then ' More levels are ready; claim one or collect all.' else '' end),
    'level_before',level_before,'level_after',level_after,
    'levels_claimed',claimed,'more_levels_ready',more_ready,'level_rewards',rewards
  );
  insert into public.bf_care_level_batch_receipts(user_id,request_id,action,request_payload,event)
    values(uid,req,p_action,p_payload,event);
  return jsonb_build_object('state',current_state,'event',event);
end
$$;
revoke all on function public.bf_care_claim_levels(text,jsonb) from public,anon;
grant execute on function public.bf_care_claim_levels(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
