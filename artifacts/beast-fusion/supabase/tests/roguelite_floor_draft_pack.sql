\set ON_ERROR_STOP on
begin;
do $test$
declare
  v_user uuid:=gen_random_uuid();
  v_run uuid;
  v_start jsonb;
  v_result jsonb;
  v_shop jsonb;
  v_draft jsonb;
  v_pack_count integer;
  v_request uuid;
  v_retry_request uuid;
  v_floor integer;
  v_retry_rejected boolean;
  v_purchase_charge integer;
begin
  if current_database()<>'beast_fusion_test' then
    raise exception 'This regression test only runs in beast_fusion_test';
  end if;

  insert into auth.users(id,email,raw_user_meta_data)
  values(v_user,'roguelite-floor-draft-'||v_user||'@test.invalid','{"username":"DraftFloorQA"}');
  perform set_config('request.jwt.claim.sub',v_user::text,true);
  perform set_config('bf.golden_roll_suppressed','on',true);
  perform public.initialize_profile();
  insert into public.bf_wallets(user_id,balance)
  values(v_user,12000)
  on conflict(user_id) do update set balance=12000;

  v_start:=public.bf_roguelite_start(gen_random_uuid());
  v_run:=(v_start->'run'->>'id')::uuid;
  if v_run is null then raise exception 'The Roguelite test run did not start'; end if;

  for v_floor in 1..4 loop
    update public.bf_complex_roguelite_runs set level=v_floor where id=v_run;
    v_shop:=public.bf_roguelite_refresh_shop(v_run);
    select offer into v_draft
    from jsonb_array_elements(v_shop) as offers(offer)
    where offer->>'id'='draft_pack_16';
    if v_draft is null
      or coalesce((v_draft->>'purchased')::boolean,false)
      or v_draft->>'currency'<>'coins'
      or (v_draft->>'cost')::integer<>v_floor*1000 then
      raise exception 'Floor % Draft Pack should be available for % coins: %',
        v_floor,v_floor*1000,v_draft;
    end if;
    update public.bf_complex_roguelite_runs set shop=v_shop where id=v_run;
    select count(*) into v_pack_count
    from jsonb_array_elements(v_shop) as offers(offer)
    where offer->>'kind'='pack';
    if v_pack_count<>3 then
      raise exception 'The floor Draft Pack must not count toward the three rotating packs: %',v_shop;
    end if;

    if v_floor<=3 then
      v_request:=gen_random_uuid();
      v_result:=public.bf_roguelite_action(
        v_request,'buy_shop_item','{"item_id":"draft_pack_16"}'::jsonb
      );
      select amount into v_purchase_charge
      from public.bf_coin_events
      where user_id=v_user and event_key='roguelite-purchase:'||v_request::text;
      if jsonb_array_length(coalesce(v_result->'draft_pack','[]'::jsonb))<>16
        or v_purchase_charge<>-v_floor*1000
        or not exists(
          select 1
          from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
          where offer->>'id'='draft_pack_16'
            and coalesce((offer->>'purchased')::boolean,false)
        ) then
        raise exception 'Floor % Draft Pack mismatch: cards %, wallet expected %, actual %, marked purchased %.',
          v_floor,
          jsonb_array_length(coalesce(v_result->'draft_pack','[]'::jsonb)),
          v_expected_wallet,
          v_wallet_balance,
          exists(
            select 1 from jsonb_array_elements(v_result->'run'->'shop') as offers(offer)
            where offer->>'id'='draft_pack_16'
              and coalesce((offer->>'purchased')::boolean,false)
          );
      end if;

      if v_floor=1 then
        v_retry_rejected:=false;
        v_retry_request:=gen_random_uuid();
        begin
          perform public.bf_roguelite_action(
            v_retry_request,'buy_shop_item','{"item_id":"draft_pack_16"}'::jsonb
          );
        exception when others then
          v_retry_rejected:=true;
        end;
        if not v_retry_rejected or exists(
          select 1 from public.bf_coin_events
          where user_id=v_user and event_key='roguelite-purchase:'||v_retry_request::text
        ) then
          raise exception 'The Draft Pack could be bought more than once on the same floor.';
        end if;
      end if;
    end if;
  end loop;

  raise notice 'PASS: the separate Draft Pack remains available every floor, scales by 1,000 coins per floor, can be bought once per floor, and leaves the three random packs unchanged.';
end
$test$;
rollback;
