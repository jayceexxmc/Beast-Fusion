begin;

create table public.bf_supporter_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('admin','whop')),
  source_order_id uuid unique references public.bf_store_orders(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete set null,
  request_id uuid,
  reason text,
  granted_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  check (
    (source='admin' and source_order_id is null and actor_id is not null and request_id is not null and length(trim(coalesce(reason,''))) >= 3)
    or
    (source='whop' and source_order_id is not null and actor_id is null and request_id is null)
  )
);
create unique index bf_supporter_admin_request_uq
  on public.bf_supporter_entitlements(actor_id,request_id) where source='admin';
create index bf_supporter_active_by_user
  on public.bf_supporter_entitlements(user_id,expires_at desc);
alter table public.bf_supporter_entitlements enable row level security;
revoke all on public.bf_supporter_entitlements from public,anon,authenticated;

create table public.bf_supporter_daily_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  claim_date date not null,
  request_id uuid not null,
  amount integer not null default 1000 check (amount=1000),
  claimed_at timestamptz not null default clock_timestamp(),
  receipt jsonb not null default '{}'::jsonb,
  primary key(user_id,claim_date),
  unique(user_id,request_id)
);
alter table public.bf_supporter_daily_claims enable row level security;
revoke all on public.bf_supporter_daily_claims from public,anon,authenticated;

alter table public.bf_coin_events drop constraint if exists bf_coin_events_kind_check;
alter table public.bf_coin_events add constraint bf_coin_events_kind_check
  check (kind in ('match','level','hourly','daily','crate','minigame','care','admin','paid_store','bible','market','trade','supporter'));

create or replace function public.bf_supporter_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  active_until timestamptz;
  today_utc date;
  claimed boolean;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  select max(expires_at) into active_until
    from public.bf_supporter_entitlements
    where user_id=uid and expires_at>clock_timestamp();
  today_utc:=(clock_timestamp() at time zone 'UTC')::date;
  select exists(
    select 1 from public.bf_supporter_daily_claims
    where user_id=uid and claim_date=today_utc
  ) into claimed;
  return jsonb_build_object(
    'active',active_until is not null,
    'expires_at',active_until,
    'amount',1000,
    'claimed_today',claimed,
    'available',active_until is not null and not claimed,
    'next_at',((today_utc+1)::timestamp at time zone 'UTC')
  );
end $$;
revoke all on function public.bf_supporter_state() from public,anon;
grant execute on function public.bf_supporter_state() to authenticated;

-- Normal hour/day stipends get the existing Supporter doubling benefit. The
-- separate 1,000-coin daily claim below is intentionally not routed here.
alter function public.bf_economy_state() rename to bf_economy_state_before_supporter;
revoke all on function public.bf_economy_state_before_supporter() from public,anon,authenticated;
create function public.bf_economy_state()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  result jsonb;
  active_until timestamptz;
begin
  result:=public.bf_economy_state_before_supporter();
  select max(expires_at) into active_until
    from public.bf_supporter_entitlements
    where user_id=auth.uid() and expires_at>clock_timestamp();
  if active_until is not null then
    result:=jsonb_set(result,'{hourly,amount}',to_jsonb((result#>>'{hourly,amount}')::integer*2),true);
    result:=jsonb_set(result,'{daily,amount}',to_jsonb((result#>>'{daily,amount}')::integer*2),true);
  end if;
  return result;
end $$;
revoke all on function public.bf_economy_state() from public,anon;
grant execute on function public.bf_economy_state() to authenticated;

alter function public.bf_economy_action(text,jsonb) rename to bf_economy_action_before_supporter;
revoke all on function public.bf_economy_action_before_supporter(text,jsonb) from public,anon,authenticated;
create function public.bf_economy_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  req uuid:=nullif(p_payload->>'request_id','')::uuid;
  result jsonb;
  active_until timestamptz;
  base_amount integer;
  already_applied boolean;
  bonus_exists boolean;
  event_kind text;
begin
  result:=public.bf_economy_action_before_supporter(p_action,p_payload);
  if p_action not in ('claim_hourly','claim_daily') then return result; end if;
  select max(expires_at) into active_until
    from public.bf_supporter_entitlements
    where user_id=uid and expires_at>clock_timestamp();
  if active_until is null then return result; end if;

  event_kind:=replace(p_action,'claim_','');
  base_amount:=coalesce((result#>>'{change,amount}')::integer,0);
  already_applied:=coalesce((result#>>'{change,already_applied}')::boolean,false);
  select exists(select 1 from public.bf_coin_events
    where user_id=uid and event_key='supporter-stipend:'||event_kind||':'||req::text)
    into bonus_exists;
  if not already_applied then
    perform public.bf_credit_coins(
      uid,'supporter-stipend:'||event_kind||':'||req::text,'supporter',base_amount,
      jsonb_build_object('source','stipend_doubling','stipend',event_kind,'request_id',req,'expires_at',active_until)
    );
    bonus_exists:=true;
  end if;
  if bonus_exists then
    result:=jsonb_set(result,'{change,amount}',to_jsonb(base_amount*2),true);
    result:=jsonb_set(result,'{state}',public.bf_economy_state(),true);
  end if;
  return result;
end $$;
revoke all on function public.bf_economy_action(text,jsonb) from public,anon;
grant execute on function public.bf_economy_action(text,jsonb) to authenticated;

create or replace function public.bf_supporter_claim(p_request uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  today_utc date;
  active_until timestamptz;
  prior jsonb;
  new_balance bigint;
  result jsonb;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  if p_request is null then raise exception 'A claim request id is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('supporter-daily:'||uid::text,0));
  select receipt into prior from public.bf_supporter_daily_claims
    where user_id=uid and request_id=p_request;
  if found then return prior||jsonb_build_object('already_applied',true); end if;

  today_utc:=(clock_timestamp() at time zone 'UTC')::date;
  select max(expires_at) into active_until
    from public.bf_supporter_entitlements
    where user_id=uid and expires_at>clock_timestamp();
  if active_until is null then raise exception 'An active 30-day Supporter benefit is required'; end if;
  if exists(select 1 from public.bf_supporter_daily_claims where user_id=uid and claim_date=today_utc) then
    raise exception 'The Supporter daily coins were already claimed today';
  end if;

  perform public.bf_credit_coins(
    uid,'supporter-daily:'||today_utc::text,'supporter',1000,
    jsonb_build_object('claim_date',today_utc,'expires_at',active_until)
  );
  select balance into new_balance from public.bf_wallets where user_id=uid;
  result:=jsonb_build_object(
    'amount',1000,'balance',new_balance,'claimed_at',clock_timestamp(),
    'expires_at',active_until,'already_applied',false
  );
  insert into public.bf_supporter_daily_claims(user_id,claim_date,request_id,amount,receipt)
    values(uid,today_utc,p_request,1000,result);
  return result;
end $$;
revoke all on function public.bf_supporter_claim(uuid) from public,anon;
grant execute on function public.bf_supporter_claim(uuid) to authenticated;

create or replace function public.bf_supporter_admin_grant(p_uid uuid,p_request uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  actor uuid:=auth.uid();
  prior public.bf_supporter_entitlements%rowtype;
  active_until timestamptz;
  starts_at timestamptz;
  expiry timestamptz;
begin
  if actor is null or not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  if p_uid is null or p_request is null then raise exception 'Target account and request id are required'; end if;
  if length(trim(coalesce(p_reason,'')))<3 or length(trim(p_reason))>240 then
    raise exception 'Support reason must be 3 to 240 characters';
  end if;
  if not exists(select 1 from public.profiles where id=p_uid) then raise exception 'Player account not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('supporter-admin:'||p_uid::text,0));
  select * into prior from public.bf_supporter_entitlements
    where source='admin' and actor_id=actor and request_id=p_request;
  if found then
    if prior.user_id<>p_uid or prior.reason<>trim(p_reason) then
      raise exception 'Request id was already used for a different Supporter grant';
    end if;
    return jsonb_build_object('expires_at',prior.expires_at,'already_applied',true);
  end if;
  select max(expires_at) into active_until from public.bf_supporter_entitlements
    where user_id=p_uid and expires_at>clock_timestamp();
  starts_at:=greatest(clock_timestamp(),coalesce(active_until,clock_timestamp()));
  expiry:=starts_at+interval '30 days';
  insert into public.bf_supporter_entitlements(user_id,source,actor_id,request_id,reason,granted_at,expires_at)
    values(p_uid,'admin',actor,p_request,trim(p_reason),clock_timestamp(),expiry);
  return jsonb_build_object('expires_at',expiry,'already_applied',false);
end $$;
revoke all on function public.bf_supporter_admin_grant(uuid,uuid,text) from public,anon;
grant execute on function public.bf_supporter_admin_grant(uuid,uuid,text) to authenticated;

-- This service-only grant is used only after the server has verified a Whop
-- payment. The Supporter Pack checkout remains unavailable until its
-- globally undiscovered triple-element Mythic Fusion reward exists.
create or replace function public.bf_supporter_grant_whop(p_uid uuid,p_order_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  active_until timestamptz;
  starts_at timestamptz;
  expiry timestamptz;
  prior public.bf_supporter_entitlements%rowtype;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
  if p_uid is null or p_order_id is null then raise exception 'Verified user and payment reference are required'; end if;
  if not exists (
    select 1 from public.bf_store_orders
    where id=p_order_id and user_id=p_uid and sku='supporter-30' and status='fulfilled'
  ) then
    raise exception 'A fulfilled, verified Supporter Pack order is required';
  end if;
  select * into prior from public.bf_supporter_entitlements
    where source='whop' and source_order_id=p_order_id;
  if found then
    if prior.user_id<>p_uid then raise exception 'Payment reference belongs to another account'; end if;
    return jsonb_build_object('expires_at',prior.expires_at,'already_applied',true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('supporter-admin:'||p_uid::text,0));
  select max(expires_at) into active_until from public.bf_supporter_entitlements
    where user_id=p_uid and expires_at>clock_timestamp();
  starts_at:=greatest(clock_timestamp(),coalesce(active_until,clock_timestamp()));
  expiry:=starts_at+interval '30 days';
  insert into public.bf_supporter_entitlements(user_id,source,source_order_id,granted_at,expires_at)
    values(p_uid,'whop',p_order_id,clock_timestamp(),expiry);
  return jsonb_build_object('expires_at',expiry,'already_applied',false);
end $$;
revoke all on function public.bf_supporter_grant_whop(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_supporter_grant_whop(uuid,uuid) to service_role;

create or replace function public.bf_admin_player_gift_options(p_uid uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  profile_row public.profiles%rowtype;
  active_until timestamptz;
begin
  if not public.bf_is_admin() then raise exception 'Admin access required'; end if;
  select * into profile_row from public.profiles where id=p_uid;
  if not found then raise exception 'Player account not found'; end if;
  select max(expires_at) into active_until from public.bf_supporter_entitlements
    where user_id=p_uid and expires_at>clock_timestamp();
  return jsonb_build_object(
    'coin_shields',coalesce((select balance from public.bf_coin_shields where user_id=p_uid),0),
    'avatar_cosmetics',coalesce((select jsonb_agg(jsonb_build_object(
      'type',cosmetic_type,'key',cosmetic_key,'name',display_name
    ) order by cosmetic_type,display_name) from public.bf_avatar_cosmetic_catalog),'[]'::jsonb),
    'owned_avatar_cosmetics',coalesce((select jsonb_agg(jsonb_build_object(
      'type',cosmetic_type,'key',cosmetic_key
    )) from public.bf_avatar_cosmetics where user_id=p_uid),'[]'::jsonb),
    'username_effects',coalesce((select jsonb_agg(jsonb_build_object(
      'key',effect_key,'name',display_name,
      'owned',exists(select 1 from public.bf_ranked_effect_ownership o where o.user_id=p_uid and o.effect_key=e.effect_key),
      'equipped',profile_row.username_effect=e.effect_key or
        (profile_row.temporary_username_effect=e.effect_key and profile_row.temporary_username_effect_until>clock_timestamp())
    ) order by display_name) from public.bf_ranked_effects e),'[]'::jsonb),
    'username_effect',profile_row.username_effect,
    'temporary_username_effect',profile_row.temporary_username_effect,
    'temporary_username_effect_until',profile_row.temporary_username_effect_until,
    'supporter_until',active_until
  );
end $$;
revoke all on function public.bf_admin_player_gift_options(uuid) from public,anon,authenticated;
grant execute on function public.bf_admin_player_gift_options(uuid) to authenticated;

notify pgrst,'reload schema';
commit;
