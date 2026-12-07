begin;
set local statement_timeout='30s';
set local lock_timeout='3s';

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  spar_session_id uuid:=gen_random_uuid();
  result_value jsonb;
  expected_xp bigint;
  xp_after_first bigint;
  spar_request_id uuid:=gen_random_uuid();
  rejected boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@playpen-spar.test',jsonb_build_object('username','SparQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();

  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  assert c is not null, 'The test player needs a starter pet';
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

  update public.bf_companions
  set level=1,xp=0,hunger=100,injured_until=null,last_tick=clock_timestamp()
  where user_id=u and card_id=c;
  result_value:=public.bf_care_playpen_action('start',jsonb_build_object('session_id',spar_session_id,'card_id',c));
  assert (result_value->>'session_active')::boolean, 'The Playpen session must be active before sparring';

  expected_xp:=public.bf_care_level_reward(50,1);
  expected_xp:=expected_xp+floor(expected_xp::numeric*3/100)::bigint;
  result_value:=public.bf_care_action('battle',jsonb_build_object(
    'card_id',c,'request_id',spar_request_id,'playpen_spar_extra_taps',3
  ));
  assert result_value#>>'{event,roll}'='6', 'Meeting the Playpen quota must force a win';
  assert result_value#>>'{event,extra_taps}'='3'
    and result_value#>>'{event,bonus_percent}'='3', 'Extra target taps must be reported as a 3% bonus';
  assert (result_value#>>'{event,xp_change}')::bigint=expected_xp,
    format('Three extra taps should add 3%% to the normal level-scaled win XP: %s',result_value);
  select xp into xp_after_first from public.bf_companions where user_id=u and card_id=c;
  result_value:=public.bf_care_action('battle',jsonb_build_object(
    'card_id',c,'request_id',spar_request_id,'playpen_spar_extra_taps',3
  ));
  assert result_value#>>'{event,roll}'='6', 'A retry must replay the saved spar result';
  assert (select xp from public.bf_companions where user_id=u and card_id=c)=xp_after_first,
    'Retrying a spar with the same request ID must not award Pet XP twice';

  update public.bf_care_active
  set last_battle_at=clock_timestamp()-interval '61 seconds'
  where user_id=u;
  update public.bf_care_playpen_sessions
  set last_heartbeat_at=clock_timestamp()-interval '31 seconds'
  where user_id=u and session_id=spar_session_id;
  result_value:=public.bf_care_playpen_action('heartbeat',jsonb_build_object('session_id',spar_session_id));
  assert (result_value->>'session_active')::boolean,
    'A fresh heartbeat must restore an otherwise stale but still-owned Playpen session';
  assert (select last_heartbeat_at>clock_timestamp()-interval '5 seconds'
    from public.bf_care_playpen_sessions where user_id=u),
    'The fresh heartbeat must update the spar session lease';
  result_value:=public.bf_care_action('battle',jsonb_build_object(
    'card_id',c,'request_id',gen_random_uuid(),'playpen_spar_extra_taps',1
  ));
  assert result_value#>>'{event,roll}'='6',
    'Spar settlement must succeed after refreshing a stale heartbeat';

  update public.bf_care_active set last_battle_at=clock_timestamp()-interval '61 seconds' where user_id=u;
  update public.bf_care_playpen_sessions set session_id=null,last_heartbeat_at=clock_timestamp() where user_id=u;
  begin
    perform public.bf_care_action('battle',jsonb_build_object(
      'card_id',c,'request_id',gen_random_uuid(),'playpen_spar_extra_taps',1
    ));
  exception when others then
    if sqlerrm like 'Keep your Playpen session active%' then rejected:=true; else raise; end if;
  end;
  assert rejected, 'Playpen bonus spar must be rejected after its session ends';
end
$test$;

rollback;
select 'Playpen spar guarantees wins at the target quota, scales Pet XP by extra taps, enforces the active session, and preserves rollback isolation.' as result;
