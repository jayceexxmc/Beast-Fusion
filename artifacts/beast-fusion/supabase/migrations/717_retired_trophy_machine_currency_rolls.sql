begin;
set local lock_timeout = '5s';

alter table public.bf_trophy_purchases
  add column if not exists payment_currency text not null default 'coins',
  add column if not exists payment_amount integer;

update public.bf_trophy_purchases
set payment_amount=roll_cost
where payment_amount is null and roll_cost is not null;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_trophy_purchases'::regclass
      and conname='bf_trophy_purchases_payment_currency_check'
  ) then
    alter table public.bf_trophy_purchases
      add constraint bf_trophy_purchases_payment_currency_check
      check (payment_currency in ('coins','gems','medals'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_trophy_purchases'::regclass
      and conname='bf_trophy_purchases_payment_amount_check'
  ) then
    alter table public.bf_trophy_purchases
      add constraint bf_trophy_purchases_payment_amount_check
      check (payment_amount is null or payment_amount >= 0);
  end if;
end
$constraint$;

create table if not exists public.bf_trophy_currency_events (
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid not null,
  currency text not null check (currency in ('gems','medals')),
  amount integer not null check (amount < 0),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id,request_id)
);
alter table public.bf_trophy_currency_events enable row level security;
revoke all on public.bf_trophy_currency_events from public,anon,authenticated;

create or replace function public.bf_trophy_shop_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  spotlight_info jsonb;
  spotlight_machine_id uuid;
begin
  if uid is null then
    raise exception 'Sign in to view the Trophy Machine';
  end if;

  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  if spotlight_info#>>'{trophy,id}' is not null then
    select machine_id into spotlight_machine_id
    from public.bf_trophy_catalog
    where id = (spotlight_info#>>'{trophy,id}')::uuid;

    if spotlight_machine_id is not null then
      spotlight_info := jsonb_set(
        spotlight_info,
        '{trophy,machine_id}',
        to_jsonb(spotlight_machine_id),
        true
      );
    end if;
  end if;

  return jsonb_build_object(
    'balance', coalesce((select balance from public.bf_wallets where user_id=uid), 0),
    'medals_balance', coalesce((select balance from public.bf_care_decathlon_medals where user_id=uid), 0),
    'gems_balance', coalesce((select balance from public.bf_trophy_wars_gems where user_id=uid), 0),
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
    'catalog_counts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'machine_id',m.id,
        'available_count',counts.available_count,
        'standard_collected_count',counts.standard_collected_count
      ) order by m.sort_order,m.created_at,m.id), '[]'::jsonb)
      from public.bf_trophy_machines m
      cross join lateral (
        select
          count(*)::integer as available_count,
          count(*) filter (
            where greatest(
              coalesce(p.quantity,0)
                - coalesce(p.invaluable_quantity,0)
                - coalesce(p.monochrome_quantity,0),
              0
            ) > 0
          )::integer as standard_collected_count
        from public.bf_trophy_catalog t
        left join public.bf_player_trophies p
          on p.user_id=uid and p.trophy_id=t.id
        where t.machine_id=m.id
          and t.active
          and (t.is_public or t.owner_id=uid)
          and t.is_public is distinct from false
      ) counts
    ),
    'spotlight_enabled', coalesce((
      select p.spotlight_enabled
      from public.bf_trophy_preferences p
      where p.user_id=uid
    ), true),
    'spotlight', spotlight_info
  );
end
$function$;

create or replace function public.bf_trophy_machine_prize_page(
  p_machine_id uuid,
  p_page integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  page_index bigint := greatest(coalesce(p_page,0)::bigint,0);
  page_size constant integer := 9;
  total_count integer;
  page_items jsonb;
begin
  if uid is null then
    raise exception 'Sign in to view Trophy Machine prizes';
  end if;
  if p_machine_id is null or not exists (
    select 1 from public.bf_trophy_machines m where m.id=p_machine_id
  ) then
    raise exception 'This Trophy Machine does not exist';
  end if;

  select count(*)::integer into total_count
  from public.bf_trophy_catalog t
  where t.machine_id=p_machine_id
    and t.active
    and (t.is_public or t.owner_id=uid)
    and t.is_public is distinct from false;

  select coalesce(jsonb_agg(
    page_rows.item order by page_rows.created_at desc,page_rows.id desc
  ), '[]'::jsonb)
  into page_items
  from (
    select
      t.id,
      t.created_at,
      jsonb_build_object(
        'id',t.id,
        'name',t.name,
        'image_path',t.image_path,
        'active',t.active,
        'created_at',t.created_at,
        'is_public',t.is_public,
        'owner_id',t.owner_id,
        'machine_id',t.machine_id,
        'quantity',coalesce(p.quantity,0),
        'invaluable_quantity',coalesce(p.invaluable_quantity,0),
        'monochrome_quantity',coalesce(p.monochrome_quantity,0)
      ) as item
    from public.bf_trophy_catalog t
    left join public.bf_player_trophies p
      on p.user_id=uid and p.trophy_id=t.id
    where t.machine_id=p_machine_id
      and t.active
      and (t.is_public or t.owner_id=uid)
      and t.is_public is distinct from false
    order by t.created_at desc,t.id desc
    limit page_size
    offset page_index * page_size
  ) page_rows;

  return jsonb_build_object(
    'machine_id',p_machine_id,
    'page',page_index,
    'page_size',page_size,
    'total_count',total_count,
    'page_count',greatest(1,ceil(total_count::numeric/page_size)::integer),
    'items',page_items
  );
end
$function$;

create or replace function public.bf_trophy_buy_retired(
  p_request_id uuid,
  p_machine_id uuid,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  prior public.bf_trophy_purchases;
  prize public.bf_trophy_catalog;
  machine public.bf_trophy_machines;
  balance_now bigint;
  cost integer;
  old_quantity integer := 0;
  old_invaluable_quantity integer := 0;
  old_monochrome_quantity integer := 0;
  new_quantity integer;
  new_invaluable_quantity integer;
  new_monochrome_quantity integer;
  spotlight_info jsonb;
  spotlight_id uuid;
  spotlight_enabled boolean := true;
  invaluable boolean := false;
  monochrome boolean := false;
  form_roll double precision;
  outcome jsonb;
begin
  if uid is null then raise exception 'Sign in to use the Trophy Machine'; end if;
  if p_request_id is null then raise exception 'A purchase request ID is required'; end if;
  if p_machine_id is null then raise exception 'Choose a retired Trophy Machine'; end if;
  if p_currency is null or p_currency not in ('gems','medals') then
    raise exception 'Retired Trophy Machines accept gems or medals, not coins';
  end if;
  cost := case p_currency when 'gems' then 50 else 100 end;

  perform pg_advisory_xact_lock(hashtextextended('trophy-buy:' || uid::text, 0));
  select * into prior
  from public.bf_trophy_purchases
  where user_id=uid and request_id=p_request_id;
  if prior.user_id is not null then
    if prior.machine_id is distinct from p_machine_id
      or prior.payment_currency is distinct from p_currency then
      raise exception 'This Trophy Machine request was already used with a different machine or currency';
    end if;
    return prior.result || jsonb_build_object('already_applied',true);
  end if;

  select * into machine
  from public.bf_trophy_machines
  where id=p_machine_id and not active
  for share;
  if machine.id is null then
    raise exception 'This purchase is only available for a retired Trophy Machine';
  end if;

  if p_currency='gems' then
    insert into public.bf_trophy_wars_gems(user_id,balance)
    values(uid,0) on conflict(user_id) do nothing;
    select balance into balance_now
    from public.bf_trophy_wars_gems
    where user_id=uid for update;
  else
    insert into public.bf_care_decathlon_medals(user_id,balance)
    values(uid,0) on conflict(user_id) do nothing;
    select balance into balance_now
    from public.bf_care_decathlon_medals
    where user_id=uid for update;
  end if;
  if balance_now < cost then
    raise exception 'You need % % to roll on a retired Trophy Machine',cost,p_currency;
  end if;

  select coalesce((select p.spotlight_enabled
    from public.bf_trophy_preferences p where p.user_id=uid), true)
    into spotlight_enabled;
  spotlight_info := public.bf_trophy_ensure_daily_spotlight();
  if spotlight_enabled and spotlight_info->>'status'='available' then
    begin
      spotlight_id := (spotlight_info #>> '{trophy,id}')::uuid;
    exception when invalid_text_representation then
      spotlight_id := null;
    end;
  end if;
  if spotlight_id is not null and not exists (
    select 1 from public.bf_trophy_catalog t
    where t.id=spotlight_id and t.machine_id=p_machine_id and t.active and t.is_public
  ) then
    spotlight_id := null;
  end if;

  if spotlight_id is not null and random()<0.33 then
    select * into prize
    from public.bf_trophy_catalog
    where id=spotlight_id and machine_id=p_machine_id and active and is_public;
  else
    if spotlight_id is not null then
      select * into prize
      from public.bf_trophy_catalog
      where machine_id=p_machine_id and active and is_public and id<>spotlight_id
      order by random(),id limit 1;
    end if;
  end if;
  if prize.id is null then
    select * into prize
    from public.bf_trophy_catalog
    where machine_id=p_machine_id and active and is_public
    order by random(),id limit 1;
  end if;
  if prize.id is null then raise exception 'This retired Trophy Machine has no active prizes'; end if;

  form_roll := random();
  invaluable := form_roll<0.05;
  monochrome := form_roll>=0.05 and form_roll<0.15;
  select coalesce(quantity,0),coalesce(invaluable_quantity,0),coalesce(monochrome_quantity,0)
  into old_quantity,old_invaluable_quantity,old_monochrome_quantity
  from public.bf_player_trophies
  where user_id=uid and trophy_id=prize.id for update;
  if not found then
    old_quantity := 0;
    old_invaluable_quantity := 0;
    old_monochrome_quantity := 0;
  end if;

  if p_currency='gems' then
    update public.bf_trophy_wars_gems
    set balance=balance-cost,updated_at=clock_timestamp()
    where user_id=uid and balance>=cost
    returning balance into balance_now;
  else
    update public.bf_care_decathlon_medals
    set balance=balance-cost,updated_at=clock_timestamp()
    where user_id=uid and balance>=cost
    returning balance into balance_now;
  end if;
  if not found then raise exception 'Your % balance changed. Refresh the Shop and try again',p_currency; end if;

  insert into public.bf_trophy_currency_events(user_id,request_id,currency,amount,details)
  values(uid,p_request_id,p_currency,-cost,jsonb_build_object(
    'machine_id',machine.id,'machine_name',machine.name,'trophy_id',prize.id,'trophy_name',prize.name
  ));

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
    'quantity',new_quantity,'coins_remaining',
      coalesce((select balance from public.bf_wallets where user_id=uid),0),
    'payment_currency',p_currency,'payment_amount',cost,
    'gems_remaining',case when p_currency='gems' then balance_now else
      coalesce((select balance from public.bf_trophy_wars_gems where user_id=uid),0) end,
    'medals_remaining',case when p_currency='medals' then balance_now else
      coalesce((select balance from public.bf_care_decathlon_medals where user_id=uid),0) end,
    'free_spin',false,'already_applied',false
  );
  insert into public.bf_trophy_purchases(
    user_id,request_id,trophy_id,result,machine_id,roll_cost,payment_currency,payment_amount
  ) values(uid,p_request_id,prize.id,outcome,machine.id,machine.roll_cost,p_currency,cost);
  return outcome;
end
$function$;

revoke all on function public.bf_trophy_buy_retired(uuid,uuid,text) from public,anon;
grant execute on function public.bf_trophy_buy_retired(uuid,uuid,text) to authenticated;
revoke all on function public.bf_trophy_shop_snapshot() from public,anon;
revoke all on function public.bf_trophy_machine_prize_page(uuid,integer) from public,anon;
grant execute on function public.bf_trophy_shop_snapshot() to authenticated;
grant execute on function public.bf_trophy_machine_prize_page(uuid,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
