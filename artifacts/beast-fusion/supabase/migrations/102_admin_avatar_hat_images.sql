begin;

alter table public.bf_avatar_cosmetic_catalog
 add column if not exists image_path text,
 add column if not exists image_scale numeric not null default 1,
 add column if not exists image_offset_x numeric not null default 0,
 add column if not exists image_offset_y numeric not null default 0;

alter table public.bf_avatar_cosmetic_catalog
 drop constraint if exists bf_avatar_hat_image_scale_check,
 drop constraint if exists bf_avatar_hat_image_offset_x_check,
 drop constraint if exists bf_avatar_hat_image_offset_y_check,
 add constraint bf_avatar_hat_image_scale_check check(image_scale between 0.4 and 2.2),
 add constraint bf_avatar_hat_image_offset_x_check check(image_offset_x between -1.2 and 1.2),
 add constraint bf_avatar_hat_image_offset_y_check check(image_offset_y between -1.2 and 1.2);

-- Keep profile equipping constrained by the ownership trigger and catalog FK,
-- while allowing server-created custom-hat keys in addition to legacy styles.
alter table public.profiles drop constraint if exists profiles_avatar_hat_check;
alter table public.profiles add constraint profiles_avatar_hat_check
 check(avatar_hat is null or length(avatar_hat) between 1 and 80);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('avatar-hats','avatar-hats',true,8388608,array['image/png','image/jpeg','image/webp'])
 on conflict(id) do update set public=true,file_size_limit=8388608,
  allowed_mime_types=array['image/png','image/jpeg','image/webp'];

drop policy if exists bf_avatar_hat_public_read on storage.objects;
create policy bf_avatar_hat_public_read on storage.objects for select to public
 using(bucket_id='avatar-hats');
drop policy if exists bf_avatar_hat_admin_insert on storage.objects;
create policy bf_avatar_hat_admin_insert on storage.objects for insert to authenticated
 with check(bucket_id='avatar-hats'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin());
drop policy if exists bf_avatar_hat_admin_update on storage.objects;
create policy bf_avatar_hat_admin_update on storage.objects for update to authenticated
 using(bucket_id='avatar-hats'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin())
 with check(bucket_id='avatar-hats'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin());
drop policy if exists bf_avatar_hat_admin_delete on storage.objects;
create policy bf_avatar_hat_admin_delete on storage.objects for delete to authenticated
 using(bucket_id='avatar-hats'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin());

create function public.bf_admin_avatar_hat_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_key text;v_name text;v_path text;v_scale numeric;v_x numeric;v_y numeric;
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
  insert into public.bf_avatar_cosmetic_catalog(cosmetic_type,cosmetic_key,display_name,image_path,image_scale,image_offset_x,image_offset_y)
   values('hat',v_key,v_name,v_path,v_scale,v_x,v_y);
 else
  update public.bf_avatar_cosmetic_catalog set display_name=v_name,image_path=v_path,image_scale=v_scale,
   image_offset_x=v_x,image_offset_y=v_y
   where cosmetic_type='hat' and cosmetic_key=v_key;
 end if;
 return jsonb_build_object('key',v_key,'display_name',v_name,'image_path',v_path,
  'image_scale',v_scale,'image_offset_x',v_x,'image_offset_y',v_y);
end $$;

revoke all on function public.bf_admin_avatar_hat_save(jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_avatar_hat_save(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
