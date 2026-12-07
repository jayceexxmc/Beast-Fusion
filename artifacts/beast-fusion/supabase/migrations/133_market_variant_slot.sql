begin;

alter table public.bf_card_variants
  add column if not exists exclusive boolean not null default false;
update public.bf_card_variants
  set exclusive=true
  where raid_event_id is not null or room_raid_template_id is not null or ranked_prize;
create index if not exists bf_market_variant_candidates
  on public.bf_card_variants(id)
  where active and not exclusive and not ranked_prize
    and raid_event_id is null and room_raid_template_id is null;

create table public.bf_market_featured_variant (
  period_start timestamptz primary key,
  variant_id uuid references public.bf_card_variants(id) on delete set null
);
create table public.bf_market_variant_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start timestamptz not null,
  variant_id uuid not null references public.bf_card_variants(id),
  card_id uuid,
  request_id uuid not null,
  amount integer not null default 1250 check (amount=1250),
  card_snapshot jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id,period_start),
  unique (user_id,request_id)
);
alter table public.bf_market_featured_variant enable row level security;
alter table public.bf_market_variant_purchases enable row level security;
revoke all on public.bf_market_featured_variant,public.bf_market_variant_purchases from public,anon,authenticated;

alter function public.bf_variant_info(uuid) rename to bf_variant_info_before_market_exclusive;
revoke all on function public.bf_variant_info_before_market_exclusive(uuid) from public,anon,authenticated;
create function public.bf_variant_info(p_id uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
  select public.bf_variant_info_before_market_exclusive(v.id)||
    jsonb_build_object('exclusive',v.exclusive or v.raid_event_id is not null
      or v.room_raid_template_id is not null or v.ranked_prize)
  from public.bf_card_variants v where v.id=p_id
$$;
revoke all on function public.bf_variant_info(uuid) from public,anon,authenticated;
grant execute on function public.bf_variant_info(uuid) to authenticated;

alter function public.bf_admin_variant(text,jsonb) rename to bf_admin_variant_before_market_exclusive;
revoke all on function public.bf_admin_variant_before_market_exclusive(text,jsonb) from public,anon,authenticated;
create function public.bf_admin_variant(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb; variant_id uuid; set_exclusive boolean;
begin
  result:=public.bf_admin_variant_before_market_exclusive(p_action,p_payload);
  if p_action in ('create','update') and p_payload ? 'exclusive' then
    set_exclusive:=(p_payload->>'exclusive')::boolean;
    variant_id:=coalesce(nullif(p_payload->>'id',''),result->>'id')::uuid;
    if not set_exclusive and exists(
      select 1 from public.bf_card_variants
      where id=variant_id and (raid_event_id is not null or room_raid_template_id is not null or ranked_prize)
    ) then
      raise exception 'Raid and ranked prize variants are always exclusive';
    end if;
    update public.bf_card_variants set exclusive=set_exclusive where id=variant_id;
    if not found then raise exception 'Variant not found';end if;
    result:=public.bf_variant_info(variant_id);
  end if;
  return result;
end $$;
revoke all on function public.bf_admin_variant(text,jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_variant(text,jsonb) to authenticated;

create or replace function public.bf_crate_variant_drop()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.bf_card_variants;added integer;
begin
  if public.bf_random_int(50)<>0 then return new;end if;
  select cv.* into v from public.bf_card_variants cv
  where cv.id in(select id from public.bf_crate_variant_pool)
    and not cv.exclusive and cv.raid_event_id is null
    and cv.room_raid_template_id is null and not cv.ranked_prize
  order by gen_random_uuid() limit 1 for update;
  if v.id is null then return new;end if;
  update public.bf_card_variants
    set founder_id=new.user_id,
        founder_username=(select username from public.profiles where id=new.user_id)
    where id=v.id and discovered_at is null;
  insert into public.bf_variant_ownership(user_id,variant_id)
    values(new.user_id,v.id) on conflict do nothing;
  get diagnostics added=row_count;
  update public.bf_crate_openings
    set variant=public.bf_variant_info(v.id)||jsonb_build_object('already_owned',added=0)
    where id=new.id;
  return new;
end $$;

create function public.bf_market_seed_variant_period(p_period timestamptz)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if exists(select 1 from public.bf_market_featured_variant where period_start=p_period) then return;end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'bf-market-hour:'||to_char(p_period at time zone 'UTC','YYYY-MM-DD"T"HH24'),0
  ));
  insert into public.bf_market_featured_variant(period_start,variant_id)
  values(p_period,(
    select v.id
    from public.bf_card_variants v
    where v.active and not v.exclusive and not v.ranked_prize
      and v.raid_event_id is null and v.room_raid_template_id is null
      and exists(select 1 from public.bf_crate_variant_pool pool where pool.id=v.id)
      and public.bf_variant_stats_valid(public.bf_variant_effective_stats(v.id))
    order by gen_random_uuid()
    limit 1
  ))
  on conflict(period_start) do nothing;
end $$;

alter function public.bf_market_state() rename to bf_market_state_before_variant_slot;
revoke all on function public.bf_market_state_before_variant_slot() from public,anon,authenticated;
create function public.bf_market_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  result jsonb;
  period timestamptz;
  variant_slot jsonb;
begin
  result:=public.bf_market_state_before_variant_slot();
  period:=(result->>'period_start')::timestamptz;
  perform public.bf_market_seed_variant_period(period);
  select jsonb_build_object(
    'price',1250,
    'card',case when v.id is null or not v.active or v.exclusive or v.ranked_prize
      or v.raid_event_id is not null or v.room_raid_template_id is not null
      or not exists(select 1 from public.bf_crate_variant_pool pool where pool.id=v.id)
      or not public.bf_variant_stats_valid(stats.value)
      then null else jsonb_build_object(
        'id',v.id,'variant_id',v.id,'variant_label',v.label,
        'name',left(case when v.parent_identity is null then v.label
          else coalesce(public.bf_variant_parent(v.parent_identity),'Creature')||' · '||v.label end,40),
        'element',stats.value->>'element',
        'secondary_element',stats.value->>'secondary_element',
        'tertiary_element',stats.value->>'tertiary_element',
        'power',(stats.value->>'power')::integer,
        'rarity',stats.value->>'rarity',
        'category',coalesce(stats.value->>'category','Animal'),
        'species',v.label,
        'art_seed',(hashtext(v.id::text) & 2147483647),
        'shared_image_path',v.image_path,
        'parent_name',public.bf_variant_parent(v.parent_identity)
      ) end,
    'purchased',exists(select 1 from public.bf_market_variant_purchases p where p.user_id=uid and p.period_start=period),
    'owned_copies',(select count(*)::integer from public.cards c where c.owner_id=uid and c.standalone_variant_id=v.id)
  ) into variant_slot
  from public.bf_market_featured_variant f
  left join public.bf_card_variants v on v.id=f.variant_id
  left join lateral (select public.bf_variant_effective_stats(v.id) as value) stats on true
  where f.period_start=period;
  if variant_slot is null then
    variant_slot:=jsonb_build_object('price',1250,'card',null,'purchased',false,'owned_copies',0);
  end if;
  return result||jsonb_build_object('variant_slot',variant_slot);
end $$;
revoke all on function public.bf_market_seed_variant_period(timestamptz),public.bf_market_state() from public,anon,authenticated;
grant execute on function public.bf_market_state() to authenticated;

create function public.bf_market_purchase_variant(p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  t timestamptz:=clock_timestamp();
  period timestamptz;
  featured public.bf_market_featured_variant;
  v public.bf_card_variants;
  stats jsonb;
  owned public.cards;
  purchase public.bf_market_variant_purchases;
  snapshot jsonb;
  event_key text;
  card_name text;
begin
  if uid is null then raise exception 'Sign in to purchase a Market Hub variant';end if;
  if p_request is null then raise exception 'A unique purchase request is required';end if;
  select * into purchase from public.bf_market_variant_purchases where user_id=uid and request_id=p_request;
  if found then
    return jsonb_build_object('market',public.bf_market_state(),
      'purchase',jsonb_build_object('price',purchase.amount,'variant',purchase.card_snapshot),
      'already_applied',true);
  end if;

  period:=date_trunc('hour',t);
  perform public.bf_market_seed_variant_period(period);
  select * into featured from public.bf_market_featured_variant where period_start=period for update;
  if featured.period_start is null or featured.variant_id is null then
    raise exception 'No eligible variant is in stock right now';
  end if;
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;
  if exists(select 1 from public.bf_market_variant_purchases where user_id=uid and period_start=period) then
    raise exception 'You already bought the featured variant this hour';
  end if;

  select * into v from public.bf_card_variants where id=featured.variant_id for update;
  if v.id is null or not v.active or v.exclusive or v.ranked_prize
     or v.raid_event_id is not null or v.room_raid_template_id is not null
     or not exists(select 1 from public.bf_crate_variant_pool pool where pool.id=v.id) then
    raise exception 'This featured variant is no longer eligible; refresh the Market Hub';
  end if;
  stats:=public.bf_variant_effective_stats(v.id);
  if not public.bf_variant_stats_valid(stats) then raise exception 'This featured variant has invalid card stats';end if;
  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;
  if owned.id is not null then raise exception 'You already own this variant; the next one will appear at the next hourly refresh';end if;
  if (select balance from public.bf_wallets where user_id=uid)<1250 then
    raise exception 'Not enough coins for this featured variant';
  end if;

  card_name:=left(case when v.parent_identity is null then v.label
    else coalesce(public.bf_variant_parent(v.parent_identity),'Creature')||' · '||v.label end,40);
  perform public.bf_variant_make_card(uid,v.id,false);
  select * into owned from public.cards where owner_id=uid and standalone_variant_id=v.id for update;
  if owned.id is null then raise exception 'Could not add the featured variant to your collection';end if;
  snapshot:=jsonb_build_object(
    'id',v.id,'variant_id',v.id,'variant_label',v.label,'name',card_name,
    'element',stats->>'element','secondary_element',stats->>'secondary_element',
    'tertiary_element',stats->>'tertiary_element','power',(stats->>'power')::integer,
    'rarity',stats->>'rarity','category',coalesce(stats->>'category','Animal'),
    'species',v.label,'art_seed',(hashtext(v.id::text) & 2147483647),
    'shared_image_path',v.image_path,'parent_name',public.bf_variant_parent(v.parent_identity)
  );
  insert into public.bf_market_variant_purchases(user_id,period_start,variant_id,card_id,request_id,amount,card_snapshot)
  values(uid,period,v.id,owned.id,p_request,1250,snapshot) returning * into purchase;
  event_key:='market:'||to_char(period at time zone 'UTC','YYYYMMDDHH24')||':variant';
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
  values(uid,event_key,'market',-1250,jsonb_build_object('variant_id',v.id,'card_name',card_name,'period_start',period));
  update public.bf_wallets set balance=balance-1250,updated_at=t where user_id=uid;

  return jsonb_build_object('market',public.bf_market_state(),
    'purchase',jsonb_build_object('price',1250,'variant',snapshot),'already_applied',false);
end $$;
revoke all on function public.bf_market_purchase_variant(uuid) from public,anon,authenticated;
grant execute on function public.bf_market_purchase_variant(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
