begin;
set local lock_timeout='5s';

-- Standalone variants are already a distinct inventory type. Applying a
-- Golden/Monochrome roll to their backing card would collide with the unique
-- owner/variant identity and incorrectly create a separate finish stack.
do $patch$
declare
  definition text;
  old_text text:=$old$  if current_setting('bf.golden_roll_internal',true)='on'
    or current_setting('bf.golden_roll_suppressed',true)='on' then
    return new;
  end if;$old$;
  new_text text:=$new$  if new.standalone_variant_id is not null then
    return new;
  end if;
  if current_setting('bf.golden_roll_internal',true)='on'
    or current_setting('bf.golden_roll_suppressed',true)='on' then
    return new;
  end if;$new$;
  occurrences integer;
begin
  definition:=pg_get_functiondef('public.bf_apply_golden_card_pull()'::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,old_text,'')))/length(old_text);
  if occurrences<>1 then
    raise exception 'Could not isolate the rare-finish roll guard in bf_apply_golden_card_pull';
  end if;
  execute replace(definition,old_text,new_text);
end
$patch$;

notify pgrst, 'reload schema';
commit;
