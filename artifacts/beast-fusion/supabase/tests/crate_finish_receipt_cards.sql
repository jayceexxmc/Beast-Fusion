\set ON_ERROR_STOP on
begin;

do $$
begin
  if current_database() <> 'beast_fusion_test' then
    raise exception 'Disposable database required';
  end if;
end $$;

create or replace function public.bf_random_int(p_limit integer)
returns integer language plpgsql volatile as $random$
begin
  if p_limit = 10000 then
    return coalesce(nullif(current_setting('test.card_finish_roll', true), ''), '9999')::integer;
  end if;
  return greatest(0, p_limit - 1);
end
$random$;

do $test$
declare
  test_user uuid := gen_random_uuid();
  opening_cards jsonb;
  item jsonb;
  card_id uuid;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  values (
    test_user,
    test_user::text || '@crate-finish-receipt.test',
    jsonb_build_object('username', 'CrateFinishReceipt' || substr(replace(test_user::text, '-', ''), 1, 8))
  );
  perform set_config('request.jwt.claim.sub', test_user::text, true);
  perform set_config('bf.golden_roll_suppressed', 'off', true);
  perform public.initialize_profile();
  perform set_config('test.card_finish_roll', '0', true);

  opening_cards := public.bf_grant_crate_cards(test_user, 'wild');
  if jsonb_typeof(opening_cards) <> 'array' or jsonb_array_length(opening_cards) = 0 then
    raise exception 'Crate card grant did not return cards';
  end if;

  for item in select value from jsonb_array_elements(opening_cards) loop
    card_id := (item->>'id')::uuid;
    if coalesce((item->>'is_golden')::boolean, false) is not true then
      raise exception 'A forced Golden pull was saved as an ordinary card: %', item;
    end if;
    if not exists (
      select 1 from public.cards card
      where card.id = card_id
        and card.owner_id = test_user
        and card.is_golden
        and not card.is_monochrome
    ) then
      raise exception 'The crate receipt ID does not identify the awarded Golden card';
    end if;
  end loop;

  perform set_config('test.card_finish_roll', '100', true);
  opening_cards := public.bf_grant_crate_cards(test_user, 'wild');
  if jsonb_typeof(opening_cards) <> 'array' or jsonb_array_length(opening_cards) = 0 then
    raise exception 'Monochrome crate card grant did not return cards';
  end if;
  for item in select value from jsonb_array_elements(opening_cards) loop
    card_id := (item->>'id')::uuid;
    if coalesce((item->>'is_monochrome')::boolean, false) is not true
      or coalesce((item->>'is_golden')::boolean, false) then
      raise exception 'A forced Monochrome pull was saved with the wrong finish: %', item;
    end if;
    if not exists (
      select 1 from public.cards card
      where card.id = card_id
        and card.owner_id = test_user
        and card.is_monochrome
        and not card.is_golden
    ) then
      raise exception 'The crate receipt ID does not identify the awarded Monochrome card';
    end if;
  end loop;

  raise notice 'PASS crate pull receipts reference the actual Golden and Monochrome inventory copies.';
end
$test$;

rollback;
