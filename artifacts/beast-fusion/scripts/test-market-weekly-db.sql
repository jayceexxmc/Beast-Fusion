-- All fixture leaderboards and Inbox messages are rolled back.
begin;
set local statement_timeout='30s';
do $$
declare users uuid[];w date;closed_week date;state jsonb;s jsonb;g text;n bigint;
 mid uuid;saved_balance bigint;saved_copies bigint;
begin
 w:=public.bf_ranked_week_start(clock_timestamp());
 select array_agg(id) into users from (select id from public.profiles order by id limit 2) p;
 if cardinality(users)<2 then raise exception 'Two existing accounts are needed for the rollback-only ranking test';end if;

 if exists(
  select 1 from public.bf_minigame_weekly_entries e
  where e.game='blackjack' and e.week_start=w and e.won_coins<>coalesce((
   select sum(c.amount) from public.bf_coin_events c
   where c.user_id=e.user_id and c.kind='minigame' and c.amount>0
    and c.details->>'game'='blackjack' and c.details->>'outcome'='win'
    and c.event_key like 'mini-result:%' and public.bf_ranked_week_start(c.created_at)=w),0)
 ) then raise exception 'Blackjack backfill differs from qualifying payout receipts';end if;
 if has_function_privilege('authenticated','public.bf_minigame_weekly_grant(uuid,uuid)','EXECUTE')
  or has_function_privilege('anon','public.bf_minigame_weekly_state(text,date)','EXECUTE')
  or has_table_privilege('authenticated','public.bf_minigame_weekly_entries','INSERT') then
  raise exception 'Weekly server-only permissions are incorrect';
 end if;
 if (select count(*) from pg_class where relname in('bf_minigame_weekly_config','bf_minigame_weeks',
  'bf_minigame_weekly_entries','bf_minigame_weekly_prizes') and relrowsecurity)<>4 then
  raise exception 'Weekly RLS is missing';
 end if;

 closed_week:=w-7;
 if exists(select 1 from public.bf_minigame_weeks where game='blackjack' and week_start=closed_week) then
  raise exception 'Fixture week already exists; choose an isolated test week';
 end if;
 insert into public.bf_minigame_weeks values('blackjack',closed_week,null);
 insert into public.bf_minigame_weekly_entries(game,week_start,user_id,wins,won_coins,last_win_at)
 values('blackjack',closed_week,users[1],100,100,closed_week::timestamptz),
       ('blackjack',closed_week,users[2],1,500,closed_week::timestamptz);
 if public.bf_minigame_weekly_settle()<>2 then raise exception 'Expected two fixture prize messages';end if;
 if public.bf_minigame_weekly_settle()<>0 then raise exception 'Settlement duplicated prize messages';end if;
 if not exists(select 1 from public.bf_minigame_weekly_prizes
  where game='blackjack' and week_start=closed_week and user_id=users[2]
   and position=1 and coins=20000 and mythics=3) then
  raise exception 'Blackjack must rank coins above win count';
 end if;
 if (select count(*) from public.bf_minigame_weekly_prizes
  where game='blackjack' and week_start=closed_week)<>2 then raise exception 'Unexpected prize count';end if;

 select message_id into mid from public.bf_minigame_weekly_prizes
  where game='blackjack' and week_start=closed_week and user_id=users[2];
 perform set_config('request.jwt.claim.sub',users[2]::text,true);
 perform public.bf_inbox_claim(mid);
 select balance into saved_balance from public.bf_wallets where user_id=users[2];
 select sum(copies) into saved_copies from public.cards where owner_id=users[2];
 perform public.bf_inbox_claim(mid);
 if saved_balance<>(select balance from public.bf_wallets where user_id=users[2])
  or saved_copies<>(select sum(copies) from public.cards where owner_id=users[2]) then
  raise exception 'Repeated Inbox claim duplicated weekly coins or cards';
 end if;
 if (select jsonb_array_length(mythic_cards) from public.bf_minigame_weekly_prizes
  where game='blackjack' and week_start=closed_week and user_id=users[2])<>3 then
  raise exception 'Top-ten prize must claim three Mythic cards';
 end if;

 perform set_config('request.jwt.claim.sub',users[1]::text,true);
 foreach g in array array['blackjack','chess','checkers','beastdoku'] loop
  state:=public.bf_minigame_weekly_state(g);
  if state->>'game'<>g or not (state->'own' ? 'score') then raise exception 'Invalid weekly RPC response';end if;
 end loop;
 state:=public.bf_market_state();
 if jsonb_array_length(state->'slots')<>6 then raise exception 'Market must retain all six rarity slots';end if;
 for s in select value from jsonb_array_elements(state->'slots') loop
  select coalesce(sum(copies),0) into n from public.cards
   where owner_id=users[1] and source_catalog_id::text=s->'card'->>'id';
  if (s->>'owned_copies') is null or (s->>'owned_copies')::bigint<>n then
   raise exception 'Market ownership must match this account and catalog card';
  end if;
 end loop;
 raise notice 'PASS: Blackjack payout backfill, coin-based ranking, exactly-once settlement/Inbox claims, weekly RPCs/RLS, and account-scoped Market ownership.';
end $$;
rollback;
