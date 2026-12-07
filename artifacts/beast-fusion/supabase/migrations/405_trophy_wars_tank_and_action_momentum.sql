-- Keep the stored class value "defender" for existing rosters, but display it as Tank.
do $tank_label$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_class_rules(text)'::regprocedure);
  old_label text:=$old$'label','Defender'$old$;
begin
  if position(old_label in definition)=0 then
    raise exception 'Trophy Wars class label changed unexpectedly; inspect before renaming Defender to Tank.';
  end if;
  execute replace(definition,old_label,$new$'label','Tank'$new$);
end
$tank_label$;

do $tank_validation_messages$
declare
  routine record;
  definition text;
  changed_count integer:=0;
begin
  for routine in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.prokind='f'
      and position('Every team needs a Defender' in pg_get_functiondef(p.oid))>0
  loop
    definition:=pg_get_functiondef(routine.oid);
    execute replace(definition,'Every team needs a Defender','Every team needs a Tank');
    changed_count:=changed_count+1;
  end loop;
  if changed_count<>2 then
    raise exception 'Expected two Trophy Wars team-validation messages; found %.',changed_count;
  end if;
end
$tank_validation_messages$;

-- Odds are transferred between spinner sections, so every result remains a
-- percentage of the same 100-point wheel.
create or replace function public.bf_trophy_wars_spinner_odds(p_piece jsonb)
returns jsonb
language plpgsql immutable
set search_path=public,pg_temp
as $function$
declare
  spinner jsonb:=public.bf_trophy_wars_class_rules(p_piece->>'class')->'spinner';
  form_bonus integer:=case when p_piece->>'form' in ('invaluable','monochrome','gold') then 10 else 0 end;
  hit_bonus integer:=least(20,greatest(form_bonus,coalesce((p_piece->>'hit_bonus')::integer,0)));
  counter_bonus integer:=greatest(0,coalesce((p_piece->>'counter_bonus')::integer,0));
  attack_stacks integer:=least(20,greatest(0,coalesce((p_piece->>'attack_bonus_stacks')::integer,0)));
  defense_stacks integer:=least(20,greatest(0,coalesce((p_piece->>'defense_bonus_stacks')::integer,0)));
  hit_chance integer;
  miss_chance integer;
  protect_chance integer;
  counter_chance integer;
  chance_shift integer;
begin
  if spinner is null then raise exception 'Unknown Trophy Wars class'; end if;
  hit_chance:=(spinner->>'hit')::integer;
  miss_chance:=(spinner->>'miss')::integer;
  protect_chance:=(spinner->>'protect')::integer;
  counter_chance:=(spinner->>'counter')::integer;

  chance_shift:=least(miss_chance,hit_bonus);
  hit_chance:=hit_chance+chance_shift;
  miss_chance:=miss_chance-chance_shift;

  chance_shift:=least(miss_chance,counter_bonus);
  counter_chance:=counter_chance+chance_shift;
  miss_chance:=miss_chance-chance_shift;

  chance_shift:=least(miss_chance,attack_stacks*5);
  hit_chance:=hit_chance+chance_shift;
  miss_chance:=miss_chance-chance_shift;

  chance_shift:=least(hit_chance,defense_stacks*5);
  hit_chance:=hit_chance-chance_shift;
  protect_chance:=protect_chance+chance_shift;

  return jsonb_build_object(
    'hit',hit_chance,'miss',miss_chance,'protect',protect_chance,'counter',counter_chance
  );
end
$function$;

revoke all on function public.bf_trophy_wars_spinner_odds(jsonb) from public,anon,authenticated;

create or replace function public.bf_trophy_wars_roll(p_piece jsonb)
returns text
language plpgsql volatile
set search_path=public,pg_temp
as $function$
declare
  odds jsonb:=public.bf_trophy_wars_spinner_odds(p_piece);
  roll_value numeric;
begin
  roll_value:=random()*100;
  if roll_value<(odds->>'hit')::numeric then return 'hit'; end if;
  roll_value:=roll_value-(odds->>'hit')::numeric;
  if roll_value<(odds->>'miss')::numeric then return 'miss'; end if;
  roll_value:=roll_value-(odds->>'miss')::numeric;
  if roll_value<(odds->>'protect')::numeric then return 'protect'; end if;
  return 'counter';
end
$function$;

-- A trophy's next attack gets its attack momentum before the spinner is rolled.
-- A trophy that spins while defending gets its protection momentum before its roll.
do $action_momentum$
declare
  definition text:=pg_get_functiondef(
    'public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text)'::regprocedure
  );
  old text;
  replacement text;
begin
  old:=$old$
  side:=attacker->>'side';
  other_side:=case when side='north' then 'south' else 'north' end;
  attacker_outcome:=public.bf_trophy_wars_roll(attacker);

  if p_base_side is not null then
$old$;
  replacement:=$new$
  side:=attacker->>'side';
  other_side:=case when side='north' then 'south' else 'north' end;
  attacker:=attacker||jsonb_build_object(
    'attack_bonus_stacks',least(20,coalesce((attacker->>'attack_bonus_stacks')::integer,0)+1)
  );
  attacker_outcome:=public.bf_trophy_wars_roll(attacker);

  if p_base_side is not null then
    select coalesce(jsonb_agg(
      case when value->>'id'=p_attacker_id then attacker else value end order by ordinal
    ),'[]'::jsonb) into piece_list
    from jsonb_array_elements(coalesce(p_state->'pieces','[]'::jsonb)) with ordinality as items(value,ordinal);
    p_state:=jsonb_set(p_state,'{pieces}',piece_list,true);
$new$;
  if position(old in definition)=0 then
    raise exception 'Unexpected Trophy Wars attack function before attacker momentum patch.';
  end if;
  definition:=replace(definition,old,replacement);

  old:=$old$
      if distance=1 then target_outcome:=public.bf_trophy_wars_roll(target); end if;
$old$;
  replacement:=$new$
      if distance=1 then
        target:=target||jsonb_build_object(
          'defense_bonus_stacks',least(20,coalesce((target->>'defense_bonus_stacks')::integer,0)+1)
        );
        target_outcome:=public.bf_trophy_wars_roll(target);
      end if;
$new$;
  if position(old in definition)=0 then
    raise exception 'Unexpected Trophy Wars attack function before defender momentum patch.';
  end if;
  definition:=replace(definition,old,replacement);

  old:=$old$
        when value->>'id'=p_attacker_id then
          value||jsonb_build_object('hp',attacker_hp,'node_id',case when attacker_ko then null else value->'node_id' end,
            'knockouts',coalesce((value->>'knockouts')::integer,0)+case when target_ko then 1 else 0 end,
            'hit_bonus',case when target_ko then least(20,coalesce((value->>'hit_bonus')::integer,0)+10) else coalesce((value->>'hit_bonus')::integer,0) end)
        when value->>'id'=p_target_id then
          value||jsonb_build_object('hp',target_hp,'node_id',case when target_ko then null else value->'node_id' end,
            'knockouts',coalesce((value->>'knockouts')::integer,0)+case when attacker_ko then 1 else 0 end,
            'hit_bonus',case when attacker_ko then least(20,coalesce((value->>'hit_bonus')::integer,0)+10) else coalesce((value->>'hit_bonus')::integer,0) end)
$old$;
  replacement:=$new$
        when value->>'id'=p_attacker_id then
          attacker||jsonb_build_object('hp',attacker_hp,'node_id',case when attacker_ko then null else attacker->'node_id' end,
            'knockouts',coalesce((attacker->>'knockouts')::integer,0)+case when target_ko then 1 else 0 end,
            'hit_bonus',case when target_ko then least(20,coalesce((attacker->>'hit_bonus')::integer,0)+10) else coalesce((attacker->>'hit_bonus')::integer,0) end)
        when value->>'id'=p_target_id then
          target||jsonb_build_object('hp',target_hp,'node_id',case when target_ko then null else target->'node_id' end,
            'knockouts',coalesce((target->>'knockouts')::integer,0)+case when attacker_ko then 1 else 0 end,
            'hit_bonus',case when attacker_ko then least(20,coalesce((target->>'hit_bonus')::integer,0)+10) else coalesce((target->>'hit_bonus')::integer,0) end)
$new$;
  if position(old in definition)=0 then
    raise exception 'Unexpected Trophy Wars attack function before piece momentum persistence patch.';
  end if;
  definition:=replace(definition,old,replacement);
  execute definition;
end
$action_momentum$;

-- Attacking the Forest Bear uses a separate resolver, but still trains the
-- attacking trophy before its odds are resolved.
do $bear_attack_momentum$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_apply_attack(jsonb,text,text,text)'::regprocedure);
  old text;
  replacement text;
begin
  old:=$old$
  if distance=1 and attacker->>'class'='exploder' then
$old$;
  replacement:=$new$
  attacker:=attacker||jsonb_build_object(
    'attack_bonus_stacks',least(20,coalesce((attacker->>'attack_bonus_stacks')::integer,0)+1)
  );
  if distance=1 and attacker->>'class'='exploder' then
$new$;
  if position(old in definition)=0 then
    raise exception 'Unexpected Trophy Wars Forest Bear attack function before attacker momentum patch.';
  end if;
  definition:=replace(definition,old,replacement);

  old:=$old$
    case when piece.value->>'id'=p_attacker_id then
      piece.value||jsonb_build_object(
        'hp',attacker_hp,
        'node_id',case when attacker_ko then null else piece.value->'node_id' end,
        'hit_bonus',case when bear_ko
          then least(20,coalesce((piece.value->>'hit_bonus')::integer,0)+10)
          else coalesce((piece.value->>'hit_bonus')::integer,0) end
      )
$old$;
  replacement:=$new$
    case when piece.value->>'id'=p_attacker_id then
      attacker||jsonb_build_object(
        'hp',attacker_hp,
        'node_id',case when attacker_ko then null else attacker->'node_id' end,
        'hit_bonus',case when bear_ko
          then least(20,coalesce((attacker->>'hit_bonus')::integer,0)+10)
          else coalesce((attacker->>'hit_bonus')::integer,0) end
      )
$new$;
  if position(old in definition)=0 then
    raise exception 'Unexpected Trophy Wars Forest Bear function before piece momentum persistence patch.';
  end if;
  execute replace(definition,old,replacement);
end
$bear_attack_momentum$;
