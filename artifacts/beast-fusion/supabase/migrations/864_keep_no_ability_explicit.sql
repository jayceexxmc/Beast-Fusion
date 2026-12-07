begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- The sentinel means an explicit no-ability choice; automatic assignment and
-- random Roguelite ability changes must continue to choose real abilities.
do $migration$
declare
  v_definition text;
  v_before text;
begin
  v_definition := pg_get_functiondef('public.bf_complex_card_ability_apply()'::regprocedure);
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    $old$    from public.bf_complex_ability_catalog
    where not fakimal_only
    order by gen_random_uuid()
    limit 1;$old$,
    $new$    from public.bf_complex_ability_catalog
    where not fakimal_only and id <> 'none'
    order by gen_random_uuid()
    limit 1;$new$
  );
  if v_definition = v_before then
    raise exception 'Could not safely keep no-ability out of automatic Fusion assignment';
  end if;
  execute v_definition;
end
$migration$;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  v_definition := pg_get_functiondef('public.bf_roguelite_action(uuid,text,jsonb)'::regprocedure);
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    $old$        select id into ability_name from public.bf_complex_ability_catalog
          where id is distinct from current_ability
            and id<>'freeze'
          order by gen_random_uuid() limit 1;$old$,
    $new$        select id into ability_name from public.bf_complex_ability_catalog
          where id is distinct from current_ability
            and id not in ('freeze','none')
          order by gen_random_uuid() limit 1;$new$
  );
  if v_definition = v_before then
    raise exception 'Could not safely exclude no-ability from Roguelite random ability changes';
  end if;
  execute v_definition;
end
$migration$;

do $migration$
declare
  v_definition text;
  v_before text;
begin
  v_definition := pg_get_functiondef('public.bf_roguelite_battle_setup(uuid,uuid)'::regprocedure);
  v_before := v_definition;
  v_definition := replace(
    v_definition,
    $old$      from public.bf_complex_ability_catalog where id<>'freeze'),$old$,
    $new$      from public.bf_complex_ability_catalog where id not in ('freeze','none')),$new$
  );
  if v_definition = v_before then
    raise exception 'Could not safely exclude no-ability from the Roguelite random ability pool';
  end if;
  execute v_definition;
end
$migration$;

commit;
