begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  req uuid:=gen_random_uuid();
  result_value jsonb;
  replay_value jsonb;
  state_value jsonb;
  decathlon_body text;
begin
  assert public.bf_care_playpen_training_bonus_percent(1)=0.1,
    'Each training point should add 0.1 percent';
  assert public.bf_care_playpen_training_bonus_percent(10)=1.0,
    'Ten training points should add 1 percent';
  assert public.bf_care_playpen_training_bonus_percent(-1)=0,
    'Negative point totals should not create a training bonus';

  decathlon_body:=pg_get_functiondef('public.bf_care_decathlon(text,jsonb)'::regprocedure);
  assert (length(decathlon_body)-length(replace(decathlon_body,'bf_care_playpen_training_bonus_percent','')))
      /length('bf_care_playpen_training_bonus_percent')=2,
    'Both Decathlon entrants and players should use the shared training rate';
  assert position('0.0001' in decathlon_body)=0,
    'The old 0.01 percent Decathlon training rate should be removed';

  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@care-training-rate.test',jsonb_build_object('username','TrainingRateQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c
  from public.cards
  where owner_id=u and category='Animal'
  order by id
  limit 1;
  assert c is not null, 'The test player needs a starter animal';
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  update public.bf_companions set level=2 where user_id=u and card_id=c;

  result_value:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','strength','request_id',req
  ));
  assert (result_value->>'training_gain_percent')::numeric=0.1
    and (result_value#>>'{event,points_added}')::integer=1,
    format('The saved training result should report the 0.1 percent rate: %s',result_value);

  replay_value:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','strength','request_id',req
  ));
  assert replay_value=result_value,
    'Retrying a training request should return the saved rate and spend only once';

  state_value:=public.bf_care_playpen_training('state',jsonb_build_object('card_id',c));
  assert (state_value->>'training_gain_percent')::numeric=0.1
    and (state_value->>'spent_points')::integer=1
    and (state_value->>'available_points')::integer=0
    and (state_value#>>'{stats,strength}')::integer=1,
    format('Training state should preserve the gain rate and existing point cap: %s',state_value);

  assert abs(public.bf_solo_raid_critical_chance(1)-0.0501)<0.000000001,
    'The separate Solo Raid Luck bonus must remain unchanged';
end
$test$;

rollback;
