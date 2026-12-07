begin;

do $temporary_spinner_odds$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_spinner_odds(jsonb)'::regprocedure);
  old_attack text:=$old$  attack_stacks integer:=least(20,greatest(0,coalesce((p_piece->>'attack_bonus_stacks')::integer,0)));$old$;
  new_attack text:=$new$  attack_stacks integer:=case when p_piece->>'attack_momentum'='true' then 1 else 0 end;$new$;
  old_defense text:=$old$  defense_stacks integer:=least(20,greatest(0,coalesce((p_piece->>'defense_bonus_stacks')::integer,0)));$old$;
  new_defense text:=$new$  defense_stacks integer:=case when p_piece->>'defense_momentum'='true' then 1 else 0 end;$new$;
begin
  if position(old_attack in definition)=0 or position(old_defense in definition)=0 then
    raise exception 'Unexpected Trophy Wars spinner odds function before temporary momentum patch.';
  end if;
  definition:=replace(definition,old_attack,new_attack);
  definition:=replace(definition,old_defense,new_defense);
  execute definition;
end
$temporary_spinner_odds$;

do $temporary_attack_momentum$
declare
  definition text:=pg_get_functiondef(
    'public.bf_trophy_wars_apply_attack_without_forest_bear(jsonb,text,text,text)'::regprocedure
  );
  old_attacker text:=$old$  attacker:=attacker||jsonb_build_object(
    'attack_bonus_stacks',least(20,coalesce((attacker->>'attack_bonus_stacks')::integer,0)+1)
  );
  attacker_outcome:=public.bf_trophy_wars_roll(attacker);
$old$;
  new_attacker text:=$new$  attacker_outcome:=public.bf_trophy_wars_roll(
    attacker||jsonb_build_object('attack_momentum',true)
  );
$new$;
  old_defender text:=$old$      if distance=1 then
        target:=target||jsonb_build_object(
          'defense_bonus_stacks',least(20,coalesce((target->>'defense_bonus_stacks')::integer,0)+1)
        );
        target_outcome:=public.bf_trophy_wars_roll(target);
      end if;
$old$;
  new_defender text:=$new$      if distance=1 then
        target_outcome:=public.bf_trophy_wars_roll(
          target||jsonb_build_object('defense_momentum',true)
        );
      end if;
$new$;
begin
  if position(old_attacker in definition)=0 or position(old_defender in definition)=0 then
    raise exception 'Unexpected Trophy Wars attack function before temporary momentum patch.';
  end if;
  definition:=replace(definition,old_attacker,new_attacker);
  definition:=replace(definition,old_defender,new_defender);
  execute definition;
end
$temporary_attack_momentum$;

do $temporary_bear_attack_momentum$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_apply_attack(jsonb,text,text,text)'::regprocedure);
  old_increment text:=$old$  attacker:=attacker||jsonb_build_object(
    'attack_bonus_stacks',least(20,coalesce((attacker->>'attack_bonus_stacks')::integer,0)+1)
  );
$old$;
  old_roll text:=$old$    attacker_outcome:=public.bf_trophy_wars_roll(attacker);$old$;
  new_roll text:=$new$    attacker_outcome:=public.bf_trophy_wars_roll(
      attacker||jsonb_build_object('attack_momentum',true)
    );$new$;
begin
  if position(old_increment in definition)=0 or position(old_roll in definition)=0 then
    raise exception 'Unexpected Trophy Wars Forest Bear attack function before temporary momentum patch.';
  end if;
  definition:=replace(definition,old_increment,'');
  definition:=replace(definition,old_roll,new_roll);
  execute definition;
end
$temporary_bear_attack_momentum$;

do $temporary_bot_attack_preview$
declare
  definition text:=pg_get_functiondef('public.bf_trophy_wars_record_bot_attack(jsonb,jsonb)'::regprocedure);
  old_attacker text:=$old$  attacker:=attacker||jsonb_build_object(
    'attack_bonus_stacks',least(20,coalesce((attacker->>'attack_bonus_stacks')::integer,0)+1)
  );
  odds:=public.bf_trophy_wars_spinner_odds(attacker);
$old$;
  new_attacker text:=$new$  attacker:=attacker||jsonb_build_object('attack_momentum',true);
  odds:=public.bf_trophy_wars_spinner_odds(attacker);
$new$;
begin
  if position(old_attacker in definition)=0 then
    raise exception 'Unexpected Trophy Wars bot attack preview function before temporary momentum patch.';
  end if;
  execute replace(definition,old_attacker,new_attacker);
end
$temporary_bot_attack_preview$;

-- Remove accumulated temporary counters from any match still in progress.
update public.bf_trophy_wars_matches match
set state=jsonb_set(
      match.state,
      '{pieces}',
      coalesce((
        select jsonb_agg(
          piece.value||jsonb_build_object('attack_bonus_stacks',0,'defense_bonus_stacks',0)
          order by piece.ordinality
        )
        from jsonb_array_elements(match.state->'pieces')
          with ordinality as piece(value,ordinality)
      ),'[]'::jsonb),
      true
    ),
    updated_at=clock_timestamp()
where match.status='active'
  and jsonb_typeof(match.state->'pieces')='array'
  and exists(
    select 1
    from jsonb_array_elements(match.state->'pieces') piece(value)
    where coalesce((piece.value->>'attack_bonus_stacks')::integer,0)>0
       or coalesce((piece.value->>'defense_bonus_stacks')::integer,0)>0
  );

commit;
