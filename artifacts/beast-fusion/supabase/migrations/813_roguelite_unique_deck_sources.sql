begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $migration$
declare
  v_definition text;
  v_anchor text;
  v_replacement text;
begin
  v_definition:=pg_get_functiondef('public.bf_roguelite_validate_copy_deck(uuid,uuid[])'::regprocedure);
  v_anchor:='v_rarity_limit:=case when v_run.battles_won<10 then 5 when v_run.battles_won<20 then 4 else 3 end;';
  v_replacement:=
    '  if (select count(distinct copy.source_card_id)'||chr(10)||
    '      from unnest(p_copy_ids) selected(copy_id)'||chr(10)||
    '      join public.bf_complex_roguelite_card_copies copy'||chr(10)||
    '        on copy.run_id=p_run and copy.copy_id=selected.copy_id)<>16 then'||chr(10)||
    '    raise exception ''A Rogue Run deck can use each card only once; duplicate source cards are not allowed.'';'||chr(10)||
    '  end if;'||chr(10)||'  '||v_anchor;

  if position(v_anchor in v_definition)=0 then
    raise exception 'Could not find the live Rogue Run copy-validation anchor; refusing to modify the function.';
  end if;
  if position('count(distinct copy.source_card_id)' in v_definition)>0 then
    raise exception 'Rogue Run source-card uniqueness is already enforced.';
  end if;

  execute replace(v_definition,v_anchor,v_replacement);
end
$migration$;

notify pgrst,'reload schema';
commit;
