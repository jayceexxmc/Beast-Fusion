begin;

do $test$
declare
  u uuid:=gen_random_uuid();
  c uuid;
  result_value jsonb;
  repeated_value jsonb;
  explore_task text;
  finish_request uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email,raw_user_meta_data)
  values(u,u::text||'@explore-inbox.test',jsonb_build_object('username','ExploreInbox'||left(u::text,8)));
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();

  select id into c
  from public.cards
  where owner_id=u and category='Animal'
  order by id
  limit 1;
  assert c is not null, 'The test player needs a starter animal';

  perform public.bf_care_action('select',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  result_value:=public.bf_care_action('start_explore',jsonb_build_object('card_id',c,'request_id',gen_random_uuid()));
  explore_task:=result_value->'state'->'exploration'->>'id';
  assert explore_task is not null, 'Starting an expedition should create a pet exploration task';

  update public.bf_care_pet_slots
  set exploration=jsonb_set(exploration,'{ends_at}',to_jsonb(clock_timestamp()-interval '1 second'),true)
  where user_id=u and card_id=c;
  update public.bf_care_active
  set exploration=jsonb_set(exploration,'{ends_at}',to_jsonb(clock_timestamp()-interval '1 second'),true)
  where user_id=u;

  result_value:=public.bf_care_action('finish_explore',jsonb_build_object(
    'task_id',explore_task,'request_id',finish_request
  ));
  assert result_value->'event' is not null, 'Returning home should preserve the trip result';
  assert (
    select count(*)=1 and bool_and(
      m.title='Your pet is back from exploring'
      and m.action_path='/minigames/care'
      and m.body like '%is back from exploring.%'
    )
    from public.bf_inbox_recipients r
    join public.bf_inbox_messages m on m.id=r.message_id
    where r.user_id=u
      and m.request_payload->>'kind'='care_exploration_return'
      and m.request_payload->>'notice_id'='exploration:'||explore_task
  ), 'Bringing the pet home should send one Inbox message with the trip summary';

  repeated_value:=public.bf_care_action('finish_explore',jsonb_build_object(
    'task_id',explore_task,'request_id',finish_request
  ));
  assert repeated_value->'event'=result_value->'event', 'Retrying the same action should replay its result';
  assert (
    select count(*)=1
    from public.bf_inbox_recipients r
    join public.bf_inbox_messages m on m.id=r.message_id
    where r.user_id=u
      and m.request_payload->>'kind'='care_exploration_return'
      and m.request_payload->>'notice_id'='exploration:'||explore_task
  ), 'A retried exploration return must not create a duplicate Inbox message';
end
$test$;

rollback;
