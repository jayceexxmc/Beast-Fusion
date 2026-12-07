begin;

alter table public.bf_peggle_levels
  add column powerup_type text not null default 'marker'
    check (powerup_type in ('marker','cannon','acidifier','shotgun','savior')),
  add column powerup_charges integer not null default 0
    check (powerup_charges between 0 and 3),
  add column savior_saves_remaining integer not null default 0
    check (savior_saves_remaining between 0 and 6);

-- Keep the selected level power and its pending green-peg charges in the
-- authoritative state response, shared by the website and mobile clients.
do $state$
declare
  definition text;
  needle text;
  replacement text;
begin
  definition:=pg_get_functiondef('public.bf_peggle_state(uuid)'::regprocedure);
  needle:=$needle$'orange_remaining',l.orange_remaining,
      'preview_ready',l.preview_ready,'status',l.status$needle$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle state definition; no power-up migration was applied';
  end if;
  replacement:=$replacement$'orange_remaining',l.orange_remaining,
      'powerup_type',l.powerup_type,'powerup_charges',l.powerup_charges,
      'savior_saves_remaining',l.savior_saves_remaining,
      'preview_ready',l.preview_ready,'status',l.status$replacement$;
  execute replace(definition,needle,replacement);
end
$state$;

-- The old four-argument start RPC remains available to older clients; it
-- starts a Marker level. New clients pass their selected power-up explicitly.
create function public.bf_peggle_start(
  p_user uuid,p_request text,p_action text,p_seed text,p_powerup text
)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  existing public.bf_peggle_levels;
  current_level public.bf_peggle_levels;
  current_run public.bf_peggle_runs;
  run_id_value uuid;
  level_number_value integer;
  selected_card uuid;
  card_reward_value jsonb;
begin
  if p_user is null or p_request is null or length(p_request) not between 8 and 100
    or p_seed is null or length(p_seed) not between 8 and 100
    or p_action not in ('play','play_again','new_puzzle','continue')
    or p_powerup is null
    or p_powerup not in ('marker','cannon','acidifier','shotgun','savior') then
    raise exception 'Invalid Beast Peggle start request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('economy:'||p_user::text,0));
  if not exists(select 1 from public.profiles where id=p_user) then
    raise exception 'Finish account setup before playing Beast Peggle';
  end if;
  select * into existing from public.bf_peggle_levels where user_id=p_user and request_id=p_request;
  if existing.id is not null then return public.bf_peggle_state(p_user); end if;

  select * into current_level from public.bf_peggle_levels
    where user_id=p_user order by started_at desc,id desc limit 1 for update;
  if current_level.id is not null then
    select * into current_run from public.bf_peggle_runs where id=current_level.run_id for update;
  end if;

  if p_action='play' and current_level.status='active' then
    return public.bf_peggle_state(p_user);
  elsif p_action='continue' then
    if current_level.id is null or current_level.status<>'won'
      or current_run.id is null or current_run.status<>'active' then
      raise exception 'Conflict: Continue is available after winning a level';
    end if;
    run_id_value:=current_run.id;
    level_number_value:=current_level.level_number+1;
    update public.bf_peggle_runs set level_number=level_number_value where id=run_id_value;
  else
    if p_action='play_again' and current_level.status='active' then
      raise exception 'Conflict: Use New Puzzle to resign the active level';
    end if;
    if current_level.id is not null and current_level.status='active' then
      update public.bf_peggle_levels set status='resigned',ended_at=clock_timestamp(),
        version=version+1 where id=current_level.id;
    end if;
    if current_run.id is not null and current_run.status='active' then
      update public.bf_peggle_runs set status='closed',ended_at=clock_timestamp()
        where id=current_run.id;
    end if;
    insert into public.bf_peggle_runs(user_id,status,current_streak,run_score,level_number)
      values(p_user,'active',0,0,1) returning id into run_id_value;
    level_number_value:=1;
  end if;

  if random()<0.05 then
    select a.id into selected_card
    from public.bf_animal_catalog a
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where not coalesce(d.retired,false)
      and not coalesce(d.exclusive,false)
      and not exists(
        select 1 from public.cards c
        where c.owner_id=p_user and c.source_catalog_id=a.id and c.copies>=99
      )
      and not exists(
        select 1 from public.cards c
        join public.bf_card_grades g on g.card_id=c.id and g.owner_id=p_user
        where c.owner_id=p_user and c.source_catalog_id=a.id
      )
    order by random()
    limit 1;
    if selected_card is not null then
      card_reward_value:=public.bf_room_raid_animal_card_reward(
        jsonb_build_object('catalog_card_id',selected_card::text)
      );
    end if;
  end if;

  insert into public.bf_peggle_levels(
    run_id,user_id,request_id,level_number,seed,card_reward,balls_remaining,orange_remaining,powerup_type
  ) values (
    run_id_value,p_user,p_request,level_number_value,p_seed,card_reward_value,
    10,12,p_powerup
  );
  return public.bf_peggle_state(p_user);
end
$$;

-- Patch the server-only shot RPC to validate and persist the calculated
-- charges returned by the deterministic simulator.
do $shot$
declare
  definition text;
  needle text;
  replacement text;
begin
  definition:=pg_get_functiondef(
    'public.bf_peggle_apply_shot(uuid,uuid,text,integer,double precision,jsonb)'::regprocedure
  );

  needle:=$decl$  orange integer;
  state_name text;$decl$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle shot variables; no power-up migration was applied';
  end if;
  replacement:=$decl$  orange integer;
  powerup_charges_value integer;
  savior_saves_value integer;
  state_name text;$decl$;
  definition:=replace(definition,needle,replacement);

  needle:=$paths$    or jsonb_typeof(p_result->'path') is distinct from 'array'
    or jsonb_typeof(p_result->'hits') is distinct from 'array' then$paths$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle shot path validation; no power-up migration was applied';
  end if;
  replacement:=$paths$    or jsonb_typeof(p_result->'path') is distinct from 'array'
    or jsonb_typeof(p_result->'paths') is distinct from 'array'
    or jsonb_typeof(p_result->'hits') is distinct from 'array' then$paths$;
  definition:=replace(definition,needle,replacement);

  needle:=$effects$    or jsonb_typeof(p_result->'card_hit') is distinct from 'boolean' then
    raise exception 'Invalid shot effects';
  end if;$effects$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle shot effect validation; no power-up migration was applied';
  end if;
  replacement:=$effects$    or jsonb_typeof(p_result->'card_hit') is distinct from 'boolean'
    or jsonb_typeof(p_result->'saved_by_powerup') is distinct from 'boolean'
    or jsonb_typeof(p_result->'powerup_charges') is distinct from 'number'
    or jsonb_typeof(p_result->'savior_saves_remaining') is distinct from 'number' then
    raise exception 'Invalid shot effects';
  end if;
  powerup_charges_value:=(p_result->>'powerup_charges')::integer;
  savior_saves_value:=(p_result->>'savior_saves_remaining')::integer;
  if powerup_charges_value not between 0 and 3 or savior_saves_value not between 0 and 6 then
    raise exception 'Invalid power-up state';
  end if;$effects$;
  definition:=replace(definition,needle,replacement);

  needle:=$update$      preview_ready=(p_result->>'preview_ready')::boolean,
      bucket_phase=mod((p_result->>'bucket_phase')::double precision,6.283185307179586),$update$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle shot update; no power-up migration was applied';
  end if;
  replacement:=$update$      preview_ready=(p_result->>'preview_ready')::boolean,
      powerup_charges=powerup_charges_value,
      savior_saves_remaining=savior_saves_value,
      bucket_phase=mod((p_result->>'bucket_phase')::double precision,6.283185307179586),$update$;
  definition:=replace(definition,needle,replacement);

  needle:=$response$      'path',p_result->'path','hits',p_result->'hits',$response$;
  if strpos(definition,needle)=0 then
    raise exception 'Unexpected Beast Peggle shot response; no power-up migration was applied';
  end if;
  replacement:=$response$      'path',p_result->'path','paths',p_result->'paths',
      'hits',p_result->'hits','powerup_used',p_result->'powerup_used',
      'powerup_charges',powerup_charges_value,
      'savior_saves_remaining',savior_saves_value,
      'saved_by_powerup',(p_result->>'saved_by_powerup')::boolean,$response$;
  definition:=replace(definition,needle,replacement);

  execute definition;
end
$shot$;

revoke all on function public.bf_peggle_start(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.bf_peggle_start(uuid,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
