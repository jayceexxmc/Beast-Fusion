begin;

create table if not exists public.bf_trophy_free_rolls (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  machine_id uuid not null references public.bf_trophy_machines(id) on delete cascade,
  claimed_at timestamptz not null default clock_timestamp(),
  result jsonb not null,
  primary key(user_id, request_id)
);

create index if not exists bf_trophy_free_rolls_user_machine_time_idx
  on public.bf_trophy_free_rolls(user_id, machine_id, claimed_at desc);

alter table public.bf_trophy_free_rolls enable row level security;
revoke all on public.bf_trophy_free_rolls from public, anon, authenticated;

create or replace function public.bf_trophy_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  spotlight_info jsonb;
begin
  if uid is null then raise exception 'Sign in to view your trophies'; end if;
  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  return jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id=uid), 0),
    'machines', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id',m.id,'name',m.name,'roll_cost',m.roll_cost,'image_path',m.image_path,
        'active',m.active,'sort_order',m.sort_order,'created_at',m.created_at,
        'free_spin_ready_at',(
          select max(r.claimed_at) + interval '12 hours'
          from public.bf_trophy_free_rolls r
          where r.user_id=uid and r.machine_id=m.id
        )
      ) order by m.sort_order,m.created_at,m.id), '[]'::jsonb)
      from public.bf_trophy_machines m
    ),
    'catalog', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'image_path',image_path,'active',active,'created_at',created_at,
      'is_public',is_public,'owner_id',owner_id
    ) order by name,id), '[]'::jsonb) from public.bf_trophy_catalog
      where is_public or owner_id=uid),
    'owned', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'image_path',c.image_path,'active',c.active,
      'created_at',c.created_at,'quantity',p.quantity,'invaluable_quantity',p.invaluable_quantity,
      'monochrome_quantity',p.monochrome_quantity
    ) order by c.name,c.id), '[]'::jsonb)
      from public.bf_player_trophies p
      join public.bf_trophy_catalog c on c.id=p.trophy_id
      where p.user_id=uid and p.quantity>0),
    'favorite_ids', (select coalesce(jsonb_agg(trophy_id order by slot), '[]'::jsonb)
      from public.bf_trophy_favorites where user_id=uid),
    'spotlight_enabled', coalesce((select p.spotlight_enabled from public.bf_trophy_preferences p where p.user_id=uid), true),
    'spotlight', spotlight_info
  );
end;
$function$;

create or replace function public.bf_trophy_free_roll(p_request_id uuid, p_machine_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  prior_result jsonb;
  prior_machine_id uuid;
  last_claimed_at timestamptz;
  prize public.bf_trophy_catalog;
  machine public.bf_trophy_machines;
  balance_now bigint := 0;
  old_quantity integer := 0;
  new_quantity integer;
  old_invaluable_quantity integer := 0;
  new_invaluable_quantity integer;
  old_monochrome_quantity integer := 0;
  new_monochrome_quantity integer;
  outcome jsonb;
  spotlight_info jsonb;
  spotlight_id uuid;
  invaluable boolean := false;
  monochrome boolean := false;
  form_roll double precision := 0;
  spotlight_enabled boolean := true;
begin
  if uid is null then raise exception 'Sign in to use the Trophy Machine'; end if;
  if p_request_id is null then raise exception 'A free spin request ID is required'; end if;
  if p_machine_id is null then raise exception 'Choose a Trophy Machine for your free spin'; end if;

  -- Share the account-level roll lock with paid rolls so form counts and
  -- duplicate results stay correct when a free and paid roll overlap.
  perform pg_advisory_xact_lock(hashtextextended('trophy-buy:' || uid::text, 0));

  select result,machine_id into prior_result,prior_machine_id
    from public.bf_trophy_free_rolls
    where user_id=uid and request_id=p_request_id;
  if prior_result is not null then
    if prior_machine_id<>p_machine_id then
      raise exception 'This free spin request was already used for another machine';
    end if;
    return prior_result || jsonb_build_object('already_applied',true);
  end if;

  select * into machine from public.bf_trophy_machines
    where id=p_machine_id and active for share;
  if machine.id is null then raise exception 'This Trophy Machine is no longer available'; end if;

  select max(claimed_at) into last_claimed_at
    from public.bf_trophy_free_rolls
    where user_id=uid and machine_id=p_machine_id;
  if last_claimed_at is not null and last_claimed_at + interval '12 hours' > clock_timestamp() then
    raise exception 'A free spin is available every 12 hours. Refresh the shop to check its timer.';
  end if;

  select coalesce((select balance from public.bf_wallets where user_id=uid),0)
    into balance_now;
  select coalesce((select p.spotlight_enabled
    from public.bf_trophy_preferences p where p.user_id=uid), true)
    into spotlight_enabled;
  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  if spotlight_enabled and spotlight_info->>'status' = 'available' then
    spotlight_id := (spotlight_info #>> '{trophy,id}')::uuid;
  end if;

  if spotlight_id is not null and random() < 0.33 then
    select * into prize from public.bf_trophy_catalog where id=spotlight_id and active and is_public;
  else
    if spotlight_id is not null then
      select * into prize
        from public.bf_trophy_catalog
        where active and is_public and id<>spotlight_id
        order by random(),id
        limit 1;
    end if;
  end if;
  if prize.id is null then
    select * into prize from public.bf_trophy_catalog
      where active and is_public order by random(),id limit 1;
  end if;
  if prize.id is null then raise exception 'The Trophy Machine has no active prizes yet'; end if;

  form_roll := random();
  invaluable := form_roll < 0.05;
  monochrome := form_roll >= 0.05 and form_roll < 0.15;
  select coalesce(quantity,0),coalesce(invaluable_quantity,0),coalesce(monochrome_quantity,0)
    into old_quantity,old_invaluable_quantity,old_monochrome_quantity
    from public.bf_player_trophies
    where user_id=uid and trophy_id=prize.id for update;
  if not found then
    old_quantity := 0;
    old_invaluable_quantity := 0;
    old_monochrome_quantity := 0;
  end if;

  insert into public.bf_player_trophies(user_id,trophy_id,quantity,invaluable_quantity,monochrome_quantity)
    values(uid,prize.id,1,case when invaluable then 1 else 0 end,case when monochrome then 1 else 0 end)
    on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+1,
        invaluable_quantity=bf_player_trophies.invaluable_quantity+excluded.invaluable_quantity,
        monochrome_quantity=bf_player_trophies.monochrome_quantity+excluded.monochrome_quantity,
        acquired_at=clock_timestamp()
    returning quantity,invaluable_quantity,monochrome_quantity
      into new_quantity,new_invaluable_quantity,new_monochrome_quantity;

  outcome := jsonb_build_object(
    'trophy',jsonb_build_object('id',prize.id,'name',prize.name,'image_path',prize.image_path,
      'active',prize.active,'created_at',prize.created_at),
    'machine',jsonb_build_object('id',machine.id,'name',machine.name,'roll_cost',machine.roll_cost),
    'duplicate',case when invaluable then old_invaluable_quantity>0
       when monochrome then old_monochrome_quantity>0
       else old_quantity-old_invaluable_quantity-old_monochrome_quantity>0 end,
    'invaluable',invaluable,'invaluable_quantity',new_invaluable_quantity,
    'monochrome',monochrome,'monochrome_quantity',new_monochrome_quantity,
    'quantity',new_quantity,'coins_remaining',balance_now,'free_spin',true,'already_applied',false
  );

  insert into public.bf_trophy_free_rolls(user_id,request_id,machine_id,claimed_at,result)
    values(uid,p_request_id,p_machine_id,clock_timestamp(),outcome);
  return outcome;
end;
$function$;

revoke all on function public.bf_trophy_free_roll(uuid,uuid) from public, anon, authenticated;
grant execute on function public.bf_trophy_free_roll(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
