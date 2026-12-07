begin;

create or replace function public.bf_trophy_wars_nearest_powerup_distance(p_state jsonb,p_node_id text)
returns integer
language sql
stable
set search_path=public,pg_temp
as $function$
  select min(public.bf_trophy_wars_node_distance(p_node_id,powerup.value->>'node_id',80))
  from jsonb_array_elements(coalesce(p_state->'powerups','[]'::jsonb)) powerup(value)
  where powerup.value->>'collected_by' is null
$function$;

create or replace function public.bf_trophy_wars_record_bot_attack(p_before jsonb,p_after jsonb)
returns jsonb
language plpgsql
volatile
set search_path=public,pg_temp
as $function$
declare
  event_value jsonb:=p_after->'last_event';
  attacker jsonb;
  target jsonb;
  odds jsonb;
  attack_events jsonb:=coalesce(p_after->'bot_attack_events','[]'::jsonb);
begin
  if event_value is null
    or event_value->>'kind' not in ('trophy_attack','base_attack','trophy_attacks_forest_bear')
    or event_value->>'attacker_outcome' not in ('hit','miss','protect','counter') then
    return p_after;
  end if;

  select piece.value into attacker
  from jsonb_array_elements(coalesce(p_before->'pieces','[]'::jsonb)) piece(value)
  where piece.value->>'id'=event_value->>'attacker_id'
  limit 1;
  if attacker is null then return p_after; end if;

  attacker:=attacker||jsonb_build_object(
    'attack_bonus_stacks',least(20,coalesce((attacker->>'attack_bonus_stacks')::integer,0)+1)
  );
  odds:=public.bf_trophy_wars_spinner_odds(attacker);
  if event_value->>'target_id' is not null and event_value->>'target_id'<>'forest_bear' then
    select piece.value into target
    from jsonb_array_elements(coalesce(p_before->'pieces','[]'::jsonb)) piece(value)
    where piece.value->>'id'=event_value->>'target_id'
    limit 1;
  elsif event_value->>'target_id'='forest_bear' then
    target:=p_before->'forest_bear';
  end if;

  attack_events:=attack_events||jsonb_build_array(
    event_value||jsonb_build_object(
      'event_id',gen_random_uuid()::text,
      'attacker_odds',odds,
      'attacker_piece',attacker,
      'target_piece',target
    )
  );
  return p_after||jsonb_build_object('bot_attack_events',attack_events);
end
$function$;

revoke all on function public.bf_trophy_wars_nearest_powerup_distance(jsonb,text),
  public.bf_trophy_wars_record_bot_attack(jsonb,jsonb)
  from public,anon,authenticated;

do $migration$
declare
  definition text;
  old_text text;
  new_text text;
  occurrences integer;
begin
  definition:=pg_get_functiondef(
    'public.bf_trophy_wars_bot_turn_without_forest_bear(jsonb)'::regprocedure
  );
  old_text:='pieces_next jsonb;';
  new_text:=old_text||chr(10)||'  before_attack jsonb;'||chr(10)||'  seek_powerup boolean:=random()<0.45;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars solo bot state declaration.';
  end if;
  definition:=replace(definition,old_text,new_text);

  old_text:='state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);';
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars solo trophy attack, found %.',occurrences;
  end if;
  new_text:='before_attack:=state_value;'||chr(10)||'        '||old_text||chr(10)||
    '        state_value:=public.bf_trophy_wars_record_bot_attack(before_attack,state_value);';
  definition:=replace(definition,old_text,new_text);

  old_text:='state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,null,target_base);';
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars solo base attack, found %.',occurrences;
  end if;
  new_text:='before_attack:=state_value;'||chr(10)||'        '||old_text||chr(10)||
    '        state_value:=public.bf_trophy_wars_record_bot_attack(before_attack,state_value);';
  definition:=replace(definition,old_text,new_text);

  old_text:='order by least(';
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars solo bot destination score, found %.',occurrences;
  end if;
  new_text:='order by case when seek_powerup and exists('||
    'select 1 from jsonb_array_elements(coalesce(state_value->''powerups'',''[]''::jsonb)) available(value) '||
    'where available.value->>''collected_by'' is null) then '||
    'coalesce(public.bf_trophy_wars_nearest_powerup_distance(state_value,n.node_id),80) else least(';
  definition:=replace(definition,old_text,new_text);
  old_text:='        ),'||chr(10)||'        n.row desc';
  new_text:='        ) end,'||chr(10)||'        n.row desc';
  if position(old_text in definition)=0 then
    raise exception 'Could not close the Trophy Wars solo bot power-up score.';
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_bot_action(jsonb)'::regprocedure);
  old_text:='pieces_next jsonb;';
  new_text:=old_text||chr(10)||'  before_attack jsonb;'||chr(10)||'  seek_powerup boolean:=random()<0.45;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars co-op bot state declaration.';
  end if;
  definition:=replace(definition,old_text,new_text);

  old_text:='state_value:=public.bf_trophy_wars_apply_attack(state_value,attacker_id,target_id,target_base);';
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars co-op bot attack, found %.',occurrences;
  end if;
  new_text:='before_attack:=state_value;'||chr(10)||'      '||old_text||chr(10)||
    '      state_value:=public.bf_trophy_wars_record_bot_attack(before_attack,state_value);';
  definition:=replace(definition,old_text,new_text);

  old_text:='order by least(';
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars co-op bot destination score, found %.',occurrences;
  end if;
  new_text:='order by case when seek_powerup and exists('||
    'select 1 from jsonb_array_elements(coalesce(state_value->''powerups'',''[]''::jsonb)) available(value) '||
    'where available.value->>''collected_by'' is null) then '||
    'coalesce(public.bf_trophy_wars_nearest_powerup_distance(state_value,n.node_id),80) else least(';
  definition:=replace(definition,old_text,new_text);
  old_text:='      ),'||chr(10)||'      n.row,';
  new_text:='      ) end,'||chr(10)||'      n.row,';
  if position(old_text in definition)=0 then
    raise exception 'Could not close the Trophy Wars co-op bot power-up score.';
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_action(uuid,uuid,text,jsonb)'::regprocedure);
  old_text:='  forfeiting boolean:=false;';
  new_text:='  forfeiting boolean:=false;'||chr(10)||'  bot_attack_events jsonb;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars solo action variables.';
  end if;
  definition:=replace(definition,old_text,new_text);
  old_text:='  state_value:=match_row.state;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars solo action state load.';
  end if;
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars solo action state load, found %.',occurrences;
  end if;
  definition:=replace(definition,old_text,'  state_value:=match_row.state-''bot_attack_events'';');
  old_text:='  if state_value->>''winner'' in (''north'',''south'') then'||chr(10)||
    '    payout_value:=public.bf_trophy_wars_finish(p_match_id,state_value,state_value->>''winner'',forfeiting);'||
    chr(10)||'    select state into state_value from public.bf_trophy_wars_matches where id=p_match_id;'||
    chr(10)||'  else'||chr(10)||
    '    update public.bf_trophy_wars_matches set state=state_value,updated_at=clock_timestamp() where id=p_match_id;'||
    chr(10)||'  end if;';
  new_text:='  bot_attack_events:=state_value->''bot_attack_events'';'||chr(10)||
    '  if state_value->>''winner'' in (''north'',''south'') then'||chr(10)||
    '    state_value:=state_value-''bot_attack_events'';'||chr(10)||
    '    payout_value:=public.bf_trophy_wars_finish(p_match_id,state_value,state_value->>''winner'',forfeiting);'||
    chr(10)||'    select state into state_value from public.bf_trophy_wars_matches where id=p_match_id;'||
    chr(10)||'    if bot_attack_events is not null then'||chr(10)||
    '      state_value:=state_value||jsonb_build_object(''bot_attack_events'',bot_attack_events);'||
    chr(10)||'    end if;'||chr(10)||'  else'||chr(10)||
    '    update public.bf_trophy_wars_matches set state=state_value-''bot_attack_events'',updated_at=clock_timestamp() where id=p_match_id;'||
    chr(10)||'  end if;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars solo action persistence block.';
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;

  definition:=pg_get_functiondef('public.bf_trophy_wars_coop_action(uuid,uuid,text,jsonb)'::regprocedure);
  old_text:='  response jsonb;';
  new_text:=old_text||chr(10)||'  bot_attack_events jsonb;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars co-op action variables.';
  end if;
  definition:=replace(definition,old_text,new_text);
  old_text:='  state_value:=match_row.state;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars co-op action state load.';
  end if;
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Expected one Trophy Wars co-op action state load, found %.',occurrences;
  end if;
  definition:=replace(definition,old_text,'  state_value:=match_row.state-''bot_attack_events'';');
  old_text:='  if state_value->>''winner'' in (''north'',''south'') then'||chr(10)||
    '    payout_value:=public.bf_trophy_wars_finish_coop(p_match_id,state_value,state_value->>''winner'');'||
    chr(10)||'    select state,payout->''players''->uid::text into state_value,payout_value'||chr(10)||
    '      from public.bf_trophy_wars_matches where id=p_match_id;'||chr(10)||
    '  else'||chr(10)||
    '    update public.bf_trophy_wars_matches set state=state_value,updated_at=clock_timestamp() where id=p_match_id;'||
    chr(10)||'  end if;';
  new_text:='  bot_attack_events:=state_value->''bot_attack_events'';'||chr(10)||
    '  if state_value->>''winner'' in (''north'',''south'') then'||chr(10)||
    '    state_value:=state_value-''bot_attack_events'';'||chr(10)||
    '    payout_value:=public.bf_trophy_wars_finish_coop(p_match_id,state_value,state_value->>''winner'');'||
    chr(10)||'    select state,payout->''players''->uid::text into state_value,payout_value'||chr(10)||
    '      from public.bf_trophy_wars_matches where id=p_match_id;'||chr(10)||
    '    if bot_attack_events is not null then'||chr(10)||
    '      state_value:=state_value||jsonb_build_object(''bot_attack_events'',bot_attack_events);'||
    chr(10)||'    end if;'||chr(10)||'  else'||chr(10)||
    '    update public.bf_trophy_wars_matches set state=state_value-''bot_attack_events'',updated_at=clock_timestamp() where id=p_match_id;'||
    chr(10)||'  end if;';
  if position(old_text in definition)=0 then
    raise exception 'Could not find the Trophy Wars co-op action persistence block.';
  end if;
  definition:=replace(definition,old_text,new_text);
  execute definition;
end
$migration$;

notify pgrst,'reload schema';
commit;
