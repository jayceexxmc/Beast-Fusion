begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  req uuid:=gen_random_uuid();
  r jsonb;
  replay jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@care-training.test',jsonb_build_object('username','TrainingQA'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  select id into c from public.cards where owner_id=u and category='Animal' order by id limit 1;
  assert c is not null, 'The test player needs a starter animal';
  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));

  r:=public.bf_care_playpen_training('state',jsonb_build_object('card_id',c));
  assert (r->>'level')::bigint=1 and (r->>'earned_points')::bigint=0
    and (r->>'available_points')::bigint=0,
    format('A level-one pet should start with no training points: %s',r);
  begin
    perform public.bf_care_playpen_training('invest',jsonb_build_object(
      'card_id',c,'stat','strength','request_id',req
    ));
    raise exception 'A pet with no earned level should not have a training point';
  exception when others then
    if sqlerrm='A pet with no earned level should not have a training point' then raise; end if;
    assert sqlerrm like '%Earn another pet level%', format('Unexpected no-points error: %s',sqlerrm);
  end;

  update public.bf_companions set level=6 where user_id=u and card_id=c;
  r:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','strength','request_id',req
  ));
  assert (r->>'level')::bigint=6 and (r->>'earned_points')::bigint=5
    and (r->>'spent_points')::bigint=1 and (r->>'available_points')::bigint=4
    and (r#>>'{stats,strength}')::bigint=1
    and (r#>>'{stats,luck}')::bigint=0,
    format('Investing one point should preserve level and spend exactly one point: %s',r);

  replay:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','strength','request_id',req
  ));
  assert replay=r, 'Retrying the same training request should return its original result';
  assert (select strength_points=1 and luck_points=0
    from public.bf_care_pet_training where user_id=u and card_id=c),
    'A replay must not allocate the same point twice';

  r:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','luck','request_id',gen_random_uuid()
  ));
  assert (r->>'spent_points')::bigint=2 and (r->>'available_points')::bigint=3
    and (r#>>'{stats,strength}')::bigint=1
    and (r#>>'{stats,luck}')::bigint=1,
    format('Luck may match the total of other trained stats: %s',r);

  begin
    perform public.bf_care_playpen_training('invest',jsonb_build_object(
      'card_id',c,'stat','luck','request_id',gen_random_uuid()
    ));
    raise exception 'Luck was allowed to exceed the other trained stats';
  exception when others then
    if sqlerrm='Luck was allowed to exceed the other trained stats' then raise; end if;
    assert sqlerrm like '%Train another stat before increasing Luck%',
      format('Unexpected Luck-cap error: %s',sqlerrm);
  end;

  r:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','beauty','request_id',gen_random_uuid()
  ));
  assert (r->>'spent_points')::bigint=3 and (r->>'available_points')::bigint=2
    and (r#>>'{stats,beauty}')::bigint=1,
    format('Training another stat should raise the Luck cap: %s',r);

  r:=public.bf_care_playpen_training('invest',jsonb_build_object(
    'card_id',c,'stat','luck','request_id',gen_random_uuid()
  ));
  assert (r->>'spent_points')::bigint=4 and (r->>'available_points')::bigint=1
    and (r#>>'{stats,luck}')::bigint=2,
    format('Luck may rise to match the combined other trained stats: %s',r);

  begin
    perform public.bf_care_playpen_training('invest',jsonb_build_object(
      'card_id',c,'stat','luck','request_id',gen_random_uuid()
    ));
    raise exception 'Luck was allowed above the updated cap';
  exception when others then
    if sqlerrm='Luck was allowed above the updated cap' then raise; end if;
    assert sqlerrm like '%Train another stat before increasing Luck%',
      format('Unexpected updated Luck-cap error: %s',sqlerrm);
  end;

  r:=public.bf_care_playpen_training('state',jsonb_build_object('card_id',c));
  assert (r->>'spent_points')::bigint=4 and (r->>'available_points')::bigint=1
    and (r#>>'{stats,strength}')::bigint=1
    and (r#>>'{stats,beauty}')::bigint=1
    and (r#>>'{stats,luck}')::bigint=2,
    'Rejected Luck investments must not spend a point or change the training totals';
  assert (select level=6 from public.bf_companions where user_id=u and card_id=c),
    'Spending training points must not reduce the pet level';
  assert has_function_privilege('authenticated','public.bf_care_playpen_training(text,jsonb)','EXECUTE');
  assert not has_table_privilege('authenticated','public.bf_care_pet_training','SELECT');
  assert not has_table_privilege('authenticated','public.bf_care_pet_training_events','SELECT');
  raise notice 'PASS: Luck stays at or below combined non-Luck training, cap increases are allowed, and training remains retry-safe.';
end
$test$;

rollback;
