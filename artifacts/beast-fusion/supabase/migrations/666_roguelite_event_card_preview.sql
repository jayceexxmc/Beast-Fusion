begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_anchor text:=$anchor$'roll',roll,'battle_id',p_battle);$anchor$;
  v_replacement text:=$replacement$'roll',roll,'battle_id',p_battle);
  if selected.event_id='nonexclusive_card' and card_id is not null then
    v_event_payload:=v_event_payload||jsonb_build_object('card_reward_id',card_id);
  end if;$replacement$;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite event function was not found.';
  end if;

  if strpos(v_definition,'card_reward_id')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor);
    if v_count<>1 then
      raise exception 'The expected Roguelite event payload anchor was not found exactly once.';
    end if;
    execute replace(v_definition,v_anchor,v_replacement);
  end if;
end
$migration$;

do $verify$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if strpos(v_definition,'card_reward_id')=0
    or strpos(v_definition,'selected.event_id=''nonexclusive_card''')=0
    or strpos(v_definition,'card_id')=0 then
    raise exception 'Wild Encounter rewards do not include their granted card ID.';
  end if;
end
$verify$;

notify pgrst,'reload schema';
commit;
