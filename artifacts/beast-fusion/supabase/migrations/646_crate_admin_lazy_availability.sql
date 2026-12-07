begin;

-- Keep the legacy full catalog RPC for older clients. The current editor uses
-- this overview endpoint so it does not calculate personalized availability
-- for every crate during its initial load.
create or replace function public.bf_admin_crate_catalog_overview()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  items jsonb;
  reward_options jsonb;
  exclusive_options jsonb;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;

  select coalesce(jsonb_agg(
    to_jsonb(crate)
    order by (crate.key='mythic_plus'), crate.name, crate.key
  ), '[]'::jsonb)
  into items
  from public.bf_crate_types crate;

  reward_options := public.bf_crate_reward_options();

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', option.id,
    'name', option.name,
    'element', option.element,
    'power', option.power,
    'rarity', option.rarity,
    'image_path', option.image_path,
    'exclusive', option.exclusive,
    'retired', option.retired,
    'eligible', option.eligible
  ) order by option.name, option.id), '[]'::jsonb)
  into exclusive_options
  from public.bf_crate_exclusive_card_options option;

  return jsonb_build_object(
    'crates', items,
    'reward_options', reward_options,
    'exclusive_options', exclusive_options
  );
end
$function$;

create or replace function public.bf_admin_crate_offer(p_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_key is null or btrim(p_key) = '' then
    raise exception 'Choose a crate';
  end if;

  return public.bf_crate_config(p_key);
end
$function$;

create or replace function public.bf_admin_crate_archive_v2(
  p_key text,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_enabled is null then
    raise exception 'Choose whether the crate is available';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('bf-catalog-presentation', 0));

  if not exists (
    select 1 from public.bf_crate_types crate where crate.key = p_key
  ) then
    raise exception 'Crate not found';
  end if;
  if not p_enabled and not exists (
    select 1
    from public.bf_crate_types crate
    where crate.key <> p_key
      and crate.key <> 'mythic_plus'
      and crate.enabled
  ) then
    raise exception 'Keep at least one purchasable crate available';
  end if;

  update public.bf_crate_types
  set enabled = p_enabled
  where key = p_key;

  return jsonb_build_object('key', p_key, 'enabled', p_enabled);
end
$function$;

revoke all on function public.bf_admin_crate_catalog_overview() from public, anon;
revoke all on function public.bf_admin_crate_offer(text) from public, anon;
revoke all on function public.bf_admin_crate_archive_v2(text, boolean) from public, anon;

grant execute on function public.bf_admin_crate_catalog_overview() to authenticated, service_role;
grant execute on function public.bf_admin_crate_offer(text) to authenticated, service_role;
grant execute on function public.bf_admin_crate_archive_v2(text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
