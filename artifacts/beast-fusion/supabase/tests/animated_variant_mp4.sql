\set ON_ERROR_STOP on
do $test$
declare
  v_variant text;
  v_weekly_raid text;
  v_room_raid text;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  if not exists(
    select 1 from storage.buckets
    where id='catalog-art' and 'video/mp4'=any(allowed_mime_types)
      and file_size_limit=8388608
  ) then
    raise exception 'MP4 artwork should be accepted while retaining the 8 MB bucket limit.';
  end if;

  v_variant:=pg_get_functiondef('public.bf_admin_variant_before_market_exclusive(text,jsonb)'::regprocedure);
  if strpos(v_variant,'''video/mp4''')=0 then
    raise exception 'Variant artwork validation must accept video/mp4.';
  end if;

  v_weekly_raid:=pg_get_functiondef('public.bf_admin_raid_save(jsonb)'::regprocedure);
  v_room_raid:=pg_get_functiondef('public.bf_admin_room_raid_save(jsonb)'::regprocedure);
  if strpos(v_weekly_raid,'''video/mp4''')=0 or strpos(v_room_raid,'''video/mp4''')=0 then
    raise exception 'Raid reward variants must accept MP4 files without allowing videos for backgrounds.';
  end if;
end
$test$;
