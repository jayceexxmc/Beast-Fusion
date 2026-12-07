begin;

-- Registered players get seven days of account age before they can trade.
-- Existing registered accounts use their existing creation timestamp; guest
-- profiles start the timer when they first become email-backed accounts.
create table public.bf_trade_account_eligibility (
  user_id uuid primary key references auth.users(id) on delete cascade,
  registered_at timestamptz not null,
  trade_unlocks_at timestamptz not null,
  check (trade_unlocks_at >= registered_at + interval '7 days')
);

alter table public.bf_trade_account_eligibility enable row level security;
revoke all on public.bf_trade_account_eligibility from public, anon, authenticated;

insert into public.bf_trade_account_eligibility(user_id, registered_at, trade_unlocks_at)
select id, created_at, created_at + interval '7 days'
from auth.users
where not coalesce(is_anonymous, false)
on conflict (user_id) do nothing;

alter table public.bf_inbox_messages
  drop constraint if exists bf_inbox_messages_action_path_check;
alter table public.bf_inbox_messages
  add constraint bf_inbox_messages_action_path_check
  check (
    action_path is null
    or action_path in ('/collection', '/care', '/minigames/care', '/friends', '/ranked#custom-card', '/fusion')
    or action_path ~ '^/admin[?]review=[0-9a-f-]{36}$'
    or action_path ~ '^/raid[?]event=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]room=[0-9a-f-]{36}$'
    or action_path ~ '^/raids[?]code=[A-F0-9]{16}$'
    or action_path ~ '^/minigames/join[?]token=[a-f0-9]{64}$'
    or action_path ~ '^/minigames/gladiator-pit[?]bet=[0-9a-f-]{36}$'
    or action_path ~ '^/online/join[?]token=[a-f0-9]{64}$'
  );

create or replace function public.bf_onboard_registered_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
declare
  registered_time timestamptz;
  welcome_id uuid;
begin
  if coalesce(new.is_anonymous, false) then
    return new;
  end if;

  if tg_op = 'UPDATE' and not coalesce(old.is_anonymous, false) then
    return new;
  end if;

  registered_time := case
    when tg_op = 'UPDATE' then clock_timestamp()
    else coalesce(new.created_at, clock_timestamp())
  end;

  insert into public.bf_trade_account_eligibility(user_id, registered_at, trade_unlocks_at)
  values (new.id, registered_time, registered_time + interval '7 days')
  on conflict (user_id) do nothing;

  welcome_id := md5('welcome-package-v1:' || new.id::text)::uuid;
  insert into public.bf_inbox_messages(
    id, sender_name, request_id, audience, target_id, title, body, gifts, request_payload, action_path
  )
  values (
    welcome_id, 'Beast Fusion', welcome_id, 'player', new.id,
    'Welcome package — start your first fusion',
    'Your welcome package is ready: 4,000 coins, 3 Wild Crates, and 1 Fusion Cell. Use the coins and Fusion Cell to try your first fusion in the Fusion Lab. Your Wild Crates stay sealed until you open them from Collection.',
    jsonb_build_array(
      jsonb_build_object('kind', 'coins', 'quantity', 4000, 'key', null, 'name', 'Coins'),
      jsonb_build_object('kind', 'crate', 'quantity', 3, 'key', 'wild', 'name', 'Wild Crate'),
      jsonb_build_object('kind', 'fusion_cells', 'quantity', 1, 'key', null, 'name', 'Fusion Cells')
    ),
    jsonb_build_object('kind', 'welcome_package', 'version', 1),
    '/fusion'
  )
  on conflict (id) do nothing;

  insert into public.bf_inbox_recipients(user_id, message_id)
  values (new.id, welcome_id)
  on conflict (user_id, message_id) do nothing;

  return new;
end
$function$;

revoke all on function public.bf_onboard_registered_user() from public, anon, authenticated;
drop trigger if exists bf_registered_user_onboarding on auth.users;
create trigger bf_registered_user_onboarding
  after insert or update of is_anonymous on auth.users
  for each row execute function public.bf_onboard_registered_user();

create or replace function public.bf_trade_market_state()
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  state jsonb;
  unlock_at timestamptz;
begin
  perform public.bf_require_registered_trade_account();

  select trade_unlocks_at into unlock_at
  from public.bf_trade_account_eligibility
  where user_id = uid;
  if unlock_at is null then
    -- Fail closed if a registered profile somehow missed its eligibility row.
    unlock_at := clock_timestamp() + interval '7 days';
  end if;

  state := public.bf_trade_market_state_unchecked();
  return state || jsonb_build_object(
    'trade_allowed', unlock_at <= clock_timestamp(),
    'trade_unlocks_at', unlock_at
  );
end
$function$;

create or replace function public.bf_trade_market_action(p_action text, p_payload jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $function$
declare
  uid uuid := auth.uid();
  unlock_at timestamptz;
begin
  perform public.bf_require_registered_trade_account();

  select trade_unlocks_at into unlock_at
  from public.bf_trade_account_eligibility
  where user_id = uid;
  if unlock_at is null then
    unlock_at := clock_timestamp() + interval '7 days';
  end if;
  if unlock_at > clock_timestamp() then
    raise exception using
      errcode = '42501',
      message = 'Trading is locked for new accounts until ' ||
        to_char(unlock_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC');
  end if;

  return public.bf_trade_market_action_unchecked(p_action, p_payload);
end
$function$;

revoke all on function public.bf_trade_market_state() from public, anon;
revoke all on function public.bf_trade_market_action(text, jsonb) from public, anon;
grant execute on function public.bf_trade_market_state() to authenticated;
grant execute on function public.bf_trade_market_action(text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
