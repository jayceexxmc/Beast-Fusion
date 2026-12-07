begin;
set local lock_timeout = '5s';

-- Companion levels and scaled Care Den rewards are bigint. Keep coin
-- crediting idempotent and weekend-aware for those amounts as well.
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
  event_details jsonb := coalesce(p_details, '{}'::jsonb);
begin
  if p_amount <= 0 then raise exception 'Reward must be positive'; end if;

  raid_reward :=
    lower(coalesce(p_kind, '')) like '%raid%'
    or lower(coalesce(p_key, '')) like '%raid%'
    or event_details ? 'raid';

  perform set_config(
    'bf.weekend_skip_xp',
    case when raid_reward then 'true' else 'false' end,
    true
  );

  if public.bf_is_double_reward_weekend(clock_timestamp()) and not raid_reward then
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
end
$function$;

revoke all on function public.bf_credit_coins(uuid,text,text,bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.bf_credit_coins(uuid,text,text,bigint,jsonb)
  to service_role;

-- Use the bigint Care reward overload introduced for uncapped pet levels.
-- The XP base values are small configured rewards; scaling can then return bigint.
do $care$
declare
  definition text;
  old_amount text := 'coins integer:=0;cells bigint:=0;axp bigint:=25;cxp bigint:=10;';
  new_amount text := 'coins bigint:=0;cells bigint:=0;axp bigint:=25;cxp bigint:=10;';
  old_axp text := 'axp:=public.bf_care_level_reward(axp,p.level);';
  new_axp text := 'axp:=public.bf_care_level_reward(axp::integer,p.level);';
  old_cxp text := 'cxp:=public.bf_care_level_reward(cxp,p.level);';
  new_cxp text := 'cxp:=public.bf_care_level_reward(cxp::integer,p.level);';
begin
  if to_regprocedure('public.bf_care_level_reward(integer,bigint)') is null
     or to_regprocedure('public.bf_credit_coins(uuid,text,text,bigint,jsonb)') is null then
    raise exception 'Bigint Care Den reward helpers are not available';
  end if;

  definition := pg_get_functiondef('public.bf_care_action_before_pet_slots(text,jsonb)'::regprocedure);
  if position(old_amount in definition) > 0 then
    definition := replace(definition, old_amount, new_amount);
  elsif position(new_amount in definition) = 0 then
    raise exception 'Unexpected Care Den coin amount declaration';
  end if;

  if position(old_axp in definition) > 0 then
    definition := replace(definition, old_axp, new_axp);
  elsif position(new_axp in definition) = 0 then
    raise exception 'Unexpected Care Den account XP reward call';
  end if;

  if position(old_cxp in definition) > 0 then
    definition := replace(definition, old_cxp, new_cxp);
  elsif position(new_cxp in definition) = 0 then
    raise exception 'Unexpected Care Den pet XP reward call';
  end if;

  execute definition;
end
$care$;

notify pgrst, 'reload schema';
commit;
