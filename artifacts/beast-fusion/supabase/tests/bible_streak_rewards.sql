begin;
do $test$
declare
  today date:=public.bf_game_day();
  u uuid;
  req uuid;
  state_value jsonb;
  receipt jsonb;
  day integer;
begin
  for day in 1..7 loop
    u:=gen_random_uuid();
    insert into auth.users(id,email,raw_user_meta_data)
      values(u,'bible-streak-'||u||'@game.test',jsonb_build_object('username','BibleStreak'||left(u::text,8)));
    perform set_config('request.jwt.claim.sub',u::text,true);
    perform public.initialize_profile();
    perform public.bf_bible_state(u,gen_random_uuid());
    update public.bf_bible_progress
      set daily_date=today,
          daily_seconds=60,
          streak_day=day-1,
          streak_last_claim=case when day=1 then today-2 else today-1 end
      where user_id=u;

    state_value:=public.bf_bible_streak_state(u);
    assert (state_value->>'day')::integer=day;
    assert (state_value->>'coins')::integer=day*1000;
    assert (state_value->>'variant_tokens')::integer=1;
    assert state_value->>'timezone'='America/New_York';

    req:=gen_random_uuid();
    receipt:=public.bf_bible_streak_claim(u,req);
    assert (receipt->>'day')::integer=day;
    assert (receipt->>'coins')::integer=day*1000;
    assert (receipt->>'variant_tokens')::integer=1;
    assert public.bf_bible_streak_claim(u,req)=receipt;
    assert (
      select variant_tokens=1
      from public.bf_ranked_inventory
      where user_id=u
    ),'Each claim grants exactly one Variant Token';
    assert (
      select amount=day*1000
      from public.bf_coin_events
      where user_id=u and event_key='bible-streak:'||today
    ),'Each day grants its configured coin amount exactly once';
    assert (
      select count(*)=1
      from public.bf_bible_streak_claims
      where user_id=u and claim_date=today
    ),'A retry replays the same daily reward receipt';
  end loop;
  raise notice 'PASS: all seven days award 1,000–7,000 coins plus one Variant Token; retries do not duplicate rewards.';
end
$test$;
rollback;
