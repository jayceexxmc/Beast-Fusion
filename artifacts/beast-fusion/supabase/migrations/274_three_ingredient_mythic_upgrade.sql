begin;

-- Extend the paid Mythic guarantee to three-ingredient fusions while keeping
-- the two-ingredient surcharge unchanged. The base Fusion Lab fee remains
-- 1,000 coins per ingredient in bf_fusion_create.
do $migration$
declare
  fusion_definition text;
  old_fragment text;
  new_fragment text;
begin
  fusion_definition := pg_get_functiondef(
    'public.bf_fusion_create(text,text,text,integer,uuid[],text,boolean)'::regprocedure
  );

  old_fragment := $old$raise exception 'A two-ingredient Mythic fusion costs 7,000 coins total (2,000 fusion fee plus the 5,000-coin upgrade); your balance is too low.';$old$;
  new_fragment := $new$raise exception 'A Mythic fusion requires % coins total (% coins base fee plus the % coins Mythic upgrade); your balance is too low.', coin_cost + case when ingredient_count = 3 then 10000 else 5000 end, coin_cost, case when ingredient_count = 3 then 10000 else 5000 end;$new$;
  if position(old_fragment in fusion_definition) = 0 then
    raise exception 'Could not locate the Mythic fusion insufficient-balance message';
  end if;
  fusion_definition := replace(fusion_definition, old_fragment, new_fragment);
  execute fusion_definition;
end
$migration$;

create or replace function public.bf_apply_mythic_fusion_coin_upgrade()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.category <> 'Fusion'
    or coalesce(current_setting('bf.fusion_mythic_upgrade', true), '') <> new.owner_id::text then
    return new;
  end if;

  if jsonb_typeof(new.recipe->'parents') is distinct from 'array' then
    raise exception 'A coin-funded Mythic upgrade requires two or three ingredients';
  end if;
  if jsonb_array_length(new.recipe->'parents') not in (2, 3) then
    raise exception 'A coin-funded Mythic upgrade requires two or three ingredients';
  end if;

  new.rarity := 'mythical';
  return new;
end
$function$;

create or replace function public.bf_fusion_create_once_mythic(
  p_request uuid,
  p_name text,
  p_element text,
  p_secondary_element text,
  p_power integer,
  p_parent_cards uuid[],
  p_image_path text,
  p_confirmed_duplicate boolean,
  p_tertiary_element text default '__legacy__'::text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid := auth.uid();
  args jsonb;
  prior public.bf_fusion_create_requests;
  result jsonb;
  upgrade_coins integer;
  previous_user text := coalesce(current_setting('bf.fusion_create_user', true), '');
  previous_third text := coalesce(current_setting('bf.fusion_create_third', true), '');
  previous_mode text := coalesce(current_setting('bf.fusion_create_mode', true), '');
  previous_upgrade text := coalesce(current_setting('bf.fusion_mythic_upgrade', true), '');
begin
  if uid is null or p_request is null then
    raise exception 'Sign in and supply a fusion request ID';
  end if;
  if p_parent_cards is null or cardinality(p_parent_cards) not in (2, 3) then
    raise exception 'The guaranteed Mythic upgrade is available for two- or three-ingredient fusions';
  end if;

  upgrade_coins := case cardinality(p_parent_cards) when 2 then 5000 else 10000 end;

  args := jsonb_build_object(
    'name', p_name,
    'element', p_element,
    'secondary_element', p_secondary_element,
    'power', p_power,
    'parents', p_parent_cards,
    'image', p_image_path,
    'confirmed', p_confirmed_duplicate,
    'mythic_upgrade_coins', upgrade_coins
  );
  if p_tertiary_element is not null and p_tertiary_element <> '__legacy__' then
    args := args || jsonb_build_object('tertiary_element', p_tertiary_element);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('fusion-request:' || uid::text || ':' || p_request::text, 0));
  select * into prior
  from public.bf_fusion_create_requests
  where user_id = uid and request_id = p_request;
  if found then
    if prior.payload is distinct from args then
      raise exception 'This fusion request was already used for a different draft';
    end if;
    return prior.result;
  end if;

  update public.bf_wallets
  set balance = balance - upgrade_coins,
      updated_at = clock_timestamp()
  where user_id = uid and balance >= upgrade_coins;
  if not found then
    if not exists (select 1 from public.bf_wallets where user_id = uid) then
      raise exception 'Your coin wallet is unavailable. Refresh and try again.';
    end if;
    raise exception 'The %-ingredient Mythic upgrade costs % coins; your balance is too low.',
      cardinality(p_parent_cards), upgrade_coins;
  end if;

  perform set_config('bf.fusion_create_user', uid::text, true);
  perform set_config('bf.fusion_create_third', coalesce(p_tertiary_element, ''), true);
  perform set_config('bf.fusion_create_mode', case when p_tertiary_element = '__legacy__' then 'legacy' else 'explicit' end, true);
  perform set_config('bf.fusion_mythic_upgrade', uid::text, true);

  result := public.bf_fusion_create(
    p_name, p_element, p_secondary_element, p_power, p_parent_cards, p_image_path, p_confirmed_duplicate
  );

  perform set_config('bf.fusion_create_user', previous_user, true);
  perform set_config('bf.fusion_create_third', previous_third, true);
  perform set_config('bf.fusion_create_mode', previous_mode, true);
  perform set_config('bf.fusion_mythic_upgrade', previous_upgrade, true);

  result := jsonb_set(result, '{coins_spent}', to_jsonb(coalesce((result->>'coins_spent')::integer, 0) + upgrade_coins), true);
  insert into public.bf_fusion_create_requests(user_id, request_id, payload, result)
  values (uid, p_request, args, result);
  return result;
end
$function$;

notify pgrst, 'reload schema';

commit;
