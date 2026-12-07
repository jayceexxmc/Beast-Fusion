begin;

create table if not exists public.bf_care_pet_training (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.cards(id) on delete cascade,
  strength_points bigint not null default 0 check(strength_points>=0),
  luck_points bigint not null default 0 check(luck_points>=0),
  beauty_points bigint not null default 0 check(beauty_points>=0),
  speed_points bigint not null default 0 check(speed_points>=0),
  endurance_points bigint not null default 0 check(endurance_points>=0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,card_id)
);

create table if not exists public.bf_care_pet_training_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  card_id uuid not null references public.cards(id) on delete cascade,
  stat text not null check(stat in('strength','luck','beauty','speed','endurance')),
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id)
);

revoke all on public.bf_care_pet_training,public.bf_care_pet_training_events from public,anon,authenticated;

create or replace function public.bf_care_playpen_training(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  requested_card uuid;
  requested_stat text;
  request_value uuid;
  companion public.bf_companions;
  training public.bf_care_pet_training;
  used_points bigint:=0;
  available_points bigint:=0;
  output_value jsonb;
begin
  if uid is null then raise exception 'Sign in to manage Playpen training';end if;
  if p_action is null or p_action not in('state','invest') then raise exception 'Unknown training action';end if;
  if coalesce(p_payload->>'card_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Choose an assigned Care Den pet';
  end if;
  requested_card:=(p_payload->>'card_id')::uuid;

  if p_action='invest' then
    requested_stat:=p_payload->>'stat';
    if requested_stat is null or requested_stat not in('strength','luck','beauty','speed','endurance') then
      raise exception 'Choose a valid training stat';
    end if;
    if coalesce(p_payload->>'request_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Training request expired. Try again.';
    end if;
    request_value:=(p_payload->>'request_id')::uuid;
  end if;

  perform 1 from public.profiles where id=uid for update;
  if not found then raise exception 'Player profile not found';end if;
  if not exists(
    select 1
    from public.bf_care_pet_slots slot
    join public.cards owned on owned.id=slot.card_id
    where slot.user_id=uid and slot.card_id=requested_card
      and owned.owner_id=uid and owned.copies>0
      and owned.category in('Animal','Fusion')
  ) then
    raise exception 'Choose an assigned Care Den pet';
  end if;

  select * into companion
  from public.bf_companions
  where user_id=uid and card_id=requested_card
  for update;
  if not found then raise exception 'Care Den pet progress not found';end if;

  insert into public.bf_care_pet_training(user_id,card_id)
  values(uid,requested_card)
  on conflict(user_id,card_id) do nothing;
  select * into training
  from public.bf_care_pet_training
  where user_id=uid and card_id=requested_card
  for update;

  if p_action='invest' then
    select result into output_value
    from public.bf_care_pet_training_events
    where user_id=uid and request_id=request_value;
    if found then return output_value;end if;

    used_points:=training.strength_points+training.luck_points+training.beauty_points
      +training.speed_points+training.endurance_points;
    available_points:=greatest(0,companion.level-1-used_points);
    if available_points<1 then raise exception 'Earn another pet level to get a training point';end if;

    update public.bf_care_pet_training
    set strength_points=strength_points+case when requested_stat='strength' then 1 else 0 end,
        luck_points=luck_points+case when requested_stat='luck' then 1 else 0 end,
        beauty_points=beauty_points+case when requested_stat='beauty' then 1 else 0 end,
        speed_points=speed_points+case when requested_stat='speed' then 1 else 0 end,
        endurance_points=endurance_points+case when requested_stat='endurance' then 1 else 0 end,
        updated_at=clock_timestamp()
    where user_id=uid and card_id=requested_card
    returning * into training;

    used_points:=training.strength_points+training.luck_points+training.beauty_points
      +training.speed_points+training.endurance_points;
    available_points:=greatest(0,companion.level-1-used_points);
  else
    used_points:=training.strength_points+training.luck_points+training.beauty_points
      +training.speed_points+training.endurance_points;
    available_points:=greatest(0,companion.level-1-used_points);
  end if;

  output_value:=jsonb_build_object(
    'card_id',requested_card,
    'level',companion.level,
    'earned_points',greatest(0,companion.level-1),
    'spent_points',used_points,
    'available_points',available_points,
    'stats',jsonb_build_object(
      'strength',training.strength_points,
      'luck',training.luck_points,
      'beauty',training.beauty_points,
      'speed',training.speed_points,
      'endurance',training.endurance_points
    )
  );

  if p_action='invest' then
    output_value:=output_value||jsonb_build_object('event',jsonb_build_object('stat',requested_stat,'points_added',1));
    insert into public.bf_care_pet_training_events(user_id,request_id,card_id,stat,result)
    values(uid,request_value,requested_card,requested_stat,output_value);
  end if;
  return output_value;
end
$$;

revoke all on function public.bf_care_playpen_training(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_care_playpen_training(text,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
