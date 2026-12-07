begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

update storage.buckets
set allowed_mime_types=(
  select array_agg(distinct accepted.mime_type)
  from unnest(coalesce(allowed_mime_types,'{}'::text[])||array['video/mp4']) as accepted(mime_type)
)
where id='catalog-art';

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_function text;
begin
  if not exists(
    select 1 from storage.buckets
    where id='catalog-art' and 'video/mp4'=any(allowed_mime_types)
  ) then
    raise exception 'The catalog-art bucket is missing; refusing to enable MP4 variant artwork.';
  end if;

  v_definition:=pg_get_functiondef('public.bf_admin_variant_before_market_exclusive(text,jsonb)'::regprocedure);
  if strpos(v_definition,'''video/mp4''')=0 then
    v_old:=$old$and metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif')$old$;
    v_new:=$new$and metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif','video/mp4')$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Variant upload validation changed; refusing to allow MP4 artwork without matching the current database checks.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;

  foreach v_function in array array[
    'public.bf_admin_raid_save(jsonb)',
    'public.bf_admin_room_raid_save(jsonb)'
  ] loop
    v_definition:=pg_get_functiondef(v_function::regprocedure);
    if strpos(v_definition,'''video/mp4''')=0 then
      v_old:=$old$and ((p.is_variant and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif')) or (not p.is_variant and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')))$old$;
      v_new:=$new$and ((p.is_variant and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp','image/gif','video/mp4')) or (not p.is_variant and o.metadata->>'mimetype' in('image/png','image/jpeg','image/webp')))$new$;
      v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
      if v_count<>1 then
        raise exception 'Raid variant artwork validation changed in %; refusing to accept MP4 at an unexpected location.',v_function;
      end if;
      execute replace(v_definition,v_old,v_new);
    end if;
  end loop;
end
$patch$;

commit;
