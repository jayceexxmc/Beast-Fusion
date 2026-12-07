begin;

do $test$
declare
  user_id uuid := gen_random_uuid();
  crate_config jsonb;
  rewards jsonb;
begin
  update public.bf_crate_types
  set card_count = 4,
      fixed_cost = 10000,
      guaranteed_new_cards = 1,
      guaranteed_duplicate_cards = 1,
      enabled = true
  where key = 'mythic_plus';
  assert found, 'The ranked Mythic+ crate must exist in the catalog';

  insert into auth.users(id, email, raw_user_meta_data)
  values (user_id, 'mythic-plus-fallback@test.invalid', '{"username":"MythicFallback"}');

  perform set_config('request.jwt.claim.sub', user_id::text, true);
  perform public.initialize_profile();
  perform set_config('bf.rank_crate_open', user_id::text, true);

  crate_config := public.bf_crate_config('mythic_plus');
  assert (crate_config->>'card_count')::integer = 4;
  assert (crate_config->>'duplicate_capacity')::integer = 0;
  assert (crate_config->>'unowned_count')::integer > 0;
  assert (crate_config->>'available')::boolean,
    'Mythic+ should remain available when its duplicate pool is empty but new cards remain';

  rewards := public.bf_grant_crate_cards(user_id, 'mythic_plus');
  assert jsonb_array_length(rewards) = 4,
    'An available Mythic+ crate should produce all four card rewards';
  assert (
    select bool_and(card->>'owner_id' = user_id::text)
    from jsonb_array_elements(rewards) card
  ), 'Every Mythic+ reward must belong to the opening player';
end
$test$;

rollback;
