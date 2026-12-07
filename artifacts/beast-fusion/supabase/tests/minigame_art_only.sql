begin;
do $$
declare
  fixture uuid;
  unfiltered jsonb;
  refreshed jsonb;
begin
  select animal_id into fixture from public.bf_minigame_art_pool order by slot limit 1;
  assert fixture is not null, 'The fixed minigame pool must contain an animal';

  -- The fixed game pool uses published shared art independently of the
  -- Bestiary's art-only display setting.
  update public.bf_catalog_presentation set art_only=false where singleton;
  unfiltered:=public.bf_mini_animals();
  assert jsonb_typeof(unfiltered)='array' and jsonb_array_length(unfiltered)=80,
    'Minigames use the fixed 80-card pool with art-only mode disabled';
  assert not exists(
    select 1 from jsonb_array_elements(unfiltered) card
    where nullif(trim(card->>'shared_image_path'),'') is null
  ), 'Every minigame card uses published shared artwork';

  update public.bf_shared_defaults set image_path=null where identity='animal:'||fixture::text;
  refreshed:=public.bf_mini_animals();
  assert jsonb_array_length(refreshed)=80,
    'The fixed pool replaces an animal whose shared artwork was removed';
  assert not exists(
    select 1 from jsonb_array_elements(refreshed) card
    where nullif(trim(card->>'shared_image_path'),'') is null
  ), 'Replacement minigame cards retain published shared artwork';

  update public.bf_catalog_presentation set art_only=true where singleton;
  assert jsonb_array_length(public.bf_mini_animals())=80,
    'The fixed game pool is unchanged when art-only mode is enabled';

  assert not has_function_privilege('authenticated','public.bf_mini_animals()','execute'),
    'Players cannot call the service-only card-pool function directly';
  assert has_function_privilege('service_role','public.bf_mini_animals()','execute'),
    'The authoritative minigame service retains access to the card-pool function';
end $$;
rollback;
