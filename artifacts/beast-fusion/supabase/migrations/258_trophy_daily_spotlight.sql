begin;

create table if not exists public.bf_trophy_daily_spotlight (
  spotlight_day date primary key,
  week_start date not null,
  trophy_id uuid not null references public.bf_trophy_catalog(id),
  created_at timestamptz not null default clock_timestamp(),
  unique (week_start, trophy_id)
);

alter table public.bf_trophy_daily_spotlight enable row level security;
revoke all on public.bf_trophy_daily_spotlight from public, anon, authenticated;

create or replace function public.bf_trophy_ensure_daily_spotlight()
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  local_day date := (clock_timestamp() at time zone 'America/New_York')::date;
  local_week date := date_trunc('week', local_day::timestamp)::date;
  selected_trophy_id uuid;
  selected_trophy jsonb;
  active_count integer := 0;
  spotlight_status text;
begin
  if uid is null then raise exception 'Sign in to view the Trophy Machine spotlight'; end if;

  perform pg_advisory_xact_lock(hashtextextended('trophy-spotlight-week:' || local_week::text, 0));

  select s.trophy_id into selected_trophy_id
    from public.bf_trophy_daily_spotlight s
    where s.spotlight_day = local_day;

  if not found then
    select c.id into selected_trophy_id
      from public.bf_trophy_catalog c
      where c.active
        and not exists (
          select 1
            from public.bf_trophy_daily_spotlight s
            where s.week_start = local_week and s.trophy_id = c.id
        )
      order by random(), c.id
      limit 1;

    if selected_trophy_id is not null then
      insert into public.bf_trophy_daily_spotlight(spotlight_day, week_start, trophy_id)
        values(local_day, local_week, selected_trophy_id);
    end if;
  end if;

  select count(*)::integer into active_count
    from public.bf_trophy_catalog where active;

  if selected_trophy_id is not null then
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'image_path', c.image_path,
      'active', c.active, 'created_at', c.created_at
    ) into selected_trophy
      from public.bf_trophy_catalog c
      where c.id = selected_trophy_id and c.active;
  end if;

  if selected_trophy is not null then
    spotlight_status := 'available';
  elsif selected_trophy_id is not null then
    spotlight_status := 'unavailable';
  elsif active_count = 0 then
    spotlight_status := 'empty';
  else
    spotlight_status := 'exhausted';
  end if;

  return jsonb_build_object(
    'day', local_day,
    'week_start', local_week,
    'status', spotlight_status,
    'active_count', active_count,
    'trophy', selected_trophy
  );
end;
$$;

create or replace function public.bf_trophy_state()
returns jsonb language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  spotlight_info jsonb;
begin
  if uid is null then raise exception 'Sign in to view your trophies'; end if;
  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  return jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id=uid), 0),
    'catalog', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'image_path',image_path,'active',active,'created_at',created_at
    ) order by name,id), '[]'::jsonb) from public.bf_trophy_catalog),
    'owned', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',c.id,'name',c.name,'image_path',c.image_path,'active',c.active,
      'created_at',c.created_at,'quantity',p.quantity
    ) order by c.name,c.id), '[]'::jsonb)
      from public.bf_player_trophies p
      join public.bf_trophy_catalog c on c.id=p.trophy_id
      where p.user_id=uid and p.quantity>0),
    'favorite_ids', (select coalesce(jsonb_agg(trophy_id order by slot), '[]'::jsonb)
      from public.bf_trophy_favorites where user_id=uid),
    'spotlight', spotlight_info
  );
end;
$$;

create or replace function public.bf_trophy_buy(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  prior public.bf_trophy_purchases;
  prize public.bf_trophy_catalog;
  balance_now bigint;
  old_quantity integer := 0;
  new_quantity integer;
  outcome jsonb;
  spotlight_info jsonb;
  spotlight_id uuid;
begin
  if uid is null then raise exception 'Sign in to use the Trophy Machine'; end if;
  if p_request_id is null then raise exception 'A purchase request ID is required'; end if;

  perform pg_advisory_xact_lock(hashtextextended('trophy-buy:' || uid::text, 0));

  select * into prior
    from public.bf_trophy_purchases
    where user_id=uid and request_id=p_request_id;
  if prior.user_id is not null then
    return prior.result || jsonb_build_object('already_applied',true);
  end if;

  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select balance into balance_now from public.bf_wallets where user_id=uid for update;
  if balance_now < 10000 then raise exception 'A Trophy Machine roll costs 10,000 coins'; end if;

  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  if spotlight_info->>'status' = 'available' then
    spotlight_id := (spotlight_info #>> '{trophy,id}')::uuid;
  end if;

  if spotlight_id is not null and random() < 0.33 then
    select * into prize from public.bf_trophy_catalog where id=spotlight_id and active;
  else
    if spotlight_id is not null then
      select * into prize
        from public.bf_trophy_catalog
        where active and id<>spotlight_id
        order by random(),id
        limit 1;
    end if;
  end if;

  if prize.id is null then
    select * into prize
      from public.bf_trophy_catalog
      where active
      order by random(),id
      limit 1;
  end if;

  if prize.id is null then raise exception 'The Trophy Machine has no active prizes yet'; end if;

  select coalesce(quantity,0) into old_quantity
    from public.bf_player_trophies
    where user_id=uid and trophy_id=prize.id
    for update;
  if not found then old_quantity := 0; end if;

  update public.bf_wallets set balance=balance-10000,updated_at=clock_timestamp() where user_id=uid;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'trophy-machine:'||p_request_id::text,'trophy_purchase',-10000,
      jsonb_build_object('trophy_id',prize.id,'trophy_name',prize.name,'price',10000));
  insert into public.bf_player_trophies(user_id,trophy_id,quantity)
    values(uid,prize.id,1)
    on conflict(user_id,trophy_id) do update
      set quantity=bf_player_trophies.quantity+1,acquired_at=clock_timestamp()
    returning quantity into new_quantity;

  outcome := jsonb_build_object(
    'trophy',jsonb_build_object('id',prize.id,'name',prize.name,'image_path',prize.image_path,
      'active',prize.active,'created_at',prize.created_at),
    'duplicate',old_quantity>0,'quantity',new_quantity,'coins_remaining',balance_now-10000,
    'already_applied',false
  );
  insert into public.bf_trophy_purchases(user_id,request_id,trophy_id,result)
    values(uid,p_request_id,prize.id,outcome);
  return outcome;
end;
$$;

revoke all on function public.bf_trophy_ensure_daily_spotlight() from public, anon;
grant execute on function public.bf_trophy_ensure_daily_spotlight() to authenticated;
revoke all on function public.bf_trophy_state(), public.bf_trophy_buy(uuid) from public, anon, authenticated;
grant execute on function public.bf_trophy_state(), public.bf_trophy_buy(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
