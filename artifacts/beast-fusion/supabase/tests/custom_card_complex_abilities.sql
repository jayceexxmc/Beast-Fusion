begin;

do $test$
declare
  player_id uuid := gen_random_uuid();
  other_player_id uuid := gen_random_uuid();
  admin_id uuid := gen_random_uuid();
  normal_ability_id text;
  alternate_ability_id text;
  fakimal_ability_id text;
  voucher_id uuid;
  submission_id uuid := gen_random_uuid();
  approved_card_id uuid;
  one_time_card_id uuid;
  one_time_request_id uuid;
  ability_request_id uuid;
  decline_request_id uuid;
  state_result jsonb;
begin
  select id into normal_ability_id
  from public.bf_complex_ability_catalog
  where not fakimal_only
  order by sort_order, id
  limit 1;
  select id into alternate_ability_id
  from public.bf_complex_ability_catalog
  where not fakimal_only and id <> normal_ability_id
  order by sort_order, id
  limit 1;
  select id into fakimal_ability_id
  from public.bf_complex_ability_catalog
  where fakimal_only
  order by sort_order, id
  limit 1;
  assert normal_ability_id is not null and alternate_ability_id is not null,
    'The regular Complex Mode catalog must contain at least two abilities';

  insert into auth.users(id, email, raw_user_meta_data) values
    (player_id, 'custom-card-ability-player@test.invalid', '{"username":"AbilityPlayer"}'),
    (other_player_id, 'custom-card-ability-other@test.invalid', '{"username":"OtherAbilityPlayer"}'),
    (admin_id, 'custom-card-ability-admin@test.invalid', '{"username":"AbilityAdmin"}');

  perform set_config('request.jwt.claim.sub', player_id::text, true);
  perform public.initialize_profile();

  insert into public.bf_ranked_custom_requests(
    user_id, month, source, status, image_path
  ) values (
    player_id, null, 'paid', 'available', 'custom-cards/' || player_id::text || '/proposal.png'
  ) returning id into voucher_id;

  insert into storage.objects(bucket_id, name, owner_id, metadata)
  values (
    'catalog-art',
    'custom-cards/' || player_id::text || '/proposal.png',
    player_id::text,
    '{"mimetype":"image/png","size":512}'::jsonb
  );

  perform public.bf_ranked_action('submit_custom', jsonb_build_object(
    'request_id', submission_id,
    'id', voucher_id,
    'name', 'Ability Test Creature',
    'description', 'A friendly creature for the custom card ability test.',
    'power', 4,
    'element', 'Air',
    'complex_ability_id', normal_ability_id,
    'image_path', 'custom-cards/' || player_id::text || '/proposal.png',
    'rarity', 'mythical',
    'crop_x', 50,
    'crop_y', 50,
    'is_public', false
  ));
  assert (
    select status = 'pending' and complex_ability_id = normal_ability_id
    from public.bf_ranked_custom_requests where id = voucher_id
  ), 'Custom-card submission must persist its selected ability';

  insert into public.bf_admin_users(user_id) values (admin_id);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.bf_ranked_custom_review(voucher_id, true, 'Approved for the creator.');
  select card_id into approved_card_id
  from public.bf_ranked_custom_requests where id = voucher_id;
  assert approved_card_id is not null;
  assert (
    select complex_ability_id = normal_ability_id
    from public.cards where id = approved_card_id and owner_id = player_id
  ), 'Approval must apply the selected ability to the created card';

  -- The creator gets one atomic change; a second change and another account
  -- cannot bypass the server-side ownership/use-once checks.
  perform set_config('request.jwt.claim.sub', player_id::text, true);
  insert into public.cards(owner_id, name, element, power, category, rarity, copies, description)
  values (player_id, 'One-Time Ability Card', 'Water', 3, 'Animal', 'mythical', 1, 'Test the one-time ability control.')
  returning id into one_time_card_id;
  insert into public.bf_ranked_custom_requests(
    user_id, month, source, status, name, description, power, element, rarity, image_path, card_id, complex_ability_id
  ) values (
    player_id, null, 'paid', 'approved', 'One-Time Ability Card', 'Test the one-time ability control.',
    3, 'Water', 'mythical', 'custom-cards/ability-change.png', one_time_card_id, normal_ability_id
  ) returning id into one_time_request_id;

  state_result := public.bf_custom_card_complex_ability_state(one_time_card_id);
  assert (state_result->>'can_manage')::boolean and state_result->>'complex_ability_id' = normal_ability_id;
  state_result := public.bf_set_custom_card_complex_ability(one_time_card_id, alternate_ability_id);
  assert (state_result->>'change_used')::boolean
    and state_result->>'complex_ability_id' = alternate_ability_id;
  assert (
    select complex_ability_id = alternate_ability_id from public.cards where id = one_time_card_id
  ), 'One-time change must update the actual card';

  begin
    perform public.bf_set_custom_card_complex_ability(one_time_card_id, normal_ability_id);
    raise exception 'A second ability change was accepted';
  exception when raise_exception then
    assert sqlerrm like '%already used its one ability change%';
  end;

  if fakimal_ability_id is not null then
    begin
      perform public.bf_set_custom_card_complex_ability(one_time_card_id, fakimal_ability_id);
      raise exception 'A Fakimal-only ability was accepted for a regular custom card';
    exception when raise_exception then
      assert sqlerrm like '%implemented regular Complex Mode ability%';
    end;
  end if;

  perform set_config('request.jwt.claim.sub', other_player_id::text, true);
  perform public.initialize_profile();
  state_result := public.bf_custom_card_complex_ability_state(one_time_card_id);
  assert not (state_result->>'can_manage')::boolean, 'Other players must not get creator controls';
  begin
    perform public.bf_set_custom_card_complex_ability(one_time_card_id, normal_ability_id);
    raise exception 'Another player changed the custom card ability';
  exception when raise_exception then
    assert sqlerrm like '%not in your collection%';
  end;

  -- Ability ideas have their own moderation queue and Inbox feedback. Approval
  -- is explicitly only approval for later implementation.
  perform set_config('request.jwt.claim.sub', player_id::text, true);
  ability_request_id := (public.bf_submit_complex_ability_request(
    'Test Aurora Pulse',
    'Give two random allied cards one extra power at the end of the turn.'
  )->>'id')::uuid;
  assert exists (
    select 1 from public.bf_complex_ability_requests
    where id = ability_request_id and status = 'pending' and user_id = player_id
  );

  begin
    perform public.bf_admin_complex_ability_requests();
    raise exception 'A non-admin read the ability moderation queue';
  exception when raise_exception then
    assert sqlerrm like '%Administrator access required%';
  end;

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  assert exists (
    select 1 from jsonb_array_elements(public.bf_admin_complex_ability_requests()) request
    where request->>'id' = ability_request_id::text
  ), 'Admins must see pending ideas in the review queue';
  perform public.bf_review_complex_ability_request(
    ability_request_id, 'changes_requested', 'Please clarify whether a card can receive this more than once.'
  );
  assert exists (
    select 1 from public.bf_inbox_recipients recipient
    join public.bf_inbox_messages message on message.id = recipient.message_id
    where recipient.user_id = player_id
      and message.title = 'Changes requested for your ability'
      and message.body like '%clarify whether a card%'
  ), 'Requested changes must be delivered to the creator Inbox';

  perform set_config('request.jwt.claim.sub', player_id::text, true);
  perform public.bf_submit_complex_ability_request(
    'Test Aurora Pulse Revised',
    'Give two random allied cards one extra power once at the end of the turn.',
    ability_request_id
  );
  assert exists (
    select 1 from public.bf_complex_ability_requests
    where id = ability_request_id and status = 'pending' and name = 'Test Aurora Pulse Revised'
  ), 'A changes-requested design must be editable and resubmittable';

  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.bf_review_complex_ability_request(
    ability_request_id, 'approved', 'Queued for separate implementation.'
  );
  assert exists (
    select 1 from jsonb_array_elements(public.bf_admin_complex_ability_requests()) request
    where request->>'id' = ability_request_id::text and request->>'status' = 'approved'
  ), 'Approved designs must remain visible in the admin implementation queue';
  assert exists (
    select 1 from public.bf_inbox_recipients recipient
    join public.bf_inbox_messages message on message.id = recipient.message_id
    where recipient.user_id = player_id
      and message.title = 'Complex Mode ability approved'
      and message.body like '%approved for implementation%'
      and message.body like '%after its game mechanics are added%'
  ), 'Approval must explain that implementation is a separate step';

  perform set_config('request.jwt.claim.sub', player_id::text, true);
  decline_request_id := (public.bf_submit_complex_ability_request(
    'Test Declined Idea',
    'A second idea used to verify that decline feedback reaches its creator.'
  )->>'id')::uuid;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform public.bf_review_complex_ability_request(decline_request_id, 'declined', 'This overlaps an existing ability.');
  assert exists (
    select 1 from public.bf_inbox_recipients recipient
    join public.bf_inbox_messages message on message.id = recipient.message_id
    where recipient.user_id = player_id
      and message.title = 'Complex Mode ability request declined'
      and message.body like '%overlaps an existing ability%'
  ), 'Decline feedback must be delivered to the creator Inbox';

  raise notice 'PASS: custom-card abilities are selected and applied, creators get one secure change, and ability request decisions return actionable Inbox feedback.';
end
$test$;

rollback;
