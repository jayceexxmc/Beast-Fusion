begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_battle_setup(p_user uuid,p_match uuid)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  b public.bf_complex_roguelite_battles;
  r public.bf_complex_roguelite_runs;
  v_avatar_role text;
  v_avatar_index integer;
  v_avatar_path text;
begin
  select * into b from public.bf_complex_roguelite_battles where match_id=p_match;
  if not found then raise exception 'Roguelite battle was not found.'; end if;
  select * into r from public.bf_complex_roguelite_runs where id=b.run_id and user_id=p_user;
  if not found then raise exception 'Roguelite run does not belong to this player.'; end if;

  if b.boss then
    v_avatar_role:='boss';
    select boss_number into v_avatar_index
    from public.bf_complex_roguelite_boss_catalog
    where name=b.opponent_name;
    if v_avatar_index is null then raise exception 'No Mythical animal portrait is assigned to this Boss.'; end if;
  else
    v_avatar_role:='bot';
    v_avatar_index:=((b.level-1)%100)+1;
  end if;

  select mapped.image_path into v_avatar_path
  from public.bf_complex_roguelite_avatar_catalog mapped
  where mapped.avatar_role=v_avatar_role and mapped.avatar_index=v_avatar_index;
  if v_avatar_path is null then raise exception 'No animal-catalog portrait is assigned to this opponent.'; end if;

  return jsonb_build_object(
    'run_id',r.id,'battle_id',b.id,'boss',b.boss,'level',b.level,
    'opponent_name',b.opponent_name,'opponent_avatar_path',v_avatar_path,
    'opponent_deck',b.opponent_deck->'cards',
    'boss_power_bonus',coalesce((b.opponent_deck->>'boss_power_bonus')::integer,0),
    'opponent_power_ceiling',coalesce((b.opponent_deck->>'power_ceiling')::integer,1),
    'boss_archetype',b.opponent_deck->>'boss_archetype',
    'cursed_relics',coalesce(b.opponent_deck->'cursed_relics','[]'::jsonb),
    'relics',r.relics,
    'card_modifiers',r.card_modifiers,
    'upgrades',r.upgrades,
    'player_deck_ids',to_jsonb(r.deck_card_ids),
    'restricted_card_ids',case when not b.boss then coalesce(
      (select jsonb_agg(key::uuid) from jsonb_each_text(r.card_restrictions) where value::integer>0),
      '[]'::jsonb
    ) else '[]'::jsonb end
  );
end $$;

revoke all on function public.bf_roguelite_battle_setup(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_roguelite_battle_setup(uuid,uuid) to service_role;

create or replace function public.bf_roguelite_grant_card(p_user uuid,p_catalog uuid)
returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c record;
  image_path text;
  result uuid;
begin
  if not public.bf_roguelite_card_has_art(p_catalog) then
    raise exception 'That card has no published artwork for Roguelite.';
  end if;
  select * into c from public.bf_active_animal_catalog where id=p_catalog;
  if not found then raise exception 'That card is not available in the current catalog.'; end if;
  select d.image_path into image_path from public.bf_shared_defaults d
    where d.identity='animal:'||p_catalog::text;
  insert into public.cards(owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,
    description,shared_image_path)
  values(p_user,left(c.name,40),c.element,c.power,'Animal',c.rarity,c.id,c.species,c.art_seed,'',image_path)
  on conflict(owner_id,source_catalog_id,is_golden,is_monochrome) where source_catalog_id is not null
  do update set copies=least(public.cards.copies+1,99),
    shared_image_path=excluded.shared_image_path
  returning id into result;
  return result;
end $$;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_start integer;
  v_end_relative integer;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);

  if position('draft_pack jsonb' in v_definition)=0 then
    v_old:=$old$boss_relics jsonb; boss_deck jsonb; boss_id uuid;$old$;
    v_new:=$new$boss_relics jsonb; boss_deck jsonb; boss_id uuid;
  draft_pack jsonb:='[]'::jsonb; selected_card public.cards;$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Roguelite action draft-pack variables were not found exactly once.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  elsif position('selected_card public.cards' in v_definition)=0 then
    raise exception 'Roguelite action card row variable is missing.';
  end if;

  v_old:=$marker$elsif item->>'kind'='draft_pack' then$marker$;
  v_start:=strpos(v_definition,v_old);
  v_end_relative:=strpos(substring(v_definition from v_start),
    $marker$else raise exception 'That shop item cannot be purchased.'; end if;$marker$);
  if v_start=0 or v_end_relative=0 then
    raise exception 'Roguelite 16-card shop purchase block could not be safely located.';
  end if;

  v_new:=$branch$elsif item->>'kind'='draft_pack' then
      select count(*) into counter
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      join storage.objects roguelite_art
        on roguelite_art.bucket_id='catalog-art' and roguelite_art.name=sd.image_path
      where catalog.complex_ability_id is not null
        and not coalesce(sd.exclusive,false)
        and not exists(
          select 1
          from unnest(r.obtained_card_ids) prior(card_id)
          join public.cards owned on owned.id=prior.card_id
          where owned.source_catalog_id=a.id
        );
      if counter<16 then
        raise exception 'A 16-card Draft Pack needs at least 16 new cards with published artwork.';
      end if;

      for selected in
        select a.id
        from public.bf_active_animal_catalog a
        join public.bf_animal_catalog catalog on catalog.id=a.id
        join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        join storage.objects roguelite_art
          on roguelite_art.bucket_id='catalog-art' and roguelite_art.name=sd.image_path
        where catalog.complex_ability_id is not null
          and not coalesce(sd.exclusive,false)
          and not exists(
            select 1
            from unnest(r.obtained_card_ids) prior(card_id)
            join public.cards owned on owned.id=prior.card_id
            where owned.source_catalog_id=a.id
          )
        order by gen_random_uuid()
        limit 16
      loop
        granted_id:=public.bf_roguelite_grant_card(uid,selected.id);
        select * into selected_card from public.cards where id=granted_id;
        draft_pack:=draft_pack||jsonb_build_array(
          public.bf_roguelite_card_json(
            selected_card,coalesce(r.card_modifiers->granted_id::text,'{}'::jsonb),1
          )
        );
        update public.bf_complex_roguelite_runs
          set obtained_card_ids=array_append(obtained_card_ids,granted_id)
          where id=r.id;
      end loop;
      if jsonb_array_length(draft_pack)<>16 then
        raise exception 'The 16-card Draft Pack could not be assembled.';
      end if;
      update public.bf_complex_roguelite_runs set
        shop=(select jsonb_agg(case when value->>'id'=item_id
          then jsonb_set(value,'{purchased}','true'::jsonb) else value end)
          from jsonb_array_elements(shop) value),
        updated_at=clock_timestamp()
      where id=r.id;
$branch$;
  v_definition:=overlay(
    v_definition placing v_new from v_start
    for v_end_relative-1
  );

  if position('jsonb_build_object(''draft_pack'',draft_pack)' in v_definition)=0 then
    v_old:=$old$jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')$old$;
    v_new:=$new$jsonb_build_object('run',public.bf_roguelite_run_json(r.id),'leaderboard',public.bf_roguelite_state()->'leaderboard')
    || case when jsonb_array_length(draft_pack)>0
      then jsonb_build_object('draft_pack',draft_pack) else '{}'::jsonb end$new$;
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then raise exception 'Roguelite action response anchor was not found exactly once.'; end if;
    v_definition:=replace(v_definition,v_old,v_new);
  end if;

  execute v_definition;
end
$patch$;

notify pgrst, 'reload schema';
commit;
