begin;

create table if not exists public.bf_care_playpen_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  session_id uuid,
  card_id uuid references public.cards(id) on delete set null,
  last_heartbeat_at timestamptz,
  total_active_seconds bigint not null default 0 check (total_active_seconds>=0),
  next_cosmetic_seconds bigint not null default 7200 check (next_cosmetic_seconds>=7200),
  updated_at timestamptz not null default clock_timestamp()
);

revoke all on public.bf_care_playpen_sessions from public,anon,authenticated;

create or replace function public.bf_care_playpen_settle(
  p_user uuid,
  p_session_id uuid,
  p_stamp timestamptz
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  session_row public.bf_care_playpen_sessions;
  companion public.bf_companions;
  cosmetic_row public.bf_cosmetic_catalog;
  item_row public.bf_cosmetic_items;
  elapsed_seconds integer:=0;
  elapsed_real_seconds numeric:=0;
  total_seconds bigint:=0;
  next_cosmetic bigint:=7200;
  next_heartbeat_at timestamptz;
  source_id uuid;
  cosmetic_value jsonb:=null;
  new_level integer;
begin
  select * into session_row
  from public.bf_care_playpen_sessions
  where user_id=p_user
  for update;

  if not found then
    return jsonb_build_object(
      'session_active',false,'session_id',null,'card_id',null,
      'seconds_awarded',0,'coins',0,'account_xp',0,'pet_xp',0,
      'total_active_seconds',0,'seconds_until_cosmetic',7200,
      'cosmetic',null,'server_time',p_stamp
    );
  end if;

  if session_row.session_id is distinct from p_session_id or p_session_id is null then
    return jsonb_build_object(
      'session_active',false,'session_id',null,'card_id',null,
      'seconds_awarded',0,'coins',0,'account_xp',0,'pet_xp',0,
      'total_active_seconds',session_row.total_active_seconds,
      'seconds_until_cosmetic',greatest(0,session_row.next_cosmetic_seconds-session_row.total_active_seconds),
      'cosmetic',null,'server_time',p_stamp
    );
  end if;

  elapsed_real_seconds:=extract(epoch from(p_stamp-session_row.last_heartbeat_at));
  if elapsed_real_seconds is null or elapsed_real_seconds>30 then
    elapsed_seconds:=0;
    next_heartbeat_at:=p_stamp;
  else
    elapsed_seconds:=greatest(0,floor(elapsed_real_seconds)::integer);
    next_heartbeat_at:=coalesce(session_row.last_heartbeat_at,p_stamp)+(elapsed_seconds*interval '1 second');
  end if;

  if not exists (
    select 1
    from public.bf_care_pet_slots slot
    join public.cards owned on owned.id=slot.card_id
    where slot.user_id=p_user
      and slot.card_id=session_row.card_id
      and owned.owner_id=p_user
      and owned.copies>0
      and owned.category in('Animal','Fusion')
  ) then
    update public.bf_care_playpen_sessions
    set session_id=null,card_id=null,last_heartbeat_at=p_stamp,updated_at=p_stamp
    where user_id=p_user;
    return jsonb_build_object(
      'session_active',false,'session_id',null,'card_id',null,
      'seconds_awarded',0,'coins',0,'account_xp',0,'pet_xp',0,
      'total_active_seconds',session_row.total_active_seconds,
      'seconds_until_cosmetic',greatest(0,session_row.next_cosmetic_seconds-session_row.total_active_seconds),
      'cosmetic',null,'server_time',p_stamp
    );
  end if;

  select * into companion
  from public.bf_companions
  where user_id=p_user and card_id=session_row.card_id
  for update;
  if not found then
    update public.bf_care_playpen_sessions
    set session_id=null,card_id=null,last_heartbeat_at=p_stamp,updated_at=p_stamp
    where user_id=p_user;
    return jsonb_build_object(
      'session_active',false,'session_id',null,'card_id',null,
      'seconds_awarded',0,'coins',0,'account_xp',0,'pet_xp',0,
      'total_active_seconds',session_row.total_active_seconds,
      'seconds_until_cosmetic',greatest(0,session_row.next_cosmetic_seconds-session_row.total_active_seconds),
      'cosmetic',null,'server_time',p_stamp
    );
  end if;

  if elapsed_seconds>0 then
    perform set_config('bf.reward_match_id','',true);
    perform set_config('bf.reward_room_id','',true);
    update public.profiles
    set total_xp=total_xp+elapsed_seconds,
        level=public.level_for_xp((total_xp+elapsed_seconds)::integer)
    where id=p_user
    returning level into new_level;
    update public.bf_companions
    set xp=xp+elapsed_seconds
    where user_id=p_user and card_id=session_row.card_id;
    total_seconds:=session_row.total_active_seconds+elapsed_seconds;
    perform public.bf_credit_coins(
      p_user,
      'care:playpen:'||session_row.session_id::text||':'||total_seconds::text,
      'care',
      elapsed_seconds::bigint,
      jsonb_build_object(
        'source','playpen',
        'card_id',session_row.card_id,
        'seconds',elapsed_seconds,
        'fixed_coin_reward',true
      )
    );
  else
    total_seconds:=session_row.total_active_seconds;
  end if;

  next_cosmetic:=session_row.next_cosmetic_seconds;
  if total_seconds>=next_cosmetic then
    select * into cosmetic_row
    from public.bf_cosmetic_catalog
    where not exclusive and key not in('outline-black','outline-white')
    order by gen_random_uuid()
    limit 1;
    if cosmetic_row.key is not null then
      source_id:=md5('care-playpen:'||p_user::text||':'||next_cosmetic::text)::uuid;
      insert into public.bf_cosmetic_items(user_id,key,kind,source_exploration)
      values(p_user,cosmetic_row.key,cosmetic_row.kind,source_id)
      on conflict(user_id,source_exploration) do nothing
      returning * into item_row;
      if item_row.id is null then
        select * into item_row
        from public.bf_cosmetic_items
        where user_id=p_user and source_exploration=source_id;
      end if;
      cosmetic_value:=jsonb_build_object(
        'id',item_row.id,
        'key',cosmetic_row.key,
        'kind',cosmetic_row.kind,
        'name',cosmetic_row.name,
        'symbol',cosmetic_row.symbol,
        'card_id',item_row.card_id,
        'acquired_at',item_row.acquired_at
      );
      next_cosmetic:=next_cosmetic+7200;
    end if;
  end if;

  update public.bf_care_playpen_sessions
  set total_active_seconds=total_seconds,
      next_cosmetic_seconds=next_cosmetic,
      last_heartbeat_at=next_heartbeat_at,
      updated_at=p_stamp
  where user_id=p_user;

  return jsonb_build_object(
    'session_active',true,
    'session_id',session_row.session_id,
    'card_id',session_row.card_id,
    'seconds_awarded',elapsed_seconds,
    'coins',elapsed_seconds,
    'account_xp',elapsed_seconds,
    'pet_xp',elapsed_seconds,
    'total_active_seconds',total_seconds,
    'seconds_until_cosmetic',greatest(0,next_cosmetic-total_seconds),
    'cosmetic',cosmetic_value,
    'server_time',p_stamp
  );
end
$$;

revoke all on function public.bf_care_playpen_settle(uuid,uuid,timestamptz) from public,anon,authenticated;

create or replace function public.bf_care_playpen_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  requested_session uuid;
  requested_card uuid;
  active_row public.bf_care_active;
  session_row public.bf_care_playpen_sessions;
  stamp timestamptz:=clock_timestamp();
  result_value jsonb;
begin
  if uid is null then raise exception 'Sign in to use the Playpen';end if;
  if p_action is null or p_action not in('start','heartbeat','stop') then raise exception 'Unknown Playpen action';end if;
  if coalesce(p_payload->>'session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Playpen session expired. Reopen the Playpen to continue.';
  end if;
  requested_session:=(p_payload->>'session_id')::uuid;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found';end if;

  if p_action='start' then
    if coalesce(p_payload->>'card_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Choose an assigned Care Den pet';
    end if;
    requested_card:=(p_payload->>'card_id')::uuid;
    perform public.bf_care_tick();
    select * into active_row
    from public.bf_care_active
    where user_id=uid
    for update;
    if active_row.card_id is distinct from requested_card then
      raise exception 'Choose the active Care Den pet before entering the Playpen';
    end if;
    if not exists (
      select 1
      from public.bf_care_pet_slots slot
      join public.cards owned on owned.id=slot.card_id
      where slot.user_id=uid
        and slot.card_id=requested_card
        and owned.owner_id=uid
        and owned.copies>0
        and owned.category in('Animal','Fusion')
    ) then
      raise exception 'Choose an assigned Care Den pet';
    end if;

    select * into session_row
    from public.bf_care_playpen_sessions
    where user_id=uid
    for update;
    if not found then
      insert into public.bf_care_playpen_sessions(user_id,session_id,card_id,last_heartbeat_at)
      values(uid,requested_session,requested_card,stamp);
      return public.bf_care_playpen_settle(uid,requested_session,stamp);
    end if;

    if session_row.session_id=requested_session and session_row.card_id=requested_card then
      return public.bf_care_playpen_settle(uid,requested_session,stamp);
    end if;

    if session_row.session_id is not null then
      result_value:=public.bf_care_playpen_settle(uid,session_row.session_id,stamp);
    end if;
    update public.bf_care_playpen_sessions
    set session_id=requested_session,
        card_id=requested_card,
        last_heartbeat_at=stamp,
        updated_at=stamp
    where user_id=uid;
    if result_value is null then
      return public.bf_care_playpen_settle(uid,requested_session,stamp);
    end if;
    return result_value||jsonb_build_object(
      'session_active',true,
      'session_id',requested_session,
      'card_id',requested_card,
      'server_time',stamp
    );
  end if;

  result_value:=public.bf_care_playpen_settle(uid,requested_session,stamp);
  if p_action='stop' then
    update public.bf_care_playpen_sessions
    set session_id=null,card_id=null,updated_at=stamp
    where user_id=uid and session_id=requested_session;
    return result_value||jsonb_build_object('session_active',false,'session_id',null,'card_id',null,'server_time',stamp);
  end if;
  return result_value;
end
$$;

revoke all on function public.bf_care_playpen_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_playpen_action(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
