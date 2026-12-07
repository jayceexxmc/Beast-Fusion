begin;
set local lock_timeout = '5s';

create table public.bf_pet_pill_shop_purchases (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  paid_quantity integer not null check (paid_quantity between 1 and 1000),
  bonus_quantity integer not null,
  received_quantity integer not null,
  cost integer not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, request_id),
  check (bonus_quantity = paid_quantity / 10),
  check (received_quantity = paid_quantity + bonus_quantity),
  check (cost = paid_quantity * 2500)
);

alter table public.bf_pet_pill_shop_purchases enable row level security;
revoke all on public.bf_pet_pill_shop_purchases from public, anon, authenticated;

create function public.bf_shop_buy_pet_pills(p_request uuid, p_quantity integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  prior public.bf_pet_pill_shop_purchases;
  wallet_balance bigint;
  current_pills integer;
  bonus integer;
  received integer;
  cost integer;
begin
  if uid is null then raise exception 'Sign in to buy Pet Pills'; end if;
  if p_request is null or p_quantity is null or p_quantity not between 1 and 1000 then
    raise exception 'Choose 1 to 1,000 Pet Pills';
  end if;

  -- Serialize purchases with other coin-wallet changes for this account.
  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid::text, 0));
  select * into prior
    from public.bf_pet_pill_shop_purchases
    where user_id = uid and request_id = p_request
    for update;
  if found then
    if prior.paid_quantity <> p_quantity then
      raise exception 'This Pet Pill purchase receipt has different details';
    end if;
    select coalesce(pet_pills, 0) into current_pills
      from public.bf_care_wallets where user_id = uid;
    return jsonb_build_object(
      'state', public.bf_economy_state(),
      'pet_pill_purchase', jsonb_build_object(
        'paid_quantity', prior.paid_quantity,
        'bonus_quantity', prior.bonus_quantity,
        'received_quantity', prior.received_quantity,
        'amount', prior.cost,
        'pet_pills', coalesce(current_pills, 0)
      ),
      'change', jsonb_build_object(
        'kind', 'pet_pill_purchase',
        'amount', -prior.cost,
        'already_applied', true
      )
    );
  end if;

  bonus := p_quantity / 10;
  received := p_quantity + bonus;
  cost := p_quantity * 2500;

  insert into public.bf_wallets(user_id) values (uid) on conflict do nothing;
  select balance into wallet_balance
    from public.bf_wallets where user_id = uid for update;
  if wallet_balance < cost then raise exception 'Not enough coins to buy these Pet Pills'; end if;

  insert into public.bf_care_wallets(user_id) values (uid) on conflict do nothing;
  select pet_pills into current_pills
    from public.bf_care_wallets where user_id = uid for update;
  if current_pills::bigint + received > 2147483647 then
    raise exception 'Pet Pill inventory limit reached';
  end if;

  update public.bf_wallets
    set balance = balance - cost, updated_at = clock_timestamp()
    where user_id = uid;
  update public.bf_care_wallets
    set pet_pills = pet_pills + received
    where user_id = uid;

  insert into public.bf_coin_events(user_id, event_key, kind, amount, details)
    values (
      uid,
      'pet-pill-purchase:' || p_request::text,
      'care',
      -cost,
      jsonb_build_object(
        'source', 'pet_pill_shop',
        'paid_quantity', p_quantity,
        'bonus_quantity', bonus,
        'received_quantity', received,
        'unit_price', 2500,
        'request_id', p_request
      )
    );
  insert into public.bf_pet_pill_shop_purchases(
    user_id, request_id, paid_quantity, bonus_quantity, received_quantity, cost
  ) values (uid, p_request, p_quantity, bonus, received, cost);

  select pet_pills into current_pills
    from public.bf_care_wallets where user_id = uid;
  return jsonb_build_object(
    'state', public.bf_economy_state(),
    'pet_pill_purchase', jsonb_build_object(
      'paid_quantity', p_quantity,
      'bonus_quantity', bonus,
      'received_quantity', received,
      'amount', cost,
      'pet_pills', current_pills
    ),
    'change', jsonb_build_object(
      'kind', 'pet_pill_purchase',
      'amount', -cost,
      'already_applied', false
    )
  );
end;
$$;

revoke all on function public.bf_shop_buy_pet_pills(uuid, integer) from public, anon, authenticated;
grant execute on function public.bf_shop_buy_pet_pills(uuid, integer) to authenticated;

-- Keep the existing economy response wrapper and its ACLs, exposing pill stock
-- so the Shop updates immediately after a purchase and on subsequent refreshes.
do $patch$
declare
  definition text := pg_get_functiondef('public.bf_economy_state()'::regprocedure);
  old_tail text := 'return result||jsonb_build_object(''crate_purchase_bonus'',jsonb_build_object(''buy'',10,''free'',1));';
  new_tail text := 'return result||jsonb_build_object(''crate_purchase_bonus'',jsonb_build_object(''buy'',10,''free'',1),''pet_pills'',coalesce((select pet_pills from public.bf_care_wallets where user_id=auth.uid()),0));';
begin
  if position('''pet_pills''' in definition) = 0 then
    if position(old_tail in definition) = 0 then
      raise exception 'Inspect the current economy-state function before applying Pet Pill shop support';
    end if;
    execute replace(definition, old_tail, new_tail);
  end if;
end
$patch$;

notify pgrst, 'reload schema';
commit;
