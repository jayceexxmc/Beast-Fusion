do $fixture$
declare
  v_user uuid:='82300000-0000-0000-0000-000000000001';
  v_deck uuid:='82300000-0000-0000-0000-000000000002';
  v_match uuid:='82300000-0000-0000-0000-000000000003';
  v_run uuid:='82300000-0000-0000-0000-000000000004';
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'complex-rogue-lifetime-history@game.test','{"username":"ComplexRogueHistoryQA"}')
  on conflict(id) do nothing;
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.bf_complex_decks(id,owner_id,name,card_ids)
  values(v_deck,v_user,'Lifetime win history fixture',array(select gen_random_uuid() from generate_series(1,16)))
  on conflict(id) do nothing;
  insert into public.bf_complex_matches(
    id,room_code,host_user_id,host_deck_id,status,guest_is_bot,state,winner_user_id
  ) values(
    v_match,'823HISTORY',v_user,v_deck,'complete',true,'{}'::jsonb,v_user
  ) on conflict(id) do nothing;
  insert into public.bf_complex_match_rewards(match_id,user_id,outcome)
  values(v_match,v_user,'win') on conflict(match_id,user_id) do nothing;

  insert into public.bf_complex_roguelite_runs(id,user_id,status,level,battles_won)
  values(v_run,v_user,'complete',2,1) on conflict(id) do nothing;
  insert into public.bf_complex_roguelite_battles(
    id,run_id,level,opponent_name,opponent_deck,status,settled_at
  ) values(
    '82300000-0000-0000-0000-000000000005',v_run,1,'History fixture','{}'::jsonb,
    'complete',clock_timestamp()
  ) on conflict(id) do nothing;
end
$fixture$;
