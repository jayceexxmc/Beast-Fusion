begin;
set local statement_timeout='120s';
set local lock_timeout='5s';
set local bf.golden_roll_suppressed='on';
set local "request.jwt.claim.role"='service_role';

create or replace function public.bf_user_reward_bonus_active(p_uid uuid,p_at timestamptz)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select true $$;

do $test$
declare
  v_host uuid:=gen_random_uuid(); v_guest uuid:=gen_random_uuid(); v_user uuid;
  v_decks uuid[]:='{}'; v_cards uuid[]; v_card uuid;
  v_match uuid; v_room uuid; v_source public.bf_room_raids;
  v_before bigint; v_state jsonb; v_loaded jsonb; v_reward jsonb;
  v_i integer; v_j integer:=0;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (v_host,v_host::text||'@flat-complex.test',jsonb_build_object('username','FlatComplexA'||left(v_host::text,6))),
    (v_guest,v_guest::text||'@flat-complex.test',jsonb_build_object('username','FlatComplexB'||left(v_guest::text,6)));
  foreach v_user in array array[v_host,v_guest] loop
    insert into public.bf_wallets(user_id,balance) values(v_user,10000)
      on conflict(user_id) do update set balance=excluded.balance;
    v_cards:='{}';
    for v_i in 1..16 loop
      insert into public.cards(owner_id,name,element,power,category,rarity,copies,
        complex_ability_id,discovery_identity,image_path)
        values(v_user,'Flat complex test '||v_i,'Water',4,'Animal','common',1,
          'herd','flat-complex:'||gen_random_uuid()::text,'fixture.png')
        returning id into v_card;
      v_cards:=array_append(v_cards,v_card);
    end loop;
    insert into public.bf_complex_decks(owner_id,name,card_ids)
      values(v_user,'Flat complex fixture',v_cards) returning id into v_card;
    v_decks:=array_append(v_decks,v_card);
  end loop;
  v_state:=jsonb_build_object('phase','complete','players',jsonb_build_array(
    jsonb_build_object('userId',v_host::text),jsonb_build_object('userId',v_guest::text)),
    'lanes','[{"id":"left","factor":"high_power"},{"id":"middle","factor":"high_power"},{"id":"right","factor":"high_power"}]'::jsonb,
    'board','[]'::jsonb,'result',jsonb_build_object('winner',v_host::text,
    'laneTotals',jsonb_build_object(
      v_host::text,'{"left":10,"middle":10,"right":10}'::jsonb,
      v_guest::text,'{"left":5,"middle":5,"right":5}'::jsonb)));
  v_match:=gen_random_uuid();
  insert into public.bf_complex_matches(id,room_code,host_user_id,guest_user_id,
    host_deck_id,guest_deck_id,status,state,winner_user_id,guest_is_bot)
    values(v_match,upper(left(replace(v_match::text,'-',''),6)),v_host,v_guest,
      v_decks[1],v_decks[2],'complete',v_state,v_host,false);
  perform public.bf_complex_settle_completed_match(v_match,v_host);
  assert (select base_streak_bonus=5 and streak_bonus=10 and lane_sweep_bonus=500
    and human_match_coin_bonus=250 from public.bf_complex_match_rewards where match_id=v_match and user_id=v_host),
    'Complex base coin extras keep only the existing weekend multiplier';
  assert (select human_match_coin_bonus=100 from public.bf_complex_match_rewards where match_id=v_match and user_id=v_guest);
  v_loaded:=public.bf_complex_match_load(v_host,v_match);
  assert v_loaded#>>'{reward,human_match_coin_bonus}'='250', 'Loaded receipt must expose the fixed bonus';
  assert (select count(*)=1 and sum(amount)=250 from public.bf_coin_events where user_id=v_host
    and event_key='human-match-finish:complex:'||v_match::text), 'Extras cannot repeat the flat bonus';
  select balance into v_before from public.bf_wallets where user_id=v_host;
  perform public.bf_complex_settle_completed_match(v_match,v_host);
  assert (select balance=v_before from public.bf_wallets where user_id=v_host);

  -- A completed draw gives the lower finish bonus to both humans.
  v_match:=gen_random_uuid();
  insert into public.bf_complex_matches(id,room_code,host_user_id,guest_user_id,
    host_deck_id,guest_deck_id,status,state,guest_is_bot)
    values(v_match,upper(left(replace(v_match::text,'-',''),6)),v_host,v_guest,
      v_decks[1],v_decks[2],'complete',v_state,false);
  perform public.bf_complex_settle_completed_match(v_match,null);
  assert (select count(*)=2 and bool_and(human_match_coin_bonus=100)
    from public.bf_complex_match_rewards where match_id=v_match);

  -- Explicit Complex forfeits cannot become a quick-loss finish bonus.
  v_match:=gen_random_uuid();
  insert into public.bf_complex_matches(id,room_code,host_user_id,guest_user_id,
    host_deck_id,guest_deck_id,status,state,guest_is_bot)
    values(v_match,upper(left(replace(v_match::text,'-',''),6)),v_host,v_guest,
      v_decks[1],v_decks[2],'planning',v_state,false);
  perform public.bf_complex_match_forfeit(v_host,v_match);
  assert not exists(select 1 from public.bf_coin_events where user_id=v_host
    and event_key='human-match-finish:complex:'||v_match::text);

  -- A new private room uses an existing valid raid/variant definition, but all
  -- awards and ownership changes remain in this rollback-only transaction.
  select r.* into v_source from public.bf_room_raids r
    join public.bf_card_variants v on v.id=(r.raid#>>'{variant,id}')::uuid
      and v.room_raid_template_id=r.template_id limit 1;
  if v_source.id is null then raise exception 'Need one valid raid definition for claim regression'; end if;
  v_room:=gen_random_uuid();
  insert into public.bf_room_raids(id,template_id,title,raid,visibility,code,host_id,
    status,base_hp,max_hp,total_damage,last_tick_at,completed_at)
    values(v_room,v_source.template_id,'Flat bonus test',
      jsonb_set(v_source.raid,'{rewards}','{"coins":2000,"account_xp":0,"pet_xp":0,"cells":0,"pet_pills":0,"cosmetic_keys":[],"cosmetic_key":null}'::jsonb),
      'private',upper(left(replace(v_room::text,'-',''),6)),v_host,'defeated',
      v_source.base_hp,v_source.max_hp,v_source.max_hp,clock_timestamp(),clock_timestamp());
  insert into public.bf_room_raid_awards(room_id,user_id) values(v_room,v_host),(v_room,v_guest);
  foreach v_user in array array[v_host,v_guest] loop
    v_reward:=public.bf_room_raid_claim_reward(v_room,v_user)->'reward';
    assert v_reward->>'human_match_coin_bonus'='250';
    assert (v_reward->>'coins')::integer=4250,
      'Raid normal coins double for the weekend, then the fixed 250 is added';
    assert (select amount=4000 from public.bf_coin_events where user_id=v_user
      and event_key='room-raid:'||v_room::text), 'Raid base coins must not retain the human multiplier';
    select balance into v_before from public.bf_wallets where user_id=v_user;
    assert (public.bf_room_raid_claim_reward(v_room,v_user)->>'already_applied')::boolean;
    assert (select balance=v_before from public.bf_wallets where user_id=v_user);
  end loop;
  raise notice 'PASS: Complex wins, losses, draws, forfeits, extras, and real Room Raid claims retain flat once-only bonuses';
end
$test$;
rollback;
