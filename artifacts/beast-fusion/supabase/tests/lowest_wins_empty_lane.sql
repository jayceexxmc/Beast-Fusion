begin;

do $test$
declare
  winner uuid := '73300000-0000-0000-0000-000000000001';
  opponent uuid := '73300000-0000-0000-0000-000000000002';
  state_value jsonb;
  empty_lowest_state jsonb;
  sole_winner_state jsonb;
begin
  state_value := jsonb_build_object(
    'phase', 'complete',
    'players', jsonb_build_array(
      jsonb_build_object('userId', winner::text),
      jsonb_build_object('userId', opponent::text)
    ),
    'lanes', jsonb_build_array(
      jsonb_build_object('id', 'left', 'factor', 'high_power'),
      jsonb_build_object('id', 'middle', 'factor', 'lowest_wins'),
      jsonb_build_object('id', 'right', 'factor', 'stampede')
    ),
    'board', jsonb_build_array(
      jsonb_build_object('ownerId', winner::text, 'lane', 'middle', 'destroyed', false, 'staged', false),
      jsonb_build_object('ownerId', opponent::text, 'lane', 'middle', 'destroyed', false, 'staged', false),
      jsonb_build_object('ownerId', winner::text, 'lane', 'right', 'destroyed', false, 'staged', false),
      jsonb_build_object('ownerId', winner::text, 'lane', 'right', 'destroyed', false, 'staged', false),
      jsonb_build_object('ownerId', opponent::text, 'lane', 'right', 'destroyed', false, 'staged', false)
    ),
    'result', jsonb_build_object(
      'winner', winner::text,
      'laneTotals', jsonb_build_object(
        winner::text, jsonb_build_object('left', 10, 'middle', 5, 'right', 1),
        opponent::text, jsonb_build_object('left', 5, 'middle', 8, 'right', 100)
      )
    )
  );
  assert public.bf_complex_three_lane_sweep(state_value, winner, opponent::text),
    'Lower Power wins when both Lowest Wins sides are occupied';

  empty_lowest_state := jsonb_set(state_value, '{board}', jsonb_build_array(
    jsonb_build_object('ownerId', winner::text, 'lane', 'right', 'destroyed', false, 'staged', false),
    jsonb_build_object('ownerId', winner::text, 'lane', 'right', 'destroyed', false, 'staged', false),
    jsonb_build_object('ownerId', opponent::text, 'lane', 'right', 'destroyed', false, 'staged', false)
  ));
  empty_lowest_state := jsonb_set(empty_lowest_state, array['result','laneTotals',winner::text,'middle'], '0'::jsonb);
  empty_lowest_state := jsonb_set(empty_lowest_state, array['result','laneTotals',opponent::text,'middle'], '0'::jsonb);
  assert not public.bf_complex_three_lane_sweep(empty_lowest_state, winner, opponent::text),
    'An empty 0–0 Lowest Wins lane is a tie, not a win';

  sole_winner_state := jsonb_set(empty_lowest_state, '{board}', jsonb_build_array(
    jsonb_build_object('ownerId', winner::text, 'lane', 'middle', 'destroyed', false, 'staged', false),
    jsonb_build_object('ownerId', winner::text, 'lane', 'right', 'destroyed', false, 'staged', false),
    jsonb_build_object('ownerId', winner::text, 'lane', 'right', 'destroyed', false, 'staged', false),
    jsonb_build_object('ownerId', opponent::text, 'lane', 'right', 'destroyed', false, 'staged', false)
  ));
  sole_winner_state := jsonb_set(sole_winner_state, array['result','laneTotals',winner::text,'middle'], '16'::jsonb);
  assert public.bf_complex_three_lane_sweep(sole_winner_state, winner, opponent::text),
    'A sole occupied side wins even when its Power total is higher';
end
$test$;

rollback;
