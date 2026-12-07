begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

-- Wild Encounter selections are a specific unowned card reward, not a hidden event roll.
do $roguelite_wild_encounter_card_preview_732$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite encounter generator was not found.';
  end if;
  if strpos(v_definition,'roguelite_wild_encounter_card_preview_732')=0 then
    v_old:=$old$end if;
v_my_count:=case when v_is_boss then 4 else case when v_run.level>10 then$old$;
    v_new:=$new$end if;
-- roguelite_wild_encounter_card_preview_732
if not v_is_boss and v_event->>'id'='nonexclusive_card' then
  if v_card_reward is null then
    select jsonb_build_object(
      'id',a.id::text,
      'name',a.name,
      'rarity',a.rarity,
      'power',a.power,
      'elements',jsonb_build_array(a.element),
      'complex_ability_id',catalog.complex_ability_id,
      'image_path','shared:'||sd.image_path,
      'category','Animal'
    )
    into v_card_reward
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
    join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
    where catalog.complex_ability_id is not null
      and not coalesce(sd.exclusive,false)
      and (v_tier<>5 or lower(a.rarity::text) in ('rare','epic','legendary','mythical','one_of_one'))
      and not exists (
        select 1 from public.cards owned
        where owned.owner_id=v_run.user_id and owned.source_catalog_id=a.id
      )
      and not exists (
        select 1 from jsonb_array_elements(v_choices) previous_choice
        where previous_choice->'card_reward'->>'id'=a.id::text
      )
    order by random()
    limit 1;
    if v_card_reward is not null then
      v_card_reward:=public.bf_roguelite_maybe_modify_card_reward(v_card_reward);
    end if;
  end if;

  if v_card_reward is not null then
    v_event:=null;
  else
    select jsonb_build_object('id',event_id,'title',title,'description',description)
      into v_event
    from public.bf_complex_roguelite_event_weights
    where event_id in ('rogue_points','coins','cosmetic','bonus_life',
      'coin_shield','trophy','fusion_cell','pet_pill')
    order by random()
    limit 1;
  end if;
end if;
v_my_count:=case when v_is_boss then 4 else case when v_run.level>10 then$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not install the Wild Encounter card preview.';
    end if;
    execute replace(v_definition,v_old,v_new);
  end if;
end
$roguelite_wild_encounter_card_preview_732$;

-- Update open, unselected offers; never alter a battle that the player already chose.
do $roguelite_wild_encounter_existing_732$
declare
  v_set record;
  v_choice jsonb;
  v_choices jsonb;
  v_card_reward jsonb;
  v_fallback_event jsonb;
begin
  for v_set in
    select s.run_id,s.level,s.choices,r.user_id
    from public.bf_roguelite_encounter_sets s
    join public.bf_complex_roguelite_runs r on r.id=s.run_id
    where r.status='active' and s.level=r.level and s.selected_id is null
    for update of s
  loop
    v_choices:='[]'::jsonb;
    for v_choice in
      select choice
      from jsonb_array_elements(v_set.choices) with ordinality as entries(choice,ordinal)
      order by ordinal
    loop
      if v_choice#>>'{event,id}'='nonexclusive_card' then
        v_card_reward:=null;
        v_fallback_event:=null;

        if nullif(v_choice->'card_reward','null'::jsonb) is not null then
          v_card_reward:=v_choice->'card_reward';
        else
          select jsonb_build_object(
            'id',a.id::text,
            'name',a.name,
            'rarity',a.rarity,
            'power',a.power,
            'elements',jsonb_build_array(a.element),
            'complex_ability_id',catalog.complex_ability_id,
            'image_path','shared:'||sd.image_path,
            'category','Animal'
          )
          into v_card_reward
          from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
          join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
          where catalog.complex_ability_id is not null
            and not coalesce(sd.exclusive,false)
            and (
              lower(coalesce(v_choice->>'difficulty',''))<>'elite'
              or lower(a.rarity::text) in ('rare','epic','legendary','mythical','one_of_one')
            )
            and not exists (
              select 1 from public.cards owned
              where owned.owner_id=v_set.user_id and owned.source_catalog_id=a.id
            )
            and not exists (
              select 1 from jsonb_array_elements(v_choices) previous_choice
              where previous_choice->'card_reward'->>'id'=a.id::text
            )
          order by random()
          limit 1;

          if v_card_reward is not null then
            v_card_reward:=public.bf_roguelite_maybe_modify_card_reward(v_card_reward);
          end if;
        end if;

        if v_card_reward is not null then
          v_choice:=jsonb_set(v_choice,'{card_reward}',v_card_reward,true);
          v_choice:=jsonb_set(v_choice,'{event}','null'::jsonb,true);
        else
          select jsonb_build_object('id',event_id,'title',title,'description',description)
            into v_fallback_event
          from public.bf_complex_roguelite_event_weights
          where event_id in ('rogue_points','coins','cosmetic','bonus_life',
            'coin_shield','trophy','fusion_cell','pet_pill')
          order by random()
          limit 1;
          v_choice:=jsonb_set(v_choice,'{event}',coalesce(v_fallback_event,'null'::jsonb),true);
        end if;
      end if;
      v_choices:=v_choices||jsonb_build_array(v_choice);
    end loop;

    if v_choices is distinct from v_set.choices then
      update public.bf_roguelite_encounter_sets
      set choices=v_choices
      where run_id=v_set.run_id and level=v_set.level and selected_id is null;
    end if;
  end loop;
end
$roguelite_wild_encounter_existing_732$;

do $verify$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if strpos(v_definition,'roguelite_wild_encounter_card_preview_732')=0
    or strpos(v_definition,'v_event->>''id''=''nonexclusive_card''')=0
    or strpos(v_definition,'bf_roguelite_maybe_modify_card_reward')=0 then
    raise exception 'Wild Encounter rewards are not converted to visible card rewards.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
