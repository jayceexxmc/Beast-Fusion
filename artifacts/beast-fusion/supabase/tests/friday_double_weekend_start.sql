begin;

do $test$
begin
  assert not public.bf_is_double_reward_weekend('2026-11-06 19:59:59+00'),
    'The Double Weekend should not start before 3 p.m. Eastern on Friday';
  assert public.bf_is_double_reward_weekend('2026-11-06 20:00:00+00'),
    'The Double Weekend should start at 3 p.m. Eastern on Friday';
  assert public.bf_is_double_reward_weekend('2026-11-06 23:59:59+00'),
    'Friday evening should count as Double Weekend';
  assert public.bf_is_double_reward_weekend('2026-11-07 05:00:00+00'),
    'Saturday should remain within Double Weekend';
  assert public.bf_is_double_reward_weekend('2026-11-09 04:59:59+00'),
    'Sunday evening should remain within Double Weekend';
  assert not public.bf_is_double_reward_weekend('2026-11-09 05:00:00+00'),
    'Double Weekend should end at Eastern midnight Monday';
end
$test$;

rollback;
