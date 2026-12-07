\set ON_ERROR_STOP on
begin;
do $test$
declare
  uid uuid:=gen_random_uuid();
  first_request uuid:=gen_random_uuid();
  restart_request uuid:=gen_random_uuid();
  life_restart_request uuid:=gen_random_uuid();
  started jsonb;
  restarted jsonb;
  replay jsonb;
  life_restarted jsonb;
  forfeited jsonb;
  first_run uuid;
  second_run uuid;
  third_run uuid;
  deck_id uuid:=gen_random_uuid();
  rogue_battle_id uuid:=gen_random_uuid();
  rogue_match_id uuid:=gen_random_uuid();
  response jsonb;
  entry_count integer;
  entry_total integer;
  wallet_balance bigint;
  wallet_after_restart bigint;
  saved_streak integer;
begin
  if current_database()<>'beast_fusion_test' then raise exception 'Disposable test DB required'; end if;
  insert into auth.users(id,email,raw_user_meta_data)
    values(uid,'roguelite-restart-'||uid||'@test.invalid','{"username":"RogueRestartQA"}');
  perform set_config('request.jwt.claim.sub',uid::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(uid,5000)
    on conflict(user_id) do update set balance=5000;

  started:=public.bf_roguelite_start(first_request);
  first_run:=(started->'run'->>'id')::uuid;
  if jsonb_array_length(started->'draft_pack')<>16 then
    raise exception 'The first run did not contain its 16-card draft.';
  end if;

  -- A failed restart must leave the old run intact and must not record a charge.
  update public.bf_wallets set balance=1000 where user_id=uid;
  begin
    perform public.bf_roguelite_restart(restart_request,first_run);
    raise exception 'Expected an insufficient-coin restart to fail.';
  exception when others then
    if sqlerrm not like '%balance is too low%' then raise; end if;
  end;
  if (select status from public.bf_complex_roguelite_runs where id=first_run)<>'active'
     or (select balance from public.bf_wallets where user_id=uid)<>1000
     or exists(select 1 from public.bf_complex_roguelite_requests
       where user_id=uid and request_id=restart_request) then
    raise exception 'A failed restart changed the old run, wallet, or request ledger.';
  end if;

  update public.bf_wallets set balance=5000 where user_id=uid;

  insert into public.bf_complex_decks(id,owner_id,name,card_ids)
  select deck_id,uid,'Roguelite restart fixture',
    array_agg((card->>'id')::uuid order by ordinality)
  from jsonb_array_elements(started->'run'->'deck') with ordinality cards(card,ordinality);
  insert into public.bf_complex_roguelite_battles(
    id,run_id,level,boss,opponent_name,opponent_deck,status
  ) values (
    rogue_battle_id,first_run,1,false,'Restart Test Bot','{"cards":[]}'::jsonb,'playing'
  );
  insert into public.bf_complex_matches(
    id,room_code,host_user_id,host_deck_id,status,guest_is_bot,state,
    roguelite_run_id,roguelite_battle_id
  ) values (
    rogue_match_id,'RR'||upper(substr(replace(rogue_match_id::text,'-',''),1,5)),
    uid,deck_id,'planning',true,'{"phase":"planning","winnerUserId":null}'::jsonb,
    first_run,rogue_battle_id
  );
  update public.bf_complex_roguelite_battles
    set match_id=rogue_match_id
    where id=rogue_battle_id;
  update public.bf_complex_roguelite_runs set pending_battle=jsonb_build_object(
    'id',rogue_battle_id,'match_id',rogue_match_id,'boss',false,'optional',false,'opponent_name','Restart Test Bot'
  ) where id=first_run;
  update public.bf_complex_roguelite_runs
    set streak=5,rogue_points=12,bosses_defeated=2,battles_won=3
    where id=first_run;
  insert into public.bf_complex_roguelite_rp_events(run_id,event_key,amount,reason)
    values(first_run,'turn:'||rogue_match_id::text||':1',12,'restart reward fixture');
  insert into public.bf_complex_roguelite_leaderboard(
    user_id,username,highest_streak,bosses_defeated,battles_won
  ) values(uid,'RogueRestartQA',4,1,2);

  restarted:=public.bf_roguelite_restart(restart_request,first_run);
  second_run:=(restarted->'run'->>'id')::uuid;
  if second_run=first_run or jsonb_array_length(restarted->'draft_pack')<>16 then
    raise exception 'Restart did not create a fresh 16-card run.';
  end if;
  select balance into wallet_after_restart from public.bf_wallets where user_id=uid;
  if (select status from public.bf_complex_roguelite_runs where id=first_run)<>'forfeited'
     or (select status from public.bf_complex_matches where id=rogue_match_id)<>'forfeited'
     or (select status from public.bf_complex_roguelite_battles where id=rogue_battle_id)<>'lost'
      or (select settled_at is null from public.bf_complex_roguelite_battles where id=rogue_battle_id)
      or (select rogue_points from public.bf_complex_roguelite_runs where id=first_run)<>0
      or not exists(select 1 from public.bf_complex_roguelite_rp_events
        where run_id=first_run and event_key='forfeit:'||rogue_match_id::text and amount=-12)
      or exists(select 1 from public.bf_coin_events
        where user_id=uid and event_key='roguelite-win:'||rogue_match_id::text) then
    raise exception 'Restart did not close the old run and unfinished match safely.';
  end if;
  if (select highest_streak from public.bf_complex_roguelite_leaderboard where user_id=uid)<>5 then
    raise exception 'Restart did not save the higher forfeited streak.';
  end if;

  replay:=public.bf_roguelite_restart(restart_request,first_run);
  if replay->'run'->>'id'<>second_run::text
     or replay->'draft_pack'<>restarted->'draft_pack' then
    raise exception 'Retrying restart did not replay the same new run and draft.';
  end if;
  if (select balance from public.bf_wallets where user_id=uid)<>wallet_after_restart then
    raise exception 'Replaying restart changed the wallet balance.';
  end if;

  update public.bf_complex_roguelite_runs
    set status='awaiting_life',bonus_lives=1,streak=3
    where id=second_run;
  life_restarted:=public.bf_roguelite_restart(life_restart_request,second_run);
  third_run:=(life_restarted->'run'->>'id')::uuid;
  if third_run=second_run or jsonb_array_length(life_restarted->'draft_pack')<>16
     or (select status from public.bf_complex_roguelite_runs where id=second_run)<>'forfeited' then
    raise exception 'Restart from an awaiting-life run failed.';
  end if;
  select highest_streak into saved_streak
    from public.bf_complex_roguelite_leaderboard where user_id=uid;
  if saved_streak<>5 then raise exception 'A lower streak replaced the existing personal best.'; end if;

  update public.bf_complex_roguelite_runs set streak=8 where id=third_run;
  forfeited:=public.bf_roguelite_action(gen_random_uuid(),'forfeit_run','{}'::jsonb);
  if (select highest_streak from public.bf_complex_roguelite_leaderboard where user_id=uid)<>8
     or forfeited->'run'->>'status'<>'forfeited' then
    raise exception 'Manual run forfeiture did not save its new personal-best streak.';
  end if;

  select count(*),coalesce(sum(amount),0)
    into entry_count,entry_total
    from public.bf_coin_events
    where user_id=uid and kind='complex_roguelite'
      and event_key in (
        'roguelite-entry:'||first_request::text,
        'roguelite-entry:'||restart_request::text,
        'roguelite-entry:'||life_restart_request::text
      );
  select balance into wallet_balance from public.bf_wallets where user_id=uid;
  if entry_count<>3 or entry_total<>-6000 then
    raise exception 'Expected exactly three 2,000-coin entries; got % events, % coins, balance %.',
      entry_count,entry_total,wallet_balance;
  end if;
end
$test$;
rollback;
