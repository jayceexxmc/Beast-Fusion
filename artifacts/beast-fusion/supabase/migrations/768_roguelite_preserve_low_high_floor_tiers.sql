begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preserve_low_tiers$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('public.bf_roguelite_encounters()'::regprocedure)
    into v_definition;
  if v_definition is null then
    raise exception 'The Rogue Run encounter generator was not found.';
  end if;

  if position('roguelite_high_floor_keep_low_tiers_768' in v_definition) = 0 then
    v_old := 'if v_pack is not null and not v_is_boss then';
    v_new := '-- roguelite_high_floor_keep_low_tiers_768'
      || chr(10)
      || 'if v_pack is not null and not v_is_boss and v_run.level<=40 then';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Could not safely preserve lower-tier bots after Floor 40.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;
end
$preserve_low_tiers$;

-- Regenerate only unselected offers so their displayed tier matches its roll.
delete from public.bf_roguelite_encounter_sets s
using public.bf_complex_roguelite_runs r
where r.id = s.run_id
  and r.status = 'active'
  and r.level > 40
  and s.level = r.level
  and s.selected_id is null;

commit;
