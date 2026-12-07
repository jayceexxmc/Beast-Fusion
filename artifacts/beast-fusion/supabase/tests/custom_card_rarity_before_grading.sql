\set ON_ERROR_STOP on
begin;
do $$ begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable test DB required';
  end if;
end $$;

do $test$
declare
  owner_id uuid:=gen_random_uuid();
  other_id uuid:=gen_random_uuid();
  poor_id uuid:=gen_random_uuid();
  custom_card_id uuid:=gen_random_uuid();
  ordinary_card_id uuid:=gen_random_uuid();
  pregraded_custom_card_id uuid:=gen_random_uuid();
  low_balance_card_id uuid:=gen_random_uuid();
  grading_request_id uuid:=gen_random_uuid();
  retry jsonb;
  first_result jsonb;
  balance_before bigint;
  rejected boolean;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (owner_id,owner_id::text||'@custom-rarity-test.invalid','{}'),
    (other_id,other_id::text||'@custom-rarity-other.invalid','{}'),
    (poor_id,poor_id::text||'@custom-rarity-poor.invalid','{}');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.bf_credit_coins(owner_id,'custom-rarity-test-funds','care',5000,'{}'::jsonb);

  insert into public.cards(id,owner_id,name,element,power,category,rarity,copies)
  values
    (custom_card_id,owner_id,'Custom Rarity Test Card','Earth',1,'Animal','common',1),
    (ordinary_card_id,owner_id,'Ordinary Rarity Test Card','Water',1,'Animal','common',1),
    (pregraded_custom_card_id,owner_id,'Already Graded Custom Test Card','Earth',1,'Animal','common',1),
    (low_balance_card_id,poor_id,'Low Balance Custom Test Card','Air',1,'Animal','common',1);
  insert into public.bf_ranked_custom_requests(id,user_id,status,source,period_kind,order_item_index,card_id)
  values
    (gen_random_uuid(),owner_id,'approved','paid','month',1,custom_card_id),
    (gen_random_uuid(),owner_id,'approved','paid','week',1,pregraded_custom_card_id),
    (gen_random_uuid(),poor_id,'approved','paid','month',2,low_balance_card_id);

  balance_before:=(select balance from public.bf_wallets where user_id=owner_id);
  first_result:=public.bf_card_grade_submit_with_rarity(custom_card_id,grading_request_id,null,false,'rare');
  assert first_result->>'new_rarity'='rare' and (first_result->>'rarity_changed')::boolean,
    'A custom card should save its selected rarity with the grading request';
  assert (first_result->>'status')='pending' and (first_result->>'coins_spent')::integer=1000,
    'The ordinary grading fee and pending result should be preserved';
  assert (select rarity='rare' and custom_rarity_change_used from public.cards where id=custom_card_id),
    'The card rarity and one-time marker should persist after the request';
  assert (select request_row.requested_rarity='rare'
    from public.bf_card_grading_requests request_row
    where request_row.user_id=owner_id and request_row.request_id=grading_request_id),
    'The chosen rarity should be bound to its idempotency request';
  assert (select balance=balance_before-1000 from public.bf_wallets where user_id=owner_id),
    'A rarity selection should not add a grading charge';

  retry:=public.bf_card_grade_submit_with_rarity(custom_card_id,grading_request_id,null,false,'rare');
  assert (retry->>'already_applied')::boolean and retry->>'grade_copy_id'=first_result->>'grade_copy_id',
    'Retrying the same request and rarity should recover its original grading result';
  assert (select balance=balance_before-1000 from public.bf_wallets where user_id=owner_id),
    'An idempotent retry must not charge twice';

  rejected:=false;
  begin
    perform public.bf_card_grade_submit_with_rarity(custom_card_id,grading_request_id,null,false,'epic');
    raise exception 'A retry with a different rarity unexpectedly succeeded';
  exception when raise_exception then
    rejected:=sqlerrm='This grading request was already used with a different rarity choice';
  end;
  assert rejected, 'A retry must stay bound to its original rarity selection';

  retry:=public.bf_card_grade_submit_with_rarity(ordinary_card_id,gen_random_uuid(),null,false,null);
  assert retry->>'new_rarity' is null and not (retry->>'rarity_changed')::boolean
    and retry->>'status'='pending',
    'Ordinary grading without a rarity choice should continue to work';
  assert (select rarity='common' and not custom_rarity_change_used from public.cards where id=ordinary_card_id),
    'A standard grading submission should not alter rarity state';

  retry:=public.bf_card_grade_submit_with_rarity(pregraded_custom_card_id,gen_random_uuid(),null,false,null);
  assert retry->>'status'='pending', 'A custom card should still be gradeable without changing its rarity';
  rejected:=false;
  begin
    perform public.bf_card_grade_submit_with_rarity(pregraded_custom_card_id,gen_random_uuid(),null,false,'epic');
    raise exception 'A custom card with a submitted grade unexpectedly changed rarity';
  exception when raise_exception then
    rejected:=sqlerrm='A custom card rarity can only be changed before grading starts';
  end;
  assert rejected and (select rarity='common' and not custom_rarity_change_used from public.cards where id=pregraded_custom_card_id),
    'The rarity change must be unavailable once grading has started';

  rejected:=false;
  begin
    perform public.bf_card_grade_submit_with_rarity(custom_card_id,gen_random_uuid(),null,false,'epic');
    raise exception 'A second rarity change unexpectedly succeeded';
  exception when raise_exception then
    rejected:=sqlerrm='This custom card has already used its one-time rarity change';
  end;
  assert rejected, 'A new request must not reuse a custom card’s one-time change';

  rejected:=false;
  begin
    perform public.bf_card_grade_submit_with_rarity(ordinary_card_id,gen_random_uuid(),null,false,'rare');
    raise exception 'A non-custom card unexpectedly changed rarity';
  exception when raise_exception then
    rejected:=sqlerrm='Only your own custom cards can use this one-time rarity change';
  end;
  assert rejected and (select rarity='common' and not custom_rarity_change_used from public.cards where id=ordinary_card_id),
    'Non-custom cards must not be eligible';

  perform set_config('request.jwt.claim.sub',other_id::text,true);
  rejected:=false;
  begin
    perform public.bf_card_grade_submit_with_rarity(custom_card_id,gen_random_uuid(),null,false,'epic');
    raise exception 'Another player unexpectedly changed the card';
  exception when raise_exception then
    rejected:=sqlerrm='You no longer own this card';
  end;
  assert rejected, 'Only the owner may request a rarity change';

  perform set_config('request.jwt.claim.sub',poor_id::text,true);
  perform public.bf_credit_coins(poor_id,'custom-rarity-low-balance-funds','care',500,'{}'::jsonb);
  rejected:=false;
  begin
    perform public.bf_card_grade_submit_with_rarity(low_balance_card_id,gen_random_uuid(),null,false,'epic');
    raise exception 'A grading request without enough coins unexpectedly succeeded';
  exception when raise_exception then
    rejected:=sqlerrm='BFA grading costs 1,000 coins. Your balance is too low.';
  end;
  assert rejected, 'Insufficient funds should still reject grading';
  assert (select rarity='common' and not custom_rarity_change_used from public.cards where id=low_balance_card_id),
    'A failed grading request must roll back the rarity change and leave it available';

  raise notice 'PASS: owner-only custom rarity choice, persisted one-time use, idempotent retry, ordinary grading price, and rollback on failed grading.';
end
$test$;
rollback;
