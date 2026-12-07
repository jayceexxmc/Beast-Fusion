begin;
set local lock_timeout = '5s';

-- This helper is called only by trusted server-side match settlement code.
-- Callers must pass the original, database-verified human user IDs; do not
-- pass the current controller of a seat after bot takeover.
create or replace function public.bf_human_match_reward_multiplier(
  p_user uuid,
  p_original_human_ids uuid[]
)
returns integer
language sql
immutable
parallel safe
set search_path = pg_catalog, pg_temp
as $function$
  select case
    when p_user is not null
      and exists (
        select 1
        from unnest(coalesce(p_original_human_ids, array[]::uuid[])) as participant(user_id)
        where participant.user_id = p_user
      )
      and (
        select count(distinct participant.user_id)
        from unnest(coalesce(p_original_human_ids, array[]::uuid[])) as participant(user_id)
        where participant.user_id is not null
      ) >= 2
    then 2
    else 1
  end;
$function$;

-- Pass the unscaled positive reward component exactly once. Existing
-- Double Weekend coin/XP handling applies after this human-only multiplier.
create or replace function public.bf_human_match_positive_reward(
  p_user uuid,
  p_original_human_ids uuid[],
  p_amount bigint
)
returns bigint
language sql
immutable
parallel safe
set search_path = pg_catalog, pg_temp
as $function$
  select case
    when p_amount > 0 then
      p_amount * public.bf_human_match_reward_multiplier(p_user, p_original_human_ids)::bigint
    else p_amount
  end;
$function$;

revoke all on function public.bf_human_match_reward_multiplier(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.bf_human_match_positive_reward(uuid, uuid[], bigint) from public, anon, authenticated;
grant execute on function public.bf_human_match_reward_multiplier(uuid, uuid[]) to service_role;
grant execute on function public.bf_human_match_positive_reward(uuid, uuid[], bigint) to service_role;

comment on function public.bf_human_match_reward_multiplier(uuid, uuid[]) is
  'Return 2 only for a listed human participant in a match with at least two distinct original human accounts; otherwise return 1.';
comment on function public.bf_human_match_positive_reward(uuid, uuid[], bigint) is
  'Apply the human-match multiplier to one unscaled positive coin or account-XP reward component. Negative and zero amounts are unchanged; existing Double Weekend logic applies afterward.';

-- The bigint overload is the shared coin-credit path. A human-match caller
-- supplies human_match_multiplier=2 after applying the helper above. That
-- marker lets qualifying human co-op raids receive the same weekend stacking
-- without enabling weekend Pet XP for raids.
create or replace function public.bf_credit_coins(
  p_user uuid,
  p_key text,
  p_kind text,
  p_amount bigint,
  p_details jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  added integer;
  award bigint := p_amount;
  raid_reward boolean;
  human_match_reward boolean;
  event_details jsonb := coalesce(p_details, '{}'::jsonb);
begin
  if p_amount <= 0 then raise exception 'Reward must be positive'; end if;

  raid_reward :=
    lower(coalesce(p_kind, '')) like '%raid%'
    or lower(coalesce(p_key, '')) like '%raid%'
    or event_details ? 'raid';
  human_match_reward := coalesce(event_details->>'human_match_multiplier' = '2', false);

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

  if public.bf_is_double_reward_weekend(clock_timestamp())
    and (not raid_reward or human_match_reward)
    and event_details->'fixed_coin_reward' is distinct from 'true'::jsonb then
    award := p_amount * 2;
    event_details := event_details || jsonb_build_object(
      'weekend_reward_multiplier', 2,
      'base_coin_reward', p_amount
    );
  end if;

  insert into public.bf_wallets(user_id) values (p_user) on conflict do nothing;
  perform 1 from public.bf_wallets where user_id = p_user for update;
  insert into public.bf_coin_events(user_id, event_key, kind, amount, details)
    values (p_user, p_key, p_kind, award, event_details) on conflict do nothing;
  get diagnostics added = row_count;
  if added = 1 then
    update public.bf_wallets
    set balance = balance + award, updated_at = clock_timestamp()
    where user_id = p_user;
  end if;
end;
$function$;

-- Preserve the existing integer signature while routing it through the same
-- weekend and human-match behavior as the bigint overload.
create or replace function public.bf_credit_coins(
  p_user uuid,
  p_key text,
  p_kind text,
  p_amount integer,
  p_details jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  perform public.bf_credit_coins(p_user, p_key, p_kind, p_amount::bigint, p_details);
end;
$function$;

create or replace function public.bf_double_weekend_account_xp()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $function$
declare
  earned bigint;
begin
  if new.total_xp is null or old.total_xp is null or new.total_xp <= old.total_xp then
    return new;
  end if;
  if current_setting('bf.weekend_skip_xp', true) = 'true'
    or current_setting('bf.weekend_skip_account_xp', true) = 'true'
    or not public.bf_is_double_reward_weekend(clock_timestamp()) then
    return new;
  end if;

  earned := new.total_xp - old.total_xp;
  new.total_xp := old.total_xp + earned * 2;
  new.level := public.level_for_xp(new.total_xp);
  return new;
end;
$function$;

create or replace function public.bf_double_weekend_pet_xp()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $function$
declare
  earned bigint;
begin
  if new.xp is null or old.xp is null or new.xp <= old.xp then
    return new;
  end if;
  if current_setting('bf.weekend_skip_xp', true) = 'true'
    or current_setting('bf.weekend_skip_pet_xp', true) = 'true'
    or not public.bf_is_double_reward_weekend(clock_timestamp()) then
    return new;
  end if;

  earned := new.xp - old.xp;
  new.xp := old.xp + earned * 2;
  return new;
end;
$function$;

revoke all on function public.bf_double_weekend_account_xp() from public, anon, authenticated;
revoke all on function public.bf_double_weekend_pet_xp() from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
