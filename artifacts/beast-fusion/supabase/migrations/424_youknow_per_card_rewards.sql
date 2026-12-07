create table public.bf_mini_card_play_rewards (
  room_id uuid not null references public.bf_mini_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  seat integer not null check (seat between 0 and 3),
  step integer not null check (step > 0),
  coins integer not null default 1 check (coins = 1),
  account_xp integer not null default 1 check (account_xp = 1),
  created_at timestamptz not null default clock_timestamp(),
  primary key (room_id, seat, step)
);

alter table public.bf_mini_card_play_rewards enable row level security;
revoke all on public.bf_mini_card_play_rewards from public, anon, authenticated, service_role;

create or replace function public.bf_mini_award_youknow_card_play()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  old_events jsonb;
  play_event jsonb;
  reward_seat integer;
  reward_step integer;
  reward_user uuid;
  profile_xp integer;
  inserted_count integer;
  previous_weekend_skip_xp text;
begin
  if new.game is distinct from 'youknow'
    or jsonb_typeof(new.state->'youknow_card_play_events') is distinct from 'array' then
    return new;
  end if;

  old_events := case
    when jsonb_typeof(old.state->'youknow_card_play_events') = 'array'
      then old.state->'youknow_card_play_events'
    else '[]'::jsonb
  end;

  for play_event in
    select candidate.value
    from jsonb_array_elements(new.state->'youknow_card_play_events') as candidate(value)
    where not exists (
      select 1
      from jsonb_array_elements(old_events) as previous(value)
      where previous.value = candidate.value
    )
  loop
    if jsonb_typeof(play_event) is distinct from 'object'
      or coalesce(play_event->>'seat', '') !~ '^[0-3]$'
      or coalesce(play_event->>'step', '') !~ '^[1-9][0-9]*$' then
      continue;
    end if;

    reward_seat := (play_event->>'seat')::integer;
    reward_step := (play_event->>'step')::integer;

    select s.user_id into reward_user
    from public.bf_mini_seats s
    where s.room_id = new.id
      and s.seat = reward_seat
      and s.is_bot = false
      and s.user_id is not null;
    if not found then
      continue;
    end if;

    select p.total_xp into profile_xp
    from public.profiles p
    where p.id = reward_user
    for update;
    if not found then
      continue;
    end if;

    insert into public.bf_mini_card_play_rewards(room_id, user_id, seat, step)
    values (new.id, reward_user, reward_seat, reward_step)
    on conflict (room_id, seat, step) do nothing;
    get diagnostics inserted_count = row_count;
    if inserted_count = 0 then
      continue;
    end if;

    perform public.bf_credit_coins(
      reward_user,
      'mini-card-play:' || new.id::text || ':' || reward_seat::text || ':' || reward_step::text,
      'minigame',
      1::bigint,
      jsonb_build_object(
        'game', 'youknow',
        'room_id', new.id,
        'seat', reward_seat,
        'card_play_step', reward_step,
        'fixed_coin_reward', true
      )
    );

    previous_weekend_skip_xp := current_setting('bf.weekend_skip_xp', true);
    perform set_config('bf.weekend_skip_xp', 'true', true);
    perform set_config('bf.reward_match_id', '', true);
    perform set_config('bf.reward_room_id', new.id::text, true);
    update public.profiles p
    set total_xp = p.total_xp + 1,
        level = public.level_for_xp(p.total_xp + 1)
    where p.id = reward_user;
    perform set_config('bf.weekend_skip_xp', coalesce(previous_weekend_skip_xp, ''), true);
  end loop;

  return new;
end;
$$;

revoke all on function public.bf_mini_award_youknow_card_play() from public, anon, authenticated, service_role;

create trigger bf_mini_card_play_rewards
after update of state on public.bf_mini_rooms
for each row execute function public.bf_mini_award_youknow_card_play();
