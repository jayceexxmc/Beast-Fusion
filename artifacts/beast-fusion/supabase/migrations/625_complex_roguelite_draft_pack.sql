begin;

create or replace function public.bf_roguelite_card_json(
  p_card public.cards,
  p_modifier jsonb,
  p_run_copies integer default 1
) returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'id',p_card.id,
    'name',p_card.name,
    'rarity',coalesce(p_modifier->>'rarity',p_card.rarity),
    'power',p_card.power+coalesce((p_modifier->>'power')::integer,0),
    'elements',to_jsonb(array_remove(array[p_card.element,p_card.secondary_element,p_card.tertiary_element],null)
      || array(select jsonb_array_elements_text(coalesce(p_modifier->'elements','[]'::jsonb)))),
    'secondary_element',p_card.secondary_element,
    'tertiary_element',p_card.tertiary_element,
    'category',p_card.category,
    'copies',p_card.copies,
    'crop_x',p_card.crop_x,
    'crop_y',p_card.crop_y,
    'description',p_card.description,
    'recipe',p_card.recipe,
    'created_at',p_card.created_at,
    'species',p_card.species,
    'art_seed',p_card.art_seed,
    'complex_ability_id',coalesce(p_modifier->>'ability_id',
      (select catalog.complex_ability_id from public.bf_animal_catalog catalog where catalog.id=p_card.source_catalog_id)),
    'image_path',coalesce(p_card.shared_image_path,p_card.image_path),
    'run_copies',p_run_copies,
    'run_modifier',p_modifier
  )
$function$;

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
  draft_pack jsonb:='[]'::jsonb;
  pool_count integer;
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
    where catalog.complex_ability_id is not null
      and not coalesce((
        select d.exclusive
        from public.bf_shared_defaults d
        where d.identity='animal:'||a.id::text
      ),false);
  if pool_count<16 then
    raise exception 'At least 16 eligible animal cards are needed to draft a run.';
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
  insert into public.bf_complex_roguelite_runs(user_id,status,level,streak,rogue_points,bonus_lives)
    values(uid,'active',1,0,0,0) returning * into new_run;

  for selected in
    select pick.id,pick.name,pick.element,pick.power,pick.rarity,pick.species,pick.art_seed,
      pick.complex_ability_id,pick.image_path
    from generate_series(1,16) as draws(draw_number)
    cross join lateral (
      select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,
        catalog.complex_ability_id,s.image_path
      from public.bf_active_animal_catalog a
      join public.bf_animal_catalog catalog on catalog.id=a.id
      left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
      where catalog.complex_ability_id is not null and not coalesce(s.exclusive,false)
      order by md5(draws.draw_number::text||':'||a.id::text||':'||gen_random_uuid()::text)
      limit 1
    ) pick
  loop
    select c.id into card_id
      from public.cards c
      where c.owner_id=uid and c.source_catalog_id=selected.id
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
      update public.cards set copies=least(copies+1,99) where id=card_id;
    end if;

    select c.* into owned_card from public.cards c where c.id=card_id;
    ids:=array_append(ids,card_id);
    draft_pack:=draft_pack||jsonb_build_array(public.bf_roguelite_card_json(owned_card,'{}'::jsonb,1));
    card_id:=null;
  end loop;

  update public.bf_complex_roguelite_runs
    set deck_card_ids=ids,obtained_card_ids=ids,updated_at=clock_timestamp()
    where id=new_run.id returning * into new_run;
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

commit;
