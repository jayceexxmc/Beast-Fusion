begin;

do $$
declare
  test_users uuid[];
  current_state jsonb;
begin
  select array_agg(id order by id) into test_users
  from (select id from public.profiles order by id limit 2) players;

  if coalesce(array_length(test_users, 1), 0) < 2 then
    raise notice 'SKIP: two player profiles are required for prayer notification checks.';
    return;
  end if;

  perform public.bf_bible_prayer_mark_seen(test_users[1]);
  assert not (public.bf_bible_prayer_notification_state(test_users[1])->>'has_new')::boolean,
    'Opening the inbox should clear older community prayers';

  insert into public.bf_bible_prayer_requests(user_id, request_text, is_anonymous)
  values (test_users[2], 'Temporary prayer inbox notification test.', true);
  current_state:=public.bf_bible_prayer_notification_state(test_users[1]);
  assert (current_state->>'has_new')::boolean,
    'A community prayer posted after opening should show a new-prayer notification';

  perform public.bf_bible_prayer_mark_seen(test_users[1]);
  current_state:=public.bf_bible_prayer_notification_state(test_users[1]);
  assert not (current_state->>'has_new')::boolean,
    'Opening the inbox again should clear the new-prayer notification';

  insert into public.bf_bible_prayer_requests(user_id, request_text, is_anonymous)
  values (test_users[1], 'A temporary prayer posted by the same player.', true);
  assert not (public.bf_bible_prayer_notification_state(test_users[1])->>'has_new')::boolean,
    'A player should not be notified about their own prayer request';

  raise notice 'PASS: prayer inbox notifications are account-wide, clear on open, and exclude the player’s own requests.';
end;
$$;

rollback;
