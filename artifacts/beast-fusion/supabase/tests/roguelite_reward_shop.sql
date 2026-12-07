do $test$
declare
  action_definition text;
  receipt_definition text;
  event_definition text;
  settlement_definition text;
  opening_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure)
    into action_definition;
  select pg_get_functiondef('public.bf_roguelite_latest_pack_receipt()'::regprocedure)
    into receipt_definition;
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into event_definition;
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into settlement_definition;
  select pg_get_functiondef('public.bf_complex_match_start(uuid,uuid,jsonb)'::regprocedure)
    into opening_definition;

  if position('pack_item' in action_definition)=0
    or position('draft_pack:=draft_pack||jsonb_build_array' in action_definition)=0 then
    raise exception 'Roguelite pack purchases do not save reveal cards and their offer receipt.';
  end if;
  if position('bf_roguelite_latest_pack_receipt' in receipt_definition)=0
    or position('draft_pack' in receipt_definition)=0
    or not has_function_privilege('authenticated','public.bf_roguelite_latest_pack_receipt()','execute') then
    raise exception 'Authenticated players cannot recover the latest safe pack receipt.';
  end if;
  if position('bf_roguelite_award_boss_pack(r.id)' in settlement_definition)=0
    or position('pack_reward' in settlement_definition)=0
    or position('public.bf_roguelite_award_boss_pack' in pg_get_functiondef('public.bf_roguelite_award_boss_pack(uuid)'::regprocedure))=0
    or position('bf_roguelite_grant_shared_fusion' in pg_get_functiondef('public.bf_roguelite_award_boss_pack(uuid)'::regprocedure))=0 then
    raise exception 'Boss settlements do not award a visible pack reward.';
  end if;
  if position('trophy_reward' in event_definition)=0
    or position('trophy_image_path' in event_definition)=0 then
    raise exception 'Trophy events do not save their visual reward details.';
  end if;
  if position('''infinity''::timestamptz' in opening_definition)=0
    or position('interval ''60 seconds''' in opening_definition)=0 then
    raise exception 'Roguelite opening rerolls are not timer-free or standard match timers changed.';
  end if;
end
$test$;
