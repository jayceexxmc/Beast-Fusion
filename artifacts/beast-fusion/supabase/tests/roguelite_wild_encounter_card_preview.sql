\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:='73200000-0000-0000-0000-000000000001';
  v_choices jsonb;
  v_choice jsonb;
  v_card_id uuid;
  v_count integer:=0;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database only.';
  end if;
  if position('roguelite_wild_encounter_card_preview_732' in
       pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure))=0 then
    raise exception 'Wild Encounter card previews are not installed.';
  end if;

  select s.choices into v_choices
  from public.bf_roguelite_encounter_sets s
  join public.bf_complex_roguelite_runs r on r.id=s.run_id
  where r.user_id=v_user and s.level=1;
  if jsonb_array_length(v_choices)<>2 then
    raise exception 'The active test encounter offers were not found.';
  end if;

  for v_choice in select value from jsonb_array_elements(v_choices)
  loop
    v_count:=v_count+1;
    if v_choice#>>'{event,id}'='nonexclusive_card'
      or nullif(v_choice->'event','null'::jsonb) is not null
      or nullif(v_choice->'card_reward','null'::jsonb) is null then
      raise exception 'Wild Encounter was not presented as a specific card reward.';
    end if;

    v_card_id:=(v_choice#>>'{card_reward,id}')::uuid;
    if not exists (
      select 1
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
      where a.id=v_card_id
        and catalog.complex_ability_id is not null
        and not coalesce(sd.exclusive,false)
        and not exists (
          select 1 from public.cards owned
          where owned.owner_id=v_user and owned.source_catalog_id=a.id
        )
    ) then
      raise exception 'The preview is not an eligible unowned public card.';
    end if;
    if lower(v_choice->>'difficulty')='elite'
      and lower(v_choice#>>'{card_reward,rarity}')
        not in ('rare','epic','legendary','mythical','one_of_one') then
      raise exception 'Elite Wild Encounter card rewards must remain Rare or higher.';
    end if;
  end loop;

  if v_count<>2 then
    raise exception 'Both Wild Encounter offers must be converted.';
  end if;
end
$test$;
rollback;
