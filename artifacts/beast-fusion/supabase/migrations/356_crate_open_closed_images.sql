begin;

alter table public.bf_crate_types
  add column closed_image_path text,
  add column open_image_path text,
  add constraint bf_crate_types_closed_image_path check (closed_image_path is null or closed_image_path ~ '^catalog/[A-Za-z0-9_.-]+$'),
  add constraint bf_crate_types_open_image_path check (open_image_path is null or open_image_path ~ '^catalog/[A-Za-z0-9_.-]+$');

alter table public.bf_crate_openings
  add column crate_closed_image_path text,
  add column crate_open_image_path text,
  add constraint bf_crate_openings_closed_image_path check (crate_closed_image_path is null or crate_closed_image_path ~ '^catalog/[A-Za-z0-9_.-]+$'),
  add constraint bf_crate_openings_open_image_path check (crate_open_image_path is null or crate_open_image_path ~ '^catalog/[A-Za-z0-9_.-]+$');

-- Existing single-image crate artwork keeps appearing in both states.
update public.bf_crate_types
set closed_image_path = image_path,
    open_image_path = image_path
where image_path is not null;

update public.bf_crate_openings
set crate_closed_image_path = crate_image_path,
    crate_open_image_path = crate_image_path
where crate_image_path is not null;

alter function public.bf_crate_config(text) rename to bf_crate_config_before_dual_art_356;

create function public.bf_crate_config(p_key text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg jsonb;c public.bf_crate_types;
begin
  cfg:=public.bf_crate_config_before_dual_art_356(p_key);
  select * into c from public.bf_crate_types where key=p_key;
  if not found then raise exception 'Unknown crate';end if;
  return cfg||jsonb_build_object(
    'image_path',c.closed_image_path,
    'closed_image_path',c.closed_image_path,
    'open_image_path',c.open_image_path);
end$$;

revoke all on function public.bf_crate_config(text),
  public.bf_crate_config_before_dual_art_356(text)
  from public,anon,authenticated;

alter function public.bf_admin_save_crate(jsonb) rename to bf_admin_save_crate_before_dual_art_356;

create function public.bf_admin_save_crate(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_payload jsonb;v_key text;v_closed text;v_open text;v_path text;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Administrator access required';
  end if;
  if jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid crate settings';end if;

  v_key:=nullif(p_payload->>'key','');
  if v_key is null then v_key:='custom_'||replace(gen_random_uuid()::text,'-','');end if;
  v_closed:=case when p_payload ? 'closed_image_path'
    then nullif(p_payload->>'closed_image_path','')
    else nullif(p_payload->>'image_path','') end;
  v_open:=case when p_payload ? 'open_image_path'
    then nullif(p_payload->>'open_image_path','')
    else coalesce(v_closed,nullif(p_payload->>'image_path','')) end;

  for v_path in
    select path_value from unnest(array[v_closed,v_open]) as paths(path_value)
    where path_value is not null
  loop
    if v_path !~ '^catalog/[A-Za-z0-9_.-]+$' or not exists (
      select 1 from storage.objects
      where bucket_id='catalog-art'
        and storage.objects.name=v_path
        and metadata->>'mimetype' in ('image/png','image/jpeg','image/webp')
        and (metadata->>'size')::bigint between 1 and 8388608
    ) then
      raise exception 'Upload valid administrator artwork to catalog-art first (PNG, JPEG, or WebP, maximum 8 MB)';
    end if;
  end loop;

  v_payload:=jsonb_set(p_payload,'{key}',to_jsonb(v_key),true)
    ||jsonb_build_object('image_path',v_closed);
  perform public.bf_admin_save_crate_before_dual_art_356(v_payload);

  update public.bf_crate_types
  set image_path=v_closed,closed_image_path=v_closed,open_image_path=v_open
  where key=v_key;
  if not found then raise exception 'Crate not found after saving';end if;
  return public.bf_admin_crate_catalog();
end$$;

revoke all on function public.bf_admin_save_crate(jsonb),
  public.bf_admin_save_crate_before_dual_art_356(jsonb)
  from public,anon,authenticated;
grant execute on function public.bf_admin_save_crate(jsonb) to authenticated;

create or replace function public.bf_snapshot_crate_catalog() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg jsonb;
begin
  cfg:=public.bf_crate_config(new.crate_key);
  new.crate_name:=cfg->>'name';
  new.crate_image_path:=cfg->>'image_path';
  new.crate_closed_image_path:=cfg->>'closed_image_path';
  new.crate_open_image_path:=cfg->>'open_image_path';
  return new;
end$$;

create or replace function public.bf_economy_state_before_trading() returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;items jsonb;
begin
  result:=public.bf_economy_state_base();
  result:=result||jsonb_build_object('battle_streak',(select jsonb_build_object('current',coalesce(s.current_streak,0),'next_bonus',(coalesce(s.current_streak,0)+1)*5)
    from (select auth.uid() uid) u left join public.bf_arena_streaks s on s.user_id=u.uid));
  select coalesce(jsonb_agg(e||jsonb_build_object(
    'fusion_cells',o.fusion_cells,'food',o.food,'crate_key',o.crate_key,
    'crate_name',o.crate_name,'crate_image_path',o.crate_image_path,
    'crate_closed_image_path',o.crate_closed_image_path,'crate_open_image_path',o.crate_open_image_path,
    'bonus_coins',o.bonus_coins,'bonus_copy_card_id',o.bonus_copy_card_id,
    'variant',o.variant,'reward_source',o.reward_source,'bonus_rewards',o.bonus_rewards)),'[]')
  into items
  from jsonb_array_elements(result->'openings') e
  join public.bf_crate_openings o on o.id=(e->>'id')::uuid;
  return result||jsonb_build_object(
    'crates',(select jsonb_agg(public.bf_crate_config(key) order by (key='mythic_plus'),name,key) from public.bf_crate_types),
    'openings',items,
    'fusion_cells',coalesce((select fusion_cells from public.bf_care_wallets where user_id=auth.uid()),0),
    'crate',public.bf_crate_config('wild'));
end$$;

revoke all on function public.bf_economy_state_before_trading() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
