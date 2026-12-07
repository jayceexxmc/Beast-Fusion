begin;

-- The existing machine spotlight is immutable for the day. Do not take the
-- weekly advisory lock on every read or paid/free roll; only serialize the
-- first request that has to create today's spotlight.
create or replace function public.bf_trophy_ensure_daily_spotlight()
returns jsonb
language plpgsql volatile security definer
set search_path=public,pg_temp as $$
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

  select s.trophy_id into selected_trophy_id
    from public.bf_trophy_daily_spotlight s
    where s.spotlight_day = local_day;

  if not found then
    perform pg_advisory_xact_lock(hashtextextended('trophy-spotlight-week:' || local_week::text, 0));

    -- Another request may have created the daily row while this request waited.
    select s.trophy_id into selected_trophy_id
      from public.bf_trophy_daily_spotlight s
      where s.spotlight_day = local_day;

    if not found then
      select c.id into selected_trophy_id
        from public.bf_trophy_catalog c
        where c.active and c.is_public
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
  end if;

  select count(*)::integer into active_count
    from public.bf_trophy_catalog where active and is_public;

  if selected_trophy_id is not null then
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'image_path', c.image_path,
      'active', c.active, 'created_at', c.created_at
    ) into selected_trophy
      from public.bf_trophy_catalog c
      where c.id = selected_trophy_id and c.active and c.is_public;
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

-- Stipend RPCs need only return their idempotent receipt while the wallet
-- lock is held. The client fetches the fresh display snapshot after commit.
create or replace function public.bf_economy_action_base(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp
set "TimeZone"='America/New_York' as $$
declare
  uid uuid:=auth.uid();
  req uuid;
  w public.bf_wallets;
  r public.bf_economy_rules;
  t timestamptz;
  today date;
  v_kind text;
  amount integer;
  event public.bf_coin_events;
  cfg jsonb;
  opening public.bf_crate_openings;
  cards jsonb:='[]';
  inventory_open boolean:=false;
begin
  if uid is null then raise exception 'Sign in to earn or spend coins'; end if;
  if p_action not in('claim_hourly','claim_daily','buy_crate') then
    raise exception 'Unknown economy action';
  end if;

  req:=nullif(p_payload->>'request_id','')::uuid;
  if req is null then raise exception 'A unique request ID is required'; end if;

  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select * into w from public.bf_wallets where user_id=uid for update;
  select * into r from public.bf_economy_rules;
  t:=clock_timestamp();
  today:=(t at time zone 'America/New_York')::date;

  if p_action='buy_crate' then
    cfg:=public.bf_crate_config(p_payload->>'crate');
    r.crate_cost:=(cfg->>'cost')::integer;
    r.crate_cards:=(cfg->>'card_count')::integer;
    inventory_open:=coalesce(current_setting('bf.inventory_crate_open',true),'')=uid::text;
    select * into opening from public.bf_crate_openings where user_id=uid and request_id=req;
    if opening.id is not null then
      if opening.crate_key<>p_payload->>'crate' then raise exception 'This crate receipt has a different crate'; end if;
      return jsonb_build_object(
        'state',public.bf_economy_state(),
        'opening',to_jsonb(opening),
        'change',jsonb_build_object('kind','crate','amount',-opening.cost,'already_applied',true)
      );
    end if;
    if not inventory_open and w.balance<r.crate_cost then raise exception 'Not enough coins to buy this crate'; end if;
    cards:=public.bf_grant_crate_cards(uid,p_payload->>'crate');
    insert into public.bf_crate_openings(user_id,request_id,cost,cards,crate_key)
      values(uid,req,case when inventory_open then 0 else r.crate_cost end,cards,p_payload->>'crate')
      returning * into opening;
    if not inventory_open then
      insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
        values(uid,'crate:'||req,'crate',-r.crate_cost,
          jsonb_build_object('opening_id',opening.id,'animals',r.crate_cards));
      update public.bf_wallets set balance=balance-r.crate_cost,updated_at=t where user_id=uid;
      amount:=-r.crate_cost;
    else
      amount:=0;
    end if;
    v_kind:='crate';
  else
    v_kind:=replace(p_action,'claim_','');
    select * into event from public.bf_coin_events where user_id=uid and event_key=v_kind||':'||req;
    if event.id is not null then
      return jsonb_build_object(
        'state',null,
        'opening',null,
        'change',jsonb_build_object('kind',v_kind,'amount',event.amount,'already_applied',true)
      );
    end if;
    if v_kind='hourly' then
      if w.hourly_claimed_at is not null and w.hourly_claimed_at+interval '1 hour'>t then
        raise exception 'Hourly reward is not ready yet';
      end if;
      amount:=r.hourly;
      update public.bf_wallets set hourly_claimed_at=t where user_id=uid;
    else
      if w.daily_claimed_on>=today then
        raise exception 'Daily reward has already been claimed; resets at 00:00 Eastern';
      end if;
      amount:=r.daily;
      update public.bf_wallets set daily_claimed_on=today where user_id=uid;
    end if;
    perform public.bf_credit_coins(uid,v_kind||':'||req,v_kind,amount,jsonb_build_object('claimed_at',t));
  end if;

  return jsonb_build_object(
    'state',case when p_action in('claim_hourly','claim_daily') then null else public.bf_economy_state() end,
    'opening',case when opening.id is null then null else to_jsonb(opening) end,
    'change',jsonb_build_object('kind',v_kind,'amount',amount,'already_applied',false)
  );
end;
$$;

-- This wrapper normally decorates every action with a full state snapshot.
-- Skip that decoration for stipend claims so the claim transaction can release
-- its wallet/advisory locks before the client fetches display state.
create or replace function public.bf_economy_action_pre_variants(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  result jsonb;
  o public.bf_crate_openings;
  uid uuid:=auth.uid();
begin
  -- Keep existing wallet->care lock ordering: card-care's coin helper also locks wallets first.
  perform pg_advisory_xact_lock(hashtextextended('economy:'||uid,0));
  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=uid for update;
  perform public.bf_care_tick();
  result:=public.bf_economy_action_base(p_action,p_payload);
  if p_action='buy_crate' and not coalesce((result->'change'->>'already_applied')::boolean,false) then
    select * into o from public.bf_crate_openings where id=(result->'opening'->>'id')::uuid;
    update public.bf_crate_openings set food=public.bf_random_int(10)+1 where id=o.id returning * into o;
    update public.bf_care_wallets set food=food+o.food where user_id=uid;
    if public.bf_random_int(20)=0 then
      update public.bf_care_wallets set fusion_cells=fusion_cells+1 where user_id=uid;
      update public.bf_crate_openings set fusion_cells=1 where id=o.id;
    end if;
  end if;
  if result->'opening' is not null and result->'opening'<>'null'::jsonb then
    select * into o from public.bf_crate_openings where id=(result->'opening'->>'id')::uuid;
    result:=result||jsonb_build_object('opening',to_jsonb(o));
  end if;
  if p_action in('claim_hourly','claim_daily') then return result; end if;
  return result||jsonb_build_object('state',public.bf_economy_state());
end;
$$;

-- Preserve Supporter stipend doubling without rebuilding economy state before
-- the caller releases the wallet lock.
create or replace function public.bf_economy_action(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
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
  if p_action not in('claim_hourly','claim_daily') then return result; end if;

  select max(expires_at) into active_until
    from public.bf_supporter_entitlements
    where user_id=uid and expires_at>clock_timestamp();
  if active_until is null then return result; end if;

  event_kind:=replace(p_action,'claim_','');
  base_amount:=coalesce((result#>>'{change,amount}')::integer,0);
  already_applied:=coalesce((result#>>'{change,already_applied}')::boolean,false);
  select exists(
    select 1 from public.bf_coin_events
    where user_id=uid and event_key='supporter-stipend:'||event_kind||':'||req::text
  ) into bonus_exists;
  if not already_applied then
    perform public.bf_credit_coins(
      uid,'supporter-stipend:'||event_kind||':'||req::text,'supporter',base_amount,
      jsonb_build_object('source','stipend_doubling','stipend',event_kind,'request_id',req,'expires_at',active_until)
    );
    bonus_exists:=true;
  end if;
  if bonus_exists then
    result:=jsonb_set(result,'{change,amount}',to_jsonb(base_amount*2),true);
    result:=jsonb_set(result,'{state}','null'::jsonb,true);
  end if;
  return result;
end;
$$;

notify pgrst,'reload schema';
commit;
