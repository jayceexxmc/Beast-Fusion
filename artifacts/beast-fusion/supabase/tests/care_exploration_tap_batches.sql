\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_user_id uuid:=gen_random_uuid();
  active_card uuid;
  task_id uuid;
  request_id uuid:=gen_random_uuid();
  result jsonb;
  replay jsonb;
  required_taps integer;
  actual_taps integer;
  rejected boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user_id,v_user_id::text||'@care-tap-batches.test',
    jsonb_build_object('username','CareTapBatch'||left(v_user_id::text,8)));
  perform set_config('request.jwt.claim.sub',v_user_id::text,true);
  perform public.initialize_profile();
  select id into active_card from public.cards
    where owner_id=v_user_id and copies>0 and category='Animal' order by id limit 1;
  assert active_card is not null;
  perform public.bf_care_action('select',jsonb_build_object(
    'card_id',active_card,'request_id',gen_random_uuid()
  ));
  result:=public.bf_care_action('start_explore',jsonb_build_object(
    'request_id',gen_random_uuid()
  ));
  task_id:=(result#>>'{state,exploration,id}')::uuid;
  required_taps:=(result#>>'{state,exploration,required_taps}')::integer;
  assert task_id is not null and required_taps>0;

  begin
    perform public.bf_care_action('tap',jsonb_build_object(
      'task_id',task_id,'count',101,'request_id',gen_random_uuid()
    ));
  exception when others then
    rejected:=sqlerrm='Tap batches must contain 1 to 100 taps';
    if not rejected then raise;end if;
  end;
  assert rejected,'Exploration tap batches above 100 must be rejected.';

  result:=public.bf_care_action('tap',jsonb_build_object(
    'task_id',task_id,'count',100,'request_id',request_id
  ));
  actual_taps:=(result#>>'{state,exploration,taps}')::integer;
  assert actual_taps=least(required_taps,100);
  replay:=public.bf_care_action('tap',jsonb_build_object(
    'task_id',task_id,'count',100,'request_id',request_id
  ));
  assert replay->'event'=result->'event';
  assert (replay#>>'{state,exploration,taps}')::integer=actual_taps;
end
$test$;

rollback;
