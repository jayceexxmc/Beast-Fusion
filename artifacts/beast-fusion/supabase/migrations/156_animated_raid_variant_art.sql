-- GIFs are supported for raid reward variants only. Boss portraits and room
-- backgrounds remain still images.
begin;

do $migration$
declare
  definition text;
  anchor text;
  replacement text;
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'catalog-art' and 'image/gif' = any(allowed_mime_types)
  ) then
    raise exception 'Apply the variant GIF storage update before enabling animated raid rewards';
  end if;
  if to_regprocedure('public.bf_admin_room_raid_save(jsonb)') is null then
    raise exception 'Room Raid admin save function is missing';
  end if;
  if to_regprocedure('public.bf_admin_raid_save(jsonb)') is null then
    raise exception 'Weekly Boss Raid admin save function is missing';
  end if;

  definition := pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
  anchor :=
    ' if art is null or exists(select 1 from unnest(array[art,bg])p where p is not null and not exists(' || chr(10) ||
    '  select 1 from storage.objects o where o.bucket_id=''catalog-art'' and o.name=p' || chr(10) ||
    '   and (o.owner_id=uid::text or p=v.image_path or p=c.background_path)' || chr(10) ||
    '   and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'')' || chr(10) ||
    '   and (o.metadata->>''size'')::bigint between 1 and 8388608)) then raise exception ''Use admin-uploaded catalog artwork, PNG/JPEG/WebP up to 8 MB'';end if;';
  replacement :=
    ' if art is null or exists(select 1 from (values (art,true),(bg,false)) as p(path,is_variant) where p.path is not null and not exists(' || chr(10) ||
    '  select 1 from storage.objects o where o.bucket_id=''catalog-art'' and o.name=p.path' || chr(10) ||
    '   and (o.owner_id=uid::text or p.path=v.image_path or p.path=c.background_path)' || chr(10) ||
    '   and ((p.is_variant and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'',''image/gif'')) or (not p.is_variant and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'')))' || chr(10) ||
    '   and (o.metadata->>''size'')::bigint between 1 and 8388608)) then raise exception ''Use admin-uploaded PNG/JPEG/WebP or GIF variant art and PNG/JPEG/WebP backgrounds up to 8 MB'';end if;';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Room Raid artwork validation changed; inspect bf_admin_room_raid_save before applying';
  end if;
  execute replace(definition, anchor, replacement);

  definition := pg_get_functiondef('public.bf_admin_raid_save(jsonb)'::regprocedure);
  anchor :=
    ' if exists(select 1 from unnest(array[path,prize_path])p where p is not null and not exists(' || chr(10) ||
    '  select 1 from storage.objects o where o.bucket_id=''catalog-art'' and o.name=p' || chr(10) ||
    '   and (o.owner_id=auth.uid()::text or p=v.image_path or ''shared:''||p=e.boss->>''image_path'')' || chr(10) ||
    '   and (storage.foldername(o.name))[1] in(''catalog'',auth.uid()::text)' || chr(10) ||
    '   and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'')' || chr(10) ||
    '   and (o.metadata->>''size'')::bigint between 1 and 8388608)) then raise exception ''Use valid admin-uploaded catalog artwork up to 8 MB'';end if;';
  replacement :=
    ' if exists(select 1 from (values (path,false),(prize_path,true)) as p(path,is_variant) where p.path is not null and not exists(' || chr(10) ||
    '  select 1 from storage.objects o where o.bucket_id=''catalog-art'' and o.name=p.path' || chr(10) ||
    '   and (o.owner_id=auth.uid()::text or p.path=v.image_path or ''shared:''||p.path=e.boss->>''image_path'')' || chr(10) ||
    '   and (storage.foldername(o.name))[1] in(''catalog'',auth.uid()::text)' || chr(10) ||
    '   and ((p.is_variant and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'',''image/gif'')) or (not p.is_variant and o.metadata->>''mimetype'' in(''image/png'',''image/jpeg'',''image/webp'')))' || chr(10) ||
    '   and (o.metadata->>''size'')::bigint between 1 and 8388608)) then raise exception ''Use admin-uploaded PNG/JPEG/WebP or GIF prize art and PNG/JPEG/WebP boss art up to 8 MB'';end if;';
  if position(anchor in definition) = 0
    or length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Weekly Boss Raid artwork validation changed; inspect bf_admin_raid_save before applying';
  end if;
  execute replace(definition, anchor, replacement);
end
$migration$;

notify pgrst, 'reload schema';
commit;
