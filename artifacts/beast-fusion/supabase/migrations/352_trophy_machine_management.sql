create table if not exists public.bf_trophy_machines (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  roll_cost integer not null check (roll_cost between 1 and 2147483647),
  image_path text check (
    image_path is null or image_path ~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$'
  ),
  active boolean not null default true,
  sort_order integer not null default 10,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create unique index if not exists bf_trophy_machines_name_ci
  on public.bf_trophy_machines (lower(name));
create index if not exists bf_trophy_machines_order
  on public.bf_trophy_machines (sort_order, created_at, id);

alter table public.bf_trophy_machines enable row level security;
revoke all on public.bf_trophy_machines from public, anon, authenticated;

insert into public.bf_trophy_machines(name, roll_cost, active, sort_order)
select 'Trophy Machine', 10000, true, 10
where not exists (select 1 from public.bf_trophy_machines);

alter table public.bf_trophy_purchases
  add column if not exists machine_id uuid references public.bf_trophy_machines(id) on delete set null,
  add column if not exists roll_cost integer;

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
    'machines', (select coalesce(jsonb_agg(jsonb_build_object(
      'id',id,'name',name,'roll_cost',roll_cost,'image_path',image_path,
      'active',active,'sort_order',sort_order,'created_at',created_at
    ) order by sort_order,created_at,id), '[]'::jsonb) from public.bf_trophy_machines),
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

create or replace function public.bf_admin_trophy_machines()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,'name',name,'roll_cost',roll_cost,'image_path',image_path,
    'active',active,'sort_order',sort_order,'created_at',created_at,'updated_at',updated_at
  ) order by sort_order,created_at,id), '[]'::jsonb) from public.bf_trophy_machines);
end;
$function$;

create or replace function public.bf_admin_trophy_machine_save(
  p_machine_id uuid,
  p_name text,
  p_roll_cost integer,
  p_image_path text,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  saved public.bf_trophy_machines;
begin
  if not public.bf_is_admin() then raise exception 'Administrator access required'; end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 80 then
    raise exception 'Machine name must be 1–80 characters';
  end if;
  if p_roll_cost is null or p_roll_cost not between 1 and 2147483647 then
    raise exception 'Machine price must be a positive whole number';
  end if;
  if p_image_path is not null and (
    p_image_path !~ '^catalog/[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$'
    or not exists(select 1 from storage.objects where bucket_id='catalog-art' and name=p_image_path)
  ) then
    raise exception 'Upload a valid machine image before saving';
  end if;
  if exists(select 1 from public.bf_trophy_machines
      where lower(name)=lower(trim(p_name)) and id is distinct from p_machine_id) then
    raise exception 'A Trophy Machine already uses that name';
  end if;
  if p_machine_id is not null and coalesce(p_active,false)=false
     and (select count(*) from public.bf_trophy_machines where active)=1
     and exists(select 1 from public.bf_trophy_machines where id=p_machine_id and active) then
    raise exception 'Keep at least one Trophy Machine available';
  end if;

  if p_machine_id is null then
    insert into public.bf_trophy_machines(name,roll_cost,image_path,active,sort_order)
      values(trim(p_name),p_roll_cost,p_image_path,coalesce(p_active,true),
        coalesce((select max(sort_order)+10 from public.bf_trophy_machines),10))
      returning * into saved;
  else
    update public.bf_trophy_machines
      set name=trim(p_name),roll_cost=p_roll_cost,image_path=p_image_path,
          active=coalesce(p_active,true),updated_at=clock_timestamp()
      where id=p_machine_id
      returning * into saved;
    if saved.id is null then raise exception 'Trophy Machine not found'; end if;
  end if;
  return jsonb_build_object(
    'id',saved.id,'name',saved.name,'roll_cost',saved.roll_cost,'image_path',saved.image_path,
    'active',saved.active,'sort_order',saved.sort_order,'created_at',saved.created_at,'updated_at',saved.updated_at
  );
end;
$function$;

create or replace function public.bf_trophy_buy(p_request_id uuid, p_machine_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  prior public.bf_trophy_purchases;
  prize public.bf_trophy_catalog;
  machine public.bf_trophy_machines;
  balance_now bigint;
  old_quantity integer := 0;
  new_quantity integer;
  outcome jsonb;
  spotlight_info jsonb;
  spotlight_id uuid;
  invaluable boolean := false;
  monochrome boolean := false;
  form_roll double precision := 0;
  old_invaluable_quantity integer := 0;
  new_invaluable_quantity integer;
  old_monochrome_quantity integer := 0;
  new_monochrome_quantity integer;
  spotlight_enabled boolean := true;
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

  select * into machine from public.bf_trophy_machines
    where id=p_machine_id and active for share;
  if machine.id is null then raise exception 'This Trophy Machine is no longer available'; end if;

  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select balance into balance_now from public.bf_wallets where user_id=uid for update;
  if balance_now < machine.roll_cost then
    raise exception 'This Trophy Machine costs % coins per roll', machine.roll_cost;
  end if;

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

  update public.bf_wallets
    set balance=balance-machine.roll_cost,updated_at=clock_timestamp()
    where user_id=uid;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'trophy-machine:'||p_request_id::text,'trophy_purchase',-machine.roll_cost,
      jsonb_build_object('trophy_id',prize.id,'trophy_name',prize.name,'price',machine.roll_cost,
        'machine_id',machine.id,'machine_name',machine.name));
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
    'quantity',new_quantity,'coins_remaining',balance_now-machine.roll_cost,'already_applied',false
  );
  insert into public.bf_trophy_purchases(user_id,request_id,trophy_id,result,machine_id,roll_cost)
    values(uid,p_request_id,prize.id,outcome,machine.id,machine.roll_cost);
  return outcome;
end;
$function$;

create or replace function public.bf_trophy_buy(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  machine_id uuid;
begin
  select id into machine_id from public.bf_trophy_machines
    where active order by sort_order,created_at,id limit 1;
  return public.bf_trophy_buy(p_request_id,machine_id);
end;
$function$;

revoke all on function public.bf_admin_trophy_machines(),
  public.bf_admin_trophy_machine_save(uuid,text,integer,text,boolean),
  public.bf_trophy_buy(uuid,uuid) from public, anon, authenticated;
grant execute on function public.bf_admin_trophy_machines(),
  public.bf_admin_trophy_machine_save(uuid,text,integer,text,boolean),
  public.bf_trophy_buy(uuid,uuid) to authenticated;
