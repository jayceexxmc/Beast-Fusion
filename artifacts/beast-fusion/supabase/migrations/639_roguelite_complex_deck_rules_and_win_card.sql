begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

alter table public.bf_complex_roguelite_runs
  add column if not exists deck_rules_version smallint not null default 0;

alter table public.bf_complex_roguelite_battles
  add column if not exists win_card_roll integer,
  add column if not exists win_card_reward jsonb;

create or replace function public.bf_roguelite_validate_deck(
  p_run uuid,
  p_deck_ids uuid[]
) returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_run public.bf_complex_roguelite_runs;
  v_card record;
  v_ability public.bf_complex_ability_catalog;
  v_rarity_counts jsonb:='{}'::jsonb;
  v_ability_counts jsonb:='{}'::jsonb;
  v_triple_counts jsonb:='{}'::jsonb;
  v_rarity_limit integer;
  v_count integer;
  v_bonus_tiers integer;
  v_golden_count integer:=0;
  v_monochrome_count integer:=0;
begin
  select * into v_run
  from public.bf_complex_roguelite_runs
  where id=p_run and user_id=auth.uid();
  if not found then
    select * into v_run from public.bf_complex_roguelite_runs where id=p_run;
  end if;
  if not found then raise exception 'The Roguelite run was not found.'; end if;

  if coalesce(cardinality(p_deck_ids),0)<>16 then
    raise exception 'Choose exactly 16 cards for this run deck.';
  end if;
  if (select count(distinct card_id) from unnest(p_deck_ids) selected(card_id))<>16 then
    raise exception 'A Complex Mode deck cannot contain duplicate cards.';
  end if;
  if exists(
    select 1 from unnest(p_deck_ids) selected(card_id)
    where not selected.card_id=any(coalesce(v_run.obtained_card_ids,'{}'::uuid[]))
  ) then
    raise exception 'Run decks can only use cards collected during this run.';
  end if;
  if exists(
    select 1 from unnest(p_deck_ids) selected(card_id)
    left join public.cards c on c.id=selected.card_id and c.owner_id=v_run.user_id
    where c.id is null
  ) then
    raise exception 'One or more run cards are no longer available in your collection.';
  end if;

  v_rarity_limit:=case
    when v_run.battles_won<10 then 5
    when v_run.battles_won<20 then 4
    else 3
  end;

  for v_card in
    select c.id,c.name,c.category,c.rarity,c.is_golden,c.is_monochrome,
      coalesce(
        nullif(v_run.card_modifiers->(c.id::text)->>'rarity',''),
        c.rarity
      ) as effective_rarity,
      coalesce(
        nullif(v_run.card_modifiers->(c.id::text)->>'ability_id',''),
        c.complex_ability_id,
        animal.complex_ability_id,
        fakimal.complex_ability_id
      ) as effective_ability,
      array(
        select distinct element
        from unnest(
          array_remove(array[c.element,c.secondary_element,c.tertiary_element],null)
          || array(
            select jsonb_array_elements_text(
              coalesce(v_run.card_modifiers->(c.id::text)->'elements','[]'::jsonb)
            )
          )
        ) element
        where element is not null
        order by element
      ) as effective_elements
    from unnest(p_deck_ids) selected(card_id)
    join public.cards c on c.id=selected.card_id and c.owner_id=v_run.user_id
    left join public.bf_animal_catalog animal on animal.id=c.source_catalog_id
    left join public.bf_fakimal_catalog fakimal on fakimal.id=c.fakimal_catalog_id
  loop
    if v_card.category not in ('Animal','Fusion','Fakimal') then
      raise exception '% is not an eligible Complex Mode card.',v_card.name;
    end if;
    if v_card.effective_rarity is null or (
      v_card.effective_rarity not in ('common','uncommon','rare','epic','legendary','mythical')
      and not (v_card.category='Fakimal' and v_card.effective_rarity='one_of_one')) then
      raise exception '% has a rarity that Complex Mode does not support.',v_card.name;
    end if;
    if cardinality(v_card.effective_elements)<1 or cardinality(v_card.effective_elements)>3
      or exists(select 1 from unnest(v_card.effective_elements) element where element not in ('Air','Water','Earth')) then
      raise exception '% must have one to three valid elements.',v_card.name;
    end if;
    if v_card.effective_ability is null then
      raise exception '% has no Complex Mode ability.',v_card.name;
    end if;
    select * into v_ability
    from public.bf_complex_ability_catalog
    where id=v_card.effective_ability;
    if not found then raise exception '% has an unavailable Complex Mode ability.',v_card.name; end if;
    if v_ability.fakimal_only and v_card.category<>'Fakimal' then
      raise exception '% is reserved for Fakimals.',v_ability.name;
    end if;
    v_count:=coalesce((v_ability_counts->>v_card.effective_ability)::integer,0)+1;
    v_ability_counts:=jsonb_set(v_ability_counts,array[v_card.effective_ability],to_jsonb(v_count),true);

    if v_card.effective_rarity in ('common','uncommon','rare','epic','legendary','mythical') then
      v_count:=coalesce((v_rarity_counts->>v_card.effective_rarity)::integer,0)+1;
      v_rarity_counts:=jsonb_set(v_rarity_counts,array[v_card.effective_rarity],to_jsonb(v_count),true);
    end if;
    if v_card.effective_rarity='mythical' then
      if coalesce((v_rarity_counts->>'mythical')::integer,0)>2 then
        raise exception 'A Complex Mode deck may contain at most 2 Mythical cards.';
      end if;
    end if;

    if v_card.is_golden and v_card.is_monochrome then
      raise exception '% cannot be both Golden and Monochrome.',v_card.name;
    end if;
    if v_card.is_golden then v_golden_count:=v_golden_count+1; end if;
    if v_card.is_monochrome then v_monochrome_count:=v_monochrome_count+1; end if;

    if v_card.category='Fusion' and cardinality(v_card.effective_elements)=3
      and v_card.effective_rarity<>'one_of_one' then
      v_count:=coalesce((v_triple_counts->>v_card.effective_rarity)::integer,0)+1;
      if v_count>1 then
        raise exception 'Only one triple-element Fusion is allowed in the % rarity tier.',v_card.effective_rarity;
      end if;
      v_triple_counts:=jsonb_set(v_triple_counts,array[v_card.effective_rarity],to_jsonb(v_count),true);
    end if;
  end loop;

  if exists(
    select 1 from jsonb_each_text(v_rarity_counts) tier
    where tier.value::integer>v_rarity_limit+1
  ) then
    raise exception 'This run allows up to % cards in one rarity and % in every other rarity.',
      v_rarity_limit+1,v_rarity_limit;
  end if;
  select count(*) into v_bonus_tiers
  from jsonb_each_text(v_rarity_counts) tier
  where tier.value::integer>v_rarity_limit;
  if v_bonus_tiers>1 then
    raise exception 'Only one rarity may use the extra deck slot; this run allows % per rarity.',v_rarity_limit;
  end if;
  if v_golden_count>1 then raise exception 'A Complex Mode deck may contain at most one Golden card.'; end if;
  if v_monochrome_count>1 then raise exception 'A Complex Mode deck may contain at most one Monochrome card.'; end if;

  for v_card in
    select ability.name,ability.deck_limit,counts.value::integer as count
    from jsonb_each_text(v_ability_counts) counts
    join public.bf_complex_ability_catalog ability on ability.id=counts.key
    where ability.deck_limit is not null and counts.value::integer>ability.deck_limit
  loop
    raise exception '% is limited to % per deck.',v_card.name,v_card.deck_limit;
  end loop;
end
$function$;

revoke all on function public.bf_roguelite_validate_deck(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.bf_roguelite_validate_deck(uuid,uuid[]) to service_role;

create or replace function public.bf_roguelite_start(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  uid uuid:=auth.uid();
  prior jsonb;
  wallet public.bf_wallets;
  new_run public.bf_complex_roguelite_runs;
  owned_card public.cards;
  selected record;
  card_id uuid;
  ids uuid[]:='{}';
  catalog_ids uuid[]:='{}';
  draft_pack jsonb:='[]'::jsonb;
  pool_count integer;
  rarity_counts jsonb;
  ability_counts jsonb;
  attempt integer;
  draw_number integer;
begin
  if uid is null then raise exception 'Sign in to begin a run.'; end if;
  if p_request is null then raise exception 'Start request is invalid.'; end if;
  select response into prior
    from public.bf_complex_roguelite_requests
    where user_id=uid and request_id=p_request;
  if prior is not null then return prior; end if;

  perform pg_advisory_xact_lock(hashtextextended('roguelite:'||uid::text,0));
  select public.bf_roguelite_run_json(id) into prior
    from public.bf_complex_roguelite_runs
    where user_id=uid and status in ('active','awaiting_life')
    order by created_at desc limit 1;
  if prior is not null then
    return jsonb_build_object('run',prior,'leaderboard',public.bf_roguelite_state()->'leaderboard');
  end if;

  select count(*) into pool_count
  from public.bf_active_animal_catalog a
  join public.bf_animal_catalog catalog on catalog.id=a.id
  join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
  where catalog.complex_ability_id is not null
    and not ability.fakimal_only
    and a.rarity in ('common','uncommon','rare','epic','legendary','mythical')
    and public.bf_roguelite_card_has_art(a.id)
    and not coalesce((
      select d.exclusive from public.bf_shared_defaults d
      where d.identity='animal:'||a.id::text
    ),false);
  if pool_count<16 then
    raise exception 'At least 16 eligible animal cards with published artwork are needed to draft a run.';
  end if;

  insert into public.bf_wallets(user_id) values(uid) on conflict do nothing;
  select * into wallet from public.bf_wallets where user_id=uid for update;
  if wallet.balance<2000 then raise exception 'A run costs 2,000 coins. Your balance is too low.'; end if;

  update public.bf_wallets
    set balance=balance-2000,updated_at=clock_timestamp()
    where user_id=uid;
  insert into public.bf_coin_events(user_id,event_key,kind,amount,details)
    values(uid,'roguelite-entry:'||p_request::text,'complex_roguelite',-2000,
      jsonb_build_object('source','complex_roguelite_entry','request_id',p_request));
  insert into public.bf_complex_roguelite_runs(
    user_id,status,level,streak,rogue_points,bonus_lives,deck_rules_version
  ) values(uid,'active',1,0,0,0,1) returning * into new_run;

  for attempt in 1..100 loop
    catalog_ids:='{}';
    rarity_counts:='{}'::jsonb;
    ability_counts:='{}'::jsonb;
    for draw_number in 1..16 loop
      select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,
        catalog.complex_ability_id,ability.deck_limit
      into selected
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
      where catalog.complex_ability_id is not null
        and not ability.fakimal_only
        and a.rarity in ('common','uncommon','rare','epic','legendary','mythical')
        and public.bf_roguelite_card_has_art(a.id)
        and not a.id=any(catalog_ids)
        and coalesce((rarity_counts->>a.rarity)::integer,0)<5
        and (a.rarity<>'mythical' or coalesce((rarity_counts->>'mythical')::integer,0)<2)
        and (ability.deck_limit is null
          or coalesce((ability_counts->>catalog.complex_ability_id)::integer,0)<ability.deck_limit)
        and not coalesce((
          select d.exclusive from public.bf_shared_defaults d
          where d.identity='animal:'||a.id::text
        ),false)
      order by gen_random_uuid()
      limit 1;
      if not found then exit; end if;
      catalog_ids:=array_append(catalog_ids,selected.id);
      rarity_counts:=jsonb_set(
        rarity_counts,array[selected.rarity],
        to_jsonb(coalesce((rarity_counts->>selected.rarity)::integer,0)+1),true
      );
      ability_counts:=jsonb_set(
        ability_counts,array[selected.complex_ability_id],
        to_jsonb(coalesce((ability_counts->>selected.complex_ability_id)::integer,0)+1),true
      );
    end loop;
    if cardinality(catalog_ids)=16 then exit; end if;
  end loop;
  if cardinality(catalog_ids)<>16 then
    raise exception 'A legal 16-card starting Draft Pack is not available right now. Your entry coins were not charged.';
  end if;

  for selected in
    select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,
      catalog.complex_ability_id,s.image_path
    from unnest(catalog_ids) with ordinality chosen(id,position)
    join public.bf_active_animal_catalog a on a.id=chosen.id
    join public.bf_animal_catalog catalog on catalog.id=a.id
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    order by chosen.position
  loop
    select c.id into card_id
    from public.cards c
    where c.owner_id=uid and c.source_catalog_id=selected.id
      and not c.is_golden and not c.is_monochrome
    for update;
    if card_id is null then
      insert into public.cards(
        owner_id,name,element,power,category,rarity,source_catalog_id,species,art_seed,description,shared_image_path
      )
      values(
        uid,left(selected.name,40),selected.element,selected.power,'Animal',selected.rarity,
        selected.id,selected.species,selected.art_seed,'',selected.image_path
      )
      returning id into card_id;
    else
      update public.cards
      set copies=least(copies+1,99),shared_image_path=selected.image_path
      where id=card_id;
    end if;
    select c.* into owned_card from public.cards c where c.id=card_id;
    ids:=array_append(ids,card_id);
    draft_pack:=draft_pack||jsonb_build_array(public.bf_roguelite_card_json(owned_card,'{}'::jsonb,1));
    card_id:=null;
  end loop;

  update public.bf_complex_roguelite_runs
  set deck_card_ids=ids,obtained_card_ids=ids,updated_at=clock_timestamp()
  where id=new_run.id returning * into new_run;
  perform public.bf_roguelite_validate_deck(new_run.id,ids);
  update public.bf_complex_roguelite_runs
  set shop=public.bf_roguelite_refresh_shop(new_run.id),updated_at=clock_timestamp()
  where id=new_run.id;

  select jsonb_build_object(
    'run',public.bf_roguelite_run_json(new_run.id),
    'leaderboard',public.bf_roguelite_state()->'leaderboard',
    'draft_pack',draft_pack
  ) into prior;
  insert into public.bf_complex_roguelite_requests(user_id,request_id,response)
    values(uid,p_request,prior);
  return prior;
end
$function$;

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

  v_count:=(length(v_definition)-length(replace(v_definition,'unnest(deck_ids) selected(card_id)','')))/length('unnest(deck_ids) selected(card_id)');
  if v_count<>2 then raise exception 'Roguelite deck-save card aliases were not found exactly twice.'; end if;
  v_definition:=replace(v_definition,'unnest(deck_ids) selected(card_id)','unnest(deck_ids) deck_item(card_id)');
  v_count:=(length(v_definition)-length(replace(v_definition,'selected.card_id','')))/length('selected.card_id');
  if v_count<>4 then raise exception 'Roguelite deck-save card alias references were not found exactly four times.'; end if;
  v_definition:=replace(v_definition,'selected.card_id','deck_item.card_id');

  v_old:=$old$update public.bf_complex_roguelite_runs set deck_card_ids=deck_ids,updated_at=clock_timestamp() where id=r.id;$old$;
  v_new:=$new$perform public.bf_roguelite_validate_deck(r.id,deck_ids);
    update public.bf_complex_roguelite_runs set deck_card_ids=deck_ids,deck_rules_version=1,
      updated_at=clock_timestamp() where id=r.id;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite deck-save validation point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$update public.bf_complex_roguelite_runs set card_modifiers=jsonb_set(card_modifiers,
          array[card_uuid::text],coalesce(card_modifiers->card_uuid::text,'{}'::jsonb)||jsonb_build_object('ability_id',ability_name),true)
          where id=r.id;$old$;
  v_new:=$new$update public.bf_complex_roguelite_runs set card_modifiers=jsonb_set(card_modifiers,
          array[card_uuid::text],coalesce(card_modifiers->card_uuid::text,'{}'::jsonb)||jsonb_build_object('ability_id',ability_name),true)
          where id=r.id;
        if r.deck_rules_version>=1 then perform public.bf_roguelite_validate_deck(r.id,r.deck_card_ids); end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite Ability Crystal validation point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$update public.bf_complex_roguelite_runs set rogue_points=rogue_points-price,
      card_modifiers=jsonb_set(card_modifiers,array[card_uuid::text],modifier,true),updated_at=clock_timestamp() where id=r.id;$old$;
  v_new:=$new$update public.bf_complex_roguelite_runs set rogue_points=rogue_points-price,
      card_modifiers=jsonb_set(card_modifiers,array[card_uuid::text],modifier,true),updated_at=clock_timestamp() where id=r.id;
    if r.deck_rules_version>=1 then perform public.bf_roguelite_validate_deck(r.id,r.deck_card_ids); end if;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite card-upgrade validation point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$end if;
    elsif item->>'kind'='pack' then$old$;
  v_new:=$new$end if;
        if item_id='ability_crystal' and r.deck_rules_version>=1 then
          perform public.bf_roguelite_validate_deck(r.id,r.deck_card_ids);
        end if;
    elsif item->>'kind'='pack' then$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite Ability Crystal purchase validation point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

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
      where catalog.complex_ability_id is not null
        and public.bf_roguelite_card_has_art(a.id)
        and not coalesce((
          select d.exclusive from public.bf_shared_defaults d
          where d.identity='animal:'||a.id::text
        ),false)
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
        with eligible as (
          select a.id,a.rarity,
            row_number() over(partition by a.rarity order by gen_random_uuid()) as rarity_position
          from public.bf_active_animal_catalog a
          join public.bf_animal_catalog catalog on catalog.id=a.id
          join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
          where catalog.complex_ability_id is not null
            and not ability.fakimal_only
            and a.rarity in ('common','uncommon','rare','epic','legendary','mythical')
            and public.bf_roguelite_card_has_art(a.id)
            and not coalesce((
              select d.exclusive from public.bf_shared_defaults d
              where d.identity='animal:'||a.id::text
            ),false)
            and not exists(
              select 1 from unnest(r.obtained_card_ids) prior(card_id)
              join public.cards owned on owned.id=prior.card_id
              where owned.source_catalog_id=a.id
            )
        )
        select id from eligible
        where rarity_position<=5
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
        raise exception 'The 16-card Draft Pack could not be assembled. It needs no more than five cards of each rarity.';
      end if;
      update public.bf_complex_roguelite_runs set
        shop=(select jsonb_agg(case when value->>'id'=item_id
          then jsonb_set(value,'{purchased}','true'::jsonb) else value end)
          from jsonb_array_elements(shop) value),
        updated_at=clock_timestamp()
      where id=r.id;
$branch$;
  v_definition:=overlay(v_definition placing v_new from v_start for v_end_relative-1);
  execute v_definition;
end
$patch$;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_prepare_battle(uuid)'::regprocedure);
  v_old:=$old$insert into public.bf_complex_decks(owner_id,name,card_ids)$old$;
  v_new:=$new$if r.deck_rules_version>=1 then
     perform public.bf_roguelite_validate_deck(r.id,r.deck_card_ids);
   end if;
   insert into public.bf_complex_decks(owner_id,name,card_ids)$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite battle-start validation point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);
  execute v_definition;
end
$patch$;

do $patch$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure);
  v_old:=$old$bonus_rp integer:=0; item_uuid uuid; reward_name text; cosmetic_kind text; cosmetic_id text; auto_retry boolean:=false;$old$;
  v_new:=$new$bonus_rp integer:=0; item_uuid uuid; reward_name text; cosmetic_kind text; cosmetic_id text; auto_retry boolean:=false;
   v_win_card_roll integer; v_win_card_catalog_id uuid; v_win_card_id uuid; v_win_card_row public.cards; v_win_card_reward jsonb;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite victory reward variables were not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$if won then
    bonus_rp:=0;$old$;
  v_new:=$new$if won then
    v_win_card_roll:=floor(random()*100)::integer;
    if v_win_card_roll<10 then
      select a.id into v_win_card_catalog_id
       from public.bf_active_animal_catalog a
       join public.bf_animal_catalog catalog on catalog.id=a.id
       join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
       where not ability.fakimal_only
         and public.bf_roguelite_card_has_art(a.id)
         and not coalesce((
           select d.exclusive from public.bf_shared_defaults d
           where d.identity='animal:'||a.id::text
         ),false)
          and not exists(
            select 1 from unnest(r.obtained_card_ids) prior(card_id)
            join public.cards owned on owned.id=prior.card_id
            where owned.source_catalog_id=a.id
          )
       order by gen_random_uuid()
       limit 1;
      if v_win_card_catalog_id is not null then
        v_win_card_id:=public.bf_roguelite_grant_card(r.user_id,v_win_card_catalog_id);
        update public.bf_complex_roguelite_runs
        set obtained_card_ids=array_append(obtained_card_ids,v_win_card_id),updated_at=clock_timestamp()
        where id=r.id;
        select c.* into v_win_card_row from public.cards c where c.id=v_win_card_id;
        select to_jsonb(v_win_card_row)||jsonb_build_object(
          'name',a.name,'element',a.element,'power',a.power,'rarity',a.rarity,'species',a.species,
          'art_seed',a.art_seed,'category','Animal','complex_ability_id',catalog.complex_ability_id,
          'shared_image_path',sd.image_path,'image_path',coalesce(v_win_card_row.image_path,sd.image_path)
        ) into v_win_card_reward
        from public.bf_active_animal_catalog a
        join public.bf_animal_catalog catalog on catalog.id=a.id
        join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
        where a.id=v_win_card_catalog_id;
      end if;
    end if;
    bonus_rp:=0;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite win-reward insertion point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);

  v_old:=$old$update public.bf_complex_roguelite_battles set status='complete',settled_at=clock_timestamp() where id=b.id;$old$;
  v_new:=$new$update public.bf_complex_roguelite_battles
       set status='complete',settled_at=clock_timestamp(),
         win_card_roll=v_win_card_roll,win_card_reward=v_win_card_reward
       where id=b.id;$new$;
  v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'Roguelite battle reward persistence point was not found exactly once.'; end if;
  v_definition:=replace(v_definition,v_old,v_new);
  execute v_definition;
end
$patch$;

create or replace function public.bf_roguelite_battle_rp_summary(p_user uuid,p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  m public.bf_complex_matches;
  b public.bf_complex_roguelite_battles;
  turn_rows jsonb:='[]'::jsonb;
  cards_played integer:=0;
  lanes_won integer:=0;
  turn_rp integer:=0;
  margin_rp integer:=0;
  relic_rp integer:=0;
  event_rp integer:=0;
begin
  select * into m
  from public.bf_complex_matches
  where id=p_match and host_user_id=p_user and roguelite_run_id is not null;
  if not found then raise exception 'This is not your Roguelite match.'; end if;
  select * into b
  from public.bf_complex_roguelite_battles
  where id=m.roguelite_battle_id and run_id=m.roguelite_run_id and settled_at is not null;
  if m.status<>'complete' or not found then
    raise exception 'Roguelite battle rewards are not settled yet.';
  end if;

  with per_turn as (
    select tr.turn,tr.cards_played,tr.lanes_won,
      coalesce(e.amount,tr.cards_played+tr.lanes_won) as rp
    from public.bf_complex_roguelite_turn_rewards tr
    left join public.bf_complex_roguelite_rp_events e
      on e.run_id=tr.run_id and e.event_key='turn:'||p_match::text||':'||tr.turn::text
    where tr.match_id=p_match and tr.run_id=m.roguelite_run_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'turn',t.turn,
      'cards_played',t.cards_played,
      'lanes_won',t.lanes_won,
      'rp',t.rp,
      'bonus_rp',greatest(0,t.rp-t.cards_played-t.lanes_won)
    ) order by t.turn),'[]'::jsonb),
    coalesce(sum(t.cards_played),0)::integer,
    coalesce(sum(t.lanes_won),0)::integer,
    coalesce(sum(t.rp),0)::integer
  into turn_rows,cards_played,lanes_won,turn_rp
  from per_turn t;

  select coalesce(sum(amount),0)::integer into margin_rp
  from public.bf_complex_roguelite_rp_events
  where run_id=m.roguelite_run_id and event_key='margin:'||p_match::text;
  select coalesce(sum(amount),0)::integer into relic_rp
  from public.bf_complex_roguelite_rp_events
  where run_id=m.roguelite_run_id and event_key='relic-win:'||p_match::text;
  select coalesce(sum(amount),0)::integer into event_rp
  from public.bf_complex_roguelite_rp_events
  where run_id=m.roguelite_run_id
    and event_key in (
      'event:'||m.roguelite_battle_id::text,
      'event-fallback:'||m.roguelite_battle_id::text,
      'event-magnet:'||m.roguelite_battle_id::text,
      'lucky-clover:'||m.roguelite_battle_id::text
    );

  return jsonb_build_object(
    'match_id',p_match,
    'turns',turn_rows,
    'cards_played',cards_played,
    'lanes_won',lanes_won,
    'turn_rp',turn_rp,
    'turn_bonus_rp',greatest(0,turn_rp-cards_played-lanes_won),
    'margin_rp',margin_rp,
    'relic_rp',relic_rp,
    'event_rp',event_rp,
    'total_rp',turn_rp+margin_rp+relic_rp+event_rp,
    'card_reward',b.win_card_reward,
    'card_reward_roll',b.win_card_roll
  );
end
$function$;

revoke all on function public.bf_roguelite_battle_rp_summary(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bf_roguelite_battle_rp_summary(uuid,uuid) to service_role;

notify pgrst, 'reload schema';
commit;
