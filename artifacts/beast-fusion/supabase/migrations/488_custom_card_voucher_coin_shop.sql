begin;
set local lock_timeout = '5s';

alter table public.bf_ranked_custom_requests
  drop constraint bf_ranked_custom_requests_source_check,
  drop constraint bf_ranked_custom_requests_month_source_check;

alter table public.bf_ranked_custom_requests
  add constraint bf_ranked_custom_requests_source_check
    check (source = any (array['ranked', 'paid', 'level', 'raffle', 'coin_shop'])),
  add constraint bf_ranked_custom_requests_month_source_check
    check (
      (source = 'ranked' and month is not null)
      or (source = any (array['paid', 'level', 'raffle', 'coin_shop']) and month is null)
    );

create table public.bf_coin_shop_voucher_purchases (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_day date not null,
  request_id uuid not null,
  voucher_id uuid not null unique references public.bf_ranked_custom_requests(id) on delete restrict,
  cost integer not null check (cost = 20000),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, game_day),
  unique (user_id, request_id)
);

alter table public.bf_coin_shop_voucher_purchases enable row level security;
revoke all on public.bf_coin_shop_voucher_purchases from public, anon, authenticated;

create or replace function public.bf_custom_card_voucher_shop_state()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  v_day date;
  v_next_at timestamptz;
  v_purchase public.bf_coin_shop_voucher_purchases;
  v_balance bigint;
begin
  if uid is null then raise exception 'Sign in to check custom-card voucher availability'; end if;

  v_day := (clock_timestamp() at time zone 'America/New_York')::date;
  v_next_at := ((v_day + 1)::timestamp without time zone) at time zone 'America/New_York';

  select * into v_purchase
    from public.bf_coin_shop_voucher_purchases
    where user_id = uid and game_day = v_day;
  select coalesce(balance, 0) into v_balance
    from public.bf_wallets where user_id = uid;

  return jsonb_build_object(
    'cost', 20000,
    'available', v_purchase.user_id is null,
    'purchased_today', v_purchase.user_id is not null,
    'game_day', v_day,
    'next_available_at', v_next_at,
    'server_time', clock_timestamp(),
    'balance', coalesce(v_balance, 0)
  );
end;
$$;

create or replace function public.bf_shop_buy_custom_card_voucher(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  v_prior public.bf_coin_shop_voucher_purchases;
  v_daily public.bf_coin_shop_voucher_purchases;
  v_day date;
  v_next_at timestamptz;
  v_wallet_balance bigint;
  v_voucher_id uuid;
  v_cost constant integer := 20000;
begin
  if uid is null then raise exception 'Sign in to buy a custom-card voucher'; end if;
  if p_request is null then raise exception 'A purchase receipt is required'; end if;

  -- Match the economy lock used by other wallet purchases so concurrent spends serialize.
  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid::text, 0));

  -- A retry with the same receipt returns the original voucher without charging again.
  select * into v_prior
    from public.bf_coin_shop_voucher_purchases
    where user_id = uid and request_id = p_request
    for update;
  if found then
    v_next_at := ((v_prior.game_day + 1)::timestamp without time zone) at time zone 'America/New_York';
    return jsonb_build_object(
      'state', public.bf_economy_state(),
      'custom_card_voucher_purchase', jsonb_build_object(
        'voucher_id', v_prior.voucher_id,
        'cost', v_prior.cost,
        'game_day', v_prior.game_day,
        'next_available_at', v_next_at
      ),
      'change', jsonb_build_object(
        'kind', 'custom_card_voucher',
        'amount', -v_prior.cost,
        'already_applied', true
      )
    );
  end if;

  v_day := (clock_timestamp() at time zone 'America/New_York')::date;
  v_next_at := ((v_day + 1)::timestamp without time zone) at time zone 'America/New_York';
  select * into v_daily
    from public.bf_coin_shop_voucher_purchases
    where user_id = uid and game_day = v_day
    for update;
  if found then
    raise exception 'You have already bought a custom-card voucher today. Try again after midnight Eastern.';
  end if;

  insert into public.bf_wallets(user_id) values (uid) on conflict do nothing;
  select balance into v_wallet_balance
    from public.bf_wallets where user_id = uid for update;
  if v_wallet_balance < v_cost then
    raise exception 'Not enough coins to buy a custom-card voucher';
  end if;

  insert into public.bf_ranked_custom_requests(user_id, month, source)
    values (uid, null, 'coin_shop')
    returning id into v_voucher_id;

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
        'voucher_id', v_voucher_id,
        'game_day', v_day,
        'request_id', p_request
      )
    );

  insert into public.bf_coin_shop_voucher_purchases(user_id, game_day, request_id, voucher_id, cost)
    values (uid, v_day, p_request, v_voucher_id, v_cost);

  return jsonb_build_object(
    'state', public.bf_economy_state(),
    'custom_card_voucher_purchase', jsonb_build_object(
      'voucher_id', v_voucher_id,
      'cost', v_cost,
      'game_day', v_day,
      'next_available_at', v_next_at
    ),
    'change', jsonb_build_object(
      'kind', 'custom_card_voucher',
      'amount', -v_cost,
      'already_applied', false
    )
  );
end;
$$;

revoke all on function public.bf_custom_card_voucher_shop_state() from public, anon, authenticated;
grant execute on function public.bf_custom_card_voucher_shop_state() to authenticated;
revoke all on function public.bf_shop_buy_custom_card_voucher(uuid) from public, anon, authenticated;
grant execute on function public.bf_shop_buy_custom_card_voucher(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
