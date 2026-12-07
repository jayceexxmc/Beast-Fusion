begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

update storage.buckets
set allowed_mime_types=(
  select array_agg(distinct accepted.mime_type)
  from unnest(coalesce(allowed_mime_types,'{}'::text[])||array['image/gif','video/mp4']) as accepted(mime_type)
)
where id='catalog-art';

drop policy if exists bf_custom_card_art_insert on storage.objects;
create policy bf_custom_card_art_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id='catalog-art'
    and (storage.foldername(name))[1]='custom-cards'
    and (storage.foldername(name))[2]=auth.uid()::text
    and owner_id=auth.uid()::text
    and (
      (metadata->>'mimetype'='image/png' and lower(name) like '%.png')
      or (metadata->>'mimetype'='image/jpeg' and (lower(name) like '%.jpg' or lower(name) like '%.jpeg'))
      or (metadata->>'mimetype'='image/webp' and lower(name) like '%.webp')
      or (metadata->>'mimetype'='image/gif' and lower(name) like '%.gif')
      or (metadata->>'mimetype'='video/mp4' and lower(name) like '%.mp4')
    )
    and case
      when coalesce(metadata->>'size','') ~ '^[0-9]+$'
      then (metadata->>'size')::bigint between 1 and 4194304
      else false
    end
  );

do $migration$
declare
  v_action_definition text;
  v_fakimal_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  if to_regprocedure('public.bf_ranked_action(text,jsonb)') is null
    or to_regprocedure('public.bf_admin_fakimal_catalog(text,jsonb)') is null then
    raise exception 'The expected Fakimal and custom-card upload validators are missing';
  end if;

  v_action_definition:=pg_get_functiondef('public.bf_ranked_action(text,jsonb)'::regprocedure);
  v_old:=$old$and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif')$old$;
  v_new:=$new$and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif','video/mp4')
      and (
        (o.metadata->>'mimetype'='image/png' and lower(o.name) like '%.png')
        or (o.metadata->>'mimetype'='image/jpeg' and (lower(o.name) like '%.jpg' or lower(o.name) like '%.jpeg'))
        or (o.metadata->>'mimetype'='image/webp' and lower(o.name) like '%.webp')
        or (o.metadata->>'mimetype'='image/gif' and lower(o.name) like '%.gif')
        or (o.metadata->>'mimetype'='video/mp4' and lower(o.name) like '%.mp4')
      )$new$;
  if position(v_new in v_action_definition)=0 then
    v_count:=(length(v_action_definition)-length(replace(v_action_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Custom-card upload format validation changed; inspect bf_ranked_action before accepting MP4 art';
    end if;
    v_action_definition:=replace(v_action_definition,v_old,v_new);
  end if;

  v_old:=$old_size$then (o.metadata->>'size')::bigint between 1 and 8388608 else false end$old_size$;
  v_new:=$new_size$then (o.metadata->>'size')::bigint between 1 and 4194304 else false end$new_size$;
  if position(v_new in v_action_definition)=0 then
    v_count:=(length(v_action_definition)-length(replace(v_action_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Custom-card upload size validation changed; inspect bf_ranked_action before applying the 4 MB limit';
    end if;
    v_action_definition:=replace(v_action_definition,v_old,v_new);
  end if;

  v_old:=$old_message$Upload valid custom-card art (PNG, JPEG, WebP, or GIF up to 8 MB) first$old_message$;
  v_new:=$new_message$Upload valid custom-card art (PNG, JPEG, WebP, GIF, or MP4 up to 4 MB) first$new_message$;
  if position(v_new in v_action_definition)=0 then
    v_count:=(length(v_action_definition)-length(replace(v_action_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Custom-card upload error message changed; inspect bf_ranked_action before applying the new format rules';
    end if;
    v_action_definition:=replace(v_action_definition,v_old,v_new);
  end if;
  execute v_action_definition;

  v_fakimal_definition:=pg_get_functiondef('public.bf_admin_fakimal_catalog(text,jsonb)'::regprocedure);
  v_old:=$old_fakimal$and o.metadata->>'mimetype' in ('image/png', 'image/jpeg', 'image/webp')$old_fakimal$;
  v_new:=$new_fakimal$and o.metadata->>'mimetype' in ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4')
        and (
          (o.metadata->>'mimetype'='image/png' and lower(o.name) like '%.png')
          or (o.metadata->>'mimetype'='image/jpeg' and (lower(o.name) like '%.jpg' or lower(o.name) like '%.jpeg'))
          or (o.metadata->>'mimetype'='image/webp' and lower(o.name) like '%.webp')
          or (o.metadata->>'mimetype'='image/gif' and lower(o.name) like '%.gif')
          or (o.metadata->>'mimetype'='video/mp4' and lower(o.name) like '%.mp4')
        )$new_fakimal$;
  if position(v_new in v_fakimal_definition)=0 then
    v_count:=(length(v_fakimal_definition)-length(replace(v_fakimal_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Fakimal art format validation changed; inspect bf_admin_fakimal_catalog before accepting animated art';
    end if;
    v_fakimal_definition:=replace(v_fakimal_definition,v_old,v_new);
  end if;

  v_old:=$old_fakimal_message$Upload valid PNG, JPEG, or WebP art to the catalog first$old_fakimal_message$;
  v_new:=$new_fakimal_message$Upload valid PNG, JPEG, WebP, GIF, or MP4 art to the catalog first$new_fakimal_message$;
  if position(v_new in v_fakimal_definition)=0 then
    v_count:=(length(v_fakimal_definition)-length(replace(v_fakimal_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Fakimal art error message changed; inspect bf_admin_fakimal_catalog before applying the new format rules';
    end if;
    v_fakimal_definition:=replace(v_fakimal_definition,v_old,v_new);
  end if;
  execute v_fakimal_definition;
end
$migration$;

notify pgrst,'reload schema';
commit;
