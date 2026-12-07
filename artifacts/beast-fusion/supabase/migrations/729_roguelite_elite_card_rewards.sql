begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- Elite encounter cards must be Rare or higher.
do $roguelite_elite_card_reward_generation_729$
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
  if strpos(v_definition,'roguelite_elite_card_reward_729')=0 then
    v_old:=$old$    and not coalesce(sd.exclusive,false)$old$;
    v_new:=$new$    and not coalesce(sd.exclusive,false)
    and (v_tier<>5 or lower(a.rarity::text) in ('rare','epic','legendary','mythical','one_of_one'))
    -- roguelite_elite_card_reward_729$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not restrict Elite card rewards to Rare or higher.';
    end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_elite_card_reward_generation_729$;

-- Correct already-open, unselected Elite offers without changing locked battles.
do $roguelite_elite_card_reward_existing_729$
declare
  v_set record;
  v_choice jsonb;
  v_choices jsonb;
  v_card_reward jsonb;
  v_pack jsonb;
begin
  for v_set in
    select s.run_id,s.level,s.choices,r.user_id,r.shop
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
      if lower(coalesce(v_choice->>'difficulty',''))='elite'
        and not coalesce((v_choice->>'boss')::boolean,false)
        and nullif(v_choice->'card_reward','null'::jsonb) is not null
        and lower(coalesce(v_choice#>>'{card_reward,rarity}','common'))
          not in ('rare','epic','legendary','mythical','one_of_one') then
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
          and lower(a.rarity::text) in ('rare','epic','legendary','mythical','one_of_one')
          and not coalesce(sd.exclusive,false)
          and not exists (
            select 1 from public.cards owned
            where owned.owner_id=v_set.user_id and owned.source_catalog_id=a.id
          )
        order by random()
        limit 1;

        if v_card_reward is not null then
          v_choice:=jsonb_set(v_choice,'{card_reward}',v_card_reward,true);
        else
          select offer into v_pack
          from jsonb_array_elements(
            case when jsonb_typeof(v_set.shop)='array' then v_set.shop else '[]'::jsonb end
          ) offer
          where offer->>'kind' in ('pack','ability_pack')
            and offer->>'id' not in ('fusion_pack','mythic_pack')
            and not exists (
              select 1 from jsonb_array_elements(v_set.choices) other_choice
              where other_choice->>'id' is distinct from v_choice->>'id'
                and other_choice->'pack_reward'->>'id'=offer->>'id'
            )
          order by random()
          limit 1;

          if v_pack is not null then
            v_choice:=jsonb_set(v_choice,'{pack_reward}',v_pack,true);
          end if;
          v_choice:=jsonb_set(v_choice,'{card_reward}','null'::jsonb,true);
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
$roguelite_elite_card_reward_existing_729$;

commit;
