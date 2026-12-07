-- Hard Checkers: four times win/draw rewards; twice loss rewards.
-- Keep Easy/Normal, resignations, receipts and exactly-once settlement unchanged.
begin;
do $migration$
declare
  signature text;
  definition text;
  old_text text;
  new_text text;
begin
  foreach signature in array array[
    'public.bf_checkers_state(uuid,uuid,uuid)',
    'public.bf_checkers_commit(uuid,uuid,uuid,integer,jsonb)'
  ] loop
    definition := pg_get_functiondef(signature::regprocedure);
    if signature like '%bf_checkers_state(%' then
      for old_text,new_text in select * from (values
        ('xp:=case difficulty_key when ''easy'' then 50 when ''normal'' then 100 else 200 end;',
         'xp:=case difficulty_key when ''easy'' then 50 when ''normal'' then 100 else 800 end;'),
        ('''loss'',jsonb_build_object(''account_xp'',25,''coins'',5)',
         '''loss'',jsonb_build_object(''account_xp'',case when difficulty_key=''hard'' then 50 else 25 end,''coins'',case when difficulty_key=''hard'' then 10 else 5 end)')
      ) changes(old_value,new_value) loop
        if position(old_text in definition)>0 then definition:=replace(definition,old_text,new_text);
        elsif position(new_text in definition)=0 then raise exception 'Unexpected Checkers reward definition: %',signature;
        end if;
      end loop;
    else
      for old_text,new_text in select * from (values
        ('when ''win'' then case g.difficulty when ''easy'' then 50 when ''normal'' then 100 else 200 end',
         'when ''win'' then case g.difficulty when ''easy'' then 50 when ''normal'' then 100 else 800 end'),
        ('when ''draw'' then case g.difficulty when ''easy'' then 25 when ''normal'' then 50 else 100 end when ''loss'' then 25 else 0 end;',
         'when ''draw'' then case g.difficulty when ''easy'' then 25 when ''normal'' then 50 else 400 end when ''loss'' then case when g.difficulty=''hard'' then 50 else 25 end else 0 end;'),
        ('when ''loss'' then 5 else 0 end;',
         'when ''loss'' then case when g.difficulty=''hard'' then 10 else 5 end else 0 end;')
      ) changes(old_value,new_value) loop
        if position(old_text in definition)>0 then definition:=replace(definition,old_text,new_text);
        elsif position(new_text in definition)=0 then raise exception 'Unexpected Checkers reward definition: %',signature;
        end if;
      end loop;
    end if;
    execute definition;
  end loop;
end $migration$;
commit;
