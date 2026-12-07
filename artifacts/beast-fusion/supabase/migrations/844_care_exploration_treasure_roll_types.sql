begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- random() returns double precision, while the treasure-award function takes
-- numeric rolls. Cast the rolls explicitly so a completed exploration can
-- finish and commit its saved return receipt.
create or replace function public.bf_care_exploration_action(
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  req uuid := (p_payload->>'request_id')::uuid;
  task_value text := coalesce(p_payload->>'task_id', '');
  started_trip jsonb;
  result jsonb;
  event_value jsonb;
  treasure_value jsonb;
begin
  if p_action <> 'finish_explore' then
    return public.bf_care_exploration_action_before_treasures(p_action, p_payload);
  end if;

  if uid is not null and req is not null then
    select slot.exploration into started_trip
    from public.bf_care_pet_slots slot
    where slot.user_id = uid and slot.exploration->>'id' = task_value;
  end if;

  result := public.bf_care_exploration_action_before_treasures(p_action, p_payload);
  event_value := result->'event';

  -- Injury is explicitly a no-reward trip in the existing Care Den rules.
  if uid is null or req is null or jsonb_typeof(event_value) is distinct from 'object'
    or event_value->>'kind' = 'injury' then
    return result;
  end if;

  select receipt.treasures into treasure_value
  from public.bf_care_treasure_receipts receipt
  where receipt.user_id = uid and receipt.request_id = req;

  if not found and started_trip is not null then
    treasure_value := public.bf_care_treasure_award(
      uid, req, task_value, started_trip->>'tier',
      (started_trip->>'minutes')::integer,
      random()::numeric, random()::numeric, random()::numeric
    );
  end if;

  if treasure_value is null then
    return result;
  end if;

  event_value := event_value || jsonb_build_object('treasures', treasure_value);
  update public.bf_care_receipts
  set event = event_value
  where user_id = uid and request_id = req;

  return jsonb_set(result, '{event}', event_value, true);
end
$$;

notify pgrst, 'reload schema';
commit;
