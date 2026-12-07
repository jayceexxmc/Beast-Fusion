begin;
do $test$
declare
  v_id uuid;
  v_time timestamptz;
  v_next_time timestamptz;
begin
  insert into public.bf_card_variants(parent_identity,label,image_path,active,standalone_stats,create_request,created_by)
  select parent_identity,'Art sort regression',null,false,standalone_stats,gen_random_uuid(),created_by
  from public.bf_card_variants where raid_event_id is null and room_raid_template_id is null limit 1
  returning id into v_id;
  if v_id is null then raise exception 'Variant test fixture unavailable'; end if;
  if (select art_uploaded_at is not null from public.bf_card_variants where id=v_id) then
    raise exception 'A variant without art received an upload date';
  end if;

  update public.bf_card_variants set image_path='catalog/art-sort-first.png' where id=v_id;
  select art_uploaded_at into v_time from public.bf_card_variants where id=v_id;
  if v_time is null then raise exception 'Adding art did not record its date'; end if;
  if (public.bf_variant_info(v_id)->>'art_uploaded_at')::timestamptz is distinct from v_time then
    raise exception 'Catalog serializer omitted the artwork date';
  end if;

  update public.bf_card_variants set label='Art sort renamed',image_path='catalog/art-sort-first.png' where id=v_id;
  if (select art_uploaded_at from public.bf_card_variants where id=v_id) is distinct from v_time then
    raise exception 'A metadata-only edit changed the artwork date';
  end if;

  update public.bf_card_variants set image_path='catalog/art-sort-replacement.png' where id=v_id;
  select art_uploaded_at into v_next_time from public.bf_card_variants where id=v_id;
  if v_next_time is null or v_next_time<=v_time then
    raise exception 'Replacing art did not advance its upload date';
  end if;
  update public.bf_card_variants set image_path=null where id=v_id;
  if (select art_uploaded_at is not null from public.bf_card_variants where id=v_id) then
    raise exception 'Removing art did not clear its upload date';
  end if;
end
$test$;
rollback;
