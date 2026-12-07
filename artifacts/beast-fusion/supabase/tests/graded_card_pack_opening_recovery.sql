\set ON_ERROR_STOP on
begin;
set local statement_timeout='60s';

do $guard$
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end
$guard$;

do $test$
declare
  u uuid := gen_random_uuid();
  purchase_request uuid := gen_random_uuid();
  open_one uuid := gen_random_uuid();
  open_two uuid := gen_random_uuid();
  open_three uuid := gen_random_uuid();
  purchase_result jsonb;
  result jsonb;
  paid_balance bigint;
  copies_after_two bigint;
  copies_after_replay bigint;
begin
  insert into auth.users(id,email,raw_user_meta_data) values (
    u,
    'graded-pack-recovery-'||u::text||'@game.test',
    jsonb_build_object('username','GradedRecovery'||substr(replace(u::text,'-',''),1,8))
  );
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance) values(u,1000000)
  on conflict(user_id) do update set balance=excluded.balance;

  purchase_result := public.bf_purchase_graded_card_inventory(purchase_request,3,10);
  paid_balance := (select balance from public.bf_wallets where user_id=u);
  if (select remaining_quantity from public.bf_graded_card_pack_inventory
      where purchase_request_id=purchase_request)<>3 then
    raise exception 'The three purchased graded packs were not recorded';
  end if;

  perform public.bf_open_crate_inventory_item(open_one,'graded_card',false);
  perform public.bf_open_crate_inventory_item(open_two,'graded_card',false);
  if (select remaining_quantity from public.bf_graded_card_pack_inventory
      where purchase_request_id=purchase_request)<>1 then
    raise exception 'Opening two packs did not leave exactly one unopened pack';
  end if;

  copies_after_two := coalesce((select sum(copies) from public.cards where owner_id=u),0);
  if (select count(*) from public.bf_crate_inventory_opens
      where user_id=u and request_id in(open_one,open_two))<>2 then
    raise exception 'The first two graded pack receipts were not saved separately';
  end if;

  result := public.bf_open_crate_inventory_item(open_one,'graded_card',false);
  if coalesce((result->'change'->>'already_applied')::boolean,false) is not true then
    raise exception 'Replaying the first graded pack did not return its saved receipt';
  end if;
  result := public.bf_open_crate_inventory_item(open_two,'graded_card',false);
  if coalesce((result->'change'->>'already_applied')::boolean,false) is not true then
    raise exception 'Replaying the second graded pack did not return its saved receipt';
  end if;
  copies_after_replay := coalesce((select sum(copies) from public.cards where owner_id=u),0);
  if copies_after_replay<>copies_after_two
    or (select remaining_quantity from public.bf_graded_card_pack_inventory
        where purchase_request_id=purchase_request)<>1 then
    raise exception 'Replaying saved graded pack openings changed cards or inventory';
  end if;

  perform public.bf_open_crate_inventory_item(open_three,'graded_card',false);
  if (select remaining_quantity from public.bf_graded_card_pack_inventory
      where purchase_request_id=purchase_request)<>0 then
    raise exception 'The final pack did not consume the last saved grade target';
  end if;

  foreach result in array array[
    public.bf_open_crate_inventory_item(open_one,'graded_card',false),
    public.bf_open_crate_inventory_item(open_two,'graded_card',false),
    public.bf_open_crate_inventory_item(open_three,'graded_card',false)
  ] loop
    if coalesce((result->'change'->>'already_applied')::boolean,false) is not true then
      raise exception 'A completed graded pack was not replayed from its saved receipt';
    end if;
  end loop;

  perform public.bf_purchase_graded_card_inventory(purchase_request,3,10);
  if (select balance from public.bf_wallets where user_id=u)<>paid_balance then
    raise exception 'Retrying the purchase charged coins a second time';
  end if;
  if (select remaining_quantity from public.bf_graded_card_pack_inventory
      where purchase_request_id=purchase_request)<>0
    or (select count(*) from public.bf_crate_inventory_opens
        where user_id=u and request_id in(open_one,open_two,open_three))<>3
    or coalesce((select sum(copies) from public.cards where owner_id=u),0)<>copies_after_two+1 then
    raise exception 'The completed graded batch was duplicated or left unopened stock';
  end if;

  raise notice 'PASS: partial graded-pack openings replay saved receipts, preserve unopened stock, and do not charge or grant twice.';
end
$test$;

rollback;
