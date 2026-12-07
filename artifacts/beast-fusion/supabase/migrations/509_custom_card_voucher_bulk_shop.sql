begin;
set local lock_timeout = '5s';

-- Keep one row per voucher, grouped by request_id. Legacy purchases become item 1.
alter table public.bf_coin_shop_voucher_purchases
  add column item_number bigint not null default 1;
alter table public.bf_coin_shop_voucher_purchases
  drop constraint bf_coin_shop_voucher_purchases_pkey,
  drop constraint bf_coin_shop_voucher_purchases_user_id_request_id_key,
  drop constraint bf_coin_shop_voucher_purchases_cost_check;
alter table public.bf_coin_shop_voucher_purchases
  add constraint bf_coin_shop_voucher_purchases_pkey
    primary key (user_id, request_id, item_number),
  add constraint bf_coin_shop_voucher_purchases_cost_check
    check (cost in (0, 20000)),
  add constraint bf_coin_shop_voucher_purchases_item_number_check
    check (item_number > 0);

create or replace function public.bf_custom_card_voucher_shop_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to check custom-card voucher availability';
  end if;

  return jsonb_build_object(
    'cost', 20000,
    'available', true
  );
end;
$$;

create or replace function public.bf_shop_buy_custom_card_voucher(p_request uuid, p_quantity integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  v_day date;
  v_wallet_balance bigint;
  v_cost bigint;
  v_bonus_quantity integer;
  v_total_quantity bigint;
  v_prior_count bigint;
  v_prior_paid bigint;
  v_prior_bonus bigint;
  v_prior_cost bigint;
  v_prior_day date;
  v_voucher_id uuid;
begin
  if uid is null then raise exception 'Sign in to buy a custom-card voucher'; end if;
  if p_request is null then raise exception 'A purchase receipt is required'; end if;
  if p_quantity is null or p_quantity < 1 then raise exception 'Choose at least one custom-card voucher'; end if;

  -- Match the economy lock used by other wallet purchases so concurrent spends serialize.
  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid::text, 0));

  -- A retry with the same receipt returns the entire original batch without charging again.
  select count(*)::bigint,
         count(*) filter (where cost = 20000)::bigint,
         count(*) filter (where cost = 0)::bigint,
         coalesce(sum(cost), 0)::bigint,
         min(game_day)
    into v_prior_count, v_prior_paid, v_prior_bonus, v_prior_cost, v_prior_day
    from public.bf_coin_shop_voucher_purchases
    where user_id = uid and request_id = p_request;

  if v_prior_count > 0 then
    select voucher_id into v_voucher_id
      from public.bf_coin_shop_voucher_purchases
      where user_id = uid and request_id = p_request
      order by item_number
      limit 1;

    return jsonb_build_object(
      'state', public.bf_economy_state(),
      'custom_card_voucher_purchase', jsonb_build_object(
        'voucher_id', v_voucher_id,
        'paid_quantity', v_prior_paid,
        'bonus_quantity', v_prior_bonus,
        'received_quantity', v_prior_count,
        'cost', v_prior_cost,
        'game_day', v_prior_day
      ),
      'change', jsonb_build_object(
        'kind', 'custom_card_voucher',
        'amount', -v_prior_cost,
        'already_applied', true
      )
    );
  end if;

  v_day := (clock_timestamp() at time zone 'America/New_York')::date;
  v_cost := p_quantity::bigint * 20000;
  v_bonus_quantity := p_quantity / 10;
  v_total_quantity := p_quantity::bigint + v_bonus_quantity::bigint;

  insert into public.bf_wallets(user_id) values (uid) on conflict do nothing;
  select balance into v_wallet_balance
    from public.bf_wallets where user_id = uid for update;
  if v_wallet_balance < v_cost then
    raise exception 'Not enough coins to buy these custom-card vouchers';
  end if;

  with new_requests as (
    insert into public.bf_ranked_custom_requests(user_id, month, source)
      select uid, null, 'coin_shop'
      from generate_series(1::bigint, v_total_quantity)
      returning id
  ), numbered_requests as (
    select id, row_number() over () as item_number
    from new_requests
  )
  insert into public.bf_coin_shop_voucher_purchases(
    user_id, game_day, request_id, voucher_id, cost, item_number
  )
    select uid, v_day, p_request, id,
           case when item_number <= p_quantity then 20000 else 0 end,
           item_number
    from numbered_requests;

  select voucher_id into v_voucher_id
    from public.bf_coin_shop_voucher_purchases
    where user_id = uid and request_id = p_request
    order by item_number
    limit 1;

  update public.bf_wallets
    set balance = balance - v_cost, updated_at = clock_timestamp()
    where user_id = uid;

  insert into public.bf_coin_events(user_id, event_key, kind, amount, details)
    values (
      uid,
      'custom-card-voucher-purchase:' || p_request::text,
      'market',
      -v_cost,
      jsonb_build_object(
        'source', 'custom_card_voucher_coin_shop',
        'first_voucher_id', v_voucher_id,
        'paid_quantity', p_quantity,
        'bonus_quantity', v_bonus_quantity,
        'received_quantity', v_total_quantity,
        'game_day', v_day,
        'request_id', p_request
      )
    );

  return jsonb_build_object(
    'state', public.bf_economy_state(),
    'custom_card_voucher_purchase', jsonb_build_object(
      'voucher_id', v_voucher_id,
      'paid_quantity', p_quantity,
      'bonus_quantity', v_bonus_quantity,
      'received_quantity', v_total_quantity,
      'cost', v_cost,
      'game_day', v_day
    ),
    'change', jsonb_build_object(
      'kind', 'custom_card_voucher',
      'amount', -v_cost,
      'already_applied', false
    )
  );
end;
$$;

-- Keep the original single-voucher RPC callable for already-open app sessions.
create or replace function public.bf_shop_buy_custom_card_voucher(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return public.bf_shop_buy_custom_card_voucher(p_request, 1);
end;
$$;

revoke all on function public.bf_custom_card_voucher_shop_state() from public, anon, authenticated;
grant execute on function public.bf_custom_card_voucher_shop_state() to authenticated;
revoke all on function public.bf_shop_buy_custom_card_voucher(uuid) from public, anon, authenticated;
grant execute on function public.bf_shop_buy_custom_card_voucher(uuid) to authenticated;
revoke all on function public.bf_shop_buy_custom_card_voucher(uuid, integer) from public, anon, authenticated;
grant execute on function public.bf_shop_buy_custom_card_voucher(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
