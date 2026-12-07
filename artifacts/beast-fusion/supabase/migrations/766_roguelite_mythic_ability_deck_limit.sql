begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $migration$
declare
  v_signature regprocedure;
  v_definition text;
  v_before text;
  v_old text;
  v_new text;
  v_count integer;
begin
  foreach v_signature in array array[
    'public.bf_roguelite_validate_deck(uuid,uuid[])'::regprocedure,
    'public.bf_roguelite_validate_copy_deck(uuid,uuid[])'::regprocedure
  ]
  loop
    v_definition := pg_get_functiondef(v_signature);
    v_before := v_definition;

    v_old := $marker$v_ability_counts jsonb:='{}'::jsonb;$marker$;
    v_new := v_old || E'\n  v_mythic_ability_counts jsonb:=''{}''::jsonb;';
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Could not safely add Mythical ability counts to Rogue Run deck validation.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    v_old := $marker$v_ability_counts:=jsonb_set(v_ability_counts,array[v_card.effective_ability],to_jsonb(v_count),true);$marker$;
    v_new := v_old || $addition$
    if v_card.effective_rarity='mythical' then
      v_count:=coalesce((v_mythic_ability_counts->>v_card.effective_ability)::integer,0)+1;
      if v_count>1 then
        raise exception 'A Rogue Run deck can contain only one Mythical card per ability.';
      end if;
      v_mythic_ability_counts:=jsonb_set(v_mythic_ability_counts,array[v_card.effective_ability],to_jsonb(v_count),true);
    end if;
$addition$;
    v_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);
    if v_count <> 1 then
      raise exception 'Could not safely add the Mythical ability limit to Rogue Run deck validation.';
    end if;
    v_definition := replace(v_definition, v_old, v_new);

    if v_definition = v_before or position('v_mythic_ability_counts' in v_definition) = 0 then
      raise exception 'The Rogue Run Mythical ability limit did not install.';
    end if;
    execute v_definition;
  end loop;
end
$migration$;

commit;
