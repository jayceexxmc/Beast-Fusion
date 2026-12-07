begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_pack_card_reward_chance()
returns double precision
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select 0.25::double precision
$$;

revoke all on function public.bf_roguelite_pack_card_reward_chance()
  from public,anon,authenticated;

-- Some non-Boss pack offers become a specific, unowned public card reward.
do $roguelite_card_reward_choices_728$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_anchor text:='v_my_count:=case when v_is_boss then 4';
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite encounter generator was not found.';
  end if;

  if strpos(v_definition,'roguelite_card_reward_choice_728')=0 then
    v_old:='v_pack jsonb; v_event jsonb; v_avatar text; v_name text;';
    v_new:='v_pack jsonb; v_event jsonb; v_card_reward jsonb; v_avatar text; v_name text;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add the Roguelite card reward variable.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='v_pack:=null; v_event:=null;';
    v_new:='v_pack:=null; v_event:=null; v_card_reward:=null;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not reset the Roguelite card reward per opponent.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_count:=(length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor);
    if v_count<>1 then raise exception 'Could not safely find the end of opponent difficulty setup.'; end if;
    v_new:=$new$-- roguelite_card_reward_choice_728: a quarter of pack offers may become a card.
if v_pack is not null and not v_is_boss
  and random()<public.bf_roguelite_pack_card_reward_chance() then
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
    and not exists (
      select 1 from public.cards owned
      where owned.owner_id=v_run.user_id and owned.source_catalog_id=a.id
    )
  order by random()
  limit 1;
  if v_card_reward is not null then v_pack:=null; end if;
end if;
$new$||v_anchor;
    v_definition:=replace(v_definition,v_anchor,v_new);

    v_old:='''relics'',v_relics,''cursed_relics'',v_curses,''pack_reward'',v_pack,''event'',v_event,';
    v_new:='''relics'',v_relics,''cursed_relics'',v_curses,''pack_reward'',v_pack,'
      ||'''card_reward'',v_card_reward,''event'',v_event,';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not include the card in the opponent reward preview.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_card_reward_choices_728$;

-- Existing, unselected offers receive the same replacement chance.
do $roguelite_card_reward_existing_choices_728$
declare
  v_set record;
  v_choice jsonb;
  v_choices jsonb;
  v_card_reward jsonb;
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
      select choice from jsonb_array_elements(v_set.choices) with ordinality as entries(choice,ordinal)
      order by ordinal
    loop
      v_card_reward:=null;
      if not coalesce((v_choice->>'boss')::boolean,false)
        and nullif(v_choice->'pack_reward','null'::jsonb) is not null
        and nullif(v_choice->'card_reward','null'::jsonb) is null
        and random()<public.bf_roguelite_pack_card_reward_chance() then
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
          and not exists (
            select 1 from public.cards owned
            where owned.owner_id=v_set.user_id and owned.source_catalog_id=a.id
          )
        order by random()
        limit 1;
        if v_card_reward is not null then
          v_choice:=jsonb_set(v_choice,'{pack_reward}','null'::jsonb,true);
          v_choice:=jsonb_set(v_choice,'{card_reward}',v_card_reward,true);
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
$roguelite_card_reward_existing_choices_728$;

-- Grant the exact card advertised, and include it in the win receipt.
do $roguelite_card_reward_settlement_728$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite settlement function was not found.'; end if;
  if strpos(v_definition,'roguelite_card_reward_settlement_728')=0 then
    v_old:='v_encounter jsonb; v_pack jsonb; v_encounter_rp integer:=0;';
    v_new:=v_old||' v_encounter_card_reward jsonb; v_encounter_card_catalog_id uuid;'
      ||' v_encounter_card_id uuid; v_encounter_card_row public.cards;';
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add Roguelite card settlement variables.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:='if nullif(v_encounter->''event'',''null''::jsonb) is not null then';
    v_new:=$new$-- roguelite_card_reward_settlement_728: award the card selected in the offer.
if nullif(v_encounter->'card_reward','null'::jsonb) is not null then
  v_encounter_card_catalog_id:=(v_encounter->'card_reward'->>'id')::uuid;
  v_encounter_card_id:=public.bf_roguelite_grant_card(r.user_id,v_encounter_card_catalog_id);
  update public.bf_complex_roguelite_runs
  set obtained_card_ids=array_append(coalesce(obtained_card_ids,'{}'::uuid[]),v_encounter_card_id),
    updated_at=clock_timestamp()
  where id=r.id;
  select c.* into v_encounter_card_row from public.cards c
    where c.id=v_encounter_card_id and c.owner_id=r.user_id;
  select jsonb_build_object(
    'id',v_encounter_card_row.id::text,
    'name',a.name,
    'rarity',a.rarity,
    'power',a.power,
    'elements',jsonb_build_array(a.element),
    'complex_ability_id',catalog.complex_ability_id,
    'image_path','shared:'||sd.image_path,
    'category','Animal',
    'copies',v_encounter_card_row.copies
  )
  into v_encounter_card_reward
  from public.bf_active_animal_catalog a
  join public.bf_animal_catalog catalog on catalog.id=a.id
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
  where a.id=v_encounter_card_catalog_id and not coalesce(sd.exclusive,false);
  if v_encounter_card_reward is null then
    raise exception 'The advertised unowned card reward is no longer available.';
  end if;
  summary:=summary||' Card reward: '||(v_encounter_card_reward->>'name')||'.';
end if;
$new$||v_old;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not add settlement for the advertised card reward.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);

    v_old:=$old$||(case when v_veteran_card_reward is null then '[]'::jsonb else jsonb_build_array(v_veteran_card_reward) end)$old$;
    v_new:=v_old||$append$||(case when v_encounter_card_reward is null then '[]'::jsonb else jsonb_build_array(v_encounter_card_reward) end)$append$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not include the encounter card in the win receipt.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_card_reward_settlement_728$;

-- An event card in the same reward bundle must not duplicate the card just granted.
do $roguelite_unowned_event_card_728$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
  v_start integer;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then raise exception 'The Roguelite event resolver was not found.'; end if;
  if strpos(v_definition,'roguelite_card_event_preview_728')=0 then
    v_old:=$old$when nullif(b.opponent_deck#>'{encounter,pack_reward}','null'::jsonb) is not null$old$;
    v_new:=$new$when (nullif(b.opponent_deck#>'{encounter,pack_reward}','null'::jsonb) is not null
      or nullif(b.opponent_deck#>'{encounter,card_reward}','null'::jsonb) is not null)
      -- roguelite_card_event_preview_728$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Could not preserve the previewed event with card rewards.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  end if;
  if strpos(v_definition,'roguelite_unowned_event_card_728')=0 then
    v_old:='where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)';
    v_start:=position(v_old in v_definition);
    if v_start=0 then raise exception 'Could not find the unowned-card event selector.'; end if;
    v_new:='where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)'
      ||' and not exists(select 1 from public.cards owned'
      ||' where owned.owner_id=r.user_id and owned.source_catalog_id=a.id)';
    v_definition:=overlay(v_definition placing v_new from v_start for length(v_old));
    if strpos(v_definition,'when ''nonexclusive_card'' then')>0 then
      v_definition:=replace(v_definition,'when ''nonexclusive_card'' then',
        'when ''nonexclusive_card'' then -- roguelite_unowned_event_card_728');
    else
      raise exception 'The non-exclusive card event branch was not found.';
    end if;
    execute v_definition;
  end if;
end
$roguelite_unowned_event_card_728$;

notify pgrst,'reload schema';
commit;
