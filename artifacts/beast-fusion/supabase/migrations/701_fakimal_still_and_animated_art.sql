begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

alter table public.bf_fakimal_catalog
  add column if not exists still_image_path text,
  add column if not exists animated_image_path text;

update public.bf_fakimal_catalog
set still_image_path = case
      when image_path is not null and lower(image_path) not like '%.gif' and lower(image_path) not like '%.mp4'
        then coalesce(still_image_path, image_path)
      else still_image_path
    end,
    animated_image_path = case
      when image_path is not null and (lower(image_path) like '%.gif' or lower(image_path) like '%.mp4')
        then coalesce(animated_image_path, image_path)
      else animated_image_path
    end
where image_path is not null;

do $migration$
declare
  v_definition text;
  v_before text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_before:=v_definition;

  v_old:='  v_image_path text;';
  v_new:='  v_image_path text;
  v_still_image_path text;
  v_animated_image_path text;';
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Fakimal catalog RPC declarations changed; inspect before adding separate art fields'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:='f.complex_ability_id, f.image_path, f.created_at, f.updated_at';
  v_new:='f.complex_ability_id, f.image_path, f.still_image_path, f.animated_image_path, f.created_at, f.updated_at';
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Fakimal catalog list projection changed; inspect before adding separate art fields'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:='    v_image_path := case when p_payload ? ''image_path'' then nullif(btrim(p_payload->>''image_path''), '''') else v.image_path end;';
  v_new:=$new$    v_image_path := case when p_payload ? 'image_path' then nullif(btrim(p_payload->>'image_path'), '') else v.image_path end;
    v_still_image_path := case when p_payload ? 'still_image_path'
      then nullif(btrim(p_payload->>'still_image_path'), '') else v.still_image_path end;
    v_animated_image_path := case when p_payload ? 'animated_image_path'
      then nullif(btrim(p_payload->>'animated_image_path'), '') else v.animated_image_path end;
    if p_payload ? 'image_path' then
      if v_image_path is null then
        v_still_image_path := null;
        v_animated_image_path := null;
      elsif lower(v_image_path) like '%.gif' or lower(v_image_path) like '%.mp4' then
        v_animated_image_path := v_image_path;
      else
        v_still_image_path := v_image_path;
      end if;
    end if;
    v_image_path := coalesce(v_animated_image_path, v_still_image_path);$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Fakimal catalog art update changed; inspect before adding separate art fields'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$anchor$    if exists (select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and id <> v_id) then$anchor$;
  v_new:=$replacement$    if v_still_image_path is not null and not exists (
      select 1 from storage.objects o
      where o.bucket_id='catalog-art' and o.name=v_still_image_path
        and (storage.foldername(o.name))[1]='catalog'
        and o.owner_id=auth.uid()::text
        and o.metadata->>'mimetype' in ('image/png','image/jpeg','image/webp')
        and (
          (o.metadata->>'mimetype'='image/png' and lower(o.name) like '%.png')
          or (o.metadata->>'mimetype'='image/jpeg' and (lower(o.name) like '%.jpg' or lower(o.name) like '%.jpeg'))
          or (o.metadata->>'mimetype'='image/webp' and lower(o.name) like '%.webp')
        )
        and case when coalesce(o.metadata->>'size','') ~ '^[0-9]+$'
          then (o.metadata->>'size')::bigint between 1 and 8388608 else false end
    ) then
      raise exception 'Upload valid still PNG, JPEG, or WebP art to the catalog first';
    end if;
    if v_animated_image_path is not null and not exists (
      select 1 from storage.objects o
      where o.bucket_id='catalog-art' and o.name=v_animated_image_path
        and (storage.foldername(o.name))[1]='catalog'
        and o.owner_id=auth.uid()::text
        and (
          (o.metadata->>'mimetype'='image/gif' and lower(o.name) like '%.gif')
          or (o.metadata->>'mimetype'='video/mp4' and lower(o.name) like '%.mp4')
        )
        and case when coalesce(o.metadata->>'size','') ~ '^[0-9]+$'
          then (o.metadata->>'size')::bigint between 1 and 8388608 else false end
    ) then
      raise exception 'Upload valid GIF or MP4 animation to the catalog first';
    end if;
    if exists (select 1 from public.bf_fakimal_catalog
      where complex_ability_id = v_ability and id <> v_id) then$replacement$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Fakimal catalog update checks changed; inspect before adding separate art validation'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:='complex_ability_id = v_ability, image_path = v_image_path, updated_at = clock_timestamp()';
  v_new:='complex_ability_id = v_ability, image_path = v_image_path,
          still_image_path = v_still_image_path, animated_image_path = v_animated_image_path,
          updated_at = clock_timestamp()';
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Fakimal catalog update statement changed; inspect before adding separate art fields'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  if v_definition=v_before
    or position('f.still_image_path, f.animated_image_path' in v_definition)=0
    or position('v_still_image_path' in v_definition)=0
    or position('v_animated_image_path' in v_definition)=0
    or position('valid still PNG' in v_definition)=0
    or position('valid GIF or MP4 animation' in v_definition)=0 then
    raise exception 'Could not safely add separate Fakimal artwork handling to the admin RPC';
  end if;
  execute v_definition;
end
$migration$;

do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef(
    'public.bf_complex_match_visible_appearances(uuid,uuid,uuid[])'::regprocedure
  );

  v_old:='      ''variant_label'', variant.label,';
  v_new:=$fields$      'variant_label', variant.label,
      'fakimal_still_art_path', case
        when variant.id is null and fakimal.still_image_path is not null then 'shared:' || fakimal.still_image_path
        else null
      end,
      'fakimal_animated_art_path', case
        when variant.id is null and fakimal.animated_image_path is not null then 'shared:' || fakimal.animated_image_path
        else null
      end,$fields$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Complex Mode appearance fields changed; inspect before exposing Fakimal art variants'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$art$      'art_path', case
        when variant.image_path is not null then 'shared:' || variant.image_path$art$;
  v_new:=$art$      'art_path', case
        when variant.image_path is not null then 'shared:' || variant.image_path
        when c.category = 'Fakimal' and fakimal.animated_image_path is not null then 'shared:' || fakimal.animated_image_path
        when c.category = 'Fakimal' and fakimal.still_image_path is not null then 'shared:' || fakimal.still_image_path
        when c.category = 'Fakimal' and fakimal.image_path is not null then 'shared:' || fakimal.image_path$art$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Complex Mode artwork selection changed; inspect before adding Fakimal card FX fallback'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:='  left join public.bf_card_variants variant on variant.id = equipped.variant_id';
  v_new:=v_old||E'\n  left join public.bf_fakimal_catalog fakimal on fakimal.id = c.fakimal_catalog_id';
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Complex Mode appearance joins changed; inspect before adding Fakimal catalog artwork'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  if position('fakimal_still_art_path' in v_definition)=0
    or position('fakimal_animated_art_path' in v_definition)=0
    or position('bf_fakimal_catalog fakimal' in v_definition)=0 then
    raise exception 'Could not safely expose still and animated Fakimal art to Complex Mode';
  end if;
  execute v_definition;
end
$migration$;

notify pgrst,'reload schema';
commit;
