begin;

do $test$
declare
  owner_id uuid := gen_random_uuid();
  card_id uuid;
  request_id uuid := gen_random_uuid();
  xp_before integer;
  xp_after integer;
  crate_xp_before integer;
  crate_xp_after integer;
  card_xp_before integer;
  card_xp_after integer;
  previous_card_xp_ids uuid[];
  event_row record;
  expected_award integer;
  result jsonb;
  opening jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data)
    values(owner_id,'crate-xp-'||owner_id::text||'@test.invalid',jsonb_build_object('username','CrateXpTest'));
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform public.initialize_profile();

  select total_xp into xp_before from public.profiles where id=owner_id;
  insert into public.cards(owner_id,name,element,power,category,copies,description,discovery_identity)
    values(owner_id,'Unscaled XP Test','Air',1,'Animal',1,'','crate-xp-unscaled:'||gen_random_uuid())
    returning id into card_id;
  select total_xp into xp_after from public.profiles where id=owner_id;
  if xp_after-xp_before<>25 then
    raise exception 'Non-crate card collection XP changed: expected 25, got %',xp_after-xp_before;
  end if;

  perform set_config('bf.crate_xp_scope_user',owner_id::text,true);
  select total_xp into xp_before from public.profiles where id=owner_id;
  insert into public.cards(owner_id,name,element,power,category,copies,description,discovery_identity)
    values(owner_id,'Scaled First Copy Test','Water',2,'Animal',1,'','crate-xp-first:'||gen_random_uuid())
    returning id into card_id;
  select total_xp into xp_after from public.profiles where id=owner_id;
  if xp_after-xp_before<>19 then
    raise exception 'Crate first-copy XP must be reduced to 19, got %',xp_after-xp_before;
  end if;

  xp_before:=xp_after;
  update public.cards set copies=copies+1 where id=card_id;
  select total_xp into xp_after from public.profiles where id=owner_id;
  if xp_after-xp_before<>4 then
    raise exception 'Crate duplicate-copy XP must be reduced to 4, got %',xp_after-xp_before;
  end if;
  perform set_config('bf.crate_xp_scope_user','',true);

  perform public.bf_credit_coins(owner_id,'crate-xp-test-funds','care',100000,'{}'::jsonb);
  update public.bf_crate_types
    set bonus_drops=jsonb_build_array(jsonb_build_object(
      'kind','resource','key','account_xp','label','Test Account XP',
      'quantity',100,'chance_basis_points',10000
    ))
    where key='wild';

  select coalesce(array_agg(id),'{}'::uuid[]) into previous_card_xp_ids
    from public.bf_card_xp_events where user_id=owner_id;
  select total_xp into crate_xp_before from public.profiles where id=owner_id;
  result:=public.bf_economy_action(
    'buy_crate',
    jsonb_build_object('request_id',request_id,'crate','wild')
  );
  opening:=result->'opening';
  if opening is null or opening='null'::jsonb then
    raise exception 'Crate test action did not return an opening receipt: %',result;
  end if;
  if (opening#>>'{bonus_rewards,0,requested_quantity}')::integer<>100
    or (opening#>>'{bonus_rewards,0,quantity}')::integer<>75 then
    raise exception 'Account-XP crate bonus should record 100 requested and 75 granted: %',opening->'bonus_rewards';
  end if;

  select coalesce(sum(xp_awarded),0)::integer,count(*)::integer
    into card_xp_after,card_xp_before
    from public.bf_card_xp_events
    where user_id=owner_id and not (id=any(previous_card_xp_ids));
  if card_xp_before=0 then
    raise exception 'Opening the crate did not award any card collection XP';
  end if;
  for event_row in
    select copies_awarded,xp_awarded,first_copy
    from public.bf_card_xp_events
    where user_id=owner_id and not (id=any(previous_card_xp_ids))
  loop
    expected_award:=round(
      (event_row.copies_awarded*5 + case when event_row.first_copy then 20 else 0 end)::numeric * 0.75
    )::integer;
    if event_row.xp_awarded<>expected_award then
      raise exception 'Crate card XP was not reduced by 25%%: expected %, got %',
        expected_award,event_row.xp_awarded;
    end if;
  end loop;
  select total_xp into crate_xp_after from public.profiles where id=owner_id;
  if crate_xp_after-crate_xp_before<>card_xp_after+75 then
    raise exception 'Crate XP delta must equal scaled card XP plus 75 bonus XP; got %, expected %',
      crate_xp_after-crate_xp_before,card_xp_after+75;
  end if;

  raise notice 'PASS: non-crate card XP is unchanged; crate card XP and account-XP bonus drops are reduced by 25%%.';
end
$test$;

rollback;
