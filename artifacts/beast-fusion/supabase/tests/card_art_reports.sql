\set ON_ERROR_STOP on
begin;

do $test$
declare
  test_admin_id uuid := gen_random_uuid();
  test_other_admin_id uuid := gen_random_uuid();
  test_reporter_id uuid := gen_random_uuid();
  test_other_id uuid := gen_random_uuid();
  test_request_id uuid := gen_random_uuid();
  test_report_id uuid;
  test_again_id uuid;
  test_second_report_id uuid;
  test_message_count integer;
  test_result jsonb;
  test_card jsonb := jsonb_build_object(
    'card_key', 'animal:art-report-fixture',
    'id', 'art-report-fixture',
    'name', 'Art Report Fixture',
    'category', 'Animal',
    'rarity', 'rare',
    'element', 'Earth',
    'power', 4,
    'shared_image_path', 'shared:fixture/art-report.png'
  );
  test_denied boolean;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values
    (test_admin_id, test_admin_id::text || '@art-report.test', '{"username":"ArtReportAdmin"}'),
    (test_other_admin_id, test_other_admin_id::text || '@art-report.test', '{"username":"ArtReportAdminTwo"}'),
    (test_reporter_id, test_reporter_id::text || '@art-report.test', '{"username":"ArtReporter"}'),
    (test_other_id, test_other_id::text || '@art-report.test', '{"username":"ArtOther"}');
  insert into public.bf_admin_users(user_id)
  values (test_admin_id), (test_other_admin_id);

  perform set_config('request.jwt.claim.sub', test_reporter_id::text, true);
  test_result := public.bf_card_art_report_create(test_request_id, test_card, 'The crop cuts off the animal');
  test_report_id := (test_result->>'id')::uuid;
  assert (test_result->>'already_applied')::boolean = false;
  assert (select report.art_path = 'shared:fixture/art-report.png'
    from public.bf_card_art_reports report where report.id = test_report_id);
  assert (select report.status = 'pending'
    from public.bf_card_art_reports report where report.id = test_report_id);

  test_result := public.bf_card_art_report_create(test_request_id, test_card, 'The crop cuts off the animal');
  test_again_id := (test_result->>'id')::uuid;
  assert test_again_id = test_report_id, 'Retrying the same request returns its saved report';
  assert (test_result->>'already_applied')::boolean = true;

  select count(*) into test_message_count
  from public.bf_inbox_recipients recipient
  join public.bf_inbox_messages message on message.id = recipient.message_id
  where message.request_payload->>'kind' = 'card_art_report'
    and message.request_payload->>'report_id' = test_report_id::text;
  assert test_message_count = 2, 'Every admin receives one Inbox notice for the report';
  assert exists (
    select 1 from public.bf_inbox_messages message
    where message.request_payload->>'report_id' = test_report_id::text
      and message.action_path = '/admin?art-report=' || test_report_id::text
  ), 'The admin Inbox notice opens the matching report';

  test_denied := false;
  begin
    perform public.bf_card_art_report_create(gen_random_uuid(), test_card, '');
  exception when others then
    test_denied := true;
  end;
  assert test_denied, 'The same player cannot create a second active report for the same artwork';

  test_denied := false;
  begin
    perform public.bf_card_art_reports_admin(null);
  exception when others then
    test_denied := true;
  end;
  assert test_denied, 'Players cannot read the admin report queue';

  perform set_config('request.jwt.claim.sub', test_admin_id::text, true);
  test_result := public.bf_card_art_reports_admin(test_report_id);
  assert jsonb_array_length(test_result->'reports') = 1;
  assert test_result->'reports'->0->>'card_name' = 'Art Report Fixture';
  assert test_result->'reports'->0->>'reporter_name' = 'ArtReporter';
  assert jsonb_array_length(test_result->'muted_users') = 0;

  perform public.bf_card_art_report_mute(test_reporter_id, true, 'Repeated false reports');
  test_result := public.bf_card_art_reports_admin(test_report_id);
  assert (test_result->'reports'->0->>'muted')::boolean, 'The queue displays the reporter mute state';
  assert jsonb_array_length(test_result->'muted_users') = 1;

  perform set_config('request.jwt.claim.sub', test_reporter_id::text, true);
  test_denied := false;
  begin
    perform public.bf_card_art_report_create(gen_random_uuid(), test_card || '{"card_key":"animal:muted-test","id":"muted-test","name":"Muted Fixture"}', '');
  exception when others then
    test_denied := true;
  end;
  assert test_denied, 'Muted users cannot submit more art reports';

  perform set_config('request.jwt.claim.sub', test_admin_id::text, true);
  perform public.bf_card_art_report_mute(test_reporter_id, false, '');
  test_result := public.bf_card_art_report_mute(test_reporter_id, false, '');
  assert (test_result->>'muted')::boolean = false;

  test_result := public.bf_card_art_report_review(test_report_id, 'resolved');
  assert test_result->>'status' = 'resolved';
  test_result := public.bf_card_art_report_review(test_report_id, 'resolved');
  assert (test_result->>'already_applied')::boolean, 'Resolving a report again is safe';

  perform set_config('request.jwt.claim.sub', test_other_id::text, true);
  test_second_report_id := (public.bf_card_art_report_create(
    gen_random_uuid(),
    test_card || '{"card_key":"animal:second-player","id":"second-player","name":"Second Player Fixture"}',
    ''
  )->>'id')::uuid;
  assert exists (select 1 from public.bf_card_art_reports report where report.id = test_second_report_id and report.status = 'pending');

  assert not has_function_privilege('anon', 'public.bf_card_art_report_create(uuid,jsonb,text)', 'EXECUTE');
  assert has_function_privilege('authenticated', 'public.bf_card_art_report_create(uuid,jsonb,text)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.bf_card_art_reports_admin(uuid)', 'EXECUTE');
  raise notice 'PASS: card art reports notify all admins, remain rate-limited, and support admin-only review mutes.';
end
$test$;

rollback;
