begin;

alter table public.bf_supporter_daily_claims
  alter column amount set default 2000;
alter table public.bf_supporter_daily_claims
  drop constraint if exists bf_supporter_daily_claims_amount_check;
alter table public.bf_supporter_daily_claims
  add constraint bf_supporter_daily_claims_amount_check
  check (amount in (1000, 2000));

create or replace function public.bf_supporter_pack_bonus_active(
  p_uid uuid,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  select p_uid is not null and exists(
    select 1
    from public.bf_supporter_entitlements e
    where e.user_id=p_uid
      and e.source='whop'
      and e.granted_at<=p_at
      and e.expires_at>p_at
  )
$$;
revoke all on function public.bf_supporter_pack_bonus_active(uuid,timestamptz)
  from public,anon,authenticated;

create or replace function public.bf_user_reward_bonus_active(
  p_uid uuid,
  p_at timestamptz
)
returns boolean
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  select coalesce(public.bf_is_double_reward_weekend(p_at),false)
    or public.bf_supporter_pack_bonus_active(p_uid,p_at)
$$;
revoke all on function public.bf_user_reward_bonus_active(uuid,timestamptz)
  from public,anon,authenticated;

-- Pre-filter the three eligible pools and construct the same sorted identity
-- without a correlated JSON aggregate for every Cartesian-product row.
create or replace function public.bf_mythic_triple_fusion_candidates()
returns table(air_id uuid,earth_id uuid,water_id uuid,discovery_identity text)
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  with air as materialized (
    select a.id
    from public.bf_animal_catalog a
    join public.bf_active_animal_catalog active on active.id=a.id
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where a.rarity='mythical' and a.element='Air'
      and not coalesce(d.exclusive,false)
  ),
  earth as materialized (
    select a.id
    from public.bf_animal_catalog a
    join public.bf_active_animal_catalog active on active.id=a.id
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where a.rarity='mythical' and a.element='Earth'
      and not coalesce(d.exclusive,false)
  ),
  water as materialized (
    select a.id
    from public.bf_animal_catalog a
    join public.bf_active_animal_catalog active on active.id=a.id
    left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
    where a.rarity='mythical' and a.element='Water'
      and not coalesce(d.exclusive,false)
  ),
  combinations as (
    select air.id air_id,earth.id earth_id,water.id water_id,
      'fusion:'||public.bf_hash_token(jsonb_build_array(
        'animal:'||least(air.id,earth.id,water.id)::text,
        'animal:'||greatest(
          least(air.id,earth.id),
          least(air.id,water.id),
          least(earth.id,water.id)
        )::text,
        'animal:'||greatest(air.id,earth.id,water.id)::text
      )::text) discovery_identity
    from air cross join earth cross join water
  )
  select c.air_id,c.earth_id,c.water_id,c.discovery_identity
  from combinations c
  where not exists(
    select 1 from public.bf_discoveries d
    where d.kind='fusion'
      and d.identity=c.discovery_identity
  )
$$;
revoke all on function public.bf_mythic_triple_fusion_candidates()
  from public,anon,authenticated,service_role;

-- The catalog only needs to know whether one recipe remains. Avoid materializing
-- every eligible recipe for this common checkout and shop-state check.
create or replace function public.bf_triple_mythic_fusion_available()
returns boolean
language sql
stable
security definer
set search_path=public,pg_temp
as $$
  with air as materialized (
    select a.id
    from public.bf_animal_catalog a
    join public.bf_active_animal_catalog active on active.id=a.id
    left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where a.rarity='mythical' and a.element='Air'
      and not coalesce(sd.exclusive,false)
  ),
  earth as materialized (
    select a.id
    from public.bf_animal_catalog a
    join public.bf_active_animal_catalog active on active.id=a.id
    left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where a.rarity='mythical' and a.element='Earth'
      and not coalesce(sd.exclusive,false)
  ),
  water as materialized (
    select a.id
    from public.bf_animal_catalog a
    join public.bf_active_animal_catalog active on active.id=a.id
    left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    where a.rarity='mythical' and a.element='Water'
      and not coalesce(sd.exclusive,false)
  ),
  combinations as (
    select
      'fusion:'||public.bf_hash_token(jsonb_build_array(
        'animal:'||least(air.id,earth.id,water.id)::text,
        'animal:'||greatest(
          least(air.id,earth.id),
          least(air.id,water.id),
          least(earth.id,water.id)
        )::text,
        'animal:'||greatest(air.id,earth.id,water.id)::text
      )::text) as identity
    from air cross join earth cross join water
  )
  select exists(
    select 1
    from combinations c
    where not exists(
      select 1 from public.bf_discoveries d
      where d.kind='fusion' and d.identity=c.identity
    )
  )
$$;
revoke all on function public.bf_triple_mythic_fusion_available()
  from public,anon,authenticated;
grant execute on function public.bf_triple_mythic_fusion_available()
  to service_role;

-- Rejection sampling from the three eligible ingredient pools is uniform over
-- all recipes. It avoids enumerating hundreds of thousands of candidates for
-- the usual case, while retaining a full-pool fallback if the pool gets sparse.
create or replace function public.bf_blessed_fusion(p_user uuid,p_request uuid)
returns public.cards
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  candidate record;
  air_ids uuid[];
  earth_ids uuid[];
  water_ids uuid[];
  air public.bf_animal_catalog;
  earth public.bf_animal_catalog;
  water public.bf_animal_catalog;
  air_id uuid;
  earth_id uuid;
  water_id uuid;
  ingredients jsonb;
  key text;
  c public.cards;
  uname text;
  nm text;
  pw integer;
  previous text:=coalesce(current_setting('bf.rank_reward_grant',true),'');
  inserted_identity text;
  attempts integer:=0;
begin
  if p_user is null or p_request is null then
    raise exception 'A player and reward request are required';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('bf-catalog-presentation',0));
  if not public.bf_triple_mythic_fusion_available() then return null; end if;

  select array_agg(a.id order by a.id) into air_ids
  from public.bf_animal_catalog a
  join public.bf_active_animal_catalog active on active.id=a.id
  left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
  where a.rarity='mythical' and a.element='Air'
    and not coalesce(d.exclusive,false);
  select array_agg(a.id order by a.id) into earth_ids
  from public.bf_animal_catalog a
  join public.bf_active_animal_catalog active on active.id=a.id
  left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
  where a.rarity='mythical' and a.element='Earth'
    and not coalesce(d.exclusive,false);
  select array_agg(a.id order by a.id) into water_ids
  from public.bf_animal_catalog a
  join public.bf_active_animal_catalog active on active.id=a.id
  left join public.bf_shared_defaults d on d.identity='animal:'||a.id::text
  where a.rarity='mythical' and a.element='Water'
    and not coalesce(d.exclusive,false);
  if coalesce(cardinality(air_ids),0)=0
    or coalesce(cardinality(earth_ids),0)=0
    or coalesce(cardinality(water_ids),0)=0 then
    return null;
  end if;

  loop
    attempts:=attempts+1;
    if attempts<=256 then
      air_id:=air_ids[floor(random()*cardinality(air_ids))::integer+1];
      earth_id:=earth_ids[floor(random()*cardinality(earth_ids))::integer+1];
      water_id:=water_ids[floor(random()*cardinality(water_ids))::integer+1];
      key:='fusion:'||public.bf_hash_token(jsonb_build_array(
        'animal:'||least(air_id,earth_id,water_id)::text,
        'animal:'||greatest(
          least(air_id,earth_id),
          least(air_id,water_id),
          least(earth_id,water_id)
        )::text,
        'animal:'||greatest(air_id,earth_id,water_id)::text
      )::text);
    else
      select * into candidate
      from public.bf_mythic_triple_fusion_candidates()
      order by random()
      limit 1;
      if not found then return null; end if;
      air_id:=candidate.air_id;
      earth_id:=candidate.earth_id;
      water_id:=candidate.water_id;
      key:=candidate.discovery_identity;
    end if;

    perform pg_advisory_xact_lock(hashtextextended('fusion-recipe:'||key,0));
    exit when not exists(
      select 1 from public.bf_discoveries d
      where d.kind='fusion' and d.identity=key
    );
    if attempts>=512
      and not public.bf_triple_mythic_fusion_available() then
      return null;
    end if;
  end loop;

  select * into air from public.bf_animal_catalog where id=air_id;
  select * into earth from public.bf_animal_catalog where id=earth_id;
  select * into water from public.bf_animal_catalog where id=water_id;
  if air.id is null or earth.id is null or water.id is null then return null; end if;

  ingredients:=jsonb_build_array(
    jsonb_build_object('identity','animal:'||air.id,'name',air.name,'element',air.element,'rarity',air.rarity,'power',air.power),
    jsonb_build_object('identity','animal:'||earth.id,'name',earth.name,'element',earth.element,'rarity',earth.rarity,'power',earth.power),
    jsonb_build_object('identity','animal:'||water.id,'name',water.name,'element',water.element,'rarity',water.rarity,'power',water.power)
  );
  select username into uname from public.profiles where id=p_user;
  nm:='Mythic Triad · '||substring(p_request::text,1,8);
  pw:=public.bf_random_int(11);

  insert into public.bf_discoveries(
    kind,identity,name,element,secondary_element,power,rarity,recipe,founder_id,founder_username,discovered_at
  )
  values('fusion',key,nm,'Air','Earth',pw,'mythical',jsonb_build_object('ingredients',ingredients),p_user,uname,clock_timestamp())
  on conflict on constraint bf_discoveries_kind_identity_key do nothing
  returning identity into inserted_identity;
  if inserted_identity is null then return null; end if;

  perform set_config('bf.rank_reward_grant',p_user::text,true);
  insert into public.cards(
    owner_id,name,element,secondary_element,tertiary_element,power,category,rarity,description,
    recipe,discovery_identity,shared_name,shared_image_path
  )
  values(
    p_user,nm,'Air','Earth','Water',pw,'Fusion','mythical',
    'A triple-element Mythic fusion earned as a reward.',
    jsonb_build_object('parents','[]'::jsonb,'ingredients',ingredients,'reward','mythic_triad'),
    key,
    (select name from public.bf_shared_defaults where identity=key),
    (select image_path from public.bf_shared_defaults where identity=key)
  ) returning * into c;
  perform set_config('bf.rank_reward_grant',previous,true);
  return c;
end
$$;

create or replace function public.bf_supporter_state()
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
set "TimeZone"='America/New_York'
as $$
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
  today_utc:=(clock_timestamp() at time zone 'America/New_York')::date;
  select exists(
    select 1 from public.bf_supporter_daily_claims
    where user_id=uid and claim_date=today_utc
  ) into claimed;
  return jsonb_build_object(
    'active',active_until is not null,
    'expires_at',active_until,
    'amount',2000,
    'claimed_today',claimed,
    'available',active_until is not null and not claimed,
    'next_at',((today_utc+1)::timestamp at time zone 'America/New_York')
  );
end
$$;

create or replace function public.bf_supporter_claim(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
set "TimeZone"='America/New_York'
as $$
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

  today_utc:=(clock_timestamp() at time zone 'America/New_York')::date;
  select max(expires_at) into active_until
    from public.bf_supporter_entitlements
    where user_id=uid and expires_at>clock_timestamp();
  if active_until is null then raise exception 'An active 30-day Supporter benefit is required'; end if;
  if exists(
    select 1 from public.bf_supporter_daily_claims
    where user_id=uid and claim_date=today_utc
  ) then raise exception 'The Supporter daily coins were already claimed today'; end if;

  perform public.bf_credit_coins(
    uid,'supporter-daily:'||today_utc::text,'supporter',2000,
    jsonb_build_object(
      'claim_date',today_utc,
      'expires_at',active_until,
      'fixed_coin_reward',true
    )
  );
  select balance into new_balance from public.bf_wallets where user_id=uid;
  result:=jsonb_build_object(
    'amount',2000,'balance',new_balance,'claimed_at',clock_timestamp(),
    'expires_at',active_until,'already_applied',false
  );
  insert into public.bf_supporter_daily_claims(user_id,claim_date,request_id,amount,receipt)
    values(uid,today_utc,p_request,2000,result);
  return result;
end
$$;

-- Supporter extends the same 2× reward switch; it does not add a second
-- weekend multiplier. The fixed 2,000 daily claim is explicitly exempt.
create or replace function public.bf_credit_coins(
  p_user uuid,p_key text,p_kind text,p_amount bigint,p_details jsonb
)
returns void
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  added integer;
  award bigint:=p_amount;
  raid_reward boolean;
  human_match_reward boolean;
  event_details jsonb:=coalesce(p_details,'{}'::jsonb);
begin
  if p_amount<=0 then raise exception 'Reward must be positive'; end if;
  raid_reward:=
    lower(coalesce(p_kind,'')) like '%raid%'
    or lower(coalesce(p_key,'')) like '%raid%'
    or event_details ? 'raid';
  human_match_reward:=coalesce(event_details->>'human_match_multiplier'='2',false);

  perform set_config(
    'bf.weekend_skip_xp',
    case when raid_reward and not human_match_reward then 'true' else 'false' end,
    true
  );
  perform set_config(
    'bf.weekend_skip_account_xp',
    case when raid_reward and not human_match_reward then 'true' else 'false' end,
    true
  );
  perform set_config(
    'bf.weekend_skip_pet_xp',
    case when raid_reward then 'true' else 'false' end,
    true
  );

  if public.bf_user_reward_bonus_active(p_user,clock_timestamp())
    and (not raid_reward or human_match_reward)
    and event_details->'fixed_coin_reward' is distinct from 'true'::jsonb then
    award:=p_amount*2;
    event_details:=event_details||jsonb_build_object(
      'weekend_reward_multiplier',2,
      'base_coin_reward',p_amount
    );
  end if;

  insert into public.bf_wallets(user_id) values(p_user) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id=p_user for update;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(p_user,p_key,p_kind,award,event_details) on conflict do nothing;
  get diagnostics added=row_count;
  if added=1 then
    update public.bf_wallets
    set balance=balance+award,updated_at=clock_timestamp()
    where user_id=p_user;
  end if;
end
$$;

create or replace function public.bf_double_weekend_account_xp()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare earned bigint;
begin
  if new.total_xp is null or old.total_xp is null or new.total_xp<=old.total_xp then
    return new;
  end if;
  if current_setting('bf.weekend_skip_xp',true)='true'
    or current_setting('bf.weekend_skip_account_xp',true)='true'
    or not public.bf_user_reward_bonus_active(new.id,clock_timestamp()) then
    return new;
  end if;
  earned:=new.total_xp-old.total_xp;
  new.total_xp:=old.total_xp+earned*2;
  new.level:=public.level_for_xp(new.total_xp);
  return new;
end
$$;

create or replace function public.bf_double_weekend_pet_xp()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,pg_temp
as $$
declare earned bigint;
begin
  if new.xp is null or old.xp is null or new.xp<=old.xp then
    return new;
  end if;
  if current_setting('bf.weekend_skip_xp',true)='true'
    or current_setting('bf.weekend_skip_pet_xp',true)='true'
    or not public.bf_user_reward_bonus_active(new.user_id,clock_timestamp()) then
    return new;
  end if;
  earned:=new.xp-old.xp;
  new.xp:=old.xp+earned*2;
  return new;
end
$$;

-- Preserve per-player multipliers in settlement routines that already apply
-- weekend rewards directly rather than relying on the shared XP/coin helpers.
do $patch_reward_functions$
declare
  patch record;
  definition text;
begin
  for patch in
    select * from (values
      (
        'public.bf_award_minigame_daily_first_win(uuid,text,uuid,timestamptz)',
        $old$weekend_multiplier := case
    when human_multiplier = 2
      and public.bf_is_double_reward_weekend(p_completed_at) then 2
    else 1
  end;$old$,
        $new$weekend_multiplier := case
    when public.bf_supporter_pack_bonus_active(p_user,p_completed_at)
      or (human_multiplier = 2
        and public.bf_is_double_reward_weekend(p_completed_at)) then 2
    else 1
  end;$new$
      ),
      (
        'public.bf_complex_match_bot_settle(uuid,boolean)',
        $old$when public.bf_is_double_reward_weekend(clock_timestamp()) then 2$old$,
        $new$when public.bf_user_reward_bonus_active(v_match.host_user_id,clock_timestamp()) then 2$new$
      ),
      (
        'public.bf_complex_settle_completed_match(uuid,uuid)',
        $old$when public.bf_is_double_reward_weekend(clock_timestamp()) then 2$old$,
        $new$when public.bf_user_reward_bonus_active(p_winner,clock_timestamp()) then 2$new$
      ),
      (
        'public.bf_gladiator_action(text,jsonb)',
        $old$public.bf_is_double_reward_weekend(now_at)$old$,
        $new$public.bf_user_reward_bonus_active(uid,now_at)$new$
      ),
      (
        'public.bf_gladiator_advance()',
        $old$public.bf_is_double_reward_weekend(now_at)$old$,
        $new$public.bf_user_reward_bonus_active(bet_row.user_id,now_at)$new$
      ),
      (
        'public.bf_mini_award_xp()',
        $old$weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;

  for s in
    select * from public.bf_mini_seats
    where room_id = new.id and not is_bot and not forfeited and user_id is not null
    order by user_id
  loop$old$,
        $new$for s in
    select * from public.bf_mini_seats
    where room_id = new.id and not is_bot and not forfeited and user_id is not null
    order by user_id
  loop
    weekend_multiplier := case
      when public.bf_user_reward_bonus_active(s.user_id,clock_timestamp()) then 2
      else 1
    end;$new$
      ),
      (
        'public.bf_mini_award_youknow_card_play()',
        $old$weekend_multiplier := case
      when human_multiplier = 2
        and public.bf_is_double_reward_weekend(clock_timestamp()) then 2
      else 1
    end;$old$,
        $new$weekend_multiplier := case
      when public.bf_supporter_pack_bonus_active(reward_user,clock_timestamp())
        or (human_multiplier = 2
          and public.bf_is_double_reward_weekend(clock_timestamp())) then 2
      else 1
    end;$new$
      ),
      (
        'public.bf_mini_commit(uuid,integer,jsonb,uuid,uuid)',
        $old$public.bf_is_double_reward_weekend(clock_timestamp())$old$,
        $new$public.bf_user_reward_bonus_active(s.user_id,clock_timestamp())$new$
      ),
      (
        'public.bf_reward(uuid)',
        $old$v_weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;

  if r.mode = '2v2' then$old$,
        $new$if r.mode = '2v2' then$new$
      ),
      (
        'public.bf_reward(uuid)',
        $old$  for s in
    select * from public.bf_seats
    where room_id = r.id and not is_bot and forfeited_at is null
    order by user_id
  loop
    v_outcome := case$old$,
        $new$  for s in
    select * from public.bf_seats
    where room_id = r.id and not is_bot and forfeited_at is null
    order by user_id
  loop
    v_weekend_multiplier := case
      when public.bf_user_reward_bonus_active(s.user_id,clock_timestamp()) then 2
      else 1
    end;
    v_outcome := case$new$
      ),
      (
        'public.bf_room_raid_claim_reward(uuid,uuid)',
        $old$when human_multiplier = 2
      and public.bf_is_double_reward_weekend(clock_timestamp()) then 2$old$,
        $new$when human_multiplier = 2
      and public.bf_user_reward_bonus_active(p_user,clock_timestamp()) then 2$new$
      ),
      (
        'public.bf_trophy_wars_reward_coop_player(uuid,uuid,boolean,jsonb,boolean)',
        $old$weekend_multiplier := case
    when public.bf_is_double_reward_weekend(clock_timestamp()) then 2
    else 1
  end;$old$,
        $new$weekend_multiplier := case
    when public.bf_user_reward_bonus_active(p_user_id,clock_timestamp()) then 2
    else 1
  end;$new$
      )
    ) as patches(signature,old_text,new_text)
  loop
    select pg_get_functiondef(patch.signature::regprocedure) into definition;
    if definition is null or position(patch.old_text in definition)=0 then
      raise exception 'Supporter bonus patch anchor was not found in %',patch.signature;
    end if;
    definition:=replace(definition,patch.old_text,patch.new_text);
    execute definition;
  end loop;
end
$patch_reward_functions$;

revoke all on function public.bf_supporter_state() from public,anon;
grant execute on function public.bf_supporter_state() to authenticated;
revoke all on function public.bf_supporter_claim(uuid) from public,anon;
grant execute on function public.bf_supporter_claim(uuid) to authenticated;
revoke all on function public.bf_double_weekend_account_xp() from public,anon,authenticated;
revoke all on function public.bf_double_weekend_pet_xp() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
