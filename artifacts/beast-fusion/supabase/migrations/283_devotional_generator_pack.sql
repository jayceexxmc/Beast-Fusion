begin;

-- A pass grants up to 10 AI devotional generations per Eastern calendar day,
-- beginning on the purchase day. Unused credits carry forward; each pass caps
-- at 300 and expires at midnight Eastern after its 30th purchase day.
create table public.bf_ai_devotional_packs (
  order_id uuid primary key references public.bf_store_orders(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  purchased_at timestamptz not null,
  start_day date not null,
  expires_at timestamptz not null,
  check (expires_at=((start_day+30)::timestamp at time zone 'America/New_York'))
);
create index bf_ai_devotional_packs_user_expiry
  on public.bf_ai_devotional_packs(user_id,expires_at);
alter table public.bf_ai_devotional_packs enable row level security;
revoke all on public.bf_ai_devotional_packs from public,anon,authenticated;

alter table public.bf_ai_devotional_generations
  add column pack_order_id uuid references public.bf_ai_devotional_packs(order_id) on delete set null;
create index bf_ai_devotional_generation_pack
  on public.bf_ai_devotional_generations(pack_order_id,status);

-- The credit balance is derived from issued/reserved generations, so failed
-- requests that are released do not consume a pack credit.
create function public.bf_ai_devotional_pack_state(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  credits integer;active_count integer;expires timestamptz;next_credit timestamptz;
begin
  with usage as (
    select p.order_id,p.start_day,p.expires_at,
      least(300,greatest(0,(today-p.start_day+1)*10))::integer as accrued,
      count(g.request_id)::integer as used
    from public.bf_ai_devotional_packs p
    left join public.bf_ai_devotional_generations g
      on g.pack_order_id=p.order_id and g.status in ('reserved','issued')
    where p.user_id=p_user and p.expires_at>clock_timestamp()
    group by p.order_id,p.start_day,p.expires_at
  )
  select coalesce(sum(greatest(0,accrued-used)),0)::integer,count(*)::integer,
    min(expires_at),
    min(case when accrued<=used and accrued<300
      then ((start_day+(used/10))::timestamp at time zone 'America/New_York') end)
  into credits,active_count,expires,next_credit
  from usage;

  return jsonb_build_object(
    'pack_active',active_count>0,
    'pack_credits',credits,
    'pack_expires_at',expires,
    'pack_next_credit_at',next_credit
  );
end $$;

-- Invoked inside the server-verified Whop fulfillment transaction. Existing
-- same-day free generation is assigned to Day 1 so a pass never exceeds ten
-- total generations for its purchase day.
create function public.bf_ai_devotional_pack_grant(p_user uuid,p_order uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare store_order public.bf_store_orders;pack public.bf_ai_devotional_packs;
  purchased timestamptz;start_date date;
  pack_state jsonb;
begin
  select * into store_order from public.bf_store_orders
    where id=p_order and user_id=p_user for update;
  if not found or store_order.sku<>'devotional-pack-30' or store_order.quantity<>1
    or store_order.price_cents<>1000 or store_order.status not in ('pending','fulfilled')
    or store_order.checkout_id is null
    or not exists(select 1 from public.bf_store_receipts where order_id=p_order)
  then raise exception 'A verified devotional-pack purchase is required';end if;

  purchased:=clock_timestamp();
  start_date:=(purchased at time zone 'America/New_York')::date;
  perform pg_advisory_xact_lock(hashtextextended(
    'ai-devotional:'||p_user::text||':'||start_date::text,0));
  insert into public.bf_ai_devotional_packs(order_id,user_id,purchased_at,start_day,expires_at)
  values(p_order,p_user,purchased,start_date,
    ((start_date+30)::timestamp at time zone 'America/New_York'))
  on conflict(order_id) do nothing;
  select * into pack from public.bf_ai_devotional_packs where order_id=p_order;

  update public.bf_ai_devotional_generations
    set pack_order_id=pack.order_id
    where user_id=p_user and generation_day=pack.start_day and created_at<=pack.purchased_at
      and pack_order_id is null and status in ('reserved','issued');

  pack_state:=public.bf_ai_devotional_pack_state(p_user);
  return jsonb_build_object(
    'devotional_pack_expires_at',pack.expires_at,
    'devotional_pack_credits_per_day',10,
    'devotional_pack_total_credits',300
  )||pack_state;
end $$;

revoke all on function public.bf_ai_devotional_pack_state(uuid),
  public.bf_ai_devotional_pack_grant(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_ai_devotional_pack_state(uuid),
  public.bf_ai_devotional_pack_grant(uuid,uuid) to service_role;

create or replace function public.bf_ai_devotional_status(p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  admin boolean;working boolean;already_created boolean;pack_state jsonb;pack_active boolean;
begin
  if p_user is null or not exists(select 1 from public.profiles where id=p_user)
  then raise exception 'Finish account setup before creating a devotional';end if;
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;
  select exists(select 1 from public.bf_ai_devotional_generations
    where user_id=p_user and generation_day=today and status='reserved'
      and created_at>clock_timestamp()-interval '2 minutes') into working;
  select exists(select 1 from public.bf_ai_devotional_generations
    where user_id=p_user and generation_day=today and status='issued') into already_created;
  pack_state:=public.bf_ai_devotional_pack_state(p_user);
  pack_active:=coalesce((pack_state->>'pack_active')::boolean,false);
  return jsonb_build_object(
    'is_admin',admin,
    'generating',working,
    'can_generate',admin or case when pack_active
      then coalesce((pack_state->>'pack_credits')::integer,0)>0
      else not working and not already_created end,
    'eastern_date',today
  )||pack_state;
end $$;

create or replace function public.bf_ai_devotional_reserve(p_user uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare today date:=(clock_timestamp() at time zone 'America/New_York')::date;
  admin boolean;existing public.bf_ai_devotional_generations;
  has_active_pack boolean;pack_order uuid;
begin
  if p_user is null or p_request is null or not exists(select 1 from public.profiles where id=p_user)
  then raise exception 'Finish account setup before creating a devotional';end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-devotional:'||p_user::text||':'||today::text,0));
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;
  select * into existing from public.bf_ai_devotional_generations
    where user_id=p_user and request_id=p_request for update;
  if found then
    if existing.status='issued' then
      return jsonb_build_object('devotional_id',existing.devotional_id,'status','issued','is_admin',admin);
    end if;
    if existing.created_at>clock_timestamp()-interval '2 minutes' then
      return jsonb_build_object('devotional_id',existing.devotional_id,'status','reserved','is_admin',admin);
    end if;
    delete from public.bf_ai_devotional_generations
      where user_id=p_user and request_id=p_request and status='reserved';
  end if;

  delete from public.bf_ai_devotional_generations where user_id=p_user and status='reserved'
    and created_at<=clock_timestamp()-interval '2 minutes';

  has_active_pack:=false;
  if not admin then
    select exists(select 1 from public.bf_ai_devotional_packs
      where user_id=p_user and expires_at>clock_timestamp()) into has_active_pack;
  end if;
  if has_active_pack then
    select p.order_id into pack_order
      from public.bf_ai_devotional_packs p
      where p.user_id=p_user and p.expires_at>clock_timestamp()
        and least(300,greatest(0,(today-p.start_day+1)*10))>
          (select count(*) from public.bf_ai_devotional_generations g
            where g.pack_order_id=p.order_id and g.status in ('reserved','issued'))
      order by p.expires_at,p.purchased_at,p.order_id
      limit 1;
    if pack_order is null then
      raise exception 'No devotional pack credits are available right now. New credits arrive at midnight Eastern while the pack is active.';
    end if;
    insert into public.bf_ai_devotional_generations(user_id,request_id,generation_day,pack_order_id)
      values(p_user,p_request,today,pack_order) returning * into existing;
    return jsonb_build_object('devotional_id',existing.devotional_id,'status','reserved','is_admin',admin);
  end if;

  if not admin then
    if exists(select 1 from public.bf_ai_devotional_generations
      where user_id=p_user and generation_day=today and status='issued')
    then raise exception 'You have already created today’s AI devotional. Create another after midnight Eastern.';end if;
    if exists(select 1 from public.bf_ai_devotional_generations
      where user_id=p_user and generation_day=today and status='reserved')
    then raise exception 'Your devotional is already being created. Please wait a moment.';end if;
  end if;
  insert into public.bf_ai_devotional_generations(user_id,request_id,generation_day)
    values(p_user,p_request,today) returning * into existing;
  return jsonb_build_object('devotional_id',existing.devotional_id,'status','reserved','is_admin',admin);
end $$;

create or replace function public.bf_ai_devotional_issue(p_user uuid,p_session uuid,p_request uuid,p_title text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare g public.bf_ai_devotional_generations;token uuid:=gen_random_uuid();
  admin boolean;today date:=(clock_timestamp() at time zone 'America/New_York')::date;status jsonb;
begin
  if p_user is null or p_session is null or p_request is null or p_title is null
    or length(trim(p_title)) not between 1 and 100
  then raise exception 'The generated devotional could not be registered';end if;
  select * into g from public.bf_ai_devotional_generations
    where user_id=p_user and request_id=p_request for update;
  if not found or g.completed_at is not null then raise exception 'This devotional request is no longer available';end if;
  if g.status='issued' and g.title is distinct from trim(p_title)
  then raise exception 'This devotional request has already been used';end if;
  select exists(select 1 from public.bf_admin_users where user_id=p_user) into admin;
  update public.bf_ai_devotional_generations set status='issued',title=trim(p_title)
    where user_id=p_user and request_id=p_request returning * into g;
  insert into public.bf_devotional_read_sessions(user_id,session_id,devotional_id,reading_token)
    values(p_user,p_session,g.devotional_id,token);
  status:=public.bf_ai_devotional_status(p_user);
  return jsonb_build_object('devotional_id',g.devotional_id,'reading_token',token,
    'completed_at',g.completed_at,'is_admin',admin)
    ||(status-'is_admin'-'generating');
end $$;

-- Extend the fixed $10 plan's server-side order validation and fulfillment.
alter table public.bf_store_orders drop constraint if exists bf_store_orders_sku_check;
alter table public.bf_store_orders add constraint bf_store_orders_sku_check
  check (sku=any(array[
    'coins-20000','custom-voucher','fusion-cells-5','fusion-cells-20','fusion-cells-50',
    'coin-shield-1','coin-shield-3','coin-shield-10','daily-spin-paid','supporter-30',
    'mythic-fusion','devotional-pack-30'
  ]::text[]));

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check;
alter table public.bf_store_orders add constraint bf_store_orders_check check (
  buyer_eligibility_confirmed_at is null or price_cents=case sku
    when 'coins-20000' then round((500::numeric*quantity*(100-least(25,5*(quantity-1)))::numeric)/100)::integer
    when 'custom-voucher' then round((500::numeric*quantity*(100-least(25,5*(quantity-1)))::numeric)/100)::integer
    when 'fusion-cells-5' then round((100::numeric*quantity*(100-least(25,5*(quantity-1)))::numeric)/100)::integer
    when 'fusion-cells-20' then round((300::numeric*quantity*(100-least(25,5*(quantity-1)))::numeric)/100)::integer
    when 'fusion-cells-50' then round((500::numeric*quantity*(100-least(25,5*(quantity-1)))::numeric)/100)::integer
    when 'coin-shield-1' then 100
    when 'coin-shield-3' then 200
    when 'coin-shield-10' then 500
    when 'daily-spin-paid' then round((100::numeric*quantity*(100-5*(quantity-1))::numeric)/100)::integer
    when 'supporter-30' then 500
    when 'mythic-fusion' then 200
    when 'devotional-pack-30' then 1000
    else null::integer
  end
);

alter table public.bf_store_orders drop constraint if exists bf_store_orders_check1;
alter table public.bf_store_orders add constraint bf_store_orders_check1 check (
  case when sku=any(array[
    'coin-shield-1','coin-shield-3','coin-shield-10','supporter-30','mythic-fusion','devotional-pack-30'
  ]::text[]) then quantity=1 else quantity between 1 and 10 end
);

alter table public.bf_store_orders add constraint bf_store_orders_devotional_pack_price_check
  check (sku<>'devotional-pack-30' or (quantity=1 and price_cents=1000));

do $patch_store$
declare definition text;anchor text;replacement text;
begin
  select pg_get_functiondef('public.bf_store_server(text,jsonb)'::regprocedure) into definition;
  if position('when ''devotional-pack-30'' then base_price:=1000;' in definition)=0 then
    anchor:='   when ''daily-spin-paid'' then base_price:=100;';
    if position(anchor in definition)=0 then raise exception 'Store price insertion point was not found';end if;
    definition:=replace(definition,anchor,
      '   when ''devotional-pack-30'' then base_price:=1000;'||chr(10)||anchor);
  end if;
  replacement:='  if p_data->>''sku'' in(''coin-shield-1'',''coin-shield-3'',''coin-shield-10'',''supporter-30'',''mythic-fusion'',''devotional-pack-30'') then';
  if position(replacement in definition)=0 then
    anchor:='  if p_data->>''sku'' in(''coin-shield-1'',''coin-shield-3'',''coin-shield-10'',''supporter-30'',''mythic-fusion'') then';
    if position(anchor in definition)=0 then raise exception 'Store fixed-quantity insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
  end if;
  if position('elsif o.sku=''devotional-pack-30'' then' in definition)=0 then
    anchor:='   o.result:=jsonb_build_object(''supporter_fusion_pending'',true);'||chr(10)||
      '  else';
    replacement:='   o.result:=jsonb_build_object(''supporter_fusion_pending'',true);'||chr(10)||
      '  elsif o.sku=''devotional-pack-30'' then'||chr(10)||
      '   o.result:=public.bf_ai_devotional_pack_grant(o.user_id,o.id);'||chr(10)||
      '  else';
    if position(anchor in definition)=0 then raise exception 'Store fulfillment insertion point was not found';end if;
    definition:=replace(definition,anchor,replacement);
  end if;
  execute definition;
end $patch_store$;

revoke all on function public.bf_ai_devotional_status(uuid),
  public.bf_ai_devotional_reserve(uuid,uuid),public.bf_ai_devotional_issue(uuid,uuid,uuid,text)
  from public,anon,authenticated;
grant execute on function public.bf_ai_devotional_status(uuid),
  public.bf_ai_devotional_reserve(uuid,uuid),public.bf_ai_devotional_issue(uuid,uuid,uuid,text)
  to service_role;

notify pgrst,'reload schema';
commit;
