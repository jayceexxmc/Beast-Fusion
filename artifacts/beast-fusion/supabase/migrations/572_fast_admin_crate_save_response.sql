begin;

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
  v_saved_crate jsonb;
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

  select to_jsonb(crate) into v_saved_crate
  from public.bf_crate_types crate
  where crate.key=v_key;

  -- Do not build the full eligibility catalog while holding the global catalog
  -- lock. The editor refreshes the catalog after this committed save returns.
  return jsonb_build_object('saved_key',v_key,'crate',v_saved_crate);
end
$function$;

revoke all on function public.bf_admin_save_crate(jsonb) from public, anon;
grant execute on function public.bf_admin_save_crate(jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
