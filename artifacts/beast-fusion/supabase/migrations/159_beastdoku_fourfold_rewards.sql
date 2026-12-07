begin;

do $migration$
declare
  state_definition text;
  completion_definition text;
  old_fragment text;
begin
  select pg_get_functiondef('public.bf_beastdoku_state(uuid,uuid)'::regprocedure)
  into state_definition;
  select pg_get_functiondef('public.bf_beastdoku_complete(uuid,uuid,integer,integer[])'::regprocedure)
  into completion_definition;

  old_fragment := $old$'easiest',jsonb_build_object('account_xp',100,'coins',50),$old$;
  if position(old_fragment in state_definition) = 0 then
    raise exception 'Unexpected Beastdoku reward display; inspect bf_beastdoku_state before applying this migration';
  end if;
  state_definition := replace(state_definition, old_fragment,
    $new$'easiest',jsonb_build_object('account_xp',400,'coins',200),$new$);

  old_fragment := $old$'easy',jsonb_build_object('account_xp',200,'coins',100),$old$;
  if position(old_fragment in state_definition) = 0 then
    raise exception 'Unexpected Easy reward display; inspect bf_beastdoku_state before applying this migration';
  end if;
  state_definition := replace(state_definition, old_fragment,
    $new$'easy',jsonb_build_object('account_xp',800,'coins',400),$new$);

  old_fragment := $old$'normal',jsonb_build_object('account_xp',400,'coins',200)$old$;
  if position(old_fragment in state_definition) = 0 then
    raise exception 'Unexpected Normal reward display; inspect bf_beastdoku_state before applying this migration';
  end if;
  state_definition := replace(state_definition, old_fragment,
    $new$'normal',jsonb_build_object('account_xp',1600,'coins',800)$new$);

  old_fragment := $old$xp:=case p.difficulty when 'easiest' then 100 when 'easy' then 200 else 400 end;$old$;
  if position(old_fragment in completion_definition) = 0 then
    raise exception 'Unexpected Beastdoku XP payout; inspect bf_beastdoku_complete before applying this migration';
  end if;
  completion_definition := replace(completion_definition, old_fragment,
    $new$xp:=case p.difficulty when 'easiest' then 400 when 'easy' then 800 else 1600 end;$new$);

  old_fragment := $old$coins:=case p.difficulty when 'easiest' then 50 when 'easy' then 100 else 200 end;$old$;
  if position(old_fragment in completion_definition) = 0 then
    raise exception 'Unexpected Beastdoku coin payout; inspect bf_beastdoku_complete before applying this migration';
  end if;
  completion_definition := replace(completion_definition, old_fragment,
    $new$coins:=case p.difficulty when 'easiest' then 200 when 'easy' then 400 else 800 end;$new$);

  execute state_definition;
  execute completion_definition;
end;
$migration$;

notify pgrst, 'reload schema';
commit;
