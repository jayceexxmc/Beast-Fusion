\set ON_ERROR_STOP on
begin;

do $$
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end $$;

do $seeded_cosmetic_randomness$
declare
  definition text := pg_get_functiondef('public.bf_crate_bonus_item_drops()'::regprocedure);
begin
  if position($fragment$public.bf_cosmetic_catalog.kind||':'||public.bf_cosmetic_catalog.key$fragment$ in definition) = 0 then
    raise exception 'Seeded random cosmetic selection still has ambiguous column references';
  end if;
end
$seeded_cosmetic_randomness$;

do $test$
declare
  buyer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  gift_owner uuid := gen_random_uuid();
  purchase_request uuid := gen_random_uuid();
  live_request uuid := gen_random_uuid();
  reveal_request uuid := gen_random_uuid();
  result jsonb;
  prepared jsonb;
  repeated jsonb;
  queued_id text;
  cards_after_preload integer;
begin
  insert into auth.users(id, email, raw_user_meta_data, is_anonymous)
  values
    (buyer, 'preload-buyer@game.test', '{"username":"PreloadBuyer"}', false),
    (guest, 'preload-guest@game.test', '{"username":"PreloadGuest"}', true),
    (gift_owner, 'preload-gift@game.test', '{"username":"PreloadGift"}', false);

  insert into public.bf_wallets(user_id, balance) values (buyer, 10000);
  insert into public.bf_crate_inventory(user_id, crate_key, quantity)
  values (gift_owner, 'wild', 1), (guest, 'wild', 1);

  perform set_config('request.jwt.claim.sub', buyer::text, true);
  result := public.bf_preload_next_purchased_crate('wild');
  if result->>'skipped' <> 'inactive' then
    raise exception 'A new account without recent activity was not gated';
  end if;
  perform public.bf_record_crate_preload_activity();
  result := public.bf_preload_next_purchased_crate('wild');
  if coalesce((result->>'prepared')::boolean, false)
    or (select count(*) from public.bf_crate_openings where user_id = buyer) <> 0 then
    raise exception 'A preload was processed before the player purchased a crate';
  end if;

  result := public.bf_purchase_crate_inventory(purchase_request, 1, 'wild');
  if coalesce((result#>>'{change,already_applied}')::boolean, true) then
    raise exception 'The purchased-crate fixture was not newly purchased';
  end if;

  result := public.bf_open_crate_inventory_item(live_request, 'wild', false);
  if result#>>'{opening,id}' is null
    or coalesce((result#>>'{change,already_applied}')::boolean, true)
    or (result#>>'{quick_state,crate_stock}')::integer <> 0
    or (select count(*) from public.bf_crate_openings where user_id = buyer) <> 1 then
    raise exception 'A purchased crate without a preload did not open in real time';
  end if;

  purchase_request := gen_random_uuid();
  result := public.bf_purchase_crate_inventory(purchase_request, 1, 'wild');
  if coalesce((result#>>'{change,already_applied}')::boolean, true) then
    raise exception 'The second purchased-crate fixture was not newly purchased';
  end if;

  prepared := public.bf_preload_next_purchased_crate('wild');
  if not coalesce((prepared->>'prepared')::boolean, false) then
    raise exception 'A purchased crate was not preloaded: %', prepared;
  end if;
  if jsonb_typeof(prepared->'finish_card_ids') <> 'array' then
    raise exception 'A prepared crate did not return finish-copy IDs for notification suppression';
  end if;

  select opening->>'id' into queued_id
  from public.bf_crate_opening_preloads
  where user_id = buyer and crate_key = 'wild';
  if exists (
    select 1
    from jsonb_array_elements_text(prepared->'finish_card_ids') finish_id
    where not exists (
      select 1
      from public.bf_crate_opening_preloads preload
      cross join lateral jsonb_array_elements(preload.opening->'cards') card
      where preload.user_id = buyer
        and preload.opening->>'id' = queued_id
        and card->>'id' = finish_id
        and (
          coalesce((card->>'is_golden')::boolean, false)
          or coalesce((card->>'is_monochrome')::boolean, false)
        )
    )
  ) then
    raise exception 'Preload finish IDs do not match finished cards in the saved opening';
  end if;

  select coalesce(sum(copies), 0)::integer into cards_after_preload
  from public.cards where owner_id = buyer;

  if queued_id is null
    or (select quantity from public.bf_crate_inventory where user_id = buyer and crate_key = 'wild') <> 0
    or (public.bf_economy_state()#>>'{crate_inventory,wild}')::integer <> 1
    or exists (
      select 1 from jsonb_array_elements(public.bf_economy_state()->'openings') opening
      where opening->>'id' = queued_id
    )
    or (select count(*) from public.bf_crate_openings where user_id = buyer) <> 2
    or (select count(*) from public.bf_crate_inventory_opens where user_id = buyer) <> 1 then
    raise exception 'The prepared reward was not kept private while its purchased crate remained unopened';
  end if;

  perform set_config('request.jwt.claim.sub', gift_owner::text, true);
  perform public.bf_record_crate_preload_activity();
  prepared := public.bf_preload_next_purchased_crate('wild');
  if coalesce((prepared->>'prepared')::boolean, false)
    or (select count(*) from public.bf_crate_openings where user_id = gift_owner) <> 0 then
    raise exception 'Unpurchased crate inventory was processed';
  end if;

  perform set_config('request.jwt.claim.sub', guest::text, true);
  prepared := public.bf_preload_next_purchased_crate('wild');
  if prepared->>'skipped' <> 'guest'
    or (select count(*) from public.bf_crate_openings where user_id = guest) <> 0 then
    raise exception 'A guest account received a crate preload';
  end if;

  perform set_config('request.jwt.claim.sub', buyer::text, true);
  result := public.bf_open_crate_inventory_item(reveal_request, 'wild', false);
  if result#>>'{opening,id}' <> queued_id
    or coalesce((result#>>'{change,already_applied}')::boolean, true)
    or (result#>>'{quick_state,crate_stock}')::integer <> 0
    or (select count(*) from public.bf_crate_opening_preloads where user_id = buyer) <> 0
    or (select count(*) from public.bf_crate_inventory_opens where user_id = buyer and request_id = reveal_request) <> 1 then
    raise exception 'The reveal did not return the preloaded opening exactly once';
  end if;

  repeated := public.bf_open_crate_inventory_item(reveal_request, 'wild', false);
  if repeated#>>'{opening,id}' <> queued_id
    or not coalesce((repeated#>>'{change,already_applied}')::boolean, false)
    or (select coalesce(sum(copies), 0)::integer from public.cards where owner_id = buyer) <> cards_after_preload
    or (select count(*) from public.bf_crate_openings where user_id = buyer) <> 2 then
    raise exception 'Retrying a revealed preload duplicated or changed its reward';
  end if;

  if has_function_privilege('anon', 'public.bf_preload_next_purchased_crate(text)', 'execute')
    or not has_function_privilege('authenticated', 'public.bf_preload_next_purchased_crate(text)', 'execute')
    or has_function_privilege('anon', 'public.bf_record_crate_preload_activity()', 'execute')
    or not has_function_privilege('authenticated', 'public.bf_record_crate_preload_activity()', 'execute')
    or has_table_privilege('authenticated', 'public.bf_crate_opening_preloads', 'select') then
    raise exception 'Preload RPC or private reward queue permissions are incorrect';
  end if;

  raise notice 'PASS: purchased-only preparation, guest exclusion, hidden results, stock counts, and idempotent reveal.';
end
$test$;

do $batch_test$
declare
  buyer uuid := gen_random_uuid();
  purchase_request uuid := gen_random_uuid();
  batch_request uuid := gen_random_uuid();
  purchase jsonb;
  prepared jsonb;
  opened jsonb;
  repeated jsonb;
  queued_id text;
begin
  insert into auth.users(id, email, raw_user_meta_data, is_anonymous)
  values (buyer, 'preload-batch@game.test', '{"username":"PreloadBatch"}', false);
  insert into public.bf_wallets(user_id, balance) values (buyer, 10000);
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  perform public.bf_record_crate_preload_activity();

  purchase := public.bf_purchase_crate_inventory(purchase_request, 2, 'wild');
  prepared := public.bf_preload_next_purchased_crate('wild');
  if not coalesce((prepared->>'prepared')::boolean, false) then
    raise exception 'Batch fixture did not prepare a purchased crate';
  end if;
  perform set_config('bf.defer_crate_state', '', true);
  if coalesce((public.bf_economy_state()->'crate_preload_counts'->>'wild')::integer, 0) <> 1 then
    raise exception 'Economy state did not report the prepared-crate count';
  end if;
  select opening->>'id' into queued_id
  from public.bf_crate_opening_preloads
  where user_id = buyer and crate_key = 'wild';

  begin
    perform public.bf_open_preloaded_crate_batch(batch_request, 2, 'wild');
    raise exception 'Prepared-only batch accepted a partially prepared quantity';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'Not enough prepared crate rewards' then
      raise;
    end if;
  end;
  if (select count(*) from public.bf_crate_inventory_opens where user_id = buyer) <> 0
    or (select count(*) from public.bf_crate_opening_preloads where user_id = buyer and crate_key = 'wild') <> 1 then
    raise exception 'Rejected prepared-only batch changed crate inventory';
  end if;

  prepared := public.bf_preload_next_purchased_crate('wild');
  perform set_config('bf.defer_crate_state', '', true);
  if not coalesce((prepared->>'prepared')::boolean, false)
    or coalesce((public.bf_economy_state()->'crate_preload_counts'->>'wild')::integer, 0) <> 2
    or (select count(*) from public.bf_crate_opening_preloads where user_id = buyer and crate_key = 'wild') <> 2 then
    raise exception 'Second prepared crate was not reflected in economy state';
  end if;

  opened := public.bf_open_preloaded_crate_batch(batch_request, 2, 'wild');
  if jsonb_array_length(opened->'openings') <> 2
    or opened#>>'{openings,0,id}' <> queued_id
    or (opened#>>'{quick_state,crate_stock}')::integer <> 0
    or (select count(*) from public.bf_crate_opening_preloads where user_id = buyer) <> 0
    or (select count(*) from public.bf_crate_inventory_opens where user_id = buyer and request_id = batch_request) <> 1 then
    raise exception 'Batch open did not consume the prepared reward and remaining stock';
  end if;

  repeated := public.bf_open_preloaded_crate_batch(batch_request, 2, 'wild');
  if not coalesce((repeated#>>'{change,already_applied}')::boolean, false)
    or repeated#>>'{openings,0,id}' <> queued_id
    or jsonb_array_length(repeated->'openings') <> 2 then
    raise exception 'Batch retry did not return the original receipts';
  end if;
end
$batch_test$;

do $pre_purchase_escrow_test$
declare
  buyer uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
  purchase_request uuid := gen_random_uuid();
  selected_key text;
  before_cards integer;
  before_balance integer;
  before_food integer;
  before_openings integer;
  prepared jsonb;
  purchase jsonb;
  expected jsonb;
  actual jsonb;
  expected_cards jsonb;
  actual_cards jsonb;
begin
  insert into auth.users(id, email, raw_user_meta_data, is_anonymous)
  values (buyer, 'preload-escrow@game.test', '{"username":"PreloadEscrow"}', false);
  insert into public.bf_wallets(user_id, balance) values (buyer, 10000);
  perform set_config('request.jwt.claim.sub', buyer::text, true);
  perform public.bf_record_crate_preload_activity();

  select coalesce(sum(copies), 0)::integer into before_cards
  from public.cards where owner_id = buyer;
  select balance into before_balance from public.bf_wallets where user_id = buyer;
  select coalesce((select food from public.bf_care_wallets where user_id = buyer), 0)::integer
  into before_food;
  select count(*)::integer into before_openings
  from public.bf_crate_openings where user_id = buyer;

  prepared := public.bf_preload_next_unpurchased_crate();
  selected_key := prepared->>'crate_key';
  if not coalesce((prepared->>'prepared')::boolean, false)
    or selected_key not in ('cosmetic', 'mythic', 'wild', 'enchanted', 'fusion')
    or coalesce((prepared->>'granted')::boolean, true) then
    raise exception 'An eligible unpurchased crate was not privately escrowed: %', prepared;
  end if;

  select preview into expected
  from public.bf_crate_pre_purchase_preloads escrow
  where escrow.user_id = buyer and escrow.crate_key = selected_key
  order by prepared_at desc, id desc limit 1;

  if expected is null
    or (select count(*) from public.bf_crate_inventory inventory where inventory.user_id = buyer and inventory.crate_key = selected_key) <> 0
    or (select count(*) from public.bf_crate_openings where user_id = buyer) <> before_openings
    or (select coalesce(sum(copies), 0)::integer from public.cards where owner_id = buyer) <> before_cards
    or (select balance from public.bf_wallets where user_id = buyer) <> before_balance
    or coalesce((select food from public.bf_care_wallets where user_id = buyer), 0)::integer <> before_food then
    raise exception 'Pre-purchase escrow changed crate stock or granted rewards early';
  end if;

  purchase := public.bf_purchase_crate_inventory(purchase_request, 1, selected_key);
  if coalesce((purchase#>>'{change,already_applied}')::boolean, true) then
    raise exception 'The crate purchase was not newly applied';
  end if;
  prepared := public.bf_preload_next_purchased_crate(selected_key);
  if not coalesce((prepared->>'prepared')::boolean, false) then
    raise exception 'The purchased escrowed crate did not materialize: %', prepared;
  end if;

  select opening into actual
  from public.bf_crate_opening_preloads
  where user_id = buyer and crate_key = selected_key
  order by prepared_at desc, id desc limit 1;

  if actual is null then
    raise exception 'Escrowed crate opening was not stored after purchase';
  end if;
  if exists (
      select 1 from public.bf_crate_pre_purchase_preloads
      where user_id = buyer and crate_key = selected_key
    ) then
    raise exception 'The consumed private escrow row still exists';
  end if;
  if (select quantity from public.bf_crate_inventory where user_id = buyer and crate_key = selected_key) <> 0 then
    raise exception 'The paid crate stock was not consumed when preparing the opening';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
        'name', card->>'name', 'category', card->>'category', 'rarity', card->>'rarity',
        'source_catalog_id', card->>'source_catalog_id', 'discovery_identity', card->>'discovery_identity',
        'copies', card->>'copies'
      ) order by item.ordinality), '[]'::jsonb)
  into expected_cards
  from jsonb_array_elements(expected->'cards') with ordinality as item(card, ordinality);
  select coalesce(jsonb_agg(jsonb_build_object(
        'name', card->>'name', 'category', card->>'category', 'rarity', card->>'rarity',
        'source_catalog_id', card->>'source_catalog_id', 'discovery_identity', card->>'discovery_identity',
        'copies', card->>'copies'
      ) order by item.ordinality), '[]'::jsonb)
  into actual_cards
  from jsonb_array_elements(actual->'cards') with ordinality as item(card, ordinality);
  if actual_cards is distinct from expected_cards then
    raise exception 'Escrowed card roll did not replay: expected %, actual %', expected_cards, actual_cards;
  end if;
  if actual->>'food' is distinct from expected->>'food'
    or actual->>'fusion_cells' is distinct from expected->>'fusion_cells'
    or actual->>'bonus_coins' is distinct from expected->>'bonus_coins' then
    raise exception 'Escrowed resource roll did not replay: expected %, actual %', expected, actual;
  end if;
end
$pre_purchase_escrow_test$;

do $auth_setup$
declare
  buyer uuid := gen_random_uuid();
begin
  update public.bf_crate_preload_activity
  set last_active_at = clock_timestamp() - interval '25 hours';

  insert into auth.users(id, email, raw_user_meta_data, is_anonymous)
  values (buyer, 'preload-authenticated@game.test', '{"username":"PreloadAuthenticated"}', false);
  insert into public.bf_wallets(user_id, balance) values (buyer, 10000);
  perform set_config('preload.test_user', buyer::text, true);
end
$auth_setup$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('preload.test_user'), true);

do $authenticated_test$
declare
  buyer uuid := current_setting('preload.test_user')::uuid;
  purchase jsonb;
  prepared jsonb;
  opened jsonb;
  repeated jsonb;
  purchase_request uuid := gen_random_uuid();
  reveal_request uuid := gen_random_uuid();
begin
  perform public.bf_record_crate_preload_activity();
  purchase := public.bf_purchase_crate_inventory(purchase_request, 1, 'wild');
  prepared := public.bf_preload_next_purchased_crate('wild');
  if not coalesce((prepared->>'prepared')::boolean, false) then
    raise exception 'Authenticated preload RPC did not prepare a purchased crate';
  end if;

  opened := public.bf_open_crate_inventory_item(reveal_request, 'wild', false);
  repeated := public.bf_open_crate_inventory_item(reveal_request, 'wild', false);
  if opened#>>'{opening,id}' is null
    or opened#>>'{opening,id}' <> repeated#>>'{opening,id}'
    or coalesce((opened#>>'{change,already_applied}')::boolean, true)
    or not coalesce((repeated#>>'{change,already_applied}')::boolean, false)
    or (opened#>>'{quick_state,crate_stock}')::integer <> 0
    or (select (public.bf_economy_state()#>>'{crate_inventory,wild}')::integer) <> 0 then
    raise exception 'Authenticated preload reveal did not preserve its receipt and stock state';
  end if;
end
$authenticated_test$;

reset role;

do $background_setup$
declare
  active_buyer uuid := gen_random_uuid();
  inactive_buyer uuid := gen_random_uuid();
begin
  insert into auth.users(id, email, raw_user_meta_data, is_anonymous)
  values
    (active_buyer, 'offline-preload-active@game.test', '{"username":"OfflinePreloadActive"}', false),
    (inactive_buyer, 'offline-preload-inactive@game.test', '{"username":"OfflinePreloadInactive"}', false);
  insert into public.bf_wallets(user_id, balance)
  values (active_buyer, 10000), (inactive_buyer, 10000);

  perform set_config('request.jwt.claim.sub', active_buyer::text, true);
  perform public.bf_purchase_crate_inventory(gen_random_uuid(), 3, 'wild');
  perform public.bf_record_crate_preload_activity();
  update public.bf_crate_preload_activity
  set last_active_at = clock_timestamp() - interval '1 hour'
  where user_id = active_buyer;

  perform set_config('request.jwt.claim.sub', inactive_buyer::text, true);
  perform public.bf_purchase_crate_inventory(gen_random_uuid(), 1, 'wild');
  perform public.bf_record_crate_preload_activity();
  update public.bf_crate_preload_activity
  set last_active_at = clock_timestamp() - interval '25 hours'
  where user_id = inactive_buyer;

  perform set_config('preload.test_active_buyer', active_buyer::text, true);
  perform set_config('preload.test_inactive_buyer', inactive_buyer::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
end
$background_setup$;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

do $background_test$
declare
  active_buyer uuid := current_setting('preload.test_active_buyer')::uuid;
  inactive_buyer uuid := current_setting('preload.test_inactive_buyer')::uuid;
  first_batch jsonb;
  second_batch jsonb;
  active_paid_stock integer;
  inactive_paid_stock integer;
begin
  update public.bf_crate_preload_activity
  set last_active_at = clock_timestamp() - interval '25 hours'
  where user_id <> active_buyer;
  first_batch := public.bf_preload_recent_purchased_crates(2);
  select quantity into active_paid_stock
  from public.bf_crate_preload_purchase_inventory
  where user_id = active_buyer and crate_key = 'wild';
  if (first_batch->>'prepared')::integer <> 2
    or not coalesce((first_batch->>'has_more')::boolean, false)
    or (select count(*) from public.bf_crate_opening_preloads where user_id = active_buyer and crate_key = 'wild') <> 2
    or (select (public.bf_crate_preload_activity.last_active_at < clock_timestamp() - interval '50 minutes') from public.bf_crate_preload_activity where user_id = active_buyer) is not true then
    raise exception 'Server-side first batch failed: result %, wildcard queue %, paid tracker %, stock %, activity row %, openings %, escrows %, auth uid %',
      first_batch,
      (select count(*) from public.bf_crate_opening_preloads where user_id = active_buyer and crate_key = 'wild'),
      (select quantity from public.bf_crate_preload_purchase_inventory where user_id = active_buyer and crate_key = 'wild'),
      active_paid_stock,
      (select to_jsonb(activity) from public.bf_crate_preload_activity activity where user_id = active_buyer),
      (select jsonb_agg(jsonb_build_object('user_id', rows.user_id, 'crate_key', rows.crate_key, 'count', rows.row_count))
       from (select user_id, crate_key, count(*) row_count from public.bf_crate_opening_preloads group by user_id, crate_key) rows),
      (select jsonb_agg(jsonb_build_object('user_id', rows.user_id, 'crate_key', rows.crate_key, 'count', rows.row_count))
       from (select user_id, crate_key, count(*) row_count from public.bf_crate_pre_purchase_preloads group by user_id, crate_key) rows),
      auth.uid();
  end if;

  second_batch := public.bf_preload_recent_purchased_crates(5);
  select quantity into inactive_paid_stock
  from public.bf_crate_preload_purchase_inventory
  where user_id = inactive_buyer and crate_key = 'wild';
  if (second_batch->>'prepared')::integer <> 1
    or (second_batch->>'escrowed')::integer <> 4
    or not coalesce((second_batch->>'has_more')::boolean, false)
    or (select count(*) from public.bf_crate_opening_preloads where user_id = active_buyer and crate_key = 'wild') <> 3
    or (select count(*) from public.bf_crate_opening_preloads where user_id = inactive_buyer) <> 0
    or inactive_paid_stock <> 1
    or auth.uid() is not null then
    raise exception 'Background preloading failed its activity, stock, fairness, or claim-restoration checks';
  end if;

  raise notice 'PASS: service-side offline preloading fills purchased stock, honors 24-hour activity, and respects per-call limits.';
end
$background_test$;

reset role;
rollback;
