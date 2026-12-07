\set ON_ERROR_STOP on
begin;

create or replace function public.bf_is_double_reward_weekend(p_at timestamptz default clock_timestamp())
returns boolean
language sql
stable
set search_path=pg_catalog,pg_temp
as $$ select true $$;

insert into auth.users(id,email,raw_user_meta_data)
values
  ('42500000-0000-0000-0000-000000000001','weekend-gift-admin@game.test','{"username":"WeekendGiftAdmin"}'),
  ('42500000-0000-0000-0000-000000000002','weekend-gift-player@game.test','{"username":"WeekendGiftPlayer"}')
on conflict(id) do nothing;
insert into public.bf_admin_users(user_id)
values('42500000-0000-0000-0000-000000000001')
on conflict do nothing;

do $test$
declare
  admin_id uuid:='42500000-0000-0000-0000-000000000001';
  player_id uuid:='42500000-0000-0000-0000-000000000002';
  v_event_id uuid;
  v_match_id uuid;
  v_message_id uuid;
  payout jsonb;
  coop_payout jsonb;
  claim_result jsonb;
  retry_result jsonb;
begin
  assert public.bf_is_double_reward_weekend(clock_timestamp());

  v_event_id:=gen_random_uuid();
  insert into public.bf_care_decathlon_events(
    id,sport,primary_stat,status,starts_at,ends_at,created_by
  ) values(
    v_event_id,'100m Sprint','speed','running',
    clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour',admin_id
  );
  insert into public.bf_care_decathlon_racers(
    event_id,lane_number,user_id,card_id,is_bot,runner_name,card_snapshot,performance_score
  ) values(
    v_event_id,1,player_id,gen_random_uuid(),false,'Weekend pet','{}'::jsonb,100
  );
  insert into public.bf_care_decathlon_racers(
    event_id,lane_number,is_bot,runner_name,card_snapshot,performance_score
  )
  select v_event_id,lane,true,'Offline racer '||lane,'{}'::jsonb,100-lane
  from generate_series(2,10) lane;
  perform public.bf_care_decathlon_finish_event(v_event_id);

  assert (select l.medals=200 from public.bf_care_decathlon_medal_ledger l
    where l.event_id=v_event_id and l.user_id=player_id),
    'A first-place weekend race must record 200 medals';
  assert (select balance=200 from public.bf_care_decathlon_medals where user_id=player_id),
    'A first-place weekend race must credit 200 medals';

  insert into public.bf_trophy_wars_matches(user_id,request_id,state)
  values(player_id,gen_random_uuid(),'{}'::jsonb)
  returning id into v_match_id;
  payout:=public.bf_trophy_wars_finish(
    v_match_id,
    jsonb_build_object(
      'stats',jsonb_build_object('south',jsonb_build_object('knockouts',0,'base_hits',0)),
      'pieces','[]'::jsonb
    ),
    'south',
    false
  );
  assert (payout->>'gems')::integer=40,
    'A weekend Trophy Wars win must return double the base 20 gems';
  assert (select amount=40 from public.bf_trophy_wars_gem_events
    where user_id=player_id and event_key='match:'||v_match_id::text),
    'The Trophy Wars gem ledger must record the doubled amount';

  coop_payout:=public.bf_trophy_wars_reward_coop_player(
    player_id,gen_random_uuid(),true,jsonb_build_object('knockouts',0,'base_hits',0),false
  );
  assert (coop_payout->>'gems')::integer=40,
    'A weekend co-op Trophy Wars win must also return double gems';

  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  v_message_id:=(public.bf_inbox_send(jsonb_build_object(
    'request_id','42500000-0000-0000-0000-000000000003',
    'audience','player',
    'target_id',player_id,
    'title','Weekend currency gift',
    'body','These gifts keep their listed amount.',
    'gifts',jsonb_build_array(
      jsonb_build_object('kind','medals','quantity',17),
      jsonb_build_object('kind','gems','quantity',23)
    )
  ))->>'id')::uuid;

  perform set_config('request.jwt.claim.sub',player_id::text,true);
  claim_result:=public.bf_inbox_claim(v_message_id);
  assert claim_result#>>'{gifts,0,name}'='Decathlon Medals';
  assert claim_result#>>'{gifts,1,name}'='Trophy Wars Gems';
  assert (select balance=217 from public.bf_care_decathlon_medals where user_id=player_id),
    'Inbox medal gifts must not receive the weekend multiplier';
  assert (select balance=103 from public.bf_trophy_wars_gems where user_id=player_id),
    'Inbox gem gifts must not receive the weekend multiplier';

  retry_result:=public.bf_inbox_claim(v_message_id);
  assert (retry_result->>'already_applied')::boolean,
    'A repeated Inbox claim must return the existing receipt';
  assert (select balance=217 from public.bf_care_decathlon_medals where user_id=player_id)
    and (select balance=103 from public.bf_trophy_wars_gems where user_id=player_id),
    'Retrying a currency gift must not credit it twice';

  raise notice 'PASS: Eastern weekend race rewards double medals and gems; Inbox gifts stay exact and claim once.';
end
$test$;

rollback;
