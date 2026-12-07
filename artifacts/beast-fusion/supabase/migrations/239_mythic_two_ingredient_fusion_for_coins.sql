begin;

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
    raise exception 'A coin-funded Mythic upgrade requires exactly two ingredients';
  end if;
  if jsonb_array_length(new.recipe->'parents') <> 2 then
    raise exception 'A coin-funded Mythic upgrade requires exactly two ingredients';
  end if;

  new.rarity := 'mythical';
  return new;
end
$function$;

revoke all on function public.bf_apply_mythic_fusion_coin_upgrade() from public, anon;
grant execute on function public.bf_apply_mythic_fusion_coin_upgrade() to authenticated, service_role;

drop trigger if exists zz_bf_fusion_mythic_coin_upgrade on public.cards;
create trigger zz_bf_fusion_mythic_coin_upgrade
before insert on public.cards
for each row execute function public.bf_apply_mythic_fusion_coin_upgrade();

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
  previous_user text := coalesce(current_setting('bf.fusion_create_user', true), '');
  previous_third text := coalesce(current_setting('bf.fusion_create_third', true), '');
  previous_mode text := coalesce(current_setting('bf.fusion_create_mode', true), '');
  previous_upgrade text := coalesce(current_setting('bf.fusion_mythic_upgrade', true), '');
begin
  if uid is null or p_request is null then
    raise exception 'Sign in and supply a fusion request ID';
  end if;
  if p_parent_cards is null or cardinality(p_parent_cards) <> 2 then
    raise exception 'The 5,000-coin Mythic upgrade is only available for two-ingredient fusions';
  end if;

  args := jsonb_build_object(
    'name', p_name,
    'element', p_element,
    'secondary_element', p_secondary_element,
    'power', p_power,
    'parents', p_parent_cards,
    'image', p_image_path,
    'confirmed', p_confirmed_duplicate,
    'mythic_upgrade_coins', 5000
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
  set balance = balance - 5000,
      updated_at = clock_timestamp()
  where user_id = uid and balance >= 5000;
  if not found then
    if not exists (select 1 from public.bf_wallets where user_id = uid) then
      raise exception 'Your coin wallet is unavailable. Refresh and try again.';
    end if;
    raise exception 'A Mythic fusion upgrade costs 5,000 coins; your balance is too low.';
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

  result := jsonb_set(result, '{coins_spent}', to_jsonb(5000), true);
  insert into public.bf_fusion_create_requests(user_id, request_id, payload, result)
  values (uid, p_request, args, result);
  return result;
end
$function$;

revoke all on function public.bf_fusion_create_once_mythic(uuid, text, text, text, integer, uuid[], text, boolean, text) from public, anon;
grant execute on function public.bf_fusion_create_once_mythic(uuid, text, text, text, integer, uuid[], text, boolean, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
