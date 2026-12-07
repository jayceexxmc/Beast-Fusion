begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

create table public.bf_roguelite_encounter_sets (
  run_id uuid not null references public.bf_complex_roguelite_runs(id) on delete cascade,
  level integer not null check(level>0),
  choices jsonb not null,
  selected_id uuid,
  battle_id uuid references public.bf_complex_roguelite_battles(id),
  primary key(run_id,level)
);
alter table public.bf_roguelite_encounter_sets enable row level security;
revoke all on public.bf_roguelite_encounter_sets from public,anon,authenticated;
alter table public.bf_complex_roguelite_battles add column encounter_reward jsonb;

-- Bot Fusions use only approved, public shared artwork, never private uploads.
create function public.bf_roguelite_encounter_fusions(p_cards jsonb,p_level integer,p_count integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_fusions jsonb; v_count integer;
begin
  select coalesce(jsonb_agg(f.card),'[]'::jsonb) into v_fusions from (
    select jsonb_build_object(
      'cardId',d.id::text,'name',coalesce(sd.name,d.name),
      'rarity',coalesce(sd.rarity,d.rarity),'category','Fusion',
      'elements',to_jsonb(array_remove(array[
        coalesce(sd.fusion_elements->>'element',sd.element,d.element),
        coalesce(sd.fusion_elements->>'secondary_element',d.secondary_element),
        coalesce(sd.fusion_elements->>'tertiary_element',d.tertiary_element)
      ],null)),
      'abilityId',coalesce(to_jsonb(sd)->>'complex_ability_id','agile'),
      'fusionBonus',coalesce((to_jsonb(sd)->>'fusion_bonus')::integer,
        (to_jsonb(d)->>'fusion_bonus')::integer,1+floor(random()*6)::integer)
    ) card
    from public.bf_discoveries d
    join public.bf_shared_defaults sd on sd.identity=d.identity
    join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
    where d.kind='fusion' and not public.bf_catalog_retired(d.identity)
      and not coalesce(sd.exclusive,false) and nullif(btrim(sd.image_path),'') is not null
      and coalesce(sd.rarity,d.rarity) in ('common','uncommon','rare','epic','legendary')
      and exists(select 1 from public.bf_complex_ability_catalog ability
        where ability.id=coalesce(to_jsonb(sd)->>'complex_ability_id','agile') and not ability.fakimal_only)
    order by random()
    limit greatest(0,least(case when p_level<=40 then 2 else 6 end,p_count))
  ) f;
  v_count:=jsonb_array_length(v_fusions);
  return v_fusions||coalesce((select jsonb_agg(card order by ord)
    from jsonb_array_elements(p_cards) with ordinality c(card,ord) where ord>v_count),'[]'::jsonb);
end $$;

create function public.bf_roguelite_encounters()
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_run public.bf_complex_roguelite_runs; v_set public.bf_roguelite_encounter_sets;
  v_boss public.bf_complex_roguelite_boss_catalog;
  v_choices jsonb:='[]'::jsonb; v_cards jsonb; v_relics jsonb; v_curses jsonb;
  v_pack jsonb; v_event jsonb; v_avatar text; v_name text;
  v_is_boss boolean; v_optional boolean; v_tier integer; v_count integer; v_idx integer;
  v_avatar_index integer; v_my_count integer; v_fusion_count integer; v_boost integer;
  v_role text; v_theme integer; v_preview jsonb; v_fusion_available boolean;
begin
  if auth.uid() is null then raise exception 'Sign in to choose an opponent.'; end if;
  select * into v_run from public.bf_complex_roguelite_runs
    where user_id=auth.uid() and status='active' order by created_at desc limit 1 for update;
  if not found then raise exception 'Start or resume an active run first.'; end if;
  if exists(select 1 from public.bf_complex_roguelite_battles
    where run_id=v_run.id and status in ('prepared','playing')) then
    raise exception 'Continue your prepared battle first.';
  end if;
  if v_run.event->>'id'='optional_boss' then raise exception 'Resolve the current Boss event first.'; end if;
  select * into v_set from public.bf_roguelite_encounter_sets where run_id=v_run.id and level=v_run.level;
  if not found then
    v_count:=case when mod(v_run.level,10)=0 then 1 else 3 end;
    select exists(select 1 from public.bf_discoveries d join public.bf_shared_defaults sd on sd.identity=d.identity
      join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
      where d.kind='fusion' and not coalesce(sd.exclusive,false) and not public.bf_catalog_retired(d.identity))
      into v_fusion_available;
    for v_idx in 1..v_count loop
      v_optional:=v_count=3 and v_idx=3 and random()<0.06;
      v_is_boss:=v_count=1 or v_optional;
      v_tier:=case when v_is_boss then 5 else 1+floor(random()*5)::integer end;
      v_boost:=v_tier*5;
      if v_is_boss and not v_optional then
        v_theme:=((v_run.level/10-1)%20)+1;
        v_preview:=public.bf_roguelite_boss_preview(v_run.id,v_run.level,false);
      else
        v_theme:=1+floor(random()*20)::integer;
        v_preview:=null;
      end if;
      select * into v_boss from public.bf_complex_roguelite_boss_catalog where boss_number=v_theme;
      if not found then raise exception 'Opponent deck themes are unavailable. Try again later.'; end if;
      v_avatar_index:=case when v_is_boss then v_theme else
        ((v_run.level+v_idx*31+v_tier*7-1)%100)+1 end;
      v_role:=case when v_is_boss then 'boss' else 'bot' end;
      select image_path into v_avatar from public.bf_complex_roguelite_avatar_catalog
        where avatar_role=v_role and avatar_index=v_avatar_index;
      if v_avatar is null then raise exception 'The opponent portrait is unavailable. Try again later.'; end if;
      v_name:=case when v_is_boss then v_boss.name else public.bf_roguelite_bot_name(v_avatar_index) end;
      v_pack:=null; v_event:=null;
      if v_is_boss then
        if v_fusion_available and random()<0.5 then
          v_pack:=jsonb_build_object('id','fusion_pack','name','Fusion Pack','kind','pack','visual_id','fusion_pack');
        else
          v_pack:=jsonb_build_object('id','mythic_pack','name','Mythic Pack','kind','pack','visual_id','mythic_pack');
        end if;
      elsif random()<0.45 then
        select offer into v_pack from jsonb_array_elements(v_run.shop) offer
          where offer->>'kind' in ('pack','ability_pack')
            and offer->>'id' not in ('fusion_pack','mythic_pack')
          order by random() limit 1;
      end if;
      if v_pack is null then
        select jsonb_build_object('id',event_id,'title',title,'description',description) into v_event
        from public.bf_complex_roguelite_event_weights
        where event_id in ('nonexclusive_card','rogue_points','coins','cosmetic','bonus_life',
          'coin_shield','trophy','fusion_cell','pet_pill')
        order by random() limit 1;
        if v_event is null then raise exception 'Post-battle events are unavailable. Try again later.'; end if;
      end if;
      if v_pack is not null and not v_is_boss then
        v_tier:=greatest(v_tier,case when v_pack->>'kind'='ability_pack' then 4 else 3 end);
        v_boost:=v_tier*5;
      end if;
      v_my_count:=case when v_is_boss then 4 else case when v_run.level>10 then
        least(4,2+floor((v_tier-1)/2.0)::integer) else case when v_tier>=4 then 1 else 0 end end end;
      -- Reserve the advertised Mythicals; fill the rest with a weighted theme.
      with eligible as (
        select a.*,catalog.complex_ability_id ability_id
        from public.bf_active_animal_catalog a join public.bf_animal_catalog catalog on catalog.id=a.id
        join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          and public.bf_roguelite_card_has_art(a.id)
      ), mythics as (
        select * from eligible where rarity='mythical'
        order by case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,random() limit v_my_count
      ), others as (
        select * from eligible where rarity<>'mythical'
        order by
          case when ability_id=any(v_boss.ability_ids) then 0 else 1 end,
          case when v_tier>=4 and rarity in ('rare','epic','legendary') then 0
            when v_tier<=2 and rarity in ('common','uncommon','rare') then 0 else 1 end,random()
        limit 16-(select count(*) from mythics)
      ), picked as (select * from mythics union all select * from others)
      select coalesce(jsonb_agg(jsonb_build_object('cardId',id::text,'name',name,'rarity',rarity,
        'elements',jsonb_build_array(element),'abilityId',ability_id,'category','Animal')
        order by case when rarity='mythical' then 1 else 0 end,random()),'[]'::jsonb)
      into v_cards from picked;
      if jsonb_array_length(v_cards)<>16 then raise exception 'Not enough illustrated cards to prepare an opponent.'; end if;
      if (v_is_boss and random()<0.65) or (not v_is_boss and v_tier>=4) then
        v_cards:=public.bf_roguelite_encounter_fusions(v_cards,v_run.level,
          case when v_is_boss then 1+floor(random()*(case when v_run.level<=40 then 2 else 6 end))::integer
            else case when v_run.level<=40 then 1 else 2 end end);
      end if;
      select count(*) into v_fusion_count from jsonb_array_elements(v_cards) c where c->>'category'='Fusion';
      select count(*) into v_my_count from jsonb_array_elements(v_cards) c where c->>'rarity'='mythical';
      v_relics:='[]'::jsonb; v_curses:='[]'::jsonb;
      if v_is_boss then
        if v_preview is not null then v_curses:=v_preview->'cursed_relics';
        else
          select coalesce(jsonb_agg(to_jsonb(relic)),'[]'::jsonb) into v_curses from (
            select id,name,description from public.bf_complex_roguelite_relics where cursed
            order by random() limit greatest(1,least(50,2*(v_run.level/10)))
          ) relic;
        end if;
      else
        select coalesce(jsonb_agg(to_jsonb(relic)),'[]'::jsonb) into v_relics from (
          select id,name,description from public.bf_complex_roguelite_relics
          where not cursed and id=any(array['tidal_crown','skyfeather','earthen_core','elemental_fusion',
            'last_word','lane_specialist','strategic_retreat','quick_deployment','formation_tactics',
            'reserve_forces','lane_breaker','second_placement','ability_amplifier','echo_chamber',
            'wild_instinct','toxic_catalyst','guardians_oath','evolutionary_memory','chain_reaction',
            'second_chance','resilience_charm','final_stand','iron_resolve','steamcore_heart'])
          order by random() limit least(50,v_run.level/50+case when v_tier=5 then 1 else 0 end)
        ) relic;
      end if;
      v_choices:=v_choices||jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'name',v_name,'avatar_path',v_avatar,'avatar_index',v_avatar_index,
        'archetype',v_boss.archetype,'difficulty',case v_tier when 1 then 'Gentle' when 2 then 'Standard'
          when 3 then 'Challenging' when 4 then 'Hard' else 'Elite' end,
        'boss',v_is_boss,'optional',v_optional,'rp_boost',v_boost,
        'relics',v_relics,'cursed_relics',v_curses,'pack_reward',v_pack,'event',v_event,
        'fusion_count',v_fusion_count,'mythic_count',v_my_count,
        'power_bonus',case when v_is_boss then 5+floor(random()*6)::integer else v_tier end,
        'opponent_deck',v_cards
      ));
    end loop;
    insert into public.bf_roguelite_encounter_sets(run_id,level,choices)
      values(v_run.id,v_run.level,v_choices) returning * into v_set;
  end if;
  return jsonb_build_object('run_id',v_run.id,'level',v_run.level,'choices',
    (select jsonb_agg(choice-'opponent_deck' order by ordinal)
      from jsonb_array_elements(v_set.choices) with ordinality c(choice,ordinal)));
end $$;

create function public.bf_roguelite_choose_encounter(p_request uuid,p_choice uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.bf_complex_roguelite_runs; v_set public.bf_roguelite_encounter_sets;
  v_choice jsonb; v_battle uuid; v_response jsonb;
begin
  if auth.uid() is null or p_request is null or p_choice is null then raise exception 'Choose a valid opponent.'; end if;
  select response into v_response from public.bf_complex_roguelite_requests
    where user_id=auth.uid() and request_id=p_request;
  if v_response is not null then
    if not exists(select 1 from public.bf_complex_roguelite_battles where id=(v_response#>>'{battle,id}')::uuid
      and opponent_deck#>>'{encounter,id}'=p_choice::text) then raise exception 'This request belongs to a different encounter.'; end if;
    return v_response;
  end if;
  select * into v_run from public.bf_complex_roguelite_runs
    where user_id=auth.uid() and status='active' order by created_at desc limit 1 for update;
  if not found then raise exception 'There is no active run.'; end if;
  select * into v_set from public.bf_roguelite_encounter_sets where run_id=v_run.id and level=v_run.level for update;
  if not found then raise exception 'Prepare your opponent choices first.'; end if;
  if v_set.selected_id is not null then
    if v_set.selected_id<>p_choice then raise exception 'An opponent has already been chosen. Continue that battle.'; end if;
    return public.bf_roguelite_prepare_battle(p_request);
  end if;
  if exists(select 1 from public.bf_complex_roguelite_battles where run_id=v_run.id
    and status in ('prepared','playing')) then raise exception 'Continue the current battle before choosing again.'; end if;
  select choice into v_choice from jsonb_array_elements(v_set.choices) choice where choice->>'id'=p_choice::text;
  if v_choice is null then raise exception 'That opponent is not available on this floor.'; end if;
  if v_run.deck_rules_version>=1 then perform public.bf_roguelite_validate_copy_deck(v_run.id,v_run.deck_copy_ids); end if;
  update public.bf_complex_roguelite_runs set event=null where id=v_run.id;
  insert into public.bf_complex_roguelite_battles(run_id,level,boss,optional_boss,opponent_name,opponent_deck)
  values(v_run.id,v_run.level,(v_choice->>'boss')::boolean,false,v_choice->>'name',
    jsonb_build_object('cards',v_choice->'opponent_deck',
      'boss_power_bonus',case when (v_choice->>'boss')::boolean then (v_choice->>'power_bonus')::integer else 0 end,
      'power_ceiling',case when (v_choice->>'boss')::boolean then 0 else (v_choice->>'power_bonus')::integer end,
      'boss_archetype',v_choice->>'archetype','cursed_relics',v_choice->'cursed_relics',
      'bot_relics',v_choice->'relics','encounter',v_choice-'opponent_deck'))
  returning id into v_battle;
  -- A selected optional Boss advances this floor once, just like a regular encounter.
  -- optional_boss remains false here: the legacy flag means an extra event battle.
  update public.bf_roguelite_encounter_sets set selected_id=p_choice,battle_id=v_battle
    where run_id=v_run.id and level=v_run.level;
  return public.bf_roguelite_prepare_battle(p_request);
end $$;

-- A guaranteed pack is granted transactionally with the settled battle receipt.
create function public.bf_roguelite_encounter_pack(p_run uuid,p_pack jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_run public.bf_complex_roguelite_runs; v_cards jsonb:='[]'::jsonb; v_card public.cards;
  v_id uuid; v_catalog uuid; v_rarity text; v_element text; v_ability text; v_i integer; v_roll double precision;
begin
  select * into v_run from public.bf_complex_roguelite_runs where id=p_run for update;
  if not found or p_pack is null then return null; end if;
  v_element:=case p_pack->>'id' when 'air_pack' then 'Air' when 'earth_pack' then 'Earth' when 'water_pack' then 'Water' end;
  v_ability:=p_pack->>'ability_id';
  for v_i in 1..3 loop
    v_roll:=random();
    v_rarity:=case when v_i=1 and p_pack->>'id'='mythic_pack' then 'mythical'
      when v_roll<0.05 then 'mythical' when v_roll<0.15 then 'legendary' end;
    if p_pack->>'id'='fusion_pack' then
      v_id:=public.bf_roguelite_grant_shared_fusion(v_run.user_id,v_rarity);
      if v_id is null then v_id:=public.bf_roguelite_grant_shared_fusion(v_run.user_id,null); end if;
    else
      select a.id into v_catalog from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
        and public.bf_roguelite_card_has_art(a.id)
        and (v_element is null or a.element=v_element) and (v_ability is null or catalog.complex_ability_id=v_ability)
        and (v_rarity is null or a.rarity=v_rarity) order by random() limit 1;
      if v_catalog is null and not(v_i=1 and p_pack->>'id'='mythic_pack') then
        select a.id into v_catalog from public.bf_active_animal_catalog a
        join public.bf_animal_catalog catalog on catalog.id=a.id
        left join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where catalog.complex_ability_id is not null and not coalesce(sd.exclusive,false)
          and public.bf_roguelite_card_has_art(a.id)
          and (v_element is null or a.element=v_element) and (v_ability is null or catalog.complex_ability_id=v_ability)
        order by random() limit 1;
      end if;
      if v_catalog is not null then v_id:=public.bf_roguelite_grant_card(v_run.user_id,v_catalog); else v_id:=null; end if;
    end if;
    if v_id is null then raise exception 'The guaranteed pack could not be delivered. Your victory is safe; retry the reward summary.'; end if;
    update public.bf_complex_roguelite_runs set obtained_card_ids=array_append(obtained_card_ids,v_id) where id=p_run;
    select * into v_card from public.cards where id=v_id;
    v_cards:=v_cards||jsonb_build_array(public.bf_roguelite_card_json(v_card,'{}'::jsonb,1));
  end loop;
  return jsonb_build_object('name',p_pack->>'name','visual_id',p_pack->>'visual_id','cards',v_cards);
end $$;

-- Keep the old battle engine, retry rules, and reward ledger; extend their stable boundaries.
do $migration$
declare v_def text; v_old text; v_new text;
begin
  v_def:=pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure);
  v_old:='''opponent_avatar_path'',v_avatar_path,';
  if strpos(v_def,v_old)=0 then raise exception 'Battle avatar adapter changed.'; end if;
  v_new:='''opponent_avatar_path'',coalesce(b.opponent_deck#>>''{encounter,avatar_path}'',v_avatar_path),';
  execute replace(v_def,v_old,v_new);

  -- Internal settlement may run in a worker without JWT identity. This helper is
  -- never callable by players; authenticated calls must still match their owner.
  v_def:=pg_get_functiondef('public.bf_roguelite_grant_shared_fusion(uuid,text)'::regprocedure);
  v_old:='if p_user is distinct from auth.uid() then';
  if strpos(v_def,v_old)=0 then raise exception 'Fusion grant ownership adapter changed.'; end if;
  execute replace(v_def,v_old,'if auth.uid() is not null and p_user is distinct from auth.uid() then');

  v_def:=pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure);
  v_old:='enemy_deck:=jsonb_build_object(''cards'',enemy_deck,';
  if strpos(v_def,v_old)=0 then raise exception 'Boss deck preparation changed.'; end if;
  v_new:='if is_boss and random()<0.65 then enemy_deck:=public.bf_roguelite_encounter_fusions(enemy_deck,r.level,'
    ||'1+floor(random()*(case when r.level<=40 then 2 else 6 end))::integer); end if;'
    ||chr(10)||v_old;
  v_def:=replace(v_def,v_old,v_new);
  v_def:=replace(v_def,'''optional'',battle.optional_boss',
    '''optional'',coalesce((battle.opponent_deck#>>''{encounter,optional}'')::boolean,battle.optional_boss)');
  v_old:='match_data:=public.bf_complex_match_create_bot(uid,deck_id);';
  if strpos(v_def,v_old)=0 then raise exception 'Prepared battle creation adapter changed.'; end if;
  execute replace(v_def,v_old,'update public.bf_complex_roguelite_battles set player_deck_id=deck_id where id=battle.id;'
    ||chr(10)||v_old);

  -- Resuming a selected optional Boss must show that same Boss, rather than
  -- ask the legacy preview to invent a different event Boss on this floor.
  v_def:=pg_get_functiondef('public.bf_roguelite_boss_preview(uuid,integer,boolean)'::regprocedure);
  v_old:='v_relics jsonb;';
  if strpos(v_def,v_old)=0 then raise exception 'Boss preview declaration changed.'; end if;
  v_def:=replace(v_def,v_old,v_old||chr(10)||'v_encounter jsonb;');
  v_old:='if p_optional then';
  if strpos(v_def,v_old)=0 then raise exception 'Boss preview selection gate changed.'; end if;
  execute replace(v_def,v_old,
    'select b.opponent_deck->''encounter'' into v_encounter from public.bf_complex_roguelite_battles b '
    ||'where b.run_id=p_run and b.level=p_level and b.boss and b.status in (''prepared'',''playing'') '
    ||'order by b.created_at desc limit 1;'
    ||chr(10)||'if v_encounter is not null then return jsonb_build_object('
    ||'''run_id'',p_run,''level'',p_level,''optional'',p_optional,''boss_number'',(v_encounter->>''avatar_index'')::integer,'
    ||'''name'',v_encounter->>''name'',''archetype'',v_encounter->>''archetype'','
    ||'''personality'',''Chosen encounter'',''avatar_path'',v_encounter->>''avatar_path'','
    ||'''cursed_relics'',v_encounter->''cursed_relics''); end if;'
    ||chr(10)||v_old);

  -- Rogue opponents already have a complete, illustrated server-owned deck.
  -- The standard bot preflight must not require another legal deck assembled
  -- from a new player's personal collection.
  v_def:=pg_get_functiondef('public.bf_complex_match_create_bot(uuid,uuid)'::regprocedure);
  v_old:='perform public.bf_complex_match_bot_cards(p_user, gen_random_uuid());';
  if strpos(v_def,v_old)=0 then raise exception 'Bot collection preflight adapter changed.'; end if;
  execute replace(v_def,v_old,'if not exists(select 1 from public.bf_complex_roguelite_battles b '
    ||'join public.bf_complex_roguelite_runs r on r.id=b.run_id '
    ||'where r.user_id=p_user and r.status=''active'' and b.player_deck_id=p_deck '
    ||'and b.status=''prepared'' and b.match_id is null and jsonb_array_length(b.opponent_deck->''cards'')=16) then '
    ||v_old||' end if;');

  v_def:=pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure);
  v_old:='reward_text:=selected.description;';
  if strpos(v_def,v_old)=0 then raise exception 'Event selection adapter changed.'; end if;
  v_new:='if b.status=''complete'' and b.opponent_deck#>>''{encounter,event,id}'' is not null then '
    ||'select * into selected from public.bf_complex_roguelite_event_weights where event_id=b.opponent_deck#>>''{encounter,event,id}''; '
    ||'if not found then raise exception ''The selected post-battle event is unavailable.''; end if; end if; '
    ||chr(10)||v_old;
  execute replace(v_def,v_old,v_new);

  v_def:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  v_old:='v_veteran_card_reward jsonb; v_relic_reward jsonb;';
  if strpos(v_def,v_old)=0 then raise exception 'Settlement declaration adapter changed.'; end if;
  v_def:=replace(v_def,v_old,v_old||chr(10)||'v_encounter jsonb; v_pack jsonb; v_encounter_rp integer:=0;');
  v_old:='if not b.optional_boss then';
  if strpos(v_def,v_old)=0 then raise exception 'Settlement event adapter changed.'; end if;
  v_new:='v_encounter:=b.opponent_deck->''encounter'';'
    ||chr(10)||'if won and v_encounter is not null then'
    ||chr(10)||'v_encounter_rp:=greatest(5,least(25,coalesce((v_encounter->>''rp_boost'')::integer,5)));'
    ||chr(10)||'perform public.bf_roguelite_award_points(r.id,v_encounter_rp,''encounter:''||p_match::text);'
    ||chr(10)||'if nullif(v_encounter->''pack_reward'',''null''::jsonb) is not null then'
    ||chr(10)||'v_pack:=public.bf_roguelite_encounter_pack(r.id,v_encounter->''pack_reward'');'
    ||chr(10)||'update public.bf_complex_roguelite_battles set encounter_reward=v_pack,event_rolled_at=clock_timestamp(),event_id=null,event_payload=null where id=b.id;'
    ||chr(10)||'update public.bf_complex_roguelite_runs set event=null where id=r.id;'
    ||chr(10)||'else event_result:=public.bf_roguelite_roll_event(r.id,b.id); end if;'
    ||chr(10)||'elsif not b.optional_boss then';
  v_def:=replace(v_def,v_old,v_new);
  v_old:='''scavengers-coin:''||p_match::text';
  if strpos(v_def,v_old)=0 then raise exception 'Settlement RP ledger adapter changed.'; end if;
  v_def:=replace(v_def,v_old,v_old||','||chr(10)||'''encounter:''||p_match::text');
  v_old:='''relic_reward'',v_relic_reward,';
  if strpos(v_def,v_old)=0 then raise exception 'Settlement reward receipt adapter changed.'; end if;
  v_def:=replace(v_def,v_old,v_old||chr(10)||'''encounter_rp'',v_encounter_rp,''pack_reward'',v_pack,');
  -- Some installations also retain the older random Boss-pack award. Selected
  -- encounters replace it, not add another pack or overwrite the chosen receipt.
  v_def:=replace(v_def,'v_boss_pack_reward:=public.bf_roguelite_award_boss_pack(r.id);',
    'if b.opponent_deck->''encounter'' is null then v_boss_pack_reward:=public.bf_roguelite_award_boss_pack(r.id); end if;');
  v_def:=replace(v_def,'''pack_reward'',v_boss_pack_reward',
    '''pack_reward'',coalesce(v_pack,v_boss_pack_reward)');
  execute v_def;

  v_def:=pg_get_functiondef('public.bf_roguelite_battle_rp_summary(uuid,uuid)'::regprocedure);
  v_old:='''event:''||m.roguelite_battle_id::text,';
  if strpos(v_def,v_old)=0 then raise exception 'RP summary event adapter changed.'; end if;
  v_def:=replace(v_def,v_old,v_old||chr(10)||'''encounter:''||p_match::text,');
  v_old:='''card_reward'',b.win_card_reward,';
  if strpos(v_def,v_old)=0 then raise exception 'RP summary receipt adapter changed.'; end if;
  execute replace(v_def,v_old,'''pack_reward'',b.encounter_reward,'||chr(10)||v_old);
end $migration$;

-- Include shared Fusion artwork in the existing, authenticated bot appearance adapter.
alter function public.bf_complex_match_roguelite_bot_appearances(uuid,uuid,uuid[])
  rename to bf_complex_match_roguelite_bot_appearances_before_encounters;
revoke all on function public.bf_complex_match_roguelite_bot_appearances_before_encounters(uuid,uuid,uuid[])
  from public,anon,authenticated;
create function public.bf_complex_match_roguelite_bot_appearances(p_user uuid,p_match uuid,p_card_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_base jsonb; v_fusions jsonb; v_match public.bf_complex_matches;
begin
  v_base:=public.bf_complex_match_roguelite_bot_appearances_before_encounters(p_user,p_match,p_card_ids);
  select * into v_match from public.bf_complex_matches
    where id=p_match and host_user_id=p_user and guest_is_bot and roguelite_run_id is not null;
  if not found then return v_base; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'card_id',d.id,'owner_id',p_user,'name',coalesce(sd.name,d.name),'category','Fusion',
    'rarity',coalesce(sd.rarity,d.rarity),'element',coalesce(sd.fusion_elements->>'element',sd.element,d.element),
    'secondary_element',coalesce(sd.fusion_elements->>'secondary_element',d.secondary_element),
    'tertiary_element',coalesce(sd.fusion_elements->>'tertiary_element',d.tertiary_element),
    'power',coalesce(sd.power,d.power),'crop_x',50,'crop_y',50,'crop_zoom',1,
    'is_golden',false,'is_monochrome',false,'species',d.species,'art_seed',d.art_seed,
    'cosmetics','{}'::jsonb,'art_path','shared:'||sd.image_path,'fallback_art_path',null
  )),'[]'::jsonb) into v_fusions
  from public.bf_discoveries d join public.bf_shared_defaults sd on sd.identity=d.identity
  join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
  where d.id=any(p_card_ids) and d.kind='fusion'
    and exists(select 1 from jsonb_array_elements(v_match.state->'players') player
      cross join lateral jsonb_array_elements(player->'deck') card
      where player->>'userId'='00000000-0000-4000-8000-000000000001'
        and card->>'cardId'=d.id::text);
  return v_base||v_fusions;
end $$;
revoke all on function public.bf_roguelite_encounter_fusions(jsonb,integer,integer),
  public.bf_roguelite_encounter_pack(uuid,jsonb),
  public.bf_roguelite_encounters(),public.bf_roguelite_choose_encounter(uuid,uuid),
  public.bf_complex_match_roguelite_bot_appearances(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.bf_roguelite_encounters(),public.bf_roguelite_choose_encounter(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
