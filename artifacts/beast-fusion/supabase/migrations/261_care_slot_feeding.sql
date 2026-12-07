begin;

do $migration$
declare
  definition text;
  wrapper_anchor text := 'if p_action=''heal'' then return public.bf_care_heal_action(p_payload);end if;';
  wrapper_replacement text := 'if p_action=''feed_slot'' then return public.bf_care_action_before_pet_slots(''feed'',p_payload);end if;' || chr(10) ||
    ' if p_action=''heal'' then return public.bf_care_heal_action(p_payload);end if;';
  anchor text := 'if p_action=''battle'' and p_payload ? ''card_id'' then';
  replacement text := 'if p_action in(''battle'',''feed'') and p_payload ? ''card_id'' then';
begin
  definition := pg_get_functiondef('public.bf_care_action(text,jsonb)'::regprocedure);
  if position(wrapper_replacement in definition) = 0 then
    if position(wrapper_anchor in definition) = 0 then
      raise exception 'Could not locate the Care Den action dispatcher';
    end if;
    definition := replace(definition, wrapper_anchor, wrapper_replacement);
  end if;
  if position(wrapper_replacement in definition) = 0 then
    raise exception 'Care Den slot-feed action could not be registered';
  end if;
  execute definition;

  definition := pg_get_functiondef('public.bf_care_action_pre_activities(text,jsonb)'::regprocedure);

  if position(replacement in definition) = 0 then
    if position(anchor in definition) = 0 then
      raise exception 'Could not locate the assigned-pet action selection in the Care Den';
    end if;
    definition := replace(definition, anchor, replacement);
  end if;

  if position(replacement in definition) = 0 then
    raise exception 'Care Den slot feeding could not be enabled';
  end if;
  execute definition;
end
$migration$;

select pg_notify('pgrst','reload schema');
commit;
