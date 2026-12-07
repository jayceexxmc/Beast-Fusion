begin;
do $test$
declare
 uid uuid:=gen_random_uuid();enabled_at timestamptz;game_name text;step integer;match_value uuid;
 expected text[]:=array['uncommon','rare','epic','legendary','mythical','variant'];
 result jsonb;repeat_result jsonb;reward_row record;idx integer:=0;
begin
 assert public.bf_minigame_win_card_category(0)='uncommon';
 assert public.bf_minigame_win_card_category(3999)='uncommon';
 assert public.bf_minigame_win_card_category(4000)='rare';
 assert public.bf_minigame_win_card_category(6499)='rare';
 assert public.bf_minigame_win_card_category(6500)='epic';
 assert public.bf_minigame_win_card_category(8499)='epic';
 assert public.bf_minigame_win_card_category(8500)='legendary';
 assert public.bf_minigame_win_card_category(9499)='legendary';
 assert public.bf_minigame_win_card_category(9500)='mythical';
 assert public.bf_minigame_win_card_category(9749)='mythical';
 assert public.bf_minigame_win_card_category(9750)='variant';
 assert public.bf_minigame_win_card_category(9999)='variant';
 assert not has_table_privilege('authenticated','public.bf_minigame_win_card_rewards','SELECT'),
  'Players must not read or edit reward ledger rows directly';
 assert has_function_privilege('authenticated','public.bf_minigame_win_card_claim(text,uuid)','EXECUTE'),
  'Players can collect rewards through the authenticated claim RPC only';
 insert into auth.users(id,email,raw_user_meta_data)
  values(uid,'win-milestone-'||uid||'@test.invalid',jsonb_build_object('username','MilestoneQA'));
 perform set_config('request.jwt.claim.sub',uid::text,true);
 perform public.initialize_profile();
 select c.enabled_at into enabled_at from public.bf_minigame_win_card_config c where c.singleton;

 -- Four historical wins never count. A fresh counter is independent for each game.
 foreach game_name in array array['beastdoku','chess','checkers'] loop
  for step in 1..4 loop
   insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
    values(uid,game_name,'easy',gen_random_uuid(),'win',enabled_at-interval '1 second');
  end loop;
  for step in 1..5 loop
   match_value:=gen_random_uuid();
   insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
    values(uid,game_name,case when game_name='beastdoku' then 'easy' else 'hard' end,
      match_value,'win',clock_timestamp());
  end loop;
  assert(select count(*)=1 from public.bf_minigame_win_card_rewards
    where user_id=uid and game=game_name and win_count=5),
   'The fifth new win/clear creates exactly one reward for that game';
  assert not exists(select 1 from public.bf_minigame_win_card_rewards
    where user_id=uid and game=game_name and win_count<>5),
   'Old wins do not create rewards and the first reward occurs at five new wins';
 end loop;

 -- Create five more Chess milestone rewards and exercise all reward outcomes.
 for step in 6..30 loop
  match_value:=gen_random_uuid();
  insert into public.bf_minigame_records(user_id,game,mode,match_id,outcome,completed_at)
   values(uid,'chess',case when step%2=0 then 'easy' else 'normal' end,match_value,'win',clock_timestamp());
 end loop;
 foreach game_name in array array['uncommon','rare','epic','legendary','mythical','variant'] loop
  idx:=idx+1;
  update public.bf_minigame_win_card_rewards set reward_type=game_name
   where user_id=uid and game='chess' and win_count=idx*5;
 end loop;

 for reward_row in select r.game,r.source_match_id,r.reward_type,r.win_count
  from public.bf_minigame_win_card_rewards r where r.user_id=uid and r.game='chess' order by r.win_count
 loop
  result:=public.bf_minigame_win_card_claim(reward_row.game,reward_row.source_match_id);
  assert result->'rewards'->0->>'status'='awarded',
   'A milestone reward is delivered from its recorded result';
  if reward_row.reward_type='variant' then
   assert result->'rewards'->0#>>'{reward,kind}' in('variant','variant_token'),
    'Variant milestone yields a variant or the established token fallback';
  else
   assert result->'rewards'->0#>>'{reward,card,rarity}'=reward_row.reward_type,
    'Card reward matches its saved rarity outcome';
  end if;
  repeat_result:=public.bf_minigame_win_card_claim(reward_row.game,reward_row.source_match_id);
  assert repeat_result->'rewards'->0->'reward'=result->'rewards'->0->'reward',
   'Retry returns the saved reward instead of granting a duplicate';
 end loop;
 raise notice 'PASS: exact odds boundaries, future-only per-game milestones, card rarity delivery, variant fallback, and idempotent claims.';
end $test$;
rollback;
