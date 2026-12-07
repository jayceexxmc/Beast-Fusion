begin;

alter table public.bf_cosmetic_catalog
 add column if not exists image_path text;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('card-stickers','card-stickers',true,8388608,array['image/png','image/jpeg','image/webp'])
 on conflict(id) do update set public=true,file_size_limit=8388608,
  allowed_mime_types=array['image/png','image/jpeg','image/webp'];

drop policy if exists bf_card_sticker_public_read on storage.objects;
create policy bf_card_sticker_public_read on storage.objects for select to public
 using(bucket_id='card-stickers');
drop policy if exists bf_card_sticker_admin_insert on storage.objects;
create policy bf_card_sticker_admin_insert on storage.objects for insert to authenticated
 with check(bucket_id='card-stickers'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin());
drop policy if exists bf_card_sticker_admin_update on storage.objects;
create policy bf_card_sticker_admin_update on storage.objects for update to authenticated
 using(bucket_id='card-stickers'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin())
 with check(bucket_id='card-stickers'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin());
drop policy if exists bf_card_sticker_admin_delete on storage.objects;
create policy bf_card_sticker_admin_delete on storage.objects for delete to authenticated
 using(bucket_id='card-stickers'
  and (storage.foldername(name))[1]='admin'
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.bf_is_admin());

create function public.bf_admin_card_sticker_save(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_key text;v_name text;v_path text;v_existing public.bf_cosmetic_catalog;
begin
 if auth.uid() is null or not public.bf_is_admin() then raise exception 'Admin access required';end if;
 if jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid sticker details';end if;
 v_key:=nullif(trim(p_payload->>'key'),'');
 v_name:=trim(coalesce(p_payload->>'display_name',''));
 v_path:=nullif(trim(p_payload->>'image_path'),'');

 if v_name is null or length(v_name) not between 1 and 60 then raise exception 'Sticker name must be 1 to 60 characters';end if;
 if v_key is null or v_key !~ '^custom-sticker-[0-9a-f-]{36}$' then raise exception 'Unknown card sticker';end if;
 if v_path is null or v_path !~ ('^admin/'||auth.uid()::text||'/[a-f0-9-]{36}[.](png|jpg|webp)$') then
  raise exception 'Upload the sticker image to the card sticker catalog first';end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='card-stickers' and o.name=v_path
  and o.owner_id=auth.uid()::text and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')
  and (o.metadata->>'size')::bigint between 1 and 8388608) then
  raise exception 'The uploaded sticker image is missing or invalid';end if;

 select * into v_existing from public.bf_cosmetic_catalog where key=v_key for update;
 if v_existing.key is null then
  insert into public.bf_cosmetic_catalog(key,kind,name,symbol,image_path)
   values(v_key,'sticker',v_name,'✦',v_path);
 else
  if v_existing.kind<>'sticker' or v_key not like 'custom-sticker-%' then raise exception 'Unknown card sticker';end if;
  update public.bf_cosmetic_catalog set name=v_name,image_path=v_path where key=v_key;
 end if;
 return jsonb_build_object('key',v_key,'display_name',v_name,'image_path',v_path);
end $$;

revoke all on function public.bf_admin_card_sticker_save(jsonb) from public,anon,authenticated;
grant execute on function public.bf_admin_card_sticker_save(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
