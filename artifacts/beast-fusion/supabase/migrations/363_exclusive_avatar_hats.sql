begin;

create or replace function public.bf_admin_avatar_hat_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_key text;v_name text;v_path text;v_scale numeric;v_x numeric;v_y numeric;v_exclusive boolean;
 v_existing public.bf_avatar_cosmetic_catalog;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid hat details';end if;
 v_key:=nullif(trim(p_payload->>'key'),'');
 v_name:=trim(coalesce(p_payload->>'display_name',''));
 v_path:=nullif(trim(p_payload->>'image_path'),'');
 v_scale:=coalesce(nullif(p_payload->>'image_scale','')::numeric,1);
 v_x:=coalesce(nullif(p_payload->>'image_offset_x','')::numeric,0);
 v_y:=coalesce(nullif(p_payload->>'image_offset_y','')::numeric,0);
 v_exclusive:=nullif(p_payload->>'is_exclusive','')::boolean;

 if v_name is null or length(v_name) not between 1 and 60 then raise exception 'Hat name must be 1 to 60 characters';end if;
 if v_path is null or v_path !~ ('^admin/'||auth.uid()::text||'/[a-f0-9-]{36}[.](png|jpg|webp)$') then
  raise exception 'Upload the hat image to the avatar hat catalog first';end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='avatar-hats' and o.name=v_path
  and o.owner_id=auth.uid()::text and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
  and (o.metadata->>'size')::bigint between 1 and 8388608) then
  raise exception 'The uploaded hat image is missing or invalid';end if;
 if v_scale not between 0.4 and 2.2 or v_x not between -1.2 and 1.2 or v_y not between -1.2 and 1.2 then
  raise exception 'Hat placement is outside the allowed range';end if;

 if v_key is not null then
  select * into v_existing from public.bf_avatar_cosmetic_catalog
   where cosmetic_type='hat' and cosmetic_key=v_key for update;
 end if;
 if v_existing.cosmetic_key is null then
  if v_key is null then v_key:='custom-hat-'||gen_random_uuid()::text;end if;
  if v_key !~ '^custom-hat-[0-9a-f-]{36}$' then raise exception 'Unknown avatar hat';end if;
  v_exclusive:=coalesce(v_exclusive,false);
  insert into public.bf_avatar_cosmetic_catalog(cosmetic_type,cosmetic_key,display_name,image_path,image_scale,image_offset_x,image_offset_y,is_exclusive)
   values('hat',v_key,v_name,v_path,v_scale,v_x,v_y,v_exclusive);
 else
  v_exclusive:=coalesce(v_exclusive,v_existing.is_exclusive);
  update public.bf_avatar_cosmetic_catalog set display_name=v_name,image_path=v_path,image_scale=v_scale,
   image_offset_x=v_x,image_offset_y=v_y,is_exclusive=v_exclusive
   where cosmetic_type='hat' and cosmetic_key=v_key;
 end if;
 return jsonb_build_object('key',v_key,'display_name',v_name,'image_path',v_path,
  'image_scale',v_scale,'image_offset_x',v_x,'image_offset_y',v_y,'is_exclusive',v_exclusive);
end $$;

do $migration$
declare
 v_function text := pg_get_functiondef('public.bf_crate_reward_options()'::regprocedure);
 v_updated text;
begin
 if position('a.is_exclusive' in v_function)=0 then
  v_updated:=replace(v_function,
   $old$a.display_name,'Avatar cosmetics',a.image_path$old$,
   $new$a.display_name||case when a.is_exclusive then ' · Exclusive' else '' end,'Avatar cosmetics',a.image_path$new$);
  if v_updated=v_function then raise exception 'Could not locate avatar hat choices in crate reward options';end if;
  execute v_updated;
 end if;
end
$migration$;

notify pgrst,'reload schema';
commit;
