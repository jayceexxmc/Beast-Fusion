begin;
set local lock_timeout = '5s';

-- This is a normal one-card crate so it retains the existing inventory,
-- opening receipt, retry, and reveal flow.
insert into public.bf_crate_types (
  key, name, element, cost_multiplier, rarity_weights, fixed_cost,
  card_count, guaranteed_new_cards, guaranteed_duplicate_cards,
  duplicate_chance, bonus_copy_chance, food_min, food_max,
  fusion_cell_chance, coins_min, coins_max, enabled
)
values (
  'graded_card', 'Graded Card', null, 1, null, 1500,
  1, 0, 0, 50, 0, 0, 0, 0, 0, 0, true
)
on conflict (key) do update set
  name = excluded.name,
  element = excluded.element,
  fixed_cost = excluded.fixed_cost,
  card_count = excluded.card_count,
  guaranteed_new_cards = excluded.guaranteed_new_cards,
  guaranteed_duplicate_cards = excluded.guaranteed_duplicate_cards,
  duplicate_chance = excluded.duplicate_chance,
  bonus_copy_chance = excluded.bonus_copy_chance,
  food_min = excluded.food_min,
  food_max = excluded.food_max,
  fusion_cell_chance = excluded.fusion_cell_chance,
  coins_min = excluded.coins_min,
  coins_max = excluded.coins_max,
  enabled = true;

create table if not exists public.bf_graded_card_pack_inventory (
  purchase_request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  grade_target smallint not null check (grade_target between 1 and 10),
  purchased_quantity integer not null check (purchased_quantity between 1 and 11),
  remaining_quantity integer not null check (remaining_quantity between 0 and 11),
  created_at timestamptz not null default clock_timestamp(),
  check (remaining_quantity <= purchased_quantity)
);
create index if not exists bf_graded_card_pack_inventory_open
  on public.bf_graded_card_pack_inventory(user_id, created_at, purchase_request_id)
  where remaining_quantity > 0;
alter table public.bf_graded_card_pack_inventory enable row level security;
revoke all on public.bf_graded_card_pack_inventory from public, anon, authenticated;

create or replace function public.bf_graded_card_pack_draw_grade(p_target smallint)
returns smallint
language plpgsql volatile security definer
set search_path = public, pg_temp
as $$
declare other_grade integer;
begin
  if p_target not between 1 and 10 then
    raise exception 'Choose a target grade from 1 to 10';
  end if;
  if public.bf_random_int(100) < 20 then
    return p_target;
  end if;
  other_grade := public.bf_random_int(9) + 1;
  if other_grade >= p_target then other_grade := other_grade + 1; end if;
  return other_grade::smallint;
end
$$;
revoke all on function public.bf_graded_card_pack_draw_grade(smallint) from public, anon, authenticated;

-- Ordinary callers cannot buy this pack without a grade selection. The
-- dedicated RPC below sets this transaction-local value before calling the
-- existing idempotent wallet/inventory purchase function.
do $guard_generic_purchase$
declare definition text; anchor text;
begin
  definition := pg_get_functiondef('public.bf_purchase_crate_inventory(uuid,integer,text)'::regprocedure);
  if position('bf.graded_card_pack_purchase_grade' in definition) > 0 then return; end if;
  anchor := 'cfg := public.bf_crate_config(p_crate);';
  if position(anchor in definition) = 0 then
    raise exception 'Could not safely guard the current crate purchase function';
  end if;
  definition := replace(definition, anchor,
    'if p_crate=''graded_card'' and nullif(current_setting(''bf.graded_card_pack_purchase_grade'',true),'''') is null then raise exception ''Choose a target grade for the Graded Card pack''; end if;' || chr(10) || anchor);
  execute definition;
end
$guard_generic_purchase$;

create or replace function public.bf_purchase_graded_card_inventory(
  p_request uuid, p_quantity integer, p_grade_target smallint
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  previous_grade_setting text;
  receipt jsonb;
  received integer;
  saved public.bf_graded_card_pack_inventory;
begin
  if uid is null then raise exception 'Sign in to buy this pack'; end if;
  if p_request is null or p_quantity not between 1 and 10 then
    raise exception 'Choose 1 to 10 packs';
  end if;
  if p_grade_target not between 1 and 10 then
    raise exception 'Choose a target grade from 1 to 10';
  end if;
  previous_grade_setting := coalesce(current_setting('bf.graded_card_pack_purchase_grade', true), '');
  perform set_config('bf.graded_card_pack_purchase_grade', p_grade_target::text, true);
  receipt := public.bf_purchase_crate_inventory(p_request, p_quantity, 'graded_card');
  perform set_config('bf.graded_card_pack_purchase_grade', previous_grade_setting, true);
  received := (receipt->'purchase'->>'received_quantity')::integer;
  select * into saved
  from public.bf_graded_card_pack_inventory
  where purchase_request_id = p_request and user_id = uid
  for update;
  if found then
    if saved.grade_target <> p_grade_target
      or saved.purchased_quantity <> received then
      raise exception 'This purchase receipt has different grade or quantity details';
    end if;
  else
    if coalesce((receipt->'change'->>'already_applied')::boolean, false) then
      raise exception 'The saved pack grade is missing; no second purchase was made';
    end if;
    insert into public.bf_graded_card_pack_inventory(
      purchase_request_id, user_id, grade_target, purchased_quantity, remaining_quantity
    ) values (p_request, uid, p_grade_target, received, received);
  end if;
  return receipt;
end
$$;
revoke all on function public.bf_purchase_graded_card_inventory(uuid,integer,smallint) from public, anon;
grant execute on function public.bf_purchase_graded_card_inventory(uuid,integer,smallint) to authenticated;

create or replace function public.bf_graded_card_pack_snapshot()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_grade text;
  card_id uuid;
begin
  if new.crate_key <> 'graded_card' then return new; end if;
  target_grade := nullif(current_setting('bf.graded_card_pack_grade', true), '');
  if target_grade is null or target_grade::integer not between 1 and 10 then
    raise exception 'The saved target grade for this pack is unavailable';
  end if;
  if jsonb_typeof(new.cards) <> 'array' or jsonb_array_length(new.cards) <> 1 then
    raise exception 'A Graded Card pack must award exactly one card';
  end if;
  card_id := (new.cards->0->>'id')::uuid;
  if card_id is null then raise exception 'The graded card reward could not be identified'; end if;
  new.cards := jsonb_set(new.cards, '{0,bfa_grade}', to_jsonb(
    public.bf_graded_card_pack_draw_grade(target_grade::smallint)
  ), true);
  return new;
end
$$;
revoke all on function public.bf_graded_card_pack_snapshot() from public, anon, authenticated;

create or replace function public.bf_graded_card_pack_record_grade()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.crate_key = 'graded_card' then
    insert into public.bf_card_grades(card_id, owner_id, grade)
    values (
      (new.cards->0->>'id')::uuid,
      new.user_id,
      (new.cards->0->>'bfa_grade')::smallint
    );
  end if;
  return new;
end
$$;
revoke all on function public.bf_graded_card_pack_record_grade() from public, anon, authenticated;
drop trigger if exists bf_graded_card_pack_snapshot on public.bf_crate_openings;
create trigger bf_graded_card_pack_snapshot
  before insert on public.bf_crate_openings
  for each row execute function public.bf_graded_card_pack_snapshot();
drop trigger if exists bf_graded_card_pack_record_grade on public.bf_crate_openings;
create trigger bf_graded_card_pack_record_grade
  after insert on public.bf_crate_openings
  for each row execute function public.bf_graded_card_pack_record_grade();

alter function public.bf_open_crate_inventory_item(uuid, text, boolean)
  rename to bf_open_crate_inventory_item_before_graded_card;
revoke all on function public.bf_open_crate_inventory_item_before_graded_card(uuid, text, boolean)
  from public, anon, authenticated;

create or replace function public.bf_open_crate_inventory_item(
  p_request uuid, p_crate text, p_include_state boolean
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  existing_receipt boolean;
  saved public.bf_graded_card_pack_inventory;
  previous_grade_setting text;
  result jsonb;
begin
  if p_crate <> 'graded_card' then
    return public.bf_open_crate_inventory_item_before_graded_card(
      p_request, p_crate, p_include_state
    );
  end if;
  if uid is null then raise exception 'Sign in to open this pack'; end if;
  if p_request is null then raise exception 'A unique request ID is required'; end if;

  perform pg_advisory_xact_lock(hashtextextended('economy:' || uid, 0));
  select exists(
    select 1 from public.bf_crate_inventory_opens
    where user_id = uid and request_id = p_request
  ) into existing_receipt;

  previous_grade_setting := coalesce(current_setting('bf.graded_card_pack_grade', true), '');
  if not existing_receipt then
    select * into saved
    from public.bf_graded_card_pack_inventory
    where user_id = uid and remaining_quantity > 0
    order by created_at, purchase_request_id
    limit 1
    for update;
    if not found then raise exception 'This pack has no saved target grade. Buy a Graded Card pack from the Shop.'; end if;
    update public.bf_graded_card_pack_inventory
    set remaining_quantity = remaining_quantity - 1
    where purchase_request_id = saved.purchase_request_id;
    perform set_config('bf.graded_card_pack_grade', saved.grade_target::text, true);
  end if;
  result := public.bf_open_crate_inventory_item_before_graded_card(
    p_request, p_crate, p_include_state
  );
  perform set_config('bf.graded_card_pack_grade', previous_grade_setting, true);
  return result;
end
$$;
revoke all on function public.bf_open_crate_inventory_item(uuid, text, boolean) from public, anon;
grant execute on function public.bf_open_crate_inventory_item(uuid, text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
