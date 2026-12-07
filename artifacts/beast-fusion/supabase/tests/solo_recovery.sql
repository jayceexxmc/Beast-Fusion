begin;
update public.bf_catalog_presentation set art_only=false;
do $test$
declare u uuid:=gen_random_uuid();other uuid:=gen_random_uuid();d public.decks;ids uuid[];
 m public.matches;state jsonb;mode text;difficulty text;hand jsonb;deck jsonb;choice uuid;
 n integer;before_xp integer;after_xp integer;before_games integer;coins bigint;
begin
 insert into auth.users(id,email,raw_user_meta_data) values(u,'solo-recovery@test.invalid','{"username":"SoloRecoveryQA"}'),(other,'solo-other@test.invalid','{"username":"SoloOtherQA"}');
 perform set_config('request.jwt.claim.sub',u::text,true);perform public.initialize_profile();
 select array_agg(id) into ids from (select id from public.cards where owner_id=u order by id limit 12) c;
 d:=public.save_deck('Recovery QA',ids,null);
 foreach mode in array array['1v1','2v2','battle-royale'] loop
  foreach difficulty in array array['easy','normal','hard'] loop
   m:=public.start_match(mode,difficulty,d.id);
   state:=public.bf_solo_recover();assert state->'active'->>'id'=m.id::text,'Fresh game was incorrectly completed';
   select total_xp,matches_played into before_xp,before_games from public.profiles where id=u;
   if difficulty='normal' then
    -- Preserve a partial game, then mimic an absent browser beyond the grace limit.
    select p->'deck' into deck from jsonb_array_elements(m.deck_snapshot->'participants') p where p->>'seat'='0';
    hand:=public.bf_solo_hand(deck,m.turn_log,0,1,m.starting_hand_size);choice:=(hand->0->>'id')::uuid;
    perform public.play_match_turn(m.id,choice,'[]',1);
    update public.matches set last_action_at=clock_timestamp()-interval '91 seconds' where id=m.id;
   end if;
   perform set_config('request.jwt.claim.sub',other::text,true);
   begin perform public.bf_solo_recover(m.id,true);raise exception 'Ownership failure';
   exception when raise_exception then assert sqlerrm='Match not found';end;
   perform set_config('request.jwt.claim.sub',u::text,true);
   state:=public.bf_solo_recover(m.id,difficulty<>'normal');
   select * into m from public.matches where id=m.id;
   assert m.status='completed' and m.current_turn=6 and m.outcome is not null and m.xp_awarded>0,'Automatic game not finalized';
   assert jsonb_array_length(m.turn_log)=6,'Six turns not preserved';
   select total_xp into after_xp from public.profiles where id=u;
   assert after_xp=before_xp+m.xp_awarded,'Wrong XP';
   assert (select matches_played from public.profiles where id=u)=before_games+1,'Wrong match statistics';
   for n in 0..case when mode='1v1' then 1 else 3 end loop
    assert (select count(*) from jsonb_array_elements(m.turn_log) t cross join lateral jsonb_array_elements(t->'choices') c where (c->>'seat')::integer=n)=6,'Participant did not play six cards';
   end loop;
   select balance into coins from public.bf_wallets where user_id=u;
   perform public.bf_solo_recover(m.id,true);perform public.finish_match(m.id);
   assert (select total_xp from public.profiles where id=u)=after_xp,'Duplicate XP';
   assert (select balance from public.bf_wallets where user_id=u)=coins,'Duplicate coins';
  end loop;
 end loop;
 -- A final reveal that was never manually claimed must also be recoverable.
 m:=public.bf_ranked_start('1v1','normal',d.id);
 for n in 1..6 loop
  select p->'deck' into deck from jsonb_array_elements(m.deck_snapshot->'participants') p where p->>'seat'='0';
  hand:=public.bf_solo_hand(deck,m.turn_log,0,n,m.starting_hand_size);choice:=(hand->0->>'id')::uuid;
  perform public.play_match_turn(m.id,choice,'[]',n);
  select * into m from public.matches where id=m.id;
 end loop;
 assert m.outcome is null,'Fixture was already rewarded';
 perform public.bf_solo_recover();
 assert (select outcome is not null and ranked from public.matches where id=m.id),'Ranked pending result not recovered';
 assert not has_function_privilege('authenticated','public.bf_solo_auto_finish(uuid)','EXECUTE');
 assert not has_function_privilege('authenticated','public.bf_solo_tick()','EXECUTE');
 assert not has_function_privilege('anon','public.bf_solo_recover(uuid,boolean)','EXECUTE');
end $test$;
rollback;
