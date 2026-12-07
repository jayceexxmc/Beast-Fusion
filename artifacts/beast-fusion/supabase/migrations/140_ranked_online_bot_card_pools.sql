begin;

-- Each online league gets a stable, distinct 40-card source pool. The bot
-- still snapshots only a legal 12-card deck into a match, so repeated matches
-- reuse a small set of public image URLs and browser caching can do its job.
do $$
begin
  if (
    select count(*)
    from public.bf_crate_animal_pool a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where coalesce(s.rarity,a.rarity)<>'mythical'
      and coalesce(s.retired,false)=false
      and nullif(trim(s.image_path),'') is not null
  ) < 174 then
    raise exception 'Ranked bot pools require at least 174 active non-Mythic animals with published shared art';
  end if;
end
$$;

create or replace function public.bf_arena_bot_league(p_room uuid)
returns text
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare wins integer;
begin
  select coalesce(max(player_wins.wins),0) into wins
  from (
    select s.user_id,count(w.match_id)::integer as wins
    from public.bf_seats s
    left join public.bf_ranked_wins w on w.user_id=s.user_id
    where s.room_id=p_room and not s.is_bot and s.user_id is not null
    group by s.user_id
  ) player_wins;

  return case
    when wins>=120 then 'Eternal'
    when wins>=90 then 'Master'
    when wins>=60 then 'Pro'
    when wins>=30 then 'Novice'
    else 'Rookie'
  end;
end
$$;
revoke all on function public.bf_arena_bot_league(uuid) from public,anon,authenticated;

-- Returns an ordered source pool, not a match deck. Lower leagues draw from
-- disjoint non-Mythic animal slices. Master and Eternal add one shared-art
-- Mythic and exactly 12 shared-art discovered fusions; they stay on the
-- existing public-catalog behavior until those prerequisites exist.
create or replace function public.bf_arena_bot_card_pool(p_league text)
returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
  league text:=btrim(coalesce(p_league,'Rookie'));
  card_pool jsonb;
  non_mythic_count integer;
  shared_fusion_count integer;
  shared_mythic_count integer;
begin
  if league not in ('Rookie','Novice','Pro','Master','Eternal') then
    raise exception 'Unknown Ranked league: %',league;
  end if;

  select count(*) into non_mythic_count
  from public.bf_crate_animal_pool a
  left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
  where coalesce(s.rarity,a.rarity)<>'mythical'
    and coalesce(s.retired,false)=false
    and nullif(trim(s.image_path),'') is not null;

  if non_mythic_count<174 then
    raise exception 'Ranked bot pools need 174 active non-Mythic animals with public art; found %',non_mythic_count;
  end if;

  if league in ('Master','Eternal') then
    select count(*) into shared_fusion_count
    from public.bf_discoveries f
    join public.bf_shared_defaults s on s.identity=f.identity
    where f.kind='fusion' and coalesce(s.retired,false)=false
      and nullif(trim(s.image_path),'') is not null;

    select count(*) into shared_mythic_count
    from public.bf_crate_animal_pool a
    left join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where coalesce(s.rarity,a.rarity)='mythical'
      and coalesce(s.retired,false)=false
      and nullif(trim(s.image_path),'') is not null;

    -- Do not fabricate or duplicate fusion cards. Keep online matches working
    -- through the legacy deck function until 12 distinct illustrated fusions
    -- and at least one illustrated Mythic are available.
    if shared_fusion_count<12 or shared_mythic_count<1 then
      return null;
    end if;
  end if;

  with non_mythic_animals as materialized (
    select a.id,a.name,a.element,a.power,a.rarity,a.species,a.art_seed,
      s.name as shared_name,s.element as shared_element,s.power as shared_power,
      s.rarity as shared_rarity,s.image_path,
      row_number() over(order by md5(a.id::text),a.id) as pool_order
    from public.bf_crate_animal_pool a
    join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where coalesce(s.rarity,a.rarity)<>'mythical'
      and coalesce(s.retired,false)=false
      and nullif(trim(s.image_path),'') is not null
  ),
  selected_non_mythic as (
    select
      case
        when league='Rookie' then pool_order
        when league='Novice' then pool_order-40
        when league='Pro' then pool_order-80
        when league='Master' then pool_order-120
        else pool_order-147
      end as pool_order,
      jsonb_build_object(
        'id',id,'source_catalog_id',id,'owner_id',null,
        'name',coalesce(shared_name,name),'element',coalesce(shared_element,element),
        'secondary_element',null,'tertiary_element',null,
        'power',coalesce(shared_power,power),'rarity',coalesce(shared_rarity,rarity),
        'category','Animal','species',species,'art_seed',art_seed,'copies',1,
        'crop_x',50,'crop_y',50,'image_path','shared:'||image_path,
        'shared_image_path',image_path,'cosmetics','{}'::jsonb
      ) as card
    from non_mythic_animals
    where
      (league='Rookie' and pool_order between 1 and 40)
      or (league='Novice' and pool_order between 41 and 80)
      or (league='Pro' and pool_order between 81 and 120)
      or (league='Master' and pool_order between 121 and 147)
      or (league='Eternal' and pool_order between 148 and 174)
  ),
  selected_mythic as (
    select
      28::bigint as pool_order,
      jsonb_build_object(
        'id',a.id,'source_catalog_id',a.id,'owner_id',null,
        'name',coalesce(s.name,a.name),'element',coalesce(s.element,a.element),
        'secondary_element',null,'tertiary_element',null,
        'power',coalesce(s.power,a.power),'rarity',coalesce(s.rarity,a.rarity),
        'category','Animal','species',a.species,'art_seed',a.art_seed,'copies',1,
        'crop_x',50,'crop_y',50,'image_path','shared:'||s.image_path,
        'shared_image_path',s.image_path,'cosmetics','{}'::jsonb
      ) as card
    from public.bf_crate_animal_pool a
    join public.bf_shared_defaults s on s.identity='animal:'||a.id::text
    where league in ('Master','Eternal')
      and coalesce(s.rarity,a.rarity)='mythical'
      and coalesce(s.retired,false)=false
      and nullif(trim(s.image_path),'') is not null
    order by md5(league||a.id::text),a.id
    limit 1
  ),
  selected_fusions as (
    select
      (28+row_number() over(order by md5(league||f.identity),f.identity))::bigint as pool_order,
      jsonb_build_object(
        'id',f.id,'owner_id',null,'discovery_identity',f.identity,
        'name',coalesce(s.name,f.name),'element',coalesce(s.element,f.element),
        'secondary_element',f.secondary_element,
        'tertiary_element',null,'power',coalesce(s.power,f.power),
        'rarity',coalesce(s.rarity,f.rarity),'category','Fusion','species',f.species,
        'art_seed',f.art_seed,'copies',1,'crop_x',50,'crop_y',50,
        'image_path','shared:'||s.image_path,'shared_image_path',s.image_path,
        'cosmetics','{}'::jsonb
      ) as card
    from public.bf_discoveries f
    join public.bf_shared_defaults s on s.identity=f.identity
    where league in ('Master','Eternal') and f.kind='fusion'
      and coalesce(s.retired,false)=false
      and nullif(trim(s.image_path),'') is not null
    order by md5(league||f.identity),f.identity
    limit 12
  ),
  pool as (
    select pool_order,card from selected_non_mythic
    union all select pool_order,card from selected_mythic
    union all select pool_order,card from selected_fusions
  )
  select coalesce(jsonb_agg(card order by pool_order),'[]'::jsonb)
    into card_pool from pool;

  if jsonb_array_length(card_pool)<>40 then
    raise exception 'The % online bot card pool must contain exactly 40 public cards; found %',
      league,jsonb_array_length(card_pool);
  end if;
  if league not in ('Master','Eternal') and exists(
    select 1 from jsonb_array_elements(card_pool) card
    where card->>'rarity'='mythical'
  ) then
    raise exception 'Mythic cards are reserved for Master and Eternal online bot pools';
  end if;
  return card_pool;
end
$$;
revoke all on function public.bf_arena_bot_card_pool(text) from public,anon,authenticated;

create or replace function public.bf_random_arena_bot_deck(p_league text)
returns jsonb
language plpgsql volatile security definer set search_path=public,pg_temp as $$
declare
  card_pool jsonb;
  deck jsonb;
begin
  card_pool:=public.bf_arena_bot_card_pool(p_league);
  if card_pool is null then
    return public.bf_random_arena_bot_deck();
  end if;

  with pool as (
    select card from jsonb_array_elements(card_pool) as source(card)
  ),
  power_ranked as (
    select card,
      row_number() over(partition by (card->>'power')::integer order by random()) as power_slot,
      (card->>'tertiary_element') is not null as is_triple
    from pool
  ),
  triple_ranked as (
    select card,power_slot,is_triple,
      case when is_triple then
        row_number() over(partition by is_triple order by random())
      else 0 end as triple_slot
    from power_ranked
  ),
  chosen as (
    select card from triple_ranked
    where power_slot<=2 and (not is_triple or triple_slot<=2)
    order by random()
    limit 12
  ),
  numbered as (
    select card,row_number() over(order by random())-1 as slot from chosen
  )
  select coalesce(jsonb_agg(card||jsonb_build_object('slot',slot) order by slot),'[]'::jsonb)
    into deck from numbered;

  if jsonb_array_length(deck)<>12 then
    raise exception 'The % ranked bot pool cannot produce a legal 12-card deck',p_league;
  end if;
  perform public.bf_assert_power_limit(deck);
  return deck;
end
$$;
revoke all on function public.bf_random_arena_bot_deck(text) from public,anon,authenticated;

create or replace function public.bf_fill(p_room uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_rooms; d jsonb; i integer; league text;
begin
  select * into r from public.bf_rooms where id=p_room for update;
  if r.status<>'waiting' then raise exception 'Roster is locked'; end if;
  select deck into d from public.bf_seats where room_id=p_room and not is_bot order by seat limit 1;
  if d is null then raise exception 'At least one human must remain in the room'; end if;
  league:=public.bf_arena_bot_league(p_room);
  for i in 0..public.bf_capacity(r.mode)-1 loop
    if not exists(select 1 from public.bf_seats where room_id=p_room and seat=i) then
      insert into public.bf_seats(room_id,seat,username,is_bot,team,deck)
      values(p_room,i,public.bf_bot_name(p_room),true,
        case when r.mode='2v2' then mod(i,2) else i end,
        public.bf_random_arena_bot_deck(league));
    end if;
  end loop;
  update public.bf_rooms set version=version+1 where id=p_room;
end $$;

create or replace function public.bf_start(p_room uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.bf_rooms; s public.bf_seats; league text;
begin
  select * into r from public.bf_rooms where id=p_room for update;
  if r.status<>'waiting' then raise exception 'Room is no longer waiting'; end if;
  if (select count(*) from public.bf_seats where room_id=p_room)<>public.bf_capacity(r.mode) then
    raise exception 'Fill the remaining seats before starting';
  end if;
  for s in select * from public.bf_seats where room_id=p_room and not is_bot loop
    update public.bf_seats set deck=public.bf_deck(s.user_id,s.deck_id)
      where room_id=p_room and seat=s.seat;
  end loop;
  league:=public.bf_arena_bot_league(p_room);
  update public.bf_seats set deck=public.bf_random_arena_bot_deck(league)
    where room_id=p_room and is_bot;
  for s in select * from public.bf_seats where room_id=p_room loop
    perform public.bf_assert_power_limit(s.deck);
  end loop;
  update public.bf_rooms
    set status='active',
      schedule=case when ranked then public.bf_ranked_schedule() else public.bf_random_schedule() end,
      version=version+1
    where id=p_room;
  update public.bf_invites set revoked=true where room_id=p_room;
  delete from public.bf_queue where room_id=p_room;
  update public.bf_seats set deck=public.bf_shuffle_deck(deck) where room_id=p_room;
  insert into public.bf_matches(room_id,starting_hand_size,deadline,scores)
    values(p_room,5,clock_timestamp()+make_interval(secs=>r.turn_seconds),
      array_fill(0,array[public.bf_capacity(r.mode)]));
  insert into public.bf_events(room_id,message)
    values(p_room,'Match ready. The roster and all 12-card decks are now locked.');
end $$;

notify pgrst,'reload schema';
commit;
