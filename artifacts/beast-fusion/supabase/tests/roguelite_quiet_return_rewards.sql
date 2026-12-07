\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid:=gen_random_uuid();
  v_card_maxed uuid;
  v_card_upgrade uuid;
  v_battle uuid;
  v_event jsonb;
  v_response jsonb;
  v_action_request uuid;
  v_relic_id text;
  v_relic_count integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
    values(v_user,'roguelite-quiet-return-'||v_user||'@test.invalid','{"username":"QuietReturnQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform public.initialize_profile();

  insert into public.cards(owner_id,name,element,power,category)
    values(v_user,'Quiet Return Maxed Card','Air',3,'Animal') returning id into v_card_maxed;
  insert into public.cards(owner_id,name,element,power,category)
    values(v_user,'Quiet Return Upgrade Card','Water',4,'Animal') returning id into v_card_upgrade;

  insert into public.bf_complex_roguelite_runs(
    id,user_id,status,deck_card_ids,obtained_card_ids,card_modifiers
  ) values(
    v_run,v_user,'active',array[v_card_maxed,v_card_upgrade],array[v_card_maxed,v_card_upgrade],
    jsonb_build_object(v_card_maxed::text,jsonb_build_object('power',6))
  );

  insert into public.bf_complex_roguelite_battles(run_id,level,opponent_name,opponent_deck)
    values(v_run,1,'Quiet Return QA Bot','[]'::jsonb) returning id into v_battle;
  v_event:=public.bf_roguelite_roll_quiet_return(v_run,v_battle,0.25);
  if v_event->>'id'<>'quiet_return_power'
    or v_event->>'description'<>'Quiet Return Upgrade Card gained +1 Power for this run.'
    or (select (card_modifiers->v_card_upgrade::text->>'power')::integer
        from public.bf_complex_roguelite_runs where id=v_run)<>1
    or (select (card_modifiers->v_card_maxed::text->>'power')::integer
        from public.bf_complex_roguelite_runs where id=v_run)<>6 then
    raise exception 'The 60%% quiet-return reward did not choose an eligible card and add one Power: %',v_event;
  end if;
  if public.bf_roguelite_roll_quiet_return(v_run,v_battle,0.25) is distinct from v_event
    or (select (card_modifiers->v_card_upgrade::text->>'power')::integer
        from public.bf_complex_roguelite_runs where id=v_run)<>1 then
    raise exception 'Retrying the quiet-return roll granted another upgrade.';
  end if;

  insert into public.bf_complex_roguelite_battles(run_id,level,opponent_name,opponent_deck)
    values(v_run,1,'Quiet Return QA Bot','[]'::jsonb) returning id into v_battle;
  v_event:=public.bf_roguelite_roll_quiet_return(v_run,v_battle,0.80);
  if v_event->>'id'<>'quiet_return_none'
    or v_event->>'description'<>'Nothing eventful occurred as you returned to the Shop.'
    or (select (card_modifiers->v_card_upgrade::text->>'power')::integer
        from public.bf_complex_roguelite_runs where id=v_run)<>1 then
    raise exception 'The 40%% quiet-return outcome did not preserve the quiet message and deck.';
  end if;

  update public.bf_complex_roguelite_runs
  set status='active',
      event=null,
      card_modifiers=jsonb_build_object(
        v_card_maxed::text,jsonb_build_object('power',6),
        v_card_upgrade::text,jsonb_build_object('power',6)
      )
  where id=v_run;
  insert into public.bf_complex_roguelite_battles(run_id,level,opponent_name,opponent_deck)
    values(v_run,1,'Quiet Return QA Bot','[]'::jsonb) returning id into v_battle;
  v_event:=public.bf_roguelite_roll_quiet_return(v_run,v_battle,0.25);
  v_relic_id:=v_event->'relic_reward'->>'id';
  if v_event->>'id'<>'quiet_return_relic'
    or v_relic_id is null
    or jsonb_array_length(v_event->'choices')<>2
    or exists(select 1 from jsonb_array_elements(v_event->'choices') choice
      where choice->>'id' not in ('accept_relic','decline_relic'))
    or exists(select 1 from public.bf_complex_roguelite_relics
      where id=v_relic_id and cursed) then
    raise exception 'An all-max deck did not receive an offer for an eligible unowned relic: %',v_event;
  end if;
  if exists(select 1 from jsonb_array_elements(
      (select relics from public.bf_complex_roguelite_runs where id=v_run)
    ) relic where relic->>'id'=v_relic_id) then
    raise exception 'The relic was granted before the player accepted it.';
  end if;

  v_action_request:=gen_random_uuid();
  v_response:=public.bf_roguelite_action(v_action_request,'choose_event','{"choice":"accept_relic"}'::jsonb);
  perform public.bf_roguelite_action(v_action_request,'choose_event','{"choice":"accept_relic"}'::jsonb);
  if (select count(*) from jsonb_array_elements(
      (select relics from public.bf_complex_roguelite_runs where id=v_run)
    ) relic where relic->>'id'=v_relic_id)<>1
    or (select event from public.bf_complex_roguelite_runs where id=v_run) is not null
    or (v_response->'run'->'relics'->0->>'cursed')::boolean then
    raise exception 'Accepting the offered relic did not add it exactly once and close the offer.';
  end if;

  select jsonb_array_length(relics) into v_relic_count
    from public.bf_complex_roguelite_runs where id=v_run;
  update public.bf_complex_roguelite_runs set status='awaiting_life',event=null where id=v_run;
  insert into public.bf_complex_roguelite_battles(run_id,level,opponent_name,opponent_deck)
    values(v_run,1,'Quiet Return QA Bot','[]'::jsonb) returning id into v_battle;
  v_event:=public.bf_roguelite_roll_quiet_return(v_run,v_battle,0.25);
  if v_event->>'id'<>'quiet_return_relic' then
    raise exception 'The all-max deck did not receive another relic offer while awaiting a life.';
  end if;
  perform public.bf_roguelite_action(gen_random_uuid(),'choose_event','{"choice":"decline_relic"}'::jsonb);
  if (select jsonb_array_length(relics) from public.bf_complex_roguelite_runs where id=v_run)<>v_relic_count
    or (select event from public.bf_complex_roguelite_runs where id=v_run) is not null then
    raise exception 'Declining the relic did not dismiss it without granting it.';
  end if;

  if strpos(pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure),
      'bf_roguelite_roll_quiet_return')=0 then
    raise exception 'Match settlement is not connected to the quiet-return reward.';
  end if;
  raise notice 'PASS: quiet returns award one eligible Power upgrade 60%% of the time, offer a relic when all deck cards are capped, and preserve accept/decline decisions.';
end
$test$;

rollback;
