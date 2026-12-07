begin;

alter table public.bf_cosmetic_catalog
  add column if not exists particle_duration_ms integer;

alter table public.bf_cosmetic_catalog
  drop constraint if exists bf_cosmetic_catalog_particle_duration_ms_check;
alter table public.bf_cosmetic_catalog
  add constraint bf_cosmetic_catalog_particle_duration_ms_check
  check (particle_duration_ms is null or particle_duration_ms between 300 and 8000);

create or replace function public.bf_card_particle_catalog() returns jsonb
language sql stable security definer set search_path=public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', c.key,
    'name', c.name,
    'symbol', c.symbol,
    'image_path', c.image_path,
    'particle_duration_ms', c.particle_duration_ms,
    'exclusive', c.exclusive
  ) order by c.name, c.key), '[]'::jsonb)
  from public.bf_cosmetic_catalog c
  where c.kind='particle'
    and c.image_path ~ '^card-particle-effects/[a-f0-9-]{36}/[a-f0-9-]{36}[.]apng$'
    and c.particle_duration_ms between 300 and 8000;
$$;

create or replace function public.bf_admin_card_particle_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_key text;
  v_name text;
  v_path text;
  v_duration integer;
  v_exclusive boolean;
  v_existing public.bf_cosmetic_catalog;
begin
  if auth.uid() is null or not public.bf_is_admin() then
    raise exception 'Admin access required';
  end if;
  if jsonb_typeof(p_payload)<>'object' then
    raise exception 'Invalid particle effect details';
  end if;

  v_key:=nullif(trim(p_payload->>'key'),'');
  v_name:=trim(coalesce(p_payload->>'display_name',''));
  v_path:=nullif(trim(p_payload->>'image_path'),'');
  v_duration:=nullif(p_payload->>'particle_duration_ms','')::integer;
  v_exclusive:=coalesce((p_payload->>'exclusive')::boolean,false);

  if v_name is null or length(v_name) not between 2 and 48 then
    raise exception 'Effect name must be 2 to 48 characters';
  end if;
  if v_key is null or v_key !~ '^custom-particle-[a-f0-9-]{36}$' then
    raise exception 'Unknown card particle effect';
  end if;
  if v_path is null or v_path !~ ('^card-particle-effects/'||auth.uid()::text||'/[a-f0-9-]{36}[.]apng$') then
    raise exception 'Upload the APNG from this admin account first';
  end if;
  if v_duration is null or v_duration not between 300 and 8000 then
    raise exception 'Particle animation must run for 0.3 to 8 seconds';
  end if;

  select * into v_existing from public.bf_cosmetic_catalog where key=v_key for update;
  if v_existing.key is null then
    insert into public.bf_cosmetic_catalog(key,kind,name,symbol,image_path,exclusive,particle_duration_ms)
      values(v_key,'particle',v_name,'✦',v_path,v_exclusive,v_duration);
  else
    if v_existing.kind<>'particle' or v_key not like 'custom-particle-%' then
      raise exception 'Unknown card particle effect';
    end if;
    update public.bf_cosmetic_catalog
      set name=v_name,symbol='✦',image_path=v_path,exclusive=v_exclusive,particle_duration_ms=v_duration
      where key=v_key;
  end if;

  return jsonb_build_object(
    'key',v_key,'kind','particle','name',v_name,'symbol','✦',
    'image_path',v_path,'particle_duration_ms',v_duration,'exclusive',v_exclusive
  );
end $$;

revoke all on function public.bf_card_particle_catalog() from public;
grant execute on function public.bf_card_particle_catalog() to anon,authenticated;
revoke all on function public.bf_admin_card_particle_save(jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_card_particle_save(jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
