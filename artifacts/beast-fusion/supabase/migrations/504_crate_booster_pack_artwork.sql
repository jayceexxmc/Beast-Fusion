begin;

alter table public.bf_crate_types
  add column if not exists pack_closed_image_path text,
  add column if not exists pack_open_image_path text;

alter table public.bf_crate_openings
  add column if not exists crate_pack_closed_image_path text,
  add column if not exists crate_pack_open_image_path text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_crate_types'::regclass
      and conname='bf_crate_types_pack_closed_image_path_check'
  ) then
    alter table public.bf_crate_types
      add constraint bf_crate_types_pack_closed_image_path_check
      check (pack_closed_image_path is null or pack_closed_image_path ~ '^catalog/[A-Za-z0-9_.-]+$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_crate_types'::regclass
      and conname='bf_crate_types_pack_open_image_path_check'
  ) then
    alter table public.bf_crate_types
      add constraint bf_crate_types_pack_open_image_path_check
      check (pack_open_image_path is null or pack_open_image_path ~ '^catalog/[A-Za-z0-9_.-]+$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_crate_openings'::regclass
      and conname='bf_crate_openings_pack_closed_image_path_check'
  ) then
    alter table public.bf_crate_openings
      add constraint bf_crate_openings_pack_closed_image_path_check
      check (crate_pack_closed_image_path is null or crate_pack_closed_image_path ~ '^catalog/[A-Za-z0-9_.-]+$');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bf_crate_openings'::regclass
      and conname='bf_crate_openings_pack_open_image_path_check'
  ) then
    alter table public.bf_crate_openings
      add constraint bf_crate_openings_pack_open_image_path_check
      check (crate_pack_open_image_path is null or crate_pack_open_image_path ~ '^catalog/[A-Za-z0-9_.-]+$');
  end if;
end
$$;

create or replace function public.bf_crate_config(p_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  cfg jsonb;
  c public.bf_crate_types;
  cosmetic_count integer;
begin
  cfg := public.bf_crate_config_before_dual_art_356(p_key);
  select * into c from public.bf_crate_types where key=p_key;
  if not found then raise exception 'Unknown crate'; end if;

  if p_key='cosmetic' then
    select count(*)::integer into cosmetic_count
    from public.bf_cosmetic_catalog
    where not exclusive and key not in ('outline-black','outline-white');

    cfg := cfg || jsonb_build_object(
      'card_count',0,
      'catalog_size',cosmetic_count,
      'odds','[]'::jsonb,
      'available',c.enabled and cosmetic_count>0,
      'unavailable_reason',case
        when not c.enabled then 'This crate is not available right now.'
        when cosmetic_count=0 then 'No eligible non-exclusive cosmetics are available right now.'
        else null
      end,
      'reward_only',false,
      'guaranteed_new_cards',0,
      'guaranteed_duplicate_cards',0,
      'duplicate_chance',0,
      'bonus_copy_chance',0,
      'fusion_cell_chance',0,
      'food_min',c.food_min,
      'food_max',c.food_max,
      'coins_min',c.coins_min,
      'coins_max',c.coins_max,
      'draw_rule','Each crate guarantees one random non-exclusive collectible cosmetic and 10–25 food. Every eligible cosmetic is equally likely.'
    );
  end if;

  return cfg || jsonb_build_object(
    'image_path',c.closed_image_path,
    'closed_image_path',c.closed_image_path,
    'open_image_path',c.open_image_path,
    'pack_closed_image_path',c.pack_closed_image_path,
    'pack_open_image_path',c.pack_open_image_path
  );
end
$function$;

create or replace function public.bf_admin_save_crate(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_key text;
  v_payload jsonb;
  v_ids uuid[]:='{}'::uuid[];
  v_previous_ids uuid[]:='{}'::uuid[];
  v_fusion_only boolean:=false;
  v_previous_pack_closed text;
  v_previous_pack_open text;
  v_pack_closed text;
  v_pack_open text;
  v_path text;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if jsonb_typeof(p_payload)<>'object' then
    raise exception 'Invalid crate settings';
  end if;

  v_key:=nullif(p_payload->>'key','');
  if v_key is null then
    v_key:='custom_'||replace(gen_random_uuid()::text,'-','');
  end if;

  select
    coalesce(crate.exclusive_card_ids,'{}'::uuid[]),
    coalesce(crate.fusion_only,false),
    crate.pack_closed_image_path,
    crate.pack_open_image_path
  into v_previous_ids,v_fusion_only,v_previous_pack_closed,v_previous_pack_open
  from public.bf_crate_types crate
  where crate.key=v_key;
  v_previous_ids:=coalesce(v_previous_ids,'{}'::uuid[]);
  v_fusion_only:=coalesce(v_fusion_only,false);
  v_pack_closed:=case when p_payload ? 'pack_closed_image_path'
    then nullif(p_payload->>'pack_closed_image_path','')
    else v_previous_pack_closed end;
  v_pack_open:=case when p_payload ? 'pack_open_image_path'
    then nullif(p_payload->>'pack_open_image_path','')
    else v_previous_pack_open end;

  for v_path in
    select path_value from unnest(array[v_pack_closed,v_pack_open]) as paths(path_value)
    where path_value is not null
  loop
    if v_path !~ '^catalog/[A-Za-z0-9_.-]+$' or not exists (
      select 1 from storage.objects
      where bucket_id='catalog-art'
        and storage.objects.name=v_path
        and metadata->>'mimetype' in ('image/png','image/jpeg','image/webp')
        and (metadata->>'size')::bigint between 1 and 8388608
    ) then
      raise exception 'Upload valid administrator pack artwork to catalog-art first (PNG, JPEG, or WebP, maximum 8 MB)';
    end if;
  end loop;

  if p_payload ? 'exclusive_card_ids' then
    if coalesce(jsonb_typeof(p_payload->'exclusive_card_ids'),'')<>'array' then
      raise exception 'Exclusive card selection must be a list';
    end if;
    if jsonb_array_length(p_payload->'exclusive_card_ids')>1000 then
      raise exception 'Choose up to 1,000 exclusive cards';
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(p_payload->'exclusive_card_ids') e(value)
      where e.value is null
         or e.value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ) then
      raise exception 'The exclusive card selection contains an invalid card';
    end if;
    select coalesce(array_agg(e.value::uuid order by e.ordinality),'{}'::uuid[])
    into v_ids
    from jsonb_array_elements_text(p_payload->'exclusive_card_ids') with ordinality e(value,ordinality);
    if cardinality(v_ids)<>(select count(distinct selected.id) from unnest(v_ids) selected(id)) then
      raise exception 'Each exclusive card can only be selected once';
    end if;
  else
    v_ids:=v_previous_ids;
  end if;

  if v_fusion_only and cardinality(v_ids)>0 then
    raise exception 'Fusion-only crates cannot include exclusive animal cards';
  end if;
  if exists (
    select 1 from unnest(v_ids) selected(id)
    where not exists (
      select 1 from public.bf_crate_exclusive_card_options option
      where option.id=selected.id and option.exclusive and option.eligible
    )
    and not (selected.id=any(v_previous_ids))
  ) then
    raise exception 'Choose active exclusive cards from the shared animal catalog';
  end if;

  v_payload:=jsonb_set(p_payload,'{key}',to_jsonb(v_key),true);
  perform public.bf_admin_save_crate_before_exclusive_412(v_payload);
  update public.bf_crate_types
  set exclusive_card_ids=v_ids,
      pack_closed_image_path=v_pack_closed,
      pack_open_image_path=v_pack_open
  where key=v_key;
  if not found then raise exception 'Crate not found after saving';end if;
  return public.bf_admin_crate_catalog();
end
$function$;

revoke all on function public.bf_admin_save_crate(jsonb) from public, anon;
grant execute on function public.bf_admin_save_crate(jsonb) to authenticated;

create or replace function public.bf_snapshot_crate_catalog()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare cfg jsonb;
begin
  cfg:=public.bf_crate_config(new.crate_key);
  new.crate_name:=cfg->>'name';
  new.crate_image_path:=cfg->>'image_path';
  new.crate_closed_image_path:=cfg->>'closed_image_path';
  new.crate_open_image_path:=cfg->>'open_image_path';
  new.crate_pack_closed_image_path:=cfg->>'pack_closed_image_path';
  new.crate_pack_open_image_path:=cfg->>'pack_open_image_path';
  return new;
end
$function$;

create or replace function public.bf_economy_state_before_trading()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare result jsonb;items jsonb;
begin
  result:=public.bf_economy_state_base();
  result:=result||jsonb_build_object('battle_streak',(select jsonb_build_object('current',coalesce(s.current_streak,0),'next_bonus',(coalesce(s.current_streak,0)+1)*5)
    from (select auth.uid() uid) u left join public.bf_arena_streaks s on s.user_id=u.uid));
  select coalesce(jsonb_agg(e||jsonb_build_object(
    'fusion_cells',o.fusion_cells,'food',o.food,'crate_key',o.crate_key,
    'crate_name',o.crate_name,'crate_image_path',o.crate_image_path,
    'crate_closed_image_path',o.crate_closed_image_path,'crate_open_image_path',o.crate_open_image_path,
    'crate_pack_closed_image_path',o.crate_pack_closed_image_path,
    'crate_pack_open_image_path',o.crate_pack_open_image_path,
    'bonus_coins',o.bonus_coins,'bonus_copy_card_id',o.bonus_copy_card_id,
    'variant',o.variant,'reward_source',o.reward_source,'bonus_rewards',o.bonus_rewards)),'[]')
  into items
  from jsonb_array_elements(result->'openings') e
  join public.bf_crate_openings o on o.id=(e->>'id')::uuid;
  return result||jsonb_build_object(
    'crates',(select jsonb_agg(public.bf_crate_config(key) order by (key='mythic_plus'),name,key) from public.bf_crate_types),
    'openings',items,
    'fusion_cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=auth.uid()),0),
    'crate',public.bf_crate_config('wild')
  );
end
$function$;

commit;
