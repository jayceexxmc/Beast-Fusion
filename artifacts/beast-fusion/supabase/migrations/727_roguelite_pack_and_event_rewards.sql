begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.bf_roguelite_pack_event_chance(p_tier integer)
returns double precision
language sql immutable parallel safe
set search_path=public,pg_temp
as $$
  select case p_tier
    when 3 then 0.20::double precision
    when 4 then 0.30::double precision
    when 5 then 0.40::double precision
    else 0::double precision
  end
$$;

revoke all on function public.bf_roguelite_pack_event_chance(integer)
  from public,anon,authenticated;

do $roguelite_pack_event_choices_727$
declare
  v_definition text;
  v_anchor text:='v_my_count:=case when v_is_boss then 4';
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite encounter generator was not found.';
  end if;

  if strpos(v_definition,'roguelite_pack_event_choice_727')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_anchor,'')))/length(v_anchor);
    if v_count<>1 then
      raise exception 'Could not safely find the Roguelite event-selection block.';
    end if;
    v_new:='-- roguelite_pack_event_choice_727: tougher non-Boss packs may add a second reward.'
      ||chr(10)||'      if v_pack is not null and not v_is_boss'
      ||chr(10)||'        and random()<public.bf_roguelite_pack_event_chance(v_tier) then'
      ||chr(10)||'        select jsonb_build_object(''id'',event_id,''title'',title,''description'',description)'
      ||chr(10)||'          into v_event from public.bf_complex_roguelite_event_weights'
      ||chr(10)||'          where event_id in (''nonexclusive_card'',''rogue_points'',''coins'',''cosmetic'','
      ||'''bonus_life'',''coin_shield'',''trophy'',''fusion_cell'',''pet_pill'')'
      ||chr(10)||'          order by random() limit 1;'
      ||chr(10)||'      end if;'
      ||chr(10)||v_anchor;
    v_definition:=replace(v_definition,v_anchor,v_new);
    execute v_definition;
  end if;
end
$roguelite_pack_event_choices_727$;

-- When a selected bundle includes a named event, resolve that event rather
-- than silently rolling a different one after the player wins.
do $roguelite_pack_event_resolution_727$
declare
  v_definition text;
  v_old text:='where roll<=choice.cumulative';
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_roll_event(uuid,uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite event resolver was not found.';
  end if;

  if strpos(v_definition,'rogue_pack_event_selection_727')=0 then
    v_count:=(length(v_definition)-length(replace(v_definition,v_old,'')))/length(v_old);
    if v_count<>1 then
      raise exception 'Could not safely find the weighted Roguelite event selection.';
    end if;
    v_new:=$new$-- rogue_pack_event_selection_727: honor the event shown with a pack.
where case
    when nullif(b.opponent_deck#>'{encounter,pack_reward}','null'::jsonb) is not null
      and nullif(b.opponent_deck#>'{encounter,event}','null'::jsonb) is not null
    then choice.event_id=b.opponent_deck#>>'{encounter,event,id}'
    else roll<=choice.cumulative
  end$new$;
    v_definition:=replace(v_definition,v_old,v_new);
    execute v_definition;
  end if;
end
$roguelite_pack_event_resolution_727$;

-- Settle both advertised rewards on a win, and only mark the event as rolled
-- after the event resolver has had a chance to apply it.
do $roguelite_pack_event_settlement_727$
declare
  v_definition text;
  v_search text:='if nullif(v_encounter->''pack_reward'',''null''::jsonb) is not null then';
  v_block text;
  v_start integer;
  v_end integer;
  v_new text;
begin
  select pg_get_functiondef('public.bf_roguelite_settle_match(uuid)'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Roguelite settlement function was not found.';
  end if;

  if strpos(v_definition,'roguelite_pack_and_event_settlement_727')=0 then
    v_start:=position(v_search in v_definition);
    if v_start=0 then
      raise exception 'The encounter pack settlement block was not found.';
    end if;
    v_block:=substr(v_definition,v_start);
    v_end:=position('end if;' in v_block);
    if v_end=0 then
      raise exception 'The encounter reward settlement block was incomplete.';
    end if;

    v_new:=$new$-- roguelite_pack_and_event_settlement_727: grant both displayed rewards.
if nullif(v_encounter->'pack_reward','null'::jsonb) is not null then
  v_pack:=public.bf_roguelite_encounter_pack(r.id,v_encounter->'pack_reward');
  update public.bf_complex_roguelite_battles set encounter_reward=v_pack where id=b.id;
end if;
if nullif(v_encounter->'event','null'::jsonb) is not null then
  event_result:=public.bf_roguelite_roll_event(r.id,b.id);
else
  update public.bf_complex_roguelite_battles
    set event_rolled_at=clock_timestamp(),event_id=null,event_payload=null where id=b.id;
  update public.bf_complex_roguelite_runs set event=null where id=r.id;
end if;$new$;
    v_definition:=overlay(v_definition placing v_new
      from v_start for v_end+length('end if;')-1);
    execute v_definition;
  end if;
end
$roguelite_pack_event_settlement_727$;

-- Add the new chance to existing choices that have not yet been selected.
do $roguelite_pack_event_existing_choices_727$
declare
  v_set record;
  v_choice jsonb;
  v_choices jsonb;
  v_event jsonb;
  v_tier integer;
begin
  for v_set in
    select s.run_id,s.level,s.choices
    from public.bf_roguelite_encounter_sets s
    join public.bf_complex_roguelite_runs r on r.id=s.run_id
    where r.status='active' and s.level=r.level and s.selected_id is null
    for update of s
  loop
    v_choices:='[]'::jsonb;
    for v_choice in
      select choice from jsonb_array_elements(v_set.choices) with ordinality as entries(choice,ordinal)
      order by ordinal
    loop
      v_tier:=case lower(coalesce(v_choice->>'difficulty',''))
        when 'challenging' then 3 when 'hard' then 4 when 'elite' then 5 else 0 end;
      if not coalesce((v_choice->>'boss')::boolean,false)
        and nullif(v_choice->'pack_reward','null'::jsonb) is not null
        and nullif(v_choice->'event','null'::jsonb) is null
        and random()<public.bf_roguelite_pack_event_chance(v_tier) then
        select jsonb_build_object('id',event_id,'title',title,'description',description)
          into v_event
        from public.bf_complex_roguelite_event_weights
        where event_id in ('nonexclusive_card','rogue_points','coins','cosmetic',
          'bonus_life','coin_shield','trophy','fusion_cell','pet_pill')
        order by random()
        limit 1;
        if v_event is not null then v_choice:=jsonb_set(v_choice,'{event}',v_event,true); end if;
      end if;
      v_choices:=v_choices||jsonb_build_array(v_choice);
    end loop;
    if v_choices is distinct from v_set.choices then
      update public.bf_roguelite_encounter_sets
      set choices=v_choices
      where run_id=v_set.run_id and level=v_set.level and selected_id is null;
    end if;
  end loop;
end
$roguelite_pack_event_existing_choices_727$;

notify pgrst,'reload schema';
commit;
