begin;

do $test$
declare
  player_id uuid:=gen_random_uuid();
  v_request_id uuid;
  approved_card_id uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(player_id,'custom-inbox-review@test.invalid','{"username":"CustomReviewTest"}');
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  perform public.initialize_profile();

  insert into public.bf_ranked_custom_requests(
    user_id,month,source,status,name,description,power,element,rarity,image_path,is_public
  ) values(
    player_id,date '1960-01-04','ranked','pending','Review Test Card',
    'A test-only custom card proposal.',5,'Air','mythical','test/custom-review.png',false
  ) returning id into v_request_id;

  begin
    perform public.bf_ranked_admin_requests();
    raise exception 'Non-admin read the custom-card review queue';
  exception when raise_exception then
    assert sqlerrm like '%Administrator access required%';
  end;

  begin
    perform public.bf_ranked_custom_review(v_request_id,true,'');
    raise exception 'Non-admin approved a custom card';
  exception when raise_exception then
    assert sqlerrm like '%Administrator access required%';
  end;

  insert into public.bf_admin_users(user_id) values(player_id);
  perform public.bf_ranked_custom_review(v_request_id,true,'');
  perform public.bf_ranked_custom_review(v_request_id,true,'Retry after uncertain response');

  select card_id into approved_card_id
    from public.bf_ranked_custom_requests
    where id=v_request_id and status='approved';
  assert approved_card_id is not null;
  assert (
    select count(*)=1 from public.cards
    where id=approved_card_id and owner_id=player_id and name='Review Test Card'
  );
  assert (
    select count(*)=1
    from public.bf_inbox_recipients recipient
    join public.bf_inbox_messages message on message.id=recipient.message_id
    where recipient.user_id=player_id
      and message.title='Custom card approved'
      and message.request_payload->>'request_id'=v_request_id::text
  );

  raise notice 'PASS: only admins can read/approve, approval preserves owner, retry creates one card and one player Inbox result.';
end
$test$;

rollback;
