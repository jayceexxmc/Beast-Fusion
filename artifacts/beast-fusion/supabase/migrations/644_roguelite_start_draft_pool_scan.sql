begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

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
  rarity_counts jsonb:='{}'::jsonb;
  ability_counts jsonb:='{}'::jsonb;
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

  -- Resolve uploaded art once per pool scan instead of running the same
  -- correlated art lookup for every card on every draft draw.
  select count(*) into pool_count
  from public.bf_active_animal_catalog a
  join public.bf_animal_catalog catalog on catalog.id=a.id
  join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
  join public.bf_shared_defaults sd on sd.identity='animal:'||a.id::text
  join storage.objects art on art.bucket_id='catalog-art' and art.name=sd.image_path
  where catalog.complex_ability_id is not null
    and not ability.fakimal_only
    and a.rarity in ('common','uncommon','rare','epic','legendary','mythical')
    and nullif(btrim(sd.image_path),'') is not null
    and not coalesce(sd.exclusive,false);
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

  -- Shuffle the eligible catalog once, then skip candidates that would
  -- exceed the run's rarity, Mythical, or ability limits.
  for selected in
    select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,
      catalog.complex_ability_id,ability.deck_limit,s.image_path
    from public.bf_active_animal_catalog a
    join public.bf_animal_catalog catalog on catalog.id=a.id
    join public.bf_complex_ability_catalog ability on ability.id=catalog.complex_ability_id
    join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    join storage.objects art on art.bucket_id='catalog-art' and art.name=s.image_path
    where catalog.complex_ability_id is not null
      and not ability.fakimal_only
      and a.rarity in ('common','uncommon','rare','epic','legendary','mythical')
      and nullif(btrim(s.image_path),'') is not null
      and not coalesce(s.exclusive,false)
    order by gen_random_uuid()
  loop
    if coalesce((rarity_counts->>selected.rarity)::integer,0)>=5 then continue; end if;
    if selected.rarity='mythical'
      and coalesce((rarity_counts->>'mythical')::integer,0)>=2 then continue; end if;
    if selected.deck_limit is not null
      and coalesce((ability_counts->>selected.complex_ability_id)::integer,0)>=selected.deck_limit then continue; end if;

    catalog_ids:=array_append(catalog_ids,selected.id);
    rarity_counts:=jsonb_set(
      rarity_counts,array[selected.rarity],
      to_jsonb(coalesce((rarity_counts->>selected.rarity)::integer,0)+1),true
    );
    ability_counts:=jsonb_set(
      ability_counts,array[selected.complex_ability_id],
      to_jsonb(coalesce((ability_counts->>selected.complex_ability_id)::integer,0)+1),true
    );
    exit when cardinality(catalog_ids)=16;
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

notify pgrst, 'reload schema';
commit;
