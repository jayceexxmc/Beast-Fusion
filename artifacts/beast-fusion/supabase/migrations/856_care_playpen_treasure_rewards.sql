begin;
set local lock_timeout = '5s';

create or replace function public.bf_care_treasure_trip_chance(p_tier text, p_minutes integer)
returns integer
language plpgsql immutable
set search_path = public, pg_temp
as $$
begin
  if p_tier is null then
    return case
      when p_minutes <= 10 then 5
      when p_minutes <= 30 then 10
      when p_minutes <= 60 then 15
      when p_minutes <= 120 then 20
      when p_minutes <= 180 then 25
      when p_minutes <= 240 then 30
      when p_minutes <= 300 then 35
      when p_minutes <= 360 then 40
      when p_minutes <= 420 then 45
      else 50
    end;
  end if;
  case p_tier
    when 'short' then return 5;
    when 'long' then return 10;
    when 'deep' then return 15;
    when 'level_40' then return 20;
    when 'level_50' then return 25;
    when 'level_60' then return 30;
    when 'level_70' then return 35;
    when 'level_80' then return 40;
    when 'level_90' then return 45;
    when 'level_100' then return 50;
    when 'playpen_fetch' then return 5;
    when 'playpen_clean' then return 5;
    when 'playpen_pet' then return 1;
    else raise exception 'Unknown Care Den exploration tier';
  end case;
end
$$;

-- The shared award helper is also used by exploration and other Care Den
-- rewards. Include the sale value in every receipt so reward popups can show
-- the exact value without another catalog request.
do $migration$
declare
  definition text;
  old_fragment text:='''image_path'', selected.image_path, ''quantity'', 1, ''is_one_of_one'',';
  new_fragment text:='''image_path'', selected.image_path, ''sell_value'', selected.sell_value, ''quantity'', 1, ''is_one_of_one'',';
  occurrences integer;
begin
  definition:=pg_get_functiondef(
    'public.bf_care_treasure_award(uuid,uuid,text,text,integer,numeric,numeric,numeric)'::regprocedure
  );
  occurrences:=(length(definition)-length(replace(definition,old_fragment,'')))/length(old_fragment);
  if occurrences=2 then
    definition:=replace(definition,old_fragment,new_fragment);
  elsif occurrences=0 and position('''sell_value'', selected.sell_value' in definition)>0 then
    null;
  else
    raise exception 'Unexpected Care Den treasure reward definition; expected two reward payloads';
  end if;
  execute definition;
end
$migration$;

create table public.bf_care_playpen_pet_receipts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  event jsonb not null check(jsonb_typeof(event)='object'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);
alter table public.bf_care_playpen_pet_receipts enable row level security;
revoke all on public.bf_care_playpen_pet_receipts from public,anon,authenticated;

create or replace function public.bf_care_playpen_ball_catch(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  session_id uuid;
  requested_id uuid;
  session_row public.bf_care_playpen_sessions;
  companion public.bf_companions;
  stamp timestamptz:=clock_timestamp();
  result_value jsonb;
  xp_gain bigint:=0;
  cooldown_left integer:=0;
  award_trophy_id uuid;
  trophy_name text;
  trophy_image_path text;
  trophy_reward jsonb;
  trophy_rows integer:=0;
  treasure_rewards jsonb:='[]'::jsonb;
begin
  if uid is null then raise exception 'Sign in to play with your pet';end if;
  if coalesce(p_payload->>'session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(p_payload->>'request_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'This ball toss expired. Try again.';
  end if;
  session_id:=(p_payload->>'session_id')::uuid;
  requested_id:=(p_payload->>'request_id')::uuid;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found';end if;

  select event into result_value
  from public.bf_care_playpen_ball_receipts receipt
  where receipt.user_id=uid and receipt.request_id=requested_id;
  if found then return result_value;end if;

  select * into session_row
  from public.bf_care_playpen_sessions
  where user_id=uid
  for update;
  if not found or session_row.session_id is distinct from session_id or session_row.card_id is null then
    raise exception 'Your Playpen session ended. Reopen the Playpen to continue.';
  end if;
  if session_row.last_heartbeat_at is null or stamp-session_row.last_heartbeat_at>interval '30 seconds' then
    raise exception 'Your Playpen session expired. Reopen the Playpen to continue.';
  end if;
  if not exists (
    select 1
    from public.bf_care_pet_slots slot
    join public.cards owned on owned.id=slot.card_id
    where slot.user_id=uid
      and slot.card_id=session_row.card_id
      and owned.owner_id=uid
      and owned.copies>0
      and owned.category in('Animal','Fusion')
  ) then
    raise exception 'Choose an assigned Care Den pet';
  end if;

  if exists(
    select 1 from public.bf_care_pet_slots slot
    where slot.user_id=uid and slot.card_id=session_row.card_id and slot.exploration is not null
  ) then
    raise exception 'This pet is away exploring and cannot play until it returns';
  end if;

  select * into companion
  from public.bf_companions
  where user_id=uid and card_id=session_row.card_id
  for update;
  if not found then raise exception 'Your assigned pet is unavailable';end if;

  if session_row.last_ball_catch_at>stamp-interval '30 seconds' then
    cooldown_left:=greatest(1,ceil(extract(epoch from(session_row.last_ball_catch_at+interval '30 seconds'-stamp)))::integer);
    result_value:=jsonb_build_object(
      'pet_xp',0,'bonus_awarded',false,'outcome','cooldown',
      'cooldown_seconds',cooldown_left,'trophy_awarded',false,'trophy',null,
      'treasures',treasure_rewards
    );
  else
    update public.bf_care_playpen_sessions
    set last_ball_catch_at=stamp,updated_at=stamp
    where user_id=uid;

    if public.bf_random_int(4)=0 then
      xp_gain:=least(
        5::bigint,
        greatest(0::bigint,public.bf_care_xp_needed(companion.level::integer)::bigint-companion.xp)
      );
      if xp_gain>0 then
        update public.bf_companions
        set xp=xp+xp_gain
        where user_id=uid and card_id=session_row.card_id;
      end if;
    end if;

    if public.bf_random_int(100)<5 then
      -- Use the same account lock as Trophy Machine rolls, then insert only if
      -- this trophy is still unowned. This keeps the find unique across retries
      -- and concurrent Trophy Machine rewards.
      perform pg_advisory_xact_lock(hashtextextended('trophy-buy:' || uid::text, 0));
      select catalog.id,catalog.name,catalog.image_path
        into award_trophy_id,trophy_name,trophy_image_path
      from public.bf_trophy_catalog catalog
      where catalog.active and catalog.is_public
        and not exists(
          select 1 from public.bf_player_trophies owned
          where owned.user_id=uid
            and owned.trophy_id=catalog.id
            and owned.quantity>0
        )
      order by random(),catalog.id
      limit 1;

      if award_trophy_id is not null then
        insert into public.bf_player_trophies(
          user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity
        ) values(uid,award_trophy_id,1,0,0)
        on conflict(user_id,trophy_id) do nothing;
        get diagnostics trophy_rows=row_count;
        if trophy_rows=1 then
          trophy_reward:=jsonb_build_object(
            'id',award_trophy_id,'name',trophy_name,'image_path',trophy_image_path
          );
        end if;
      end if;
    end if;

    treasure_rewards:=public.bf_care_treasure_award(
      uid,requested_id,'playpen-fetch:'||session_id::text,
      'playpen_fetch',1,random()::numeric,random()::numeric,random()::numeric
    );
    result_value:=jsonb_build_object(
      'pet_xp',xp_gain,'bonus_awarded',xp_gain>0,
      'outcome',case when xp_gain>0 then 'bonus' else 'no_bonus' end,
      'cooldown_seconds',30,
      'trophy_awarded',trophy_reward is not null,'trophy',trophy_reward,
      'treasures',treasure_rewards
    );
  end if;

  delete from public.bf_care_playpen_ball_receipts
  where user_id=uid and created_at<stamp-interval '2 days';
  insert into public.bf_care_playpen_ball_receipts(user_id,request_id,event,created_at)
  values(uid,requested_id,result_value,stamp);
  return result_value;
end
$$;

create or replace function public.bf_care_playpen_pet_tap(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  session_id uuid;
  requested_id uuid;
  session_row public.bf_care_playpen_sessions;
  rewards jsonb;
  result_value jsonb;
  stamp timestamptz:=clock_timestamp();
begin
  if uid is null then raise exception 'Sign in to play with your pet';end if;
  if coalesce(p_payload->>'session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(p_payload->>'request_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'This pet-play request expired. Try again.';
  end if;
  session_id:=(p_payload->>'session_id')::uuid;
  requested_id:=(p_payload->>'request_id')::uuid;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found';end if;
  select event into result_value
  from public.bf_care_playpen_pet_receipts receipt
  where receipt.user_id=uid and receipt.request_id=requested_id;
  if found then return result_value;end if;

  select * into session_row
  from public.bf_care_playpen_sessions
  where user_id=uid
  for update;
  if not found or session_row.session_id is distinct from session_id or session_row.card_id is null then
    raise exception 'Your Playpen session ended. Reopen the Playpen to continue.';
  end if;
  if session_row.last_heartbeat_at is null or stamp-session_row.last_heartbeat_at>interval '30 seconds' then
    raise exception 'Your Playpen session expired. Reopen the Playpen to continue.';
  end if;
  if not exists (
    select 1
    from public.bf_care_pet_slots slot
    join public.cards owned on owned.id=slot.card_id
    where slot.user_id=uid
      and slot.card_id=session_row.card_id
      and owned.owner_id=uid
      and owned.copies>0
      and owned.category in('Animal','Fusion')
  ) then
    raise exception 'Choose an assigned Care Den pet';
  end if;
  if exists(
    select 1 from public.bf_care_pet_slots slot
    where slot.user_id=uid and slot.card_id=session_row.card_id and slot.exploration is not null
  ) then
    raise exception 'This pet is away exploring and cannot play until it returns';
  end if;
  if not exists(
    select 1 from public.bf_companions companion
    where companion.user_id=uid and companion.card_id=session_row.card_id
  ) then
    raise exception 'Your assigned pet is unavailable';
  end if;

  rewards:=public.bf_care_treasure_award(
    uid,requested_id,'playpen-pet:'||session_id::text,
    'playpen_pet',1,random()::numeric,random()::numeric,random()::numeric
  );
  result_value:=jsonb_build_object(
    'found',jsonb_array_length(rewards)>0,
    'treasures',rewards,
    'server_time',stamp
  );
  insert into public.bf_care_playpen_pet_receipts(user_id,request_id,event,created_at)
  values(uid,requested_id,result_value,stamp);
  return result_value;
end
$$;

create or replace function public.bf_care_playpen_clean_action(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  session_id uuid;
  requested_id uuid;
  target_card uuid;
  session_row public.bf_care_playpen_sessions;
  result_value jsonb;
  event_value jsonb;
  rewards jsonb;
  receipt public.bf_care_treasure_receipts;
  stamp timestamptz:=clock_timestamp();
begin
  if uid is null then raise exception 'Sign in to clean your pet';end if;
  if coalesce(p_payload->>'playpen_session_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(p_payload->>'request_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(p_payload->>'card_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'This cleaning request expired. Try again.';
  end if;
  session_id:=(p_payload->>'playpen_session_id')::uuid;
  requested_id:=(p_payload->>'request_id')::uuid;
  target_card:=(p_payload->>'card_id')::uuid;

  -- A prior successful Playpen clean can be replayed after the session ended.
  -- The treasure receipt is created in the same transaction as the clean.
  select * into receipt
  from public.bf_care_treasure_receipts
  where user_id=uid and request_id=requested_id
    and exploration_id='playpen-clean:'||session_id::text;
  if found then
    result_value:=public.bf_care_action_before_playpen_treasure('clean',p_payload);
    event_value:=result_value->'event';
    event_value:=event_value||jsonb_build_object('treasures',receipt.treasures);
    return jsonb_set(result_value,'{event}',event_value,true);
  end if;

  perform 1 from public.profiles where id=uid for update;
  select * into session_row
  from public.bf_care_playpen_sessions
  where user_id=uid
  for update;
  if not found or session_row.session_id is distinct from session_id
    or session_row.card_id is distinct from target_card then
    raise exception 'Your Playpen session changed. Reopen it before cleaning.';
  end if;
  if session_row.last_heartbeat_at is null or stamp-session_row.last_heartbeat_at>interval '30 seconds' then
    raise exception 'Your Playpen session expired. Reopen the Playpen to continue.';
  end if;
  if exists(
    select 1 from public.bf_care_pet_slots slot
    where slot.user_id=uid and slot.card_id=target_card and slot.exploration is not null
  ) then
    raise exception 'This pet is away exploring and cannot be cleaned until it returns';
  end if;

  result_value:=public.bf_care_action_before_playpen_treasure('clean',p_payload);
  event_value:=result_value->'event';
  if event_value->>'kind' is distinct from 'cleaning' then
    return result_value;
  end if;

  rewards:=public.bf_care_treasure_award(
    uid,requested_id,'playpen-clean:'||session_id::text,
    'playpen_clean',1,random()::numeric,random()::numeric,random()::numeric
  );
  event_value:=event_value||jsonb_build_object('treasures',rewards);
  update public.bf_care_receipts
  set event=event_value
  where user_id=uid and request_id=requested_id;
  return jsonb_set(result_value,'{event}',event_value,true);
end
$$;

alter function public.bf_care_action(text,jsonb)
  rename to bf_care_action_before_playpen_treasure;
revoke all on function public.bf_care_action_before_playpen_treasure(text,jsonb)
  from public,anon,authenticated;

create function public.bf_care_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp as $$
begin
  if p_action='clean' and p_payload ? 'playpen_session_id' then
    return public.bf_care_playpen_clean_action(p_payload);
  end if;
  return public.bf_care_action_before_playpen_treasure(p_action,p_payload);
end
$$;

revoke all on function public.bf_care_playpen_pet_tap(jsonb),
  public.bf_care_playpen_clean_action(jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_playpen_pet_tap(jsonb),
  public.bf_care_action(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
